-- Scope recruiting progress to a user and squad. Preserve legacy records and private log attribution.
begin;

create table if not exists public.membership_progress (
  user_id uuid not null references public.profiles(id),
  squad_id uuid not null references public.squads(id),
  archived_at timestamptz,
  xp_total int not null default 0,
  level int not null default 1,
  current_stage int not null default 1 check (current_stage between 1 and 5),
  daily_streak int not null default 0,
  best_daily_streak int not null default 0,
  weekly_streak int not null default 0,
  best_weekly_streak int not null default 0,
  last_active_date date,
  streak_frozen_on date,
  legacy_xp_adjustment int not null default 0,
  primary key (user_id, squad_id)
);
create index if not exists membership_progress_squad_idx on public.membership_progress(squad_id, user_id);
alter table public.membership_progress enable row level security;
revoke all on public.membership_progress from public, anon, authenticated;
grant select on public.membership_progress to authenticated;
grant update(current_stage) on public.membership_progress to authenticated;

alter table public.user_missions add column if not exists squad_id uuid references public.squads(id);
alter table public.xp_events add column if not exists squad_id uuid references public.squads(id),
  add column if not exists shared boolean not null default false;
alter table public.user_badges add column if not exists squad_id uuid references public.squads(id);
alter table public.streak_freezes add column if not exists squad_id uuid references public.squads(id),
  add column if not exists shared boolean not null default false;
alter table public.application_milestone_claims add column if not exists squad_id uuid references public.squads(id);
alter table public.squad_mission_credits add column if not exists legacy boolean not null default false;
alter table public.activity_feed add column if not exists legacy_progress boolean not null default false;

alter table public.applications add column if not exists squad_ids uuid[] not null default '{}',
  add column if not exists shared_squad_ids uuid[] not null default '{}';
alter table public.coffee_chats add column if not exists squad_ids uuid[] not null default '{}',
  add column if not exists shared_squad_ids uuid[] not null default '{}';
alter table public.interviews add column if not exists squad_ids uuid[] not null default '{}',
  add column if not exists shared_squad_ids uuid[] not null default '{}';

-- The original keys prevent separate memberships from earning the same award or freeze.
-- Keep uniqueness for legacy rows whose owner has no eligible recipient.
alter table public.user_badges drop constraint if exists user_badges_pkey;
alter table public.streak_freezes drop constraint if exists streak_freezes_pkey;
alter table public.application_milestone_claims drop constraint if exists application_milestone_claims_pkey;
create unique index if not exists user_badges_membership_key on public.user_badges(user_id, squad_id, badge_key) nulls not distinct;
create unique index if not exists streak_freezes_membership_key on public.streak_freezes(user_id, squad_id, frozen_on) nulls not distinct;
create unique index if not exists application_claims_membership_key
  on public.application_milestone_claims(user_id, squad_id, identity_key, status) nulls not distinct;
drop index if exists public.xp_events_one_sample_load;
create unique index if not exists xp_events_one_membership_sample on public.xp_events(user_id, squad_id)
  where reason = 'SAMPLE_LOADED';

-- Use the selected roster entry first. A single remaining membership is unambiguous.
-- There is no selection history for a missing or stale pointer with several memberships.
do $$
begin
  if not exists (select 1 from pg_trigger where tgname = 'rq_membership_progress_roster'
    and tgrelid = 'public.squad_members'::regclass) then
    create temporary table progress_recipient on commit drop as
      select distinct on (p.id) p.id as user_id, m.squad_id
      from public.profiles p join public.squad_members m on m.user_id = p.id
      join public.squads s on s.id = m.squad_id
      order by p.id, (m.squad_id = p.squad_id) desc nulls last, (s.archived_at is null) desc,
        m.joined_at desc, m.squad_id;

    -- Suspend legacy triggers during attribution, then restore them before replacing their functions.
    alter table public.user_missions disable trigger rq_capture_squad_credit;
    update public.user_missions m set squad_id = r.squad_id from progress_recipient r where r.user_id = m.user_id;
    update public.user_missions m set status = 'available'
    where m.status = 'pending_approval' and m.squad_id is not null and not exists (
      select 1 from public.confirmation_requests r
      where r.user_mission_id = m.id and r.squad_id = m.squad_id and r.status = 'pending'
    );
    alter table public.user_missions enable trigger rq_capture_squad_credit;
    update public.xp_events x set squad_id = r.squad_id from progress_recipient r where r.user_id = x.user_id;
    update public.user_badges b set squad_id = r.squad_id from progress_recipient r where r.user_id = b.user_id;
    update public.streak_freezes f set squad_id = r.squad_id from progress_recipient r where r.user_id = f.user_id;
    update public.application_milestone_claims c set squad_id = r.squad_id from progress_recipient r where r.user_id = c.user_id;
    alter table public.applications disable trigger user;
    update public.applications a set squad_ids = array[r.squad_id] from progress_recipient r where r.user_id = a.user_id;
    alter table public.applications enable trigger user;
    update public.coffee_chats c set squad_ids = array[r.squad_id] from progress_recipient r where r.user_id = c.user_id;
    update public.interviews i set squad_ids = array[r.squad_id] from progress_recipient r where r.user_id = i.user_id;
    update public.squad_mission_credits set legacy = true;
    update public.activity_feed set legacy_progress = true
      where type in ('mission_completed', 'level_up', 'badge_earned', 'application_logged');

    insert into public.membership_progress (user_id, squad_id, archived_at, xp_total, level, current_stage,
      daily_streak, best_daily_streak, weekly_streak, best_weekly_streak, last_active_date, streak_frozen_on,
      legacy_xp_adjustment)
    select p.id, m.squad_id, s.archived_at,
      case when r.squad_id = m.squad_id then p.xp_total else 0 end,
      case when r.squad_id = m.squad_id then p.level else 1 end,
      case when r.squad_id = m.squad_id then p.current_stage else 1 end,
      case when r.squad_id = m.squad_id then p.daily_streak else 0 end,
      case when r.squad_id = m.squad_id then p.best_daily_streak else 0 end,
      case when r.squad_id = m.squad_id then p.weekly_streak else 0 end,
      case when r.squad_id = m.squad_id then p.best_weekly_streak else 0 end,
      case when r.squad_id = m.squad_id then p.last_active_date end,
      case when r.squad_id = m.squad_id then p.streak_frozen_on end,
      case when r.squad_id = m.squad_id then p.xp_total - coalesce((
        select sum(x.amount)::int from public.xp_events x where x.user_id = p.id and x.squad_id = m.squad_id
      ), 0) else 0 end
    from public.squad_members m join public.profiles p on p.id = m.user_id
      join public.squads s on s.id = m.squad_id
      left join progress_recipient r on r.user_id = m.user_id;
  end if;
end;
$$;

create or replace function public.sync_roster_progress()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if tg_op = 'DELETE' then
    update public.membership_progress set archived_at = coalesce(archived_at, clock_timestamp())
      where user_id = old.user_id and squad_id = old.squad_id;
  else
    insert into public.membership_progress(user_id, squad_id, archived_at)
      values (new.user_id, new.squad_id, (select archived_at from public.squads where id = new.squad_id))
    on conflict (user_id, squad_id) do update set archived_at = excluded.archived_at;
  end if;
  return null;
end;
$$;
drop trigger if exists rq_membership_progress_roster on public.squad_members;
create trigger rq_membership_progress_roster after insert or delete on public.squad_members
  for each row execute function public.sync_roster_progress();

create or replace function public.shared_membership_log(log_owner uuid, attributed_squads uuid[])
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.squad_members mine join public.squad_members other using (squad_id)
    join public.squads s on s.id = mine.squad_id
    where mine.user_id = auth.uid() and other.user_id = log_owner
      and mine.squad_id = any(attributed_squads) and s.archived_at is null
  )
$$;

drop policy if exists membership_progress_select on public.membership_progress;
create policy membership_progress_select on public.membership_progress for select to authenticated
  using (user_id = auth.uid());
drop policy if exists membership_progress_stage on public.membership_progress;
create policy membership_progress_stage on public.membership_progress for update to authenticated
  using (user_id = auth.uid() and archived_at is null and public.in_active_squad(squad_id))
  with check (user_id = auth.uid() and archived_at is null and public.in_active_squad(squad_id));

-- Keep identity and preferences available to the roster while restricting legacy counters.
revoke select, update on public.profiles from authenticated, anon, public;
grant select(id, display_name, target_role, target_date, weekly_hours, squad_id, ai_enabled, is_bot, created_at),
  update(id, display_name, target_role, target_date, weekly_hours, ai_enabled) on public.profiles to authenticated;
-- The unchanged squad creation/join RPCs own changes to profiles.squad_id.

do $$
declare table_name text;
begin
  foreach table_name in array array['user_missions', 'evidence', 'xp_events', 'user_badges'] loop
    execute format('drop policy if exists %I on public.%I', table_name || '_select', table_name);
    execute format('create policy %I on public.%I for select to authenticated using (user_id = auth.uid())',
      table_name || '_select', table_name);
  end loop;
  foreach table_name in array array['applications', 'coffee_chats', 'interviews'] loop
    execute format('drop policy if exists %I on public.%I', table_name || '_select', table_name);
    execute format('create policy %I on public.%I for select to authenticated using
      (user_id = auth.uid() or public.shared_membership_log(user_id, shared_squad_ids))',
      table_name || '_select', table_name);
  end loop;
end;
$$;

