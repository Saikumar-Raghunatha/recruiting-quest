-- Step 10 incremental migration. Run this file in the Supabase SQL editor as postgres.
begin;

create table if not exists public.weekly_raid_payouts (
  squad_id uuid not null references public.squads(id),
  week_start date not null,
  primary key (squad_id, week_start)
);
alter table public.weekly_raid_payouts enable row level security;
revoke all on public.weekly_raid_payouts from public, anon, authenticated;

alter table public.xp_events
  add column if not exists raid_squad_id uuid references public.squads(id);

-- Enforce the allowed types on new writes while preserving historical feed rows.
alter table public.activity_feed drop constraint if exists activity_feed_type_check;
alter table public.activity_feed add constraint activity_feed_type_check check (type in (
  'mission_completed', 'badge_earned', 'level_up', 'approval_requested',
  'approved', 'rejected', 'joined_squad', 'application_logged', 'raid_complete'
)) not valid;

do $$
begin
  alter table public.activity_feed validate constraint activity_feed_type_check;
exception when check_violation then
  raise notice 'Existing activity feed rows were preserved. New writes still require an allowed feed type.';
end;
$$;

-- Preserve the original policies and add restrictions on server-owned values.
drop policy if exists profiles_membership_insert on public.profiles;
create policy profiles_membership_insert on public.profiles as restrictive for insert
  with check (squad_id is null and not is_bot);

drop policy if exists profiles_membership_update on public.profiles;
create policy profiles_membership_update on public.profiles as restrictive for update
  with check (squad_id is not distinct from public.my_squad_id() and not is_bot);

drop policy if exists xp_events_reserve_raid on public.xp_events;
create policy xp_events_reserve_raid on public.xp_events as restrictive for insert
  -- 500 XP is the largest individual award in the current mission catalog.
  with check (raid_squad_id is null and left(reason, 5) <> 'RAID_' and amount between 1 and 500);

drop policy if exists activity_feed_reserve_raid on public.activity_feed;
create policy activity_feed_reserve_raid on public.activity_feed as restrictive for insert
  with check (type <> 'raid_complete');

-- Same thresholds as src/game/catalog.ts and docs/05 §3.
create or replace function public.level_for_xp(total int)
returns int language sql immutable strict set search_path = '' as $$
  select count(*)::int
  from unnest(array[0, 100, 250, 450, 700, 1000, 1400, 1900, 2500, 3200]) as levels(threshold)
  where threshold <= total;
$$;

-- Normal game events still write their usual ledger rows under RLS. Saving their
-- total under the same profile lock as the raid avoids overwriting offline raid XP.
create or replace function public.sync_my_xp()
returns int language plpgsql security invoker set search_path = '' as $$
declare
  actor uuid := auth.uid();
  total int;
begin
  perform 1 from public.profiles where id = actor for no key update;
  if not found then
    raise exception 'A signed-in profile is required' using errcode = '42501';
  end if;

  select coalesce(sum(amount), 0) into total from public.xp_events where user_id = actor;
  update public.profiles set xp_total = total, level = public.level_for_xp(total) where id = actor;
  return total;
end;
$$;

revoke all on function public.sync_my_xp() from public, anon, authenticated;
grant execute on function public.sync_my_xp() to authenticated;

create or replace function public.claim_weekly_raid(raid_squad_id uuid)
returns int language plpgsql security definer set search_path = '' as $$
declare
  actor uuid := auth.uid();
  -- The demo phones use Austin time. The database clock owns the shared cutoff.
  raid_monday date := date_trunc('week', statement_timestamp() at time zone 'America/Chicago')::date;
  raid_year int := extract(year from raid_monday);
  raid_reason text := 'RAID_' || raid_year || '-W' ||
    lpad(((raid_monday - make_date(raid_year, 1, 1)) / 7 + 1)::text, 2, '0');
  target int;
  member_ids uuid[];
  human_ids uuid[];
  paid_ids uuid[];
begin
  if actor is null or not exists (
    select 1 from public.profiles where id = actor and squad_id = raid_squad_id and not is_bot
  ) then
    raise exception 'Squad membership is required' using errcode = '42501';
  end if;

  select weekly_raid_target into target from public.squads
  where id = raid_squad_id for no key update;

  if exists (
    select 1 from public.weekly_raid_payouts where squad_id = raid_squad_id and week_start = raid_monday
  ) then
    return 0;
  end if;

  -- Lock in a stable order and use one membership snapshot for counting and paying.
  select array_agg(id), array_agg(id) filter (where not is_bot)
  into member_ids, human_ids
  from (
    select id, is_bot from public.profiles where squad_id = raid_squad_id order by id for no key update
  ) as members;

  if not coalesce(actor = any(human_ids), false) then
    raise exception 'Squad membership is required' using errcode = '42501';
  end if;

  if target is null or target <= 0 or (
    select count(*) from public.applications
    where user_id = any(human_ids) and applied_on >= raid_monday and applied_on < raid_monday + 7
  ) < target then
    return 0;
  end if;

  insert into public.weekly_raid_payouts (squad_id, week_start)
  values (raid_squad_id, raid_monday) on conflict do nothing;
  if not found then
    return 0;
  end if;

  -- Attribute matching legacy awards so they are credited to this squad only once.
  update public.xp_events as event
  set raid_squad_id = claim_weekly_raid.raid_squad_id
  where event.user_id = any(member_ids) and event.reason = raid_reason
    and event.amount = 100 and event.raid_squad_id is null;

  with paid as (
    insert into public.xp_events (user_id, amount, reason, raid_squad_id)
    select member_id, 100, raid_reason, claim_weekly_raid.raid_squad_id
    from unnest(member_ids) as members(member_id)
    where not exists (
      select 1 from public.xp_events
      where user_id = member_id and reason = raid_reason and amount = 100
        and xp_events.raid_squad_id = claim_weekly_raid.raid_squad_id
    )
    returning user_id
  )
  select array_agg(user_id) into paid_ids from paid;

  update public.profiles as p
  set xp_total = totals.total, level = public.level_for_xp(totals.total)
  from (
    select user_id, sum(amount)::int as total
    from public.xp_events where user_id = any(member_ids) group by user_id
  ) as totals
  where p.id = totals.user_id;

  insert into public.activity_feed (squad_id, actor_id, type, message)
  values (raid_squad_id, actor, 'raid_complete', '🏁 Raid complete!');

  return case when actor = any(paid_ids) then 100 else 0 end;
end;
$$;

revoke all on function public.claim_weekly_raid(uuid) from public, anon, authenticated;
grant execute on function public.claim_weekly_raid(uuid) to authenticated;

commit;
