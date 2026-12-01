-- Nudge & Cheer: in-app squad encouragements. No push notifications (the free Apple
-- Personal Team used for iOS builds can't sign the Push Notifications capability) — this
-- uses Supabase Realtime for the in-app banner plus an unread list instead.
begin;

create table if not exists public.squad_encouragements (
  id uuid primary key default gen_random_uuid(),
  squad_id uuid not null references public.squads(id),
  sender_id uuid not null references public.profiles(id),
  receiver_id uuid not null references public.profiles(id),
  kind text not null check (kind in ('cheer', 'nudge')),
  message text check (message is null or char_length(btrim(message)) between 1 and 120),
  created_at timestamptz not null default now(),
  read_at timestamptz,
  check (sender_id <> receiver_id),
  -- Nudges never carry a message (no preset chips for Nudge) — enforced again below in
  -- send_encouragement(), the only function that ever inserts a row.
  check (kind = 'cheer' or message is null)
);
create index if not exists squad_encouragements_receiver_idx on public.squad_encouragements(receiver_id, created_at desc);
create index if not exists squad_encouragements_sender_idx on public.squad_encouragements(sender_id, receiver_id, kind, created_at);

alter table public.squad_encouragements enable row level security;
revoke all on public.squad_encouragements from public, anon, authenticated;
grant select, update on public.squad_encouragements to authenticated;

-- No INSERT policy: every row is written by send_encouragement() below, which enforces the
-- daily limits and the 2-day inactivity rule server-side (not just in the UI) and runs with
-- elevated rights — the same reason squads has no client-side INSERT policy (create_squad
-- does the whole flow server-side instead).
drop policy if exists squad_encouragements_select on public.squad_encouragements;
create policy squad_encouragements_select on public.squad_encouragements for select to authenticated
  using (sender_id = auth.uid() or receiver_id = auth.uid());

drop policy if exists squad_encouragements_update on public.squad_encouragements;
create policy squad_encouragements_update on public.squad_encouragements for update to authenticated
  using (receiver_id = auth.uid())
  with check (receiver_id = auth.uid());

-- The update policy above only checks WHO may update a row, not WHICH columns — this
-- trigger pins every column except read_at to its old value, so a receiver marking a row
-- read can never also rewrite its sender, message, or kind.
create or replace function public.lock_encouragement_fields()
returns trigger language plpgsql set search_path = '' as $$
begin
  new.squad_id := old.squad_id;
  new.sender_id := old.sender_id;
  new.receiver_id := old.receiver_id;
  new.kind := old.kind;
  new.message := old.message;
  new.created_at := old.created_at;
  return new;
end;
$$;
drop trigger if exists rq_lock_encouragement_fields on public.squad_encouragements;
create trigger rq_lock_encouragement_fields before update on public.squad_encouragements
  for each row execute function public.lock_encouragement_fields();

-- Allow 'cheer' into the existing activity_feed type list (docs/02 §4.11). Nudges never
-- post to the feed on purpose, to avoid public shaming.
alter table public.activity_feed drop constraint if exists activity_feed_type_check;
alter table public.activity_feed add constraint activity_feed_type_check check (type in (
  'mission_completed', 'badge_earned', 'level_up', 'approval_requested',
  'approved', 'rejected', 'joined_squad', 'application_logged', 'raid_complete', 'cheer'
));

-- Client-side activity_feed inserts (xpRepo.postActivityFeedItem) stay off this type too —
-- only send_encouragement() may post a 'cheer' feed row, the same pattern already used for
-- 'raid_complete'.
drop policy if exists activity_feed_reserve_cheer on public.activity_feed;
create policy activity_feed_reserve_cheer on public.activity_feed as restrictive for insert
  with check (type <> 'cheer');

-- Sends one cheer or nudge, enforcing every rule server-side: can't target yourself or a
-- bot, both people must be members of that (non-archived) squad, max 3 cheers / 1 nudge per
-- local day from the same sender to the same receiver, and a nudge only when the receiver
-- has had no xp_events at all in the last 2 local days. A cheer also posts one activity_feed
-- row; a nudge never does. `local_zone` is the caller's IANA timezone (there's no other way
-- for Postgres to know the phone's local day), same pattern as my_streak_snapshot().
create or replace function public.send_encouragement(
  squad uuid, receiver uuid, encouragement_kind text, message text, local_zone text
)
returns public.squad_encouragements
language plpgsql security definer set search_path = '' as $$
declare
  actor uuid := auth.uid();
  today date;
  sent_today int;
  last_activity timestamptz;
  sender_name text;
  receiver_name text;
  trimmed_message text := nullif(btrim(message), '');
  result public.squad_encouragements;
begin
  if actor is null then raise insufficient_privilege; end if;
  if encouragement_kind not in ('cheer', 'nudge') then raise exception 'INVALID_KIND'; end if;
  if receiver = actor then raise exception 'CANNOT_TARGET_SELF'; end if;
  if local_zone is null or not exists (select 1 from pg_catalog.pg_timezone_names where name = local_zone) then
    raise exception 'INVALID_TIMEZONE';
  end if;
  if not public.in_active_squad(squad) then raise exception 'NOT_IN_SQUAD'; end if;
  if not exists (select 1 from public.squad_members where squad_id = squad and user_id = receiver) then
    raise exception 'RECEIVER_NOT_IN_SQUAD';
  end if;
  if exists (select 1 from public.profiles where id = receiver and is_bot) then
    raise exception 'CANNOT_TARGET_BOT';
  end if;

  today := (clock_timestamp() at time zone local_zone)::date;

  -- Serializes two near-simultaneous sends from the same sender/receiver/kind before the
  -- count below, so a double-tap can't slip past the daily cap — same technique already
  -- used for the coffee-chat duplicate check.
  perform pg_advisory_xact_lock(hashtextextended(actor::text || ':' || receiver::text || ':' || encouragement_kind, 0));

  select count(*) into sent_today from public.squad_encouragements e
    where e.sender_id = actor and e.receiver_id = receiver and e.kind = encouragement_kind
      and (e.created_at at time zone local_zone)::date = today;

  if encouragement_kind = 'cheer' then
    if sent_today >= 3 then raise exception 'CHEER_LIMIT_REACHED'; end if;
  else
    if sent_today >= 1 then raise exception 'NUDGE_LIMIT_REACHED'; end if;
    select max(created_at) into last_activity from public.xp_events where user_id = receiver;
    if last_activity is not null and today - (last_activity at time zone local_zone)::date < 2 then
      raise exception 'RECEIVER_ACTIVE';
    end if;
    trimmed_message := null; -- nudges never carry a message
  end if;

  insert into public.squad_encouragements(squad_id, sender_id, receiver_id, kind, message)
  values (squad, actor, receiver, encouragement_kind, trimmed_message)
  returning * into result;

  if encouragement_kind = 'cheer' then
    select display_name into sender_name from public.profiles where id = actor;
    select display_name into receiver_name from public.profiles where id = receiver;
    insert into public.activity_feed(squad_id, actor_id, type, message)
    values (squad, actor, 'cheer', coalesce(nullif(btrim(sender_name), ''), 'A squadmate')
      || ' cheered ' || coalesce(nullif(btrim(receiver_name), ''), 'a squadmate') || ' 👏');
  end if;

  return result;
end;
$$;

revoke all on function public.send_encouragement(uuid, uuid, text, text, text) from public, anon, authenticated;
grant execute on function public.send_encouragement(uuid, uuid, text, text, text) to authenticated;

do $$
begin
  if not exists (
    select 1 from pg_publication_tables
    where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'squad_encouragements'
  ) then
    alter publication supabase_realtime add table public.squad_encouragements;
  end if;
end $$;

commit;