-- Reviewers can read only the specific mission whose proof was routed to them.
drop policy if exists user_missions_select on public.user_missions;
create policy user_missions_select on public.user_missions for select to authenticated
  using (user_id = auth.uid() or (public.in_active_squad(squad_id) and exists (
    select 1 from public.confirmation_requests r where r.user_mission_id = user_missions.id
      and r.squad_id = user_missions.squad_id and r.reviewer_id = auth.uid()
  )));
-- Scope writes without constraining the permissive review read.
drop policy if exists user_missions_squad_insert on public.user_missions;
create policy user_missions_squad_insert on public.user_missions as restrictive for insert to authenticated
  with check (public.in_active_squad(squad_id));
drop policy if exists user_missions_squad_update on public.user_missions;
create policy user_missions_squad_update on public.user_missions as restrictive for update to authenticated
  using (public.in_active_squad(squad_id)) with check (public.in_active_squad(squad_id));

drop policy if exists evidence_squad_insert on public.evidence;
create policy evidence_squad_insert on public.evidence as restrictive for insert to authenticated
  with check (exists (select 1 from public.user_missions m where m.id = user_mission_id and m.user_id = auth.uid()
    and public.in_active_squad(m.squad_id)));
drop policy if exists xp_events_squad_insert on public.xp_events;
create policy xp_events_squad_insert on public.xp_events as restrictive for insert to authenticated
  with check (false);
drop policy if exists user_badges_squad_insert on public.user_badges;
create policy user_badges_squad_insert on public.user_badges as restrictive for insert to authenticated
  with check (public.in_active_squad(squad_id));
drop policy if exists confirmation_requests_membership_mission on public.confirmation_requests;
create policy confirmation_requests_membership_mission on public.confirmation_requests as restrictive for insert to authenticated
  with check (exists (select 1 from public.user_missions m where m.id = user_mission_id
    and m.user_id = auth.uid() and m.squad_id = confirmation_requests.squad_id));

create or replace function public.review_matches_membership_mission(review_mission uuid, review_squad uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select public.in_active_squad(review_squad) and exists (
    select 1 from public.user_missions m where m.id = review_mission and m.squad_id = review_squad)
$$;
drop policy if exists confirmation_requests_membership_update on public.confirmation_requests;
create policy confirmation_requests_membership_update on public.confirmation_requests as restrictive for update to authenticated
  using (public.review_matches_membership_mission(user_mission_id, squad_id))
  with check (public.review_matches_membership_mission(user_mission_id, squad_id));

-- Only the save functions may set log attribution. Direct reminder edits keep their existing scope.
create or replace function public.guard_log_attribution()
returns trigger language plpgsql set search_path = '' as $$
begin
  if current_user not in ('authenticated', 'anon') then return new; end if;
  if tg_op = 'UPDATE' then
    if new.squad_ids is distinct from old.squad_ids or new.shared_squad_ids is distinct from old.shared_squad_ids then
      raise insufficient_privilege using message = 'Log attribution can only change through the save function';
    end if;
  else
    raise insufficient_privilege using message = 'Choose a squad before logging';
  end if;
  return new;
end;
$$;

do $$
declare log_table text;
begin
  foreach log_table in array array['applications', 'coffee_chats', 'interviews'] loop
    execute format('drop trigger if exists rq_guard_log_attribution on public.%I', log_table);
    execute format('create trigger rq_guard_log_attribution before insert or update of squad_ids, shared_squad_ids
      on public.%I for each row execute function public.guard_log_attribution()', log_table);
    execute format('create index if not exists %I on public.%I using gin(squad_ids)', log_table || '_progress_squads', log_table);
  end loop;
end;
$$;

-- Progress deletion always goes through the RPC so a tagged entry can detach from
-- one membership while the remaining memberships keep their copy of the attribution.
revoke delete on public.applications, public.coffee_chats, public.interviews from public, anon, authenticated;
revoke update on public.applications, public.coffee_chats from public, anon, authenticated;
grant update(follow_up_at, follow_up_done) on public.applications to authenticated;
grant update(thank_you_sent) on public.coffee_chats to authenticated;

-- Expose only existing non-private application columns to peers. The owner view includes tags.
grant select(squad_ids, shared_squad_ids) on public.applications to authenticated;
create or replace view public.my_applications with (security_barrier = true, security_invoker = false) as
  select * from public.applications where user_id = auth.uid();

create or replace function public.list_membership_week_applications(target_squad uuid, week_from date, week_until date)
returns table(id uuid, user_id uuid, applied_on date)
language sql stable security definer set search_path = '' as $$
  select a.id, a.user_id, a.applied_on from public.applications a
  join public.squad_members m on m.squad_id = target_squad and m.user_id = a.user_id
  where public.in_active_squad(target_squad) and a.shared_squad_ids @> array[target_squad]
    and a.applied_on >= week_from and a.applied_on < week_until
  order by a.id
$$;

create or replace function public.sync_my_xp(target_squad uuid)
returns int language plpgsql security definer set search_path = '' as $$
declare
  actor uuid := auth.uid();
  total int;
begin
  perform 1 from public.membership_progress where user_id = actor and squad_id = target_squad and archived_at is null for no key update;
  if not found then raise insufficient_privilege; end if;
  select greatest(0, p.legacy_xp_adjustment + coalesce((
    select sum(x.amount)::int from public.xp_events x where x.user_id = actor and x.squad_id = target_squad
  ), 0)) into total
  from public.membership_progress p where p.user_id = actor and p.squad_id = target_squad;
  update public.membership_progress set xp_total = total, level = public.level_for_xp(total)
    where user_id = actor and squad_id = target_squad;
  return total;
end;
$$;

create or replace function public.award_membership_log_xp(target_squad uuid, entry uuid, kind text, local_zone text)
returns int language plpgsql security definer set search_path = '' as $$
declare
  actor uuid := auth.uid();
  today date := (statement_timestamp() at time zone local_zone)::date;
  reason_text text;
  base int;
  already int;
  award int;
  share_award boolean;
begin
  perform 1 from public.membership_progress where user_id = actor and squad_id = target_squad and archived_at is null for no key update;
  if not found then raise insufficient_privilege; end if;
  if kind = 'application' and exists (select 1 from public.applications where id = entry and user_id = actor and target_squad = any(squad_ids)) then
    reason_text := 'Logged an application'; base := 5;
  elsif kind = 'coffee_chat' and exists (select 1 from public.coffee_chats where id = entry and user_id = actor and target_squad = any(squad_ids)) then
    reason_text := 'Logged a coffee chat'; base := 10;
  elsif kind = 'interview' and exists (select 1 from public.interviews where id = entry and user_id = actor and target_squad = any(squad_ids)) then
    reason_text := 'Logged an interview'; base := 10;
  elsif kind = 'rejection' and exists (select 1 from public.applications where id = entry and user_id = actor
    and target_squad = any(squad_ids) and status = 'rejected') then
    reason_text := 'Logged a rejection'; base := 5;
  else
    raise insufficient_privilege;
  end if;
  if kind = 'application' or kind = 'rejection' then
    select target_squad = any(shared_squad_ids) into share_award from public.applications where id = entry;
  elsif kind = 'coffee_chat' then
    select target_squad = any(shared_squad_ids) into share_award from public.coffee_chats where id = entry;
  else
    select target_squad = any(shared_squad_ids) into share_award from public.interviews where id = entry;
  end if;
  select coalesce(sum(amount), 0)::int into already from public.xp_events where user_id = actor and squad_id = target_squad
    and reason like 'Logged a%' and (created_at at time zone local_zone)::date = today;
  award := greatest(0, least(base, 60 - already));
  if award = 0 then return 0; end if;
  insert into public.xp_events(id, user_id, squad_id, amount, reason, shared)
    values (md5(actor::text || ':' || target_squad::text || ':' || entry::text || ':' || kind)::uuid,
      actor, target_squad, award, reason_text, share_award) on conflict do nothing;
  if not found then return 0; end if;
  perform public.sync_my_xp(target_squad);
  return award;
end;
$$;

create or replace function public.checked_log_squads(selected_squad uuid, requested uuid[])
returns uuid[] language plpgsql security definer set search_path = '' as $$
declare
  ids uuid[];
  squad uuid;
begin
  select array_agg(distinct id order by id) into ids from unnest(coalesce(requested, array[selected_squad])) id;
  if cardinality(coalesce(ids, '{}')) = 0 or array_position(ids, null) is not null then
    raise insufficient_privilege using message = 'Choose at least one squad';
  end if;
  foreach squad in array ids loop
    if not public.in_active_squad(squad) then raise insufficient_privilege using message = 'Squad membership is required'; end if;
  end loop;
  return ids;
end;
$$;

create or replace function public.save_my_coffee_chat(entry_id uuid, details jsonb, allow_duplicate boolean,
  selected_squad uuid, tagged_squads uuid[], local_zone text)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  actor uuid := auth.uid();
  draft public.coffee_chats := jsonb_populate_record(null::public.coffee_chats, details);
  previous public.coffee_chats;
  matched public.coffee_chats;
  saved public.coffee_chats;
  tags uuid[];
  squad uuid;
  xp int;
  awards jsonb := '{}';
  pair text := public.log_pair_key(draft.person_name, draft.company);
begin
  perform 1 from public.profiles where id = actor for no key update;
  if not found then raise exception 'A signed-in profile is required' using errcode = '42501'; end if;
  if nullif(btrim(draft.person_name), '') is null or nullif(btrim(draft.company), '') is null
    or draft.chat_date is null then
    raise exception 'Invalid coffee chat details' using errcode = '22023';
  end if;
  if not public.in_active_squad(selected_squad) then raise insufficient_privilege; end if;
  if entry_id is not null then
    select * into strict previous from public.coffee_chats where id = entry_id and user_id = actor and selected_squad = any(squad_ids) for update;
  end if;

  tags := case when entry_id is null then public.checked_log_squads(selected_squad, tagged_squads) else previous.squad_ids end;

  select * into matched from public.coffee_chats c
    where c.user_id = actor and c.squad_ids && tags and c.id is distinct from entry_id and public.log_pair_key(c.person_name, c.company) = pair
    order by c.chat_date, c.created_at, c.id limit 1;
  if matched.id is not null and not coalesce(allow_duplicate, false)
    and pair is distinct from public.log_pair_key(previous.person_name, previous.company) then
    return jsonb_build_object('duplicate', jsonb_build_object(
      'person_name', matched.person_name, 'company', matched.company, 'chat_date', matched.chat_date));
  end if;

  if entry_id is null then
    insert into public.coffee_chats(user_id, person_name, company, chat_date, role_title, how_we_met,
      follow_up_date, thank_you_sent, notes, squad_ids, shared_squad_ids)
    values (actor, btrim(draft.person_name), btrim(draft.company), draft.chat_date, draft.role_title,
      draft.how_we_met, draft.follow_up_date, coalesce(draft.thank_you_sent, false), draft.notes, tags, tags) returning * into saved;
  else
    update public.coffee_chats set person_name = btrim(draft.person_name), company = btrim(draft.company),
      chat_date = draft.chat_date, role_title = draft.role_title, how_we_met = draft.how_we_met,
      follow_up_date = draft.follow_up_date, thank_you_sent = coalesce(draft.thank_you_sent, false), notes = draft.notes
    where id = entry_id and user_id = actor returning * into saved;
  end if;
  if entry_id is null then
    foreach squad in array tags loop
      if not exists (select 1 from public.coffee_chats c where c.user_id = actor and c.id <> saved.id
        and c.squad_ids @> array[squad] and public.log_pair_key(c.person_name, c.company) = pair) then
        xp := public.award_membership_log_xp(squad, saved.id, 'coffee_chat', local_zone);
        awards := awards || jsonb_build_object(squad::text, xp);
      end if;
    end loop;
  end if;
  return jsonb_build_object('xp_by_squad', awards, 'coffee_chat', to_jsonb(saved), 'counts_as_new', entry_id is null and matched.id is null);
end;
$$;

create or replace function public.save_my_application(
  entry_id uuid, details jsonb, allow_duplicate boolean, local_timezone text, selected_squad uuid, tagged_squads uuid[]
)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  actor uuid := auth.uid();
  previous public.applications;
  draft public.applications := jsonb_populate_record(null::public.applications, details);
  saved public.applications;
  current_identity bytea;
  previous_identity bytea;
  current_pair bytea;
  previous_pair bytea;
  has_duplicate boolean;
  milestone_xp integer := 0;
  total integer;
  tags uuid[];
  squad uuid;
  xp int;
  awards jsonb := '{}';
  status_amount int;
begin
  -- Serialize changes for this owner so concurrent saves cannot both get the
  -- same status reward or bypass the duplicate confirmation.
  perform 1 from public.profiles where id = actor for no key update;
  if not found then
    raise exception 'A signed-in profile is required' using errcode = '42501';
  end if;

  draft.company := nullif(btrim(draft.company), '');
  draft.role := nullif(btrim(draft.role), '');
  if draft.company is null or draft.role is null or draft.applied_on is null
     or draft.applied_on > (now() at time zone coalesce(local_timezone, 'UTC'))::date
     or (draft.job_url is not null and draft.job_url !~ '^https://[^/[:space:]?#]+') then
    raise exception 'Invalid application details' using errcode = '22023';
  end if;
  current_identity := public.application_identity(draft.company, draft.role, draft.applied_on);
  current_pair := public.application_pair_claim(draft.company, draft.role);

  if not public.in_active_squad(selected_squad) then raise insufficient_privilege; end if;
  if entry_id is not null then
    select * into strict previous from public.applications
      where id = entry_id and user_id = actor and selected_squad = any(squad_ids) for update;
    previous_identity := public.application_identity(previous.company, previous.role, previous.applied_on);
    previous_pair := public.application_pair_claim(previous.company, previous.role);
  end if;

  tags := case when entry_id is null then public.checked_log_squads(selected_squad, tagged_squads) else previous.squad_ids end;

  select exists (
    select 1 from public.applications a
    where a.user_id = actor and a.squad_ids && tags and a.id is distinct from entry_id
      and public.application_pair_claim(a.company, a.role) = current_pair
  ) into has_duplicate;
  if has_duplicate and not coalesce(allow_duplicate, false) and current_pair is distinct from previous_pair then
    raise exception 'DUPLICATE_APPLICATION' using errcode = '23505';
  end if;

  if entry_id is null then
    insert into public.applications (user_id, company, role, applied_on, status, job_url, tailoring_note,
      source, contact, deadline, follow_up_at, follow_up_done, squad_ids, shared_squad_ids)
    values (actor, draft.company, draft.role, draft.applied_on, coalesce(draft.status, 'applied'), draft.job_url,
      nullif(btrim(draft.tailoring_note), ''), draft.source, nullif(btrim(draft.contact), ''), draft.deadline,
      draft.follow_up_at, coalesce(draft.follow_up_done, false), tags, tags)
    returning * into saved;
  else
    update public.applications set company = draft.company, role = draft.role, applied_on = draft.applied_on,
      status = draft.status, job_url = draft.job_url, tailoring_note = nullif(btrim(draft.tailoring_note), ''),
      source = draft.source, contact = nullif(btrim(draft.contact), ''), deadline = draft.deadline,
      follow_up_at = draft.follow_up_at, follow_up_done = coalesce(draft.follow_up_done, false)
    where id = entry_id and user_id = actor returning * into saved;

  end if;

  -- One physical log can count independently in every explicitly selected membership.
  for squad in select id from unnest(saved.squad_ids) id where public.in_active_squad(id) order by id loop
    xp := 0;
    if entry_id is null and not exists (
      select 1 from public.applications a where a.user_id = actor and a.id <> saved.id
        and a.squad_ids @> array[squad] and public.application_pair_claim(a.company, a.role) = current_pair
    ) then
      xp := public.award_membership_log_xp(squad, saved.id, 'application', local_timezone);
    elsif entry_id is not null then
      -- Preserve the original application's claims across renames and re-adds within this squad.
      if current_pair is distinct from previous_pair then
        insert into public.application_milestone_claims(user_id, squad_id, application_id, identity_key, status)
        select distinct actor, squad, saved.id, current_pair, c.status
        from public.application_milestone_claims c
        where c.user_id = actor and c.squad_id = squad
          and (c.application_id = saved.id or c.identity_key in (previous_identity, previous_pair))
        on conflict do nothing;
      end if;
      if saved.status is distinct from previous.status then
        status_amount := case saved.status when 'responded' then 10 when 'interviewing' then 40 when 'offer' then 100 else 0 end;
        if status_amount > 0 then
          insert into public.application_milestone_claims(user_id, squad_id, application_id, identity_key, status)
          select actor, squad, saved.id, current_pair, saved.status
          where not exists (
            select 1 from public.application_milestone_claims c
            where c.user_id = actor and c.squad_id = squad and c.status = saved.status
              and (c.application_id = saved.id or c.identity_key in (current_identity, previous_identity))
          )
          on conflict do nothing;
          if found then
            insert into public.xp_events(user_id, squad_id, amount, reason, shared)
              values (actor, squad, status_amount, 'Application milestone: ' || saved.status, squad = any(saved.shared_squad_ids));
            perform public.sync_my_xp(squad);
            xp := status_amount;
            if squad = selected_squad then milestone_xp := xp; end if;
          end if;
        elsif saved.status = 'rejected' then
          xp := public.award_membership_log_xp(squad, saved.id, 'rejection', local_timezone);
        end if;
      end if;
    end if;
    awards := awards || jsonb_build_object(squad::text, xp);
  end loop;

  select count(*) into total from public.applications where user_id = actor and squad_ids @> array[selected_squad];
  return jsonb_build_object('application', to_jsonb(saved), 'milestone_xp', milestone_xp, 'total', total,
    'status_changed', coalesce(previous.status <> saved.status, false),
    'counts_as_new', entry_id is null and not has_duplicate, 'xp_by_squad', awards);
end;
$$;

create or replace function public.keep_one_open_mission()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  perform 1 from public.profiles where id = new.user_id for no key update;
  if exists (select 1 from public.user_missions m where m.user_id = new.user_id
      and m.squad_id is not distinct from new.squad_id and m.template_key = new.template_key and (new.source = 'base' or m.status <> 'completed')) then
    return null;
  end if;
  return new;
end;
$$;

create or replace function public.open_squad_mission(target_squad uuid, mission_key text)
returns uuid language plpgsql security definer set search_path = '' as $$
declare
  actor uuid := auth.uid();
  mission uuid;
  current_stage int;
begin
  if not public.in_active_squad(target_squad) or not exists (
    select 1 from public.squad_missions where squad_id = target_squad and template_key = mission_key
  ) then raise insufficient_privilege using message = 'MISSION_NOT_ASSIGNED'; end if;
  perform 1 from public.profiles where id = actor for no key update;
  select p.current_stage into current_stage from public.membership_progress p where p.user_id = actor and p.squad_id = target_squad for no key update;
  select m.id into mission from public.user_missions m join public.squad_catalog c using (template_key)
  where m.user_id = actor and m.squad_id = target_squad and m.template_key = mission_key and (
    not c.is_recommendation or m.status <> 'completed' or exists (
      select 1 from public.squad_mission_credits credit where credit.squad_id = target_squad
        and credit.mission_id = m.id
    )
  )
  order by (m.status <> 'completed') desc, m.created_at desc, m.id limit 1;
  if mission is not null then return mission; end if;
  insert into public.user_missions (user_id,squad_id,template_key,title,description,stage,evidence_type,log_kind,
    target_count,difficulty,status,source,reason)
  select actor,target_squad,template_key,title,description,stage,evidence_type,log_kind,target_count,difficulty,
    case when is_recommendation or stage <= current_stage then 'available' else 'locked' end,
    case when is_recommendation then 'recommended' else 'base' end,
    case when is_recommendation then 'Assigned by your squad.' end
  from public.squad_catalog where template_key = mission_key returning id into mission;
  return mission;
end;
$$;

create or replace function public.capture_squad_mission_credit()
returns trigger language plpgsql security definer set search_path = '' as $$
declare
  template public.squad_catalog;
  qualifying_logs int;
  tailored_logs int;
  shared_logs int;
  shared_tailored int;
  share_completion boolean := true;
  total int;
  completion_time timestamptz := clock_timestamp();
begin
  if old.template_key is distinct from new.template_key or old.user_id is distinct from new.user_id
    or old.squad_id is distinct from new.squad_id then
    raise exception 'MISSION_IDENTITY_CHANGED';
  end if;
  if current_setting('rq.loading_sample', true) = 'yes' then return new; end if;
  if old.status = 'completed' then
    new.status := old.status;
    new.completed_at := old.completed_at;
    return new;
  end if;
  if new.status <> 'completed' then return new; end if;
  perform 1 from public.membership_progress where user_id = new.user_id and squad_id = new.squad_id
    and archived_at is null for no key update;
  if not found then raise insufficient_privilege; end if;
  select * into template from public.squad_catalog where template_key = new.template_key;
  if not found then return new; end if;
  if not exists (select 1 from public.evidence e where e.user_mission_id = new.id
      and e.user_id = new.user_id and e.type = template.evidence_type
      and (e.type <> 'link' or case new.template_key
        when 'S1_UPDATE_LINKEDIN' then e.url ~* '^https://([a-z0-9-]+\.)*linkedin\.com([/?#]|$)'
        when 'S1_UPLOAD_RESUME' then e.url ~* '^https://([a-z0-9-]+\.)*(drive\.google\.com|docs\.google\.com|onedrive\.live\.com|1drv\.ms|dropbox\.com)([/?#]|$)'
        else e.url ~ '^https://[^ /]+'
      end)) then
    raise exception 'MISSION_PROOF_REQUIRED';
  end if;
  if template.evidence_type = 'approval' then
    select min(coalesce(r.responded_at, r.created_at)) into completion_time
    from public.confirmation_requests r where r.user_mission_id = new.id
      and r.requester_id = new.user_id and r.squad_id = new.squad_id and r.status = 'approved';
    if completion_time is null then raise exception 'MISSION_PROOF_REQUIRED'; end if;
  end if;

  if template.evidence_type = 'log_count' then
    if template.log_kind = 'application' then
      select count(distinct public.log_pair_key(company, role)),
        count(distinct public.log_pair_key(company, role)) filter (where tailoring_note ~ '[^[:space:]]'),
        count(distinct public.log_pair_key(company, role)) filter (where shared_squad_ids @> array[new.squad_id]),
        count(distinct public.log_pair_key(company, role)) filter (where shared_squad_ids @> array[new.squad_id]
          and tailoring_note ~ '[^[:space:]]')
        into qualifying_logs, tailored_logs, shared_logs, shared_tailored from public.applications
      where user_id = new.user_id and squad_ids @> array[new.squad_id] and (not template.is_recommendation or created_at >= new.created_at);
    elsif template.log_kind = 'coffee_chat' then
      select count(distinct public.log_pair_key(person_name, company)),
        count(distinct public.log_pair_key(person_name, company)) filter (where shared_squad_ids @> array[new.squad_id])
        into qualifying_logs, shared_logs from public.coffee_chats
      where user_id = new.user_id and squad_ids @> array[new.squad_id] and (not template.is_recommendation or created_at >= new.created_at);
    elsif template.log_kind = 'interview' then
      select count(*), count(*) filter (where shared_squad_ids @> array[new.squad_id])
        into qualifying_logs, shared_logs from public.interviews
      where user_id = new.user_id and squad_ids @> array[new.squad_id] and (not template.is_recommendation or created_at >= new.created_at);
    elsif template.log_kind = 'offer' then
      select count(distinct public.log_pair_key(company, role)),
        count(distinct public.log_pair_key(company, role)) filter (where shared_squad_ids @> array[new.squad_id])
        into qualifying_logs, shared_logs from public.applications where user_id = new.user_id and squad_ids @> array[new.squad_id] and status = 'offer'
        and (not template.is_recommendation or created_at >= new.created_at);
    end if;
    if coalesce(qualifying_logs, 0) < template.target_count
      or (template.template_key = 'S3_APPLICATIONS_10' and tailored_logs < 3) then
      raise exception 'MISSION_PROOF_REQUIRED';
    end if;
    share_completion := shared_logs >= template.target_count
      and (template.template_key <> 'S3_APPLICATIONS_10' or shared_tailored >= 3);
  end if;

  new.completed_at := completion_time;
  new.xp_awarded := template.xp;
  insert into public.squad_mission_credits(squad_id, mission_id, user_id, template_key, completed_at)
  select a.squad_id, new.id, new.user_id, new.template_key, new.completed_at
  from public.squad_missions a join public.squad_members m on m.squad_id = a.squad_id
  join public.squads s on s.id = a.squad_id
  where share_completion and a.squad_id = new.squad_id and a.template_key = new.template_key and m.user_id = new.user_id and s.archived_at is null
    and a.assigned_at <= completion_time and m.joined_at <= completion_time
  on conflict do nothing;

  if template.xp > 0 and not exists (
    select 1 from public.xp_events where user_id = new.user_id and squad_id = new.squad_id and user_mission_id = new.id
  ) then
    insert into public.xp_events(id, user_id, squad_id, amount, reason, user_mission_id, mission_receipt_claimed, shared)
    values (new.id, new.user_id, new.squad_id, template.xp, 'Completed: ' || new.title, new.id, false, share_completion);
    select coalesce(sum(amount), 0)::int into total from public.xp_events where user_id = new.user_id and squad_id = new.squad_id;
    update public.membership_progress set
      xp_total = greatest(0, total + legacy_xp_adjustment),
      level = public.level_for_xp(greatest(0, total + legacy_xp_adjustment))
    where user_id = new.user_id and squad_id = new.squad_id;
  end if;
  return new;
end;
$$;

drop trigger if exists rq_capture_squad_credit on public.user_missions;
create trigger rq_capture_squad_credit before update of status, completed_at, template_key, user_id, squad_id
  on public.user_missions for each row execute function public.capture_squad_mission_credit();

create or replace function public.sync_reviewed_squad_mission()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if tg_op = 'INSERT' then
    if new.status <> 'pending' then return new; end if;
    update public.user_missions set status = 'pending_approval'
    where id = new.user_mission_id and user_id = new.requester_id and squad_id = new.squad_id
      and evidence_type = 'approval' and status = 'available';
    if not found then raise exception 'MISSION_REVIEW_UNAVAILABLE'; end if;
    return new;
  end if;
  if old.status <> 'pending' then return new; end if;
  if new.status = 'approved' then
    insert into public.evidence (id, user_mission_id, user_id, type, url, note)
      values (new.user_mission_id, new.user_mission_id, new.requester_id, 'approval', new.attachment_url, new.comment)
      on conflict (id) do nothing;
    update public.user_missions set status = 'completed', completed_at = new.responded_at
      where id = new.user_mission_id and user_id = new.requester_id and squad_id = new.squad_id
        and evidence_type = 'approval' and status in ('pending_approval', 'available');
  elsif new.status = 'rejected' and not exists (
    select 1 from public.confirmation_requests
    where user_mission_id = new.user_mission_id and squad_id = new.squad_id and status in ('pending', 'approved')
  ) then
    update public.user_missions set status = 'available'
      where id = new.user_mission_id and user_id = new.requester_id and squad_id = new.squad_id and status = 'pending_approval';
  end if;
  return new;
end;
$$;

create or replace function public.award_mission_xp(mission uuid, target_squad uuid)
returns int language sql security definer set search_path = '' as $$
  with claimed as (
    update public.xp_events set mission_receipt_claimed = true
    where id = mission and user_mission_id = mission and user_id = auth.uid() and squad_id = target_squad
      and public.in_active_squad(target_squad) and not mission_receipt_claimed
    returning amount
  )
  select coalesce((select amount from claimed), 0);
$$;

create or replace function public.my_week_missions(target_squad uuid, week_from timestamptz, week_until timestamptz)
returns table(mission_id uuid, title text, completed_at timestamptz, squads jsonb)
language sql stable security definer set search_path = '' as $$
  select m.id, m.title, m.completed_at, coalesce((
    select jsonb_agg(jsonb_build_object('id',s.id,'name',s.name) order by s.name,s.id)
    from public.squad_mission_credits c join public.squads s on s.id = c.squad_id
    where c.squad_id = target_squad and not c.legacy and c.mission_id = m.id and c.user_id = auth.uid()
  ), '[]'::jsonb)
  from public.user_missions m where public.in_active_squad(target_squad) and m.squad_id = target_squad and m.user_id = auth.uid() and m.status = 'completed'
    and m.completed_at >= week_from and m.completed_at < week_until
  order by m.completed_at desc, m.id;
$$;

create or replace function public.squad_mission_progress(target_squad uuid)
returns table(template_key text, credited boolean, completions bigint)
language sql stable security definer set search_path = '' as $$
  select a.template_key, coalesce(bool_or(c.user_id = auth.uid()), false), count(c.mission_id)
  from public.squad_missions a left join public.squad_mission_credits c
    on c.squad_id = a.squad_id and not c.legacy and c.template_key = a.template_key
    and exists (select 1 from public.squad_members m where m.squad_id = c.squad_id and m.user_id = c.user_id)
  where a.squad_id = target_squad and public.can_read_squad(target_squad)
  group by a.template_key, a.assigned_at order by a.assigned_at, a.template_key;
$$;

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
  select weekly_raid_target into target from public.squads
  where id = raid_squad_id and archived_at is null for no key update;
  if not found or not public.in_active_squad(raid_squad_id) then
    raise insufficient_privilege using message = 'Squad membership is required';
  end if;
  target := public.squad_goal_for_week(raid_squad_id, raid_monday, target);

  if exists (
    select 1 from public.weekly_raid_payouts where squad_id = raid_squad_id and week_start = raid_monday
  ) then
    return 0;
  end if;

  -- Lock in a stable order and use one membership snapshot for counting and paying.
  select array_agg(id), array_agg(id) filter (where not is_bot)
  into member_ids, human_ids
  from (
    select p.id, p.is_bot from public.profiles p join public.squad_members m on m.user_id = p.id
    where m.squad_id = raid_squad_id order by p.id for no key update of p
  ) as members;

  if not coalesce(actor = any(human_ids), false) then
    raise exception 'Squad membership is required' using errcode = '42501';
  end if;

  if target is null or target <= 0 or (
    select count(*) from public.applications
    where user_id = any(human_ids) and shared_squad_ids @> array[raid_squad_id] and applied_on >= raid_monday and applied_on < raid_monday + 7
  ) < target then
    return 0;
  end if;

  insert into public.weekly_raid_payouts (squad_id, week_start)
  values (raid_squad_id, raid_monday) on conflict do nothing;
  if not found then
    return 0;
  end if;

  perform 1 from public.membership_progress p where p.squad_id = claim_weekly_raid.raid_squad_id
    and p.user_id = any(member_ids) order by p.user_id for no key update;

  with paid as (
    insert into public.xp_events (user_id, amount, reason, squad_id, raid_squad_id, shared)
    select member_id, 100, raid_reason, claim_weekly_raid.raid_squad_id, claim_weekly_raid.raid_squad_id, true
    from unnest(member_ids) as members(member_id)
    where not exists (
      select 1 from public.xp_events
      where user_id = member_id and reason = raid_reason and amount = 100
        and xp_events.squad_id = claim_weekly_raid.raid_squad_id and xp_events.raid_squad_id = claim_weekly_raid.raid_squad_id
    )
    returning user_id
  )
  select array_agg(user_id) into paid_ids from paid;

  update public.membership_progress as p
  set xp_total = greatest(0, totals.total + p.legacy_xp_adjustment),
    level = public.level_for_xp(greatest(0, totals.total + p.legacy_xp_adjustment))
  from (
    select user_id, sum(amount)::int as total
    from public.xp_events where squad_id = claim_weekly_raid.raid_squad_id and user_id = any(member_ids) group by user_id
  ) as totals
  where p.user_id = totals.user_id and p.squad_id = claim_weekly_raid.raid_squad_id;

  insert into public.activity_feed (squad_id, actor_id, type, message)
  values (raid_squad_id, actor, 'raid_complete', '🏁 Raid complete!');

  return case when actor = any(paid_ids) then 100 else 0 end;
end;
$$;

create or replace function public.remove_membership(target_squad uuid, member uuid)
returns void language plpgsql security definer set search_path = '' as $$
begin
  perform 1 from public.profiles where id = member for no key update;
  delete from public.squad_members where squad_id = target_squad and user_id = member;
  perform public.cancel_squad_member_reviews(target_squad, member);
  -- Serialize the fallback selection even when the current pointer is another squad.
  update public.profiles set squad_id = public.next_active_squad(member, target_squad)
    where id = member and squad_id = target_squad;
end;
$$;

create or replace function public.freeze_squad(target_squad uuid)
returns void language plpgsql security definer set search_path = '' as $$
declare
  monday date := date_trunc('week', statement_timestamp() at time zone 'America/Chicago')::date;
begin
  update public.squads s set archived_at = clock_timestamp(), archive_summary = jsonb_build_object(
    'goal', public.squad_goal_for_week(s.id, monday, s.weekly_raid_target),
    'members', coalesce((
      select jsonb_agg(jsonb_build_object('id', p.id, 'name', p.display_name, 'applications', (
        select count(*) from public.applications a where a.user_id = p.id and a.shared_squad_ids @> array[target_squad]
          and a.applied_on >= monday and a.applied_on < monday + 7
      )) order by m.joined_at, p.id)
      from public.squad_members m join public.profiles p on p.id = m.user_id where m.squad_id = s.id
    ), '[]'::jsonb)
  ) where s.id = target_squad and s.archived_at is null;
  perform 1 from public.profiles p join public.squad_members m on m.user_id = p.id
    where m.squad_id = target_squad order by p.id for no key update of p;
  update public.membership_progress set archived_at = clock_timestamp()
    where squad_id = target_squad and archived_at is null;
  update public.profiles p set squad_id = public.next_active_squad(p.id, target_squad)
    where p.squad_id = target_squad;
end;
$$;

create or replace function public.my_streak_snapshot(target_squad uuid, local_zone text)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare
  actor uuid := auth.uid();
begin
  if actor is null or not public.in_active_squad(target_squad) then raise insufficient_privilege; end if;
  if local_zone is null or not exists (select 1 from pg_catalog.pg_timezone_names where name = local_zone) then
    raise exception 'INVALID_STREAK_TIMEZONE';
  end if;
  return jsonb_build_object(
    'active_days', array(
      select distinct (activity_at at time zone local_zone)::date from (
        select completed_at as activity_at from public.user_missions
          where user_id = actor and squad_id = target_squad and status = 'completed' and completed_at is not null
        union all select created_at from public.applications where user_id = actor and squad_ids @> array[target_squad]
        union all select created_at from public.coffee_chats where user_id = actor and squad_ids @> array[target_squad]
        union all select created_at from public.interviews where user_id = actor and squad_ids @> array[target_squad]
      ) actions order by 1
    ),
    'frozen_days', array(select frozen_on from public.streak_freezes where user_id = actor and squad_id = target_squad order by 1)
  );
end;
$$;

create or replace function public.use_my_streak_freeze(target_squad uuid, local_zone text)
returns void language plpgsql security definer set search_path = '' as $$
declare
  actor uuid := auth.uid();
  activity jsonb;
  active_days date[];
  frozen_days date[];
  today date;
  day_to_check date;
begin
  perform 1 from public.membership_progress where user_id = actor and squad_id = target_squad
    and archived_at is null for no key update;
  if not found then raise insufficient_privilege; end if;
  activity := public.my_streak_snapshot(target_squad, local_zone);
  today := (clock_timestamp() at time zone local_zone)::date;
  active_days := array(select value::date from jsonb_array_elements_text(activity->'active_days'));
  frozen_days := array(select value::date from jsonb_array_elements_text(activity->'frozen_days'));
  if today = any(active_days) or today - 1 = any(active_days) or not (today - 2 = any(active_days)) then
    raise exception 'STREAK_FREEZE_UNAVAILABLE';
  end if;

  -- Earlier freezes in this run are found by walking its consecutive local days.
  day_to_check := today - 2;
  while day_to_check = any(active_days) loop
    day_to_check := day_to_check - 1;
  end loop;
  if today - 1 = any(frozen_days) or
    (day_to_check = any(frozen_days) and day_to_check - 1 = any(active_days)) then
    raise exception 'STREAK_FREEZE_UNAVAILABLE';
  end if;

  insert into public.streak_freezes(user_id, squad_id, frozen_on, shared)
    values (actor, target_squad, today - 1, not public.has_private_membership_progress(target_squad));
  perform public.sync_my_streak(target_squad, local_zone, public.my_streak_snapshot(target_squad, local_zone), false);
end;
$$;

create or replace function public.sync_my_streak(
  target_squad uuid, local_zone text, observed jsonb, award_milestones boolean
)
returns int language plpgsql security definer set search_path = '' as $$
declare
  actor uuid := auth.uid();
  actor_today date;
  active_day date;
  active_week date;
  prior_day date;
  prior_week date;
  daily int := 0;
  weekly int := 0;
  best_daily int := 0;
  best_weekly int := 0;
  frozen_on date;
  daily_start date;
  weekly_start date;
  milestone_days jsonb := '{}'::jsonb;
  earned_on date;
  run_start date;
  award record;
  awarded int := 0;
begin
  perform 1 from public.membership_progress where user_id = actor and squad_id = target_squad
    and archived_at is null for no key update;
  if not found then raise insufficient_privilege; end if;
  if public.my_streak_snapshot(target_squad, local_zone) is distinct from observed then
    raise serialization_failure using message = 'STREAK_ACTIVITY_CHANGED';
  end if;
  actor_today := (clock_timestamp() at time zone local_zone)::date;

  for active_day in select value::date from jsonb_array_elements_text(observed->'active_days')
    where value::date <= actor_today order by value::date
  loop
    if prior_day = active_day - 1 then
      daily := daily + 1;
    elsif prior_day = active_day - 2 and frozen_on is null
      and (observed->'frozen_days' ? (active_day - 1)::text) then
      daily := daily + 1;
      frozen_on := active_day - 1;
    else
      daily := 1;
      daily_start := active_day;
      frozen_on := null;
      milestone_days := milestone_days - array['daily_3', 'daily_7'];
    end if;
    if daily in (3, 7) then
      milestone_days := milestone_days || jsonb_build_object('daily_' || daily, active_day);
    end if;

    active_week := date_trunc('week', active_day::timestamp)::date;
    if prior_week is distinct from active_week then
      if prior_week = active_week - 7 then
        weekly := weekly + 1;
      else
        weekly := 1;
        weekly_start := active_week;
        milestone_days := milestone_days - array['weekly_2', 'weekly_4'];
      end if;
      if weekly in (2, 4) then
        milestone_days := milestone_days || jsonb_build_object('weekly_' || weekly, active_day);
      end if;
    end if;
    best_daily := greatest(best_daily, daily);
    best_weekly := greatest(best_weekly, weekly);
    prior_day := active_day;
    prior_week := active_week;
  end loop;

  if prior_day = actor_today - 2 and frozen_on is null
    and (observed->'frozen_days' ? (actor_today - 1)::text) then
    frozen_on := actor_today - 1;
  end if;

  update public.membership_progress p set
    daily_streak = daily, weekly_streak = weekly,
    best_daily_streak = greatest(p.best_daily_streak, best_daily),
    best_weekly_streak = greatest(p.best_weekly_streak, best_weekly),
    last_active_date = prior_day, streak_frozen_on = frozen_on
  where p.user_id = actor and p.squad_id = target_squad;

  if not award_milestones then return 0; end if;
  for award in select * from (values
    ('daily_3', 'Daily streak reached 3', 20),
    ('daily_7', 'Daily streak reached 7', 50),
    ('weekly_2', 'Weekly streak reached 2', 40),
    ('weekly_4', 'Weekly streak reached 4', 100)
  ) rewards(key, reason, amount)
  loop
    earned_on := (milestone_days->>award.key)::date;
    run_start := case when left(award.key, 5) = 'daily' then daily_start else weekly_start end;
    if earned_on is null or exists (
      select 1 from public.xp_events where user_id = actor and squad_id = target_squad and reason = award.reason
        and (created_at at time zone local_zone)::date between run_start and prior_day
    ) then continue; end if;
    insert into public.xp_events(id, user_id, squad_id, reason, amount, created_at, shared)
    values (md5(actor::text || ':' || target_squad::text || ':streak:' || award.key || ':' || run_start::text)::uuid, actor, target_squad,
      award.reason, award.amount, least(clock_timestamp(), (earned_on + time '12:00') at time zone local_zone),
      not public.has_private_membership_progress(target_squad))
    on conflict do nothing;
    if found then awarded := awarded + award.amount; end if;
  end loop;
  if awarded > 0 then perform public.sync_my_xp(target_squad); end if;
  return awarded;
end;
$$;

create or replace function public.load_my_sample_history(
  account_id uuid, expected_event_count bigint, variant text, sample jsonb, target_squad uuid
)
returns boolean language plpgsql security definer set search_path = '' as $$
declare
  actor uuid := auth.uid();
  squad uuid := target_squad;
  expected_variant text;
  completion record;
  streaks record;
  next_stage int;
  total_xp int;
  new_badges text[];
begin
  if actor is null or actor is distinct from account_id then
    raise exception 'A signed-in profile is required' using errcode = '42501';
  end if;

  -- Serialize loads and resets with each other and with XP total updates.
  perform 1 from public.profiles where id = actor for no key update;
  if not found or not public.in_active_squad(squad) then
    raise insufficient_privilege using message = 'Squad membership is required';
  end if;
  perform 1 from public.membership_progress where user_id = actor and squad_id = squad for no key update;
  if exists (select 1 from public.xp_events where user_id = actor and squad_id = squad and reason = 'SAMPLE_LOADED') then
    return false;
  end if;

  select case when created_by = actor then 'A' else 'B' end
    into expected_variant from public.squads where id = squad;
  if variant is distinct from expected_variant or expected_event_count is distinct from
    (select count(*) from public.xp_events where user_id = actor and squad_id = squad) then
    raise exception 'Progress changed during sample load' using errcode = '40001';
  end if;

  -- Associate sample interviews with the sample applications, even if a live log
  -- for the same company already exists.
  with added_applications as (
    insert into public.applications (user_id, squad_ids, company, role, job_url, tailoring_note, applied_on, status, created_at, updated_at)
    select actor, array[squad], a.company, a.role, a.job_url, nullif(btrim(a.tailoring_note), ''), a.applied_on, a.status, a.created_at, a.created_at
    from jsonb_to_recordset(sample->'applications') as a(
      company text, role text, job_url text, tailoring_note text, applied_on date, status text, created_at timestamptz
    )
    returning id, company
  )
  insert into public.interviews (user_id, squad_ids, application_id, company, interview_date, round, outcome, created_at)
  select actor, array[squad], a.id, i.company, i.interview_date, i.round, i.outcome, i.created_at
  from jsonb_to_recordset(sample->'interviews') as i(
    company text, interview_date date, round text, outcome text, created_at timestamptz
  )
  join added_applications a on a.company = i.company;

  insert into public.coffee_chats (user_id, squad_ids, person_name, company, chat_date, notes, created_at)
  select actor, array[squad], c.person_name, c.company, c.chat_date, c.notes, c.created_at
  from jsonb_to_recordset(sample->'coffee_chats') as c(
    person_name text, company text, chat_date date, notes text, created_at timestamptz
  );

  perform set_config('rq.loading_sample', 'yes', true);
  for completion in
    select * from jsonb_to_recordset(sample->'completions') as c(
      mission_id uuid, template_key text, completed_at timestamptz, amount int, type text, url text, note text
    )
  loop
    update public.user_missions
    set status = 'completed', completed_at = completion.completed_at, xp_awarded = completion.amount
    where id = completion.mission_id and user_id = actor and squad_id = squad and source = 'base' and stage <= 3
      and template_key = completion.template_key and evidence_type = completion.type and status <> 'completed';
    if not found then
      raise exception 'Mission changed during sample load' using errcode = '40001';
    end if;

    insert into public.evidence (user_mission_id, user_id, type, url, note, created_at)
    values (completion.mission_id, actor, completion.type, completion.url, completion.note, completion.completed_at);

    -- Sample proof makes an outstanding request for this mission unnecessary.
    delete from public.confirmation_requests
    where requester_id = actor and squad_id = squad and user_mission_id = completion.mission_id and status = 'pending';
  end loop;

  -- Use real mission IDs as ledger IDs, as the normal mission award path does.
  insert into public.xp_events (id, user_id, squad_id, amount, reason, user_mission_id, created_at)
  select coalesce(x.mission_id, gen_random_uuid()), actor, squad, x.amount, x.reason, x.mission_id, x.created_at
  from jsonb_to_recordset(sample->'xp_events') as x(
    amount int, reason text, mission_id uuid, created_at timestamptz
  )
  where x.amount between 1 and 500 and left(x.reason, 5) <> 'RAID_' and x.reason <> 'SAMPLE_LOADED'
    and (x.mission_id is null or exists (
      select 1 from public.user_missions m where m.id = x.mission_id and m.user_id = actor and m.squad_id = squad
    ));

  insert into public.xp_events (user_id, squad_id, amount, reason) values (actor, squad, 0, 'SAMPLE_LOADED');

  select coalesce(min(stage), 5) into next_stage
    from public.user_missions where user_id = actor and squad_id = squad and source = 'base' and status <> 'completed';
  update public.user_missions set status = 'available'
    where user_id = actor and squad_id = squad and source = 'base' and stage <= next_stage and status = 'locked';

  select coalesce(sum(amount), 0) into total_xp from public.xp_events where user_id = actor and squad_id = squad;
  select * into streaks from jsonb_to_record(sample->'streaks') as s(
    daily_streak int, weekly_streak int, best_daily_streak int, best_weekly_streak int, last_active_date date
  );
  update public.membership_progress set
    current_stage = greatest(current_stage, next_stage),
    xp_total = greatest(0, total_xp + legacy_xp_adjustment),
    level = public.level_for_xp(greatest(0, total_xp + legacy_xp_adjustment)),
    daily_streak = streaks.daily_streak, weekly_streak = streaks.weekly_streak,
    best_daily_streak = streaks.best_daily_streak, best_weekly_streak = streaks.best_weekly_streak,
    last_active_date = streaks.last_active_date
  where user_id = actor and squad_id = squad;

  with awarded as (
    insert into public.user_badges (user_id, squad_id, badge_key)
    select actor, squad, key from jsonb_array_elements_text(sample->'badges') as b(key)
    on conflict do nothing
    returning badge_key
  )
  select array(select badge_key from awarded) into new_badges;

  insert into public.activity_feed (squad_id, actor_id, type, message, created_at)
  select squad, actor, f.type, f.message, f.created_at
  from jsonb_to_recordset(sample->'feed') as f(type text, message text, created_at timestamptz)
  where f.type in ('mission_completed', 'level_up')
    or (f.type = 'badge_earned' and 'TEN_APPS_CLUB' = any(new_badges));

  perform set_config('rq.loading_sample', 'no', true);
  return true;
end;
$$;

create or replace function public.reset_my_progress(account_id uuid, base_missions jsonb, target_squad uuid)
returns void language plpgsql security definer set search_path = '' as $$
declare
  actor uuid := auth.uid();
begin
  if actor is distinct from account_id or not public.in_active_squad(target_squad) then raise insufficient_privilege; end if;
  perform 1 from public.profiles where id = actor for no key update;
  perform 1 from public.membership_progress where user_id = actor and squad_id = target_squad
    and archived_at is null for no key update;
  if not found then raise insufficient_privilege; end if;
  delete from public.confirmation_requests where requester_id = actor and squad_id = target_squad;
  delete from public.evidence e using public.user_missions m
    where e.user_mission_id = m.id and m.user_id = actor and m.squad_id = target_squad;
  delete from public.squad_mission_credits where user_id = actor and squad_id = target_squad and not legacy;
  delete from public.user_missions where user_id = actor and squad_id = target_squad;
  -- Detach only the reset membership from logs that also belong to another squad.
  delete from public.interviews where user_id = actor and squad_ids = array[target_squad];
  update public.interviews set squad_ids = array_remove(squad_ids, target_squad),
    shared_squad_ids = array_remove(shared_squad_ids, target_squad)
    where user_id = actor and squad_ids @> array[target_squad];
  delete from public.applications where user_id = actor and squad_ids = array[target_squad]
    and not exists (select 1 from public.interviews i where i.application_id = applications.id);
  update public.applications set squad_ids = array_remove(squad_ids, target_squad),
    shared_squad_ids = array_remove(shared_squad_ids, target_squad)
    where user_id = actor and squad_ids @> array[target_squad];
  delete from public.coffee_chats where user_id = actor and squad_ids = array[target_squad];
  update public.coffee_chats set squad_ids = array_remove(squad_ids, target_squad),
    shared_squad_ids = array_remove(shared_squad_ids, target_squad)
    where user_id = actor and squad_ids @> array[target_squad];
  delete from public.xp_events where user_id = actor and squad_id = target_squad;
  delete from public.user_badges where user_id = actor and squad_id = target_squad;
  delete from public.streak_freezes where user_id = actor and squad_id = target_squad;
  delete from public.application_milestone_claims where user_id = actor and squad_id = target_squad;
  delete from public.activity_feed where actor_id = actor and squad_id = target_squad;

  insert into public.user_missions (
    user_id, squad_id, template_key, stage, title, description, evidence_type, log_kind, target_count, difficulty, status, source
  )
  select actor, target_squad, m.template_key, m.stage, m.title, m.description, m.evidence_type, m.log_kind, m.target_count,
    m.difficulty, case when m.stage = 1 then 'available' else 'locked' end, 'base'
  from jsonb_to_recordset(base_missions) as m(
    template_key text, stage int, title text, description text,
    evidence_type text, log_kind text, target_count int, difficulty int
  );

  update public.membership_progress set xp_total = 0, level = 1, current_stage = 1, last_active_date = null,
    daily_streak = 0, best_daily_streak = 0, weekly_streak = 0, best_weekly_streak = 0, streak_frozen_on = null,
    legacy_xp_adjustment = 0 where user_id = actor and squad_id = target_squad;
end;
$$;

create or replace function public.merge_my_log_entries(entry_kind text, keep_id uuid, remove_ids uuid[], keep_chat_reminder boolean, target_squad uuid)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  actor uuid := auth.uid();
  removed uuid;
  chat public.coffee_chats;
  other_chat public.coffee_chats;
  application public.applications;
  other_application public.applications;
begin
  perform 1 from public.profiles where id = actor for no key update;
  if not found then raise exception 'A signed-in profile is required' using errcode = '42501'; end if;
  if not public.in_active_squad(target_squad) then raise insufficient_privilege; end if;
  if coalesce(cardinality(remove_ids), 0) = 0 or keep_id = any(remove_ids) then
    raise exception 'Invalid merge' using errcode = '22023';
  end if;

  if entry_kind = 'coffee_chat' then
    select * into strict chat from public.coffee_chats where id = keep_id and user_id = actor and target_squad = any(squad_ids) for update;
    foreach removed in array remove_ids loop
      select * into strict other_chat from public.coffee_chats where id = removed and user_id = actor for update;
      if chat.squad_ids <> other_chat.squad_ids or chat.shared_squad_ids <> other_chat.shared_squad_ids then
        raise exception 'Entries have different squad tags' using errcode = '22023';
      end if;
      if public.log_pair_key(chat.person_name, chat.company) is distinct from public.log_pair_key(other_chat.person_name, other_chat.company) then
        raise exception 'Entries do not match' using errcode = '22023';
      end if;
      update public.coffee_chats set
        role_title = coalesce(nullif(btrim(chat.role_title), ''), other_chat.role_title),
        notes = coalesce(nullif(btrim(chat.notes), ''), other_chat.notes),
        how_we_met = coalesce(chat.how_we_met, other_chat.how_we_met),
        follow_up_date = coalesce(
          least(case when not chat.thank_you_sent then chat.follow_up_date end,
                case when not other_chat.thank_you_sent then other_chat.follow_up_date end),
          chat.follow_up_date, other_chat.follow_up_date),
        thank_you_sent = (chat.thank_you_sent or other_chat.thank_you_sent)
          and not coalesce(keep_chat_reminder, false)
          and not (not chat.thank_you_sent and chat.follow_up_date is not null)
          and not (not other_chat.thank_you_sent and other_chat.follow_up_date is not null)
      where id = keep_id and user_id = actor returning * into chat;
      delete from public.coffee_chats where id = removed and user_id = actor;
    end loop;
    return to_jsonb(chat);
  elsif entry_kind = 'application' then
    select * into strict application from public.applications where id = keep_id and user_id = actor and target_squad = any(squad_ids) for update;
    foreach removed in array remove_ids loop
      select * into strict other_application from public.applications where id = removed and user_id = actor for update;
      if application.squad_ids <> other_application.squad_ids or application.shared_squad_ids <> other_application.shared_squad_ids then
        raise exception 'Entries have different squad tags' using errcode = '22023';
      end if;
      if public.log_pair_key(application.company, application.role) is distinct from public.log_pair_key(other_application.company, other_application.role) then
        raise exception 'Entries do not match' using errcode = '22023';
      end if;
      update public.applications set
        job_url = coalesce(nullif(btrim(application.job_url), ''), other_application.job_url),
        tailoring_note = coalesce(nullif(btrim(application.tailoring_note), ''), other_application.tailoring_note),
        source = coalesce(application.source, other_application.source),
        contact = coalesce(nullif(btrim(application.contact), ''), other_application.contact),
        deadline = coalesce(application.deadline, other_application.deadline),
        follow_up_at = coalesce(
          least(case when not application.follow_up_done then application.follow_up_at end,
                case when not other_application.follow_up_done then other_application.follow_up_at end),
          application.follow_up_at, other_application.follow_up_at),
        follow_up_done = (application.follow_up_done or other_application.follow_up_done)
          and not (not application.follow_up_done and application.follow_up_at is not null)
          and not (not other_application.follow_up_done and other_application.follow_up_at is not null)
      where id = keep_id and user_id = actor returning * into application;
      update public.interviews set application_id = keep_id where application_id = removed and user_id = actor;
      delete from public.applications where id = removed and user_id = actor;
    end loop;
    return to_jsonb(application);
  end if;
  raise exception 'Invalid entry kind' using errcode = '22023';
end;
$$;

-- Removing a log from the selected membership leaves its other explicit tags in place.
create or replace function public.delete_my_log_entry(target_squad uuid, entry uuid, entry_kind text)
returns boolean language plpgsql security definer set search_path = '' as $$
declare
  actor uuid := auth.uid();
  log_table text;
  tags uuid[];
begin
  perform 1 from public.profiles where id = actor for no key update;
  if not found or not public.in_active_squad(target_squad) then raise insufficient_privilege; end if;
  log_table := case entry_kind when 'application' then 'applications' when 'coffee_chat' then 'coffee_chats'
    when 'interview' then 'interviews' end;
  if log_table is null then raise invalid_parameter_value; end if;
  execute format('select squad_ids from public.%I where id = $1 and user_id = $2 and squad_ids @> array[$3] for update', log_table)
    into strict tags using entry, actor, target_squad;
  if cardinality(tags) > 1 then
    execute format('update public.%I set squad_ids = array_remove(squad_ids, $2),
      shared_squad_ids = array_remove(shared_squad_ids, $2) where id = $1', log_table) using entry, target_squad;
    return false;
  end if;
  execute format('delete from public.%I where id = $1', log_table) using entry;
  return true;
end;
$$;

-- The existing demo shortcut adds test fixtures without individual log XP.
create or replace function public.create_my_test_applications(target_squad uuid, local_day date, entry_count int)
returns void language plpgsql security definer set search_path = '' as $$
declare
  actor uuid := auth.uid();
begin
  perform 1 from public.profiles where id = actor for no key update;
  if not found or not public.in_active_squad(target_squad) then raise insufficient_privilege; end if;
  if entry_count is null or entry_count not between 1 and 50 then raise invalid_parameter_value; end if;
  insert into public.applications(user_id, squad_ids, shared_squad_ids, company, role, applied_on, status)
  select actor, array[target_squad], array[target_squad], 'Test Co ' || n, 'Test Role', local_day, 'applied'
  from generate_series(1, entry_count) n;
end;
$$;

create or replace function public.create_my_interview(target_squad uuid, details jsonb, local_zone text)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  actor uuid := auth.uid();
  draft public.interviews := jsonb_populate_record(null::public.interviews, details);
  saved public.interviews;
  awarded int;
begin
  perform 1 from public.profiles where id = actor for no key update;
  if not found or not public.in_active_squad(target_squad) then raise insufficient_privilege; end if;
  if draft.application_id is not null and not exists (
    select 1 from public.applications where id = draft.application_id and user_id = actor and squad_ids @> array[target_squad]
  ) then raise insufficient_privilege; end if;
  insert into public.interviews(user_id, squad_ids, shared_squad_ids, application_id, company, interview_date, round, outcome)
    values (actor, array[target_squad], array[target_squad], draft.application_id, draft.company,
      draft.interview_date, draft.round, draft.outcome) returning * into saved;
  awarded := public.award_membership_log_xp(target_squad, saved.id, 'interview', local_zone);
  return jsonb_build_object('interview', to_jsonb(saved), 'xp', awarded);
end;
$$;

create or replace function public.award_my_review_xp(target_squad uuid, request_id uuid, local_zone text)
returns int language plpgsql security definer set search_path = '' as $$
declare
  actor uuid := auth.uid();
  today date := (statement_timestamp() at time zone local_zone)::date;
begin
  perform 1 from public.membership_progress where user_id = actor and squad_id = target_squad
    and archived_at is null for no key update;
  if not found then raise insufficient_privilege; end if;
  if not exists (select 1 from public.confirmation_requests r where r.id = request_id
    and r.squad_id = target_squad and r.reviewer_id = actor and r.status <> 'pending') then return 0; end if;
  if (select count(*) from public.xp_events where user_id = actor and squad_id = target_squad
    and reason = 'Reviewed a request' and (created_at at time zone local_zone)::date = today) >= 3 then return 0; end if;
  insert into public.xp_events(id, user_id, squad_id, amount, reason, shared)
    values (request_id, actor, target_squad, 15, 'Reviewed a request', true) on conflict do nothing;
  if not found then return 0; end if;
  perform public.sync_my_xp(target_squad);
  return 15;
end;
$$;

create or replace function public.review_resume_url(request_id uuid, target_squad uuid)
returns text language sql stable security definer set search_path = '' as $$
  select e.url from public.confirmation_requests r
  join public.user_missions feedback on feedback.id = r.user_mission_id
    and feedback.squad_id = r.squad_id and feedback.template_key = 'S1_RESUME_FEEDBACK'
  join public.user_missions resume on resume.user_id = r.requester_id and resume.squad_id = r.squad_id
    and resume.template_key = 'S1_UPLOAD_RESUME'
  join public.evidence e on e.user_mission_id = resume.id and e.user_id = r.requester_id and e.type = 'link'
  where r.id = request_id and r.squad_id = target_squad and r.reviewer_id = auth.uid() and r.status = 'pending'
    and public.in_active_squad(target_squad)
  order by e.created_at desc, e.id limit 1
$$;

-- Squadmates receive a roster projection built exclusively from shared progress.
create or replace function public.list_membership_roster(target_squad uuid, local_zone text)
returns table(id uuid, display_name text, is_bot boolean, ai_enabled boolean, level int, active_days date[], frozen_days date[])
language sql stable security definer set search_path = '' as $$
  select p.id, p.display_name, p.is_bot, p.ai_enabled, public.level_for_xp(coalesce((
    select sum(x.amount)::int from public.xp_events x where x.user_id = p.id
      and x.squad_id = target_squad and x.shared
  ), 0)), array(
    select distinct (activity_at at time zone local_zone)::date from (
      select a.created_at as activity_at from public.applications a
        where a.user_id = p.id and a.shared_squad_ids @> array[target_squad]
      union all select c.created_at from public.coffee_chats c
        where c.user_id = p.id and c.shared_squad_ids @> array[target_squad]
      union all select i.created_at from public.interviews i
        where i.user_id = p.id and i.shared_squad_ids @> array[target_squad]
      union all select m.completed_at from public.user_missions m join public.xp_events x
        on x.user_mission_id = m.id and x.user_id = m.user_id and x.squad_id = m.squad_id
        where m.user_id = p.id and m.squad_id = target_squad and m.status = 'completed' and x.shared
    ) actions where activity_at is not null order by 1
  ), array(select f.frozen_on from public.streak_freezes f where f.user_id = p.id and f.squad_id = target_squad and f.shared)
  from public.squad_members m join public.profiles p on p.id = m.user_id
  where m.squad_id = target_squad and public.in_active_squad(target_squad)
  order by p.id
$$;

-- The owner can show an ordinary activity feed reward only when the achievement
-- cannot include migrated account-wide progress or synthetic/private history.
create or replace function public.has_private_membership_progress(target_squad uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select public.in_active_squad(target_squad) and (
    exists (select 1 from public.xp_events x where x.user_id = auth.uid() and x.squad_id = target_squad
      and not x.shared)
    or exists (select 1 from public.applications a where a.user_id = auth.uid() and a.squad_ids @> array[target_squad]
      and not a.shared_squad_ids @> array[target_squad])
    or exists (select 1 from public.coffee_chats c where c.user_id = auth.uid() and c.squad_ids @> array[target_squad]
      and not c.shared_squad_ids @> array[target_squad])
    or exists (select 1 from public.interviews i where i.user_id = auth.uid() and i.squad_ids @> array[target_squad]
      and not i.shared_squad_ids @> array[target_squad])
    or exists (select 1 from public.membership_progress p where p.user_id = auth.uid() and p.squad_id = target_squad
      and p.legacy_xp_adjustment <> 0)
  )
$$;

drop policy if exists activity_feed_legacy_progress on public.activity_feed;
create policy activity_feed_legacy_progress on public.activity_feed as restrictive for select to authenticated
  using (not legacy_progress);

drop policy if exists squad_mission_credits_select on public.squad_mission_credits;
create policy squad_mission_credits_select on public.squad_mission_credits for select to authenticated
  using (user_id = auth.uid() or (not legacy and public.can_read_squad(squad_id)));

-- An upgraded client must supply its squad on every operation. Retire the
-- unscoped endpoints to prevent older clients from mutating account-wide progress.
do $$
declare signature text;
  table_name text;
begin
  foreach signature in array array[
    'sync_my_xp()', 'award_mission_xp(uuid)', 'my_week_missions(timestamptz,timestamptz)',
    'save_my_application(uuid,jsonb,boolean,text)', 'save_my_coffee_chat(uuid,jsonb,boolean)',
    'merge_my_log_entries(text,uuid,uuid[],boolean)', 'my_streak_snapshot(text)',
    'use_my_streak_freeze(text)', 'sync_my_streak(text,jsonb,boolean)',
    'load_my_sample_history(uuid,bigint,text,jsonb)', 'reset_my_progress(uuid,jsonb)',
    'award_membership_log_xp(uuid,uuid,text,text)', 'checked_log_squads(uuid,uuid[])',
    'guard_log_attribution()', 'sync_roster_progress()'
  ] loop
    execute format('revoke all on function public.%s from public, anon, authenticated', signature);
  end loop;
  foreach signature in array array[
    'shared_membership_log(uuid,uuid[])', 'list_membership_week_applications(uuid,date,date)',
    'list_membership_roster(uuid,text)', 'has_private_membership_progress(uuid)', 'review_resume_url(uuid,uuid)',
    'review_matches_membership_mission(uuid,uuid)',
    'sync_my_xp(uuid)', 'award_mission_xp(uuid,uuid)', 'my_week_missions(uuid,timestamptz,timestamptz)',
    'save_my_application(uuid,jsonb,boolean,text,uuid,uuid[])', 'save_my_coffee_chat(uuid,jsonb,boolean,uuid,uuid[],text)',
    'merge_my_log_entries(text,uuid,uuid[],boolean,uuid)', 'my_streak_snapshot(uuid,text)',
    'use_my_streak_freeze(uuid,text)', 'sync_my_streak(uuid,text,jsonb,boolean)',
    'load_my_sample_history(uuid,bigint,text,jsonb,uuid)', 'reset_my_progress(uuid,jsonb,uuid)',
    'create_my_interview(uuid,jsonb,text)', 'award_my_review_xp(uuid,uuid,text)', 'delete_my_log_entry(uuid,uuid,text)',
    'create_my_test_applications(uuid,date,int)'
  ] loop
    execute format('revoke all on function public.%s from public, anon, authenticated', signature);
    execute format('grant execute on function public.%s to authenticated', signature);
  end loop;
  foreach table_name in array array['membership_progress', 'coffee_chats', 'interviews'] loop
    if not exists (select 1 from pg_publication_tables where pubname = 'supabase_realtime'
      and schemaname = 'public' and tablename = table_name) then
      execute format('alter publication supabase_realtime add table public.%I', table_name);
    end if;
  end loop;
end;
$$;

commit;
