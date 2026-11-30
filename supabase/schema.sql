-- Recruiting Quest database schema (docs/02-data-model.md).
-- Paste this whole file into the Supabase SQL editor and run it once.
-- It is safe to re-run: every statement uses IF NOT EXISTS / CREATE OR REPLACE /
-- DROP ... IF EXISTS so running it again (after a small edit) does not error out.

-- ============================================================================
-- 0. Extensions
-- ============================================================================
-- gen_random_uuid() is built into Postgres 13+, but pgcrypto guarantees it
-- exists on any Supabase project regardless of exact version.
create extension if not exists pgcrypto;

-- ============================================================================
-- 1. Tables (docs/02 §4)
-- ============================================================================
-- profiles.squad_id references squads.id, and squads.created_by references
-- profiles.id, so the two tables need each other. We create profiles first
-- WITHOUT the squad_id foreign key, create squads, then add the squad_id
-- foreign key with an ALTER TABLE at the end of this section.

-- 1.1 profiles — one row per user. id is NOT a foreign key to auth.users: a
-- bot squad member (Should item, docs/01 §8) has no login, just a random
-- uuid. RLS ties a real person's rows to them with auth.uid() instead.
create table if not exists profiles (
  id uuid primary key default gen_random_uuid(),
  display_name text,
  target_role text check (target_role in ('Data Analyst', 'Data Scientist', 'Product Analyst', 'Other')),
  target_date date,
  weekly_hours int check (weekly_hours between 1 and 40),
  squad_id uuid, -- foreign key to squads.id added below, once squads exists
  current_stage int not null default 1 check (current_stage between 1 and 5),
  xp_total int not null default 0 check (xp_total >= 0),
  level int not null default 1 check (level >= 1),
  daily_streak int not null default 0 check (daily_streak >= 0),
  best_daily_streak int not null default 0 check (best_daily_streak >= 0),
  weekly_streak int not null default 0 check (weekly_streak >= 0),
  best_weekly_streak int not null default 0 check (best_weekly_streak >= 0),
  last_active_date date,
  ai_enabled boolean not null default true,
  is_bot boolean not null default false,
  created_at timestamptz not null default now()
);

-- 1.2 squads — a group of people recruiting together.
create table if not exists squads (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  -- 6 uppercase letters/digits, e.g. K7QX2M.
  invite_code text not null unique check (invite_code ~ '^[A-Z0-9]{6}$'),
  max_size int,
  weekly_raid_target int not null,
  created_by uuid not null references profiles(id),
  created_at timestamptz not null default now()
);

-- Now that squads exists, give profiles.squad_id its foreign key.
do $$
begin
  if not exists (
    select 1 from pg_constraint where conname = 'profiles_squad_id_fkey'
  ) then
    alter table profiles
      add constraint profiles_squad_id_fkey foreign key (squad_id) references squads(id);
  end if;
end $$;

create index if not exists profiles_squad_id_idx on profiles(squad_id);

-- 1.3 user_missions — one row per mission a user can see on their journey map.
create table if not exists user_missions (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references profiles(id),
  template_key text not null,
  stage int not null check (stage between 1 and 5),
  title text not null,
  description text not null,
  ai_title text,
  ai_tip text,
  evidence_type text not null check (evidence_type in ('link', 'log_count', 'approval')),
  log_kind text check (log_kind is null or log_kind in ('application', 'coffee_chat', 'interview', 'offer')),
  target_count int not null default 1 check (target_count >= 1),
  difficulty int not null check (difficulty in (1, 2, 3)),
  status text not null check (status in ('locked', 'available', 'pending_approval', 'completed')),
  source text not null check (source in ('base', 'recommended')),
  reason text,
  -- Which rule (R1–R5, topic 4 §4) created this mission. Null for base missions (no rule
  -- ever creates one) and for any recommended mission saved before this column existed —
  -- game/engine.ts backfills those from template_key the next time it runs.
  rule_id text check (rule_id is null or rule_id in ('R1', 'R2', 'R3', 'R4', 'R5')),
  xp_awarded int,
  completed_at timestamptz,
  created_at timestamptz not null default now()
);

-- Added after the initial release ("Fix: recommendation reason refresh for older
-- missions") — a no-op once the column exists, so re-running this whole file stays safe.
alter table user_missions add column if not exists rule_id text;

create index if not exists user_missions_user_id_idx on user_missions(user_id);

-- 1.4 evidence — what the user submitted as proof for a mission.
create table if not exists evidence (
  id uuid primary key default gen_random_uuid(),
  user_mission_id uuid not null references user_missions(id),
  user_id uuid not null references profiles(id),
  type text not null check (type in ('link', 'log_count', 'approval', 'photo')),
  url text,
  note text,
  created_at timestamptz not null default now()
);

create index if not exists evidence_user_mission_id_idx on evidence(user_mission_id);
create index if not exists evidence_user_id_idx on evidence(user_id);

-- 1.5 confirmation_requests — the squad-approval flow between two phones.
-- Realtime enabled (section 4 below).
create table if not exists confirmation_requests (
  id uuid primary key default gen_random_uuid(),
  squad_id uuid not null references squads(id),
  user_mission_id uuid not null references user_missions(id),
  requester_id uuid not null references profiles(id),
  -- assigned by the app (reviewer rotation, topic 5) — never the requester.
  reviewer_id uuid not null references profiles(id),
  attachment_url text,
  status text not null default 'pending' check (status in ('pending', 'approved', 'rejected')),
  comment text,
  flagged_by uuid references profiles(id),
  flag_comment text,
  created_at timestamptz not null default now(),
  responded_at timestamptz,
  constraint confirmation_requests_reviewer_not_requester check (reviewer_id <> requester_id),
  -- Approving or rejecting always needs a comment of at least 10 characters.
  constraint confirmation_requests_comment_length_chk check (
    status = 'pending' or (comment is not null and char_length(comment) >= 10)
  )
);

create index if not exists confirmation_requests_squad_id_idx on confirmation_requests(squad_id);
create index if not exists confirmation_requests_reviewer_id_idx on confirmation_requests(reviewer_id);
create index if not exists confirmation_requests_user_mission_id_idx on confirmation_requests(user_mission_id);

-- 1.6 applications — each job/internship application. Realtime enabled.
create table if not exists applications (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references profiles(id),
  company text not null,
  role text not null,
  job_url text,
  tailoring_note text,
  -- Defaults to today, matching the Add/edit log entry modal's default (docs/03 #12).
  applied_on date not null default current_date,
  status text not null default 'applied' check (status in ('applied', 'responded', 'interviewing', 'rejected', 'offer')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

alter table public.applications add column if not exists tailoring_note text;

create index if not exists applications_user_id_idx on applications(user_id);

-- 1.7 coffee_chats
create table if not exists coffee_chats (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references profiles(id),
  person_name text not null,
  company text not null,
  chat_date date not null default current_date,
  notes text,
  created_at timestamptz not null default now()
);

create index if not exists coffee_chats_user_id_idx on coffee_chats(user_id);

-- 1.8 interviews — real interviews only (mock interviews use squad approval).
create table if not exists interviews (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references profiles(id),
  application_id uuid references applications(id),
  company text not null,
  interview_date date not null,
  round text not null check (round in ('screen', 'technical', 'behavioral', 'case', 'final')),
  outcome text not null default 'pending' check (outcome in ('pending', 'passed', 'failed')),
  created_at timestamptz not null default now()
);

create index if not exists interviews_user_id_idx on interviews(user_id);
create index if not exists interviews_application_id_idx on interviews(application_id);

-- 1.9 xp_events — every XP gain is a row; drives level, streaks, XP chart.
-- user_mission_id has no foreign key here, matching docs/02 §4.9 exactly.
create table if not exists xp_events (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references profiles(id),
  amount int not null,
  reason text not null,
  user_mission_id uuid,
  created_at timestamptz not null default now()
);

create index if not exists xp_events_user_id_idx on xp_events(user_id);

-- 1.10 user_badges — (user_id, badge_key) so a badge can't be earned twice.
create table if not exists user_badges (
  user_id uuid not null references profiles(id),
  badge_key text not null,
  earned_at timestamptz not null default now(),
  primary key (user_id, badge_key)
);

-- 1.11 activity_feed — the squad's live feed. Realtime enabled.
create table if not exists activity_feed (
  id uuid primary key default gen_random_uuid(),
  squad_id uuid not null references squads(id),
  actor_id uuid not null references profiles(id),
  type text not null check (type in (
    'mission_completed', 'badge_earned', 'level_up', 'approval_requested',
    'approved', 'rejected', 'joined_squad', 'application_logged'
  )),
  message text not null,
  created_at timestamptz not null default now()
);

create index if not exists activity_feed_squad_id_idx on activity_feed(squad_id);

-- Keep applications.updated_at current on every UPDATE.
create or replace function set_updated_at()
returns trigger
language plpgsql
as $$
begin
  new.updated_at = now();
  return new;
end;
$$;

drop trigger if exists applications_set_updated_at on applications;
create trigger applications_set_updated_at
  before update on applications
  for each row
  execute function set_updated_at();

-- ============================================================================
-- 2. Helper function: my_squad_id()
-- ============================================================================
-- SECURITY DEFINER means this runs with the privileges of the function's
-- owner, bypassing RLS on `profiles` for this one lookup. Without it, a
-- policy on `profiles` that reads `profiles` to find "my squad" would be
-- recursive (Postgres detects and rejects that). Every other table's
-- policies below call this function instead of querying profiles directly
-- for "what is MY squad".
create or replace function my_squad_id()
returns uuid
language sql
security definer
set search_path = public
stable
as $$
  select squad_id from profiles where id = auth.uid();
$$;

grant execute on function my_squad_id() to authenticated;

-- ============================================================================
-- 3. Squad RPCs and weekly goal history (docs/02 §6)
-- ============================================================================
-- The create and join RPCs attach the caller before returning a squad row.
alter table public.squads
  alter column max_size drop default,
  alter column weekly_raid_target drop default,
  drop constraint if exists squads_max_size_check,
  add constraint squads_max_size_check check (max_size >= 2);

-- Convert the old preset once. Later opt-ins to a limit of four stay in place.
do $$
begin
  lock table public.squads in access exclusive mode;
  if exists (
    select 1 from pg_attribute
    where attrelid = 'public.squads'::regclass and attname = 'max_size' and attnotnull
  ) then
    alter table public.squads alter column max_size drop not null;
    update public.squads set max_size = null where max_size = 4;
  end if;
end;
$$;

drop function if exists public.create_squad(text);

create or replace function public.create_squad(squad_name text, weekly_goal int, squad_max_size int)
returns squads
language plpgsql
security definer
set search_path = public
as $$
declare
  new_squad squads;
  code text;
  code_alphabet text := 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'; -- no 0/O/1/I (docs/03 #5)
  attempt int := 0;
  max_attempts int := 5;
  actor_name text;
begin
  if nullif(btrim(squad_name), '') is null then
    raise exception 'INVALID_SQUAD_NAME';
  end if;
  if weekly_goal is null or weekly_goal < 1 then
    raise exception 'INVALID_WEEKLY_GOAL';
  end if;
  if squad_max_size < 2 then
    raise exception 'INVALID_MAX_SIZE';
  end if;

  perform 1 from profiles where id = auth.uid() for no key update;
  if not found then
    raise insufficient_privilege using message = 'PROFILE_REQUIRED';
  end if;
  if exists (select 1 from profiles where id = auth.uid() and squad_id is not null) then
    raise exception 'ALREADY_IN_SQUAD';
  end if;

  loop
    attempt := attempt + 1;
    code := '';
    for i in 1..6 loop
      code := code || substr(code_alphabet, 1 + floor(random() * length(code_alphabet))::int, 1);
    end loop;

    begin
      insert into squads (name, invite_code, created_by, weekly_raid_target, max_size)
      values (btrim(squad_name), code, auth.uid(), weekly_goal, squad_max_size)
      returning * into new_squad;
      exit;
    exception when unique_violation then
      -- invite_code is UNIQUE; retry with a fresh code rather than failing outright
      -- (33^6 possible codes makes repeated collisions practically impossible).
      if attempt >= max_attempts then
        raise exception 'COULD_NOT_CREATE_CODE';
      end if;
    end;
  end loop;

  update profiles set squad_id = new_squad.id where id = auth.uid();

  select p.display_name into actor_name from profiles p where p.id = auth.uid();

  insert into activity_feed (squad_id, actor_id, type, message)
  values (
    new_squad.id,
    auth.uid(),
    'joined_squad',
    coalesce(actor_name, 'A new squadmate') || ' started the squad 🎉'
  );

  return new_squad;
end;
$$;

revoke all on function public.create_squad(text, int, int) from public, anon, authenticated;
grant execute on function public.create_squad(text, int, int) to authenticated;

create or replace function public.join_squad(code text)
returns squads
language plpgsql
security definer
set search_path = public
as $$
declare
  target_squad squads;
  member_count int;
begin
  -- Serialize joins, capacity edits and raid claims on the squad row.
  select * into target_squad from squads where invite_code = upper(btrim(code)) for no key update;

  if target_squad.id is null then
    raise exception 'CODE_NOT_FOUND';
  end if;

  perform 1 from profiles where id = auth.uid() for no key update;
  if not found then
    raise insufficient_privilege using message = 'PROFILE_REQUIRED';
  end if;

  if target_squad.max_size is not null then
    select count(*) into member_count from profiles where squad_id = target_squad.id;
    if member_count >= target_squad.max_size then
      raise exception 'SQUAD_FULL';
    end if;
  end if;

  update profiles set squad_id = target_squad.id where id = auth.uid();

  return target_squad;
end;
$$;

revoke all on function public.join_squad(text) from public, anon, authenticated;
grant execute on function public.join_squad(text) to authenticated;

-- A goal takes effect on its Monday and remains active until a later edit takes effect.
create table if not exists public.squad_weekly_goals (
  squad_id uuid not null references public.squads(id),
  week_start date not null check (extract(isodow from week_start) = 1),
  target int not null check (target >= 1),
  primary key (squad_id, week_start)
);
alter table public.squad_weekly_goals enable row level security;
revoke all on public.squad_weekly_goals from public, anon, authenticated;
grant select on public.squad_weekly_goals to authenticated;
drop policy if exists squad_weekly_goals_select on public.squad_weekly_goals;
create policy squad_weekly_goals_select on public.squad_weekly_goals
  for select to authenticated using (squad_id = public.my_squad_id());

create or replace function public.squad_goal_for_week(squad uuid, week date, starting_goal int)
returns int
language sql stable
set search_path = public
as $$
  select coalesce((
    select g.target from public.squad_weekly_goals g
    where g.squad_id = squad and g.week_start <= week
    order by g.week_start desc limit 1
  ), starting_goal);
$$;

-- Resolve both goal values for the requested raid week in one read.
create or replace function public.get_squad_settings(squad_id uuid, week_start date)
returns jsonb
language sql stable
set search_path = public
as $$
  select to_jsonb(s) || jsonb_build_object(
    'weekly_raid_target', public.squad_goal_for_week(s.id, $2, s.weekly_raid_target),
    'next_weekly_goal', (
      select to_jsonb(g) - 'squad_id' from public.squad_weekly_goals g
      where g.squad_id = s.id and g.week_start > $2
      order by g.week_start limit 1
    )
  )
  from public.squads s where s.id = $1;
$$;

create or replace function public.update_squad_settings(squad_id uuid, squad_max_size int, weekly_goal int)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  squad public.squads;
  member_count int;
  next_monday date;
begin
  select * into squad from public.squads s where s.id = $1 for no key update;
  if squad.created_by is distinct from auth.uid() or auth.uid() is null then
    raise insufficient_privilege using message = 'SQUAD_CREATOR_REQUIRED';
  end if;
  if squad_max_size < 2 then
    raise exception 'INVALID_MAX_SIZE';
  end if;
  if weekly_goal is not null and weekly_goal < 1 then
    raise exception 'INVALID_WEEKLY_GOAL';
  end if;

  if squad_max_size is not null then
    select count(*) into member_count from public.profiles p where p.squad_id = squad.id;
    if squad_max_size < member_count then
      raise exception 'MAX_SIZE_BELOW_MEMBERS:%', member_count;
    end if;
  end if;

  if weekly_goal is not null then
    -- Match the shared raid cutoff. Use the clock after taking the lock so a save
    -- that waited across midnight cannot overwrite the newly active week.
    next_monday := date_trunc('week', clock_timestamp() at time zone 'America/Chicago')::date + 7;
    insert into public.squad_weekly_goals as goals (squad_id, week_start, target)
    values (squad.id, next_monday, weekly_goal)
    on conflict on constraint squad_weekly_goals_pkey do update set target = excluded.target;
  end if;

  -- Also publish a squad update when only the upcoming goal changed.
  update public.squads set max_size = squad_max_size where id = squad.id;
end;
$$;

revoke all on function public.squad_goal_for_week(uuid, date, int) from public, anon, authenticated;
revoke all on function public.get_squad_settings(uuid, date) from public, anon, authenticated;
revoke all on function public.update_squad_settings(uuid, int, int) from public, anon, authenticated;
grant execute on function public.squad_goal_for_week(uuid, date, int) to authenticated;
grant execute on function public.get_squad_settings(uuid, date) to authenticated;
grant execute on function public.update_squad_settings(uuid, int, int) to authenticated;

-- ============================================================================
-- 4. Row Level Security (docs/02 §6)
-- ============================================================================
alter table profiles enable row level security;
alter table squads enable row level security;
alter table user_missions enable row level security;
alter table evidence enable row level security;
alter table confirmation_requests enable row level security;
alter table applications enable row level security;
alter table coffee_chats enable row level security;
alter table interviews enable row level security;
alter table xp_events enable row level security;
alter table user_badges enable row level security;
alter table activity_feed enable row level security;

-- --- profiles: read yourself + squadmates; write only your own row --------
-- NOTE: bot profiles (is_bot = true) have no auth.uid() of their own, so a
-- policy for "who may create/edit a bot row" is deferred to the Should item
-- that adds bot squad members (docs/08 Step 11) — see PROGRESS.md.
drop policy if exists profiles_select on profiles;
create policy profiles_select on profiles
  for select
  using (id = auth.uid() or squad_id = my_squad_id());

drop policy if exists profiles_insert on profiles;
create policy profiles_insert on profiles
  for insert
  with check (id = auth.uid());

drop policy if exists profiles_update on profiles;
create policy profiles_update on profiles
  for update
  using (id = auth.uid())
  with check (id = auth.uid());

-- --- squads: read if you're a member; edits use the creator-only RPC ----
-- No INSERT policy: squads are created only through create_squad() (section 3),
-- which runs with elevated rights and so doesn't need one. A client-side INSERT
-- (even with created_by = auth.uid()) is intentionally left with no policy to
-- allow it, since it would skip create_squad()'s invite-code generation and
-- profiles.squad_id/activity_feed bookkeeping.
drop policy if exists squads_select on squads;
create policy squads_select on squads
  for select
  using (id = my_squad_id());

drop policy if exists squads_insert on squads;

drop policy if exists squads_update on squads;

-- --- user_missions: read yourself + squadmates; write only your own ------
drop policy if exists user_missions_select on user_missions;
create policy user_missions_select on user_missions
  for select
  using (user_id = auth.uid() or user_id in (select id from profiles where squad_id = my_squad_id()));

drop policy if exists user_missions_insert on user_missions;
create policy user_missions_insert on user_missions
  for insert
  with check (user_id = auth.uid());

drop policy if exists user_missions_update on user_missions;
create policy user_missions_update on user_missions
  for update
  using (user_id = auth.uid())
  with check (user_id = auth.uid());

-- --- evidence: read yourself + squadmates; write (insert-only) your own --
drop policy if exists evidence_select on evidence;
create policy evidence_select on evidence
  for select
  using (user_id = auth.uid() or user_id in (select id from profiles where squad_id = my_squad_id()));

drop policy if exists evidence_insert on evidence;
create policy evidence_insert on evidence
  for insert
  with check (user_id = auth.uid());

-- --- confirmation_requests: squad reads; requester creates; only the -----
-- --- assigned reviewer can resolve it, and only while it is pending ------
drop policy if exists confirmation_requests_select on confirmation_requests;
create policy confirmation_requests_select on confirmation_requests
  for select
  using (squad_id = my_squad_id());

drop policy if exists confirmation_requests_insert on confirmation_requests;
create policy confirmation_requests_insert on confirmation_requests
  for insert
  with check (requester_id = auth.uid() and squad_id = my_squad_id());

drop policy if exists confirmation_requests_update on confirmation_requests;
create policy confirmation_requests_update on confirmation_requests
  for update
  using (reviewer_id = auth.uid() and status = 'pending')
  with check (reviewer_id = auth.uid());

-- --- applications / coffee_chats / interviews: read yourself + squadmates;
-- --- full read/write/delete on only your own rows (Log tab needs delete) -
drop policy if exists applications_select on applications;
create policy applications_select on applications
  for select
  using (user_id = auth.uid() or user_id in (select id from profiles where squad_id = my_squad_id()));

drop policy if exists applications_insert on applications;
create policy applications_insert on applications
  for insert
  with check (user_id = auth.uid());

drop policy if exists applications_update on applications;
create policy applications_update on applications
  for update
  using (user_id = auth.uid())
  with check (user_id = auth.uid());

drop policy if exists applications_delete on applications;
create policy applications_delete on applications
  for delete
  using (user_id = auth.uid());

drop policy if exists coffee_chats_select on coffee_chats;
create policy coffee_chats_select on coffee_chats
  for select
  using (user_id = auth.uid() or user_id in (select id from profiles where squad_id = my_squad_id()));

drop policy if exists coffee_chats_insert on coffee_chats;
create policy coffee_chats_insert on coffee_chats
  for insert
  with check (user_id = auth.uid());

drop policy if exists coffee_chats_update on coffee_chats;
create policy coffee_chats_update on coffee_chats
  for update
  using (user_id = auth.uid())
  with check (user_id = auth.uid());

drop policy if exists coffee_chats_delete on coffee_chats;
create policy coffee_chats_delete on coffee_chats
  for delete
  using (user_id = auth.uid());

drop policy if exists interviews_select on interviews;
create policy interviews_select on interviews
  for select
  using (user_id = auth.uid() or user_id in (select id from profiles where squad_id = my_squad_id()));

drop policy if exists interviews_insert on interviews;
create policy interviews_insert on interviews
  for insert
  with check (user_id = auth.uid());

drop policy if exists interviews_update on interviews;
create policy interviews_update on interviews
  for update
  using (user_id = auth.uid())
  with check (user_id = auth.uid());

drop policy if exists interviews_delete on interviews;
create policy interviews_delete on interviews
  for delete
  using (user_id = auth.uid());

-- --- xp_events / user_badges: read yourself + squadmates; insert-only ----
drop policy if exists xp_events_select on xp_events;
create policy xp_events_select on xp_events
  for select
  using (user_id = auth.uid() or user_id in (select id from profiles where squad_id = my_squad_id()));

drop policy if exists xp_events_insert on xp_events;
create policy xp_events_insert on xp_events
  for insert
  with check (user_id = auth.uid());

drop policy if exists user_badges_select on user_badges;
create policy user_badges_select on user_badges
  for select
  using (user_id = auth.uid() or user_id in (select id from profiles where squad_id = my_squad_id()));

drop policy if exists user_badges_insert on user_badges;
create policy user_badges_insert on user_badges
  for insert
  with check (user_id = auth.uid());

-- --- activity_feed: squad reads; any squad member can add a row ----------
drop policy if exists activity_feed_select on activity_feed;
create policy activity_feed_select on activity_feed
  for select
  using (squad_id = my_squad_id());

drop policy if exists activity_feed_insert on activity_feed;
create policy activity_feed_insert on activity_feed
  for insert
  with check (squad_id = my_squad_id() and actor_id = auth.uid());

-- ============================================================================
-- 5. Realtime (docs/01 §4.8, §4.4)
-- ============================================================================
-- Supabase projects already have an empty `supabase_realtime` publication;
-- this just adds the tables whose live changes the app listens for.
do $$
begin
  if not exists (
    select 1 from pg_publication_tables
    where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'confirmation_requests'
  ) then
    alter publication supabase_realtime add table public.confirmation_requests;
  end if;

  if not exists (
    select 1 from pg_publication_tables
    where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'activity_feed'
  ) then
    alter publication supabase_realtime add table public.activity_feed;
  end if;

  if not exists (
    select 1 from pg_publication_tables
    where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'applications'
  ) then
    alter publication supabase_realtime add table public.applications;
  end if;

  if not exists (
    select 1 from pg_publication_tables
    where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'profiles'
  ) then
    alter publication supabase_realtime add table public.profiles;
  end if;

  if not exists (
    select 1 from pg_publication_tables
    where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'squads'
  ) then
    alter publication supabase_realtime add table public.squads;
  end if;
end $$;

-- ============================================================================
-- 6. Atomic weekly squad raid rewards (docs/05 §7)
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

alter table public.activity_feed drop constraint if exists activity_feed_type_check;
alter table public.activity_feed add constraint activity_feed_type_check check (type in (
  'mission_completed', 'badge_earned', 'level_up', 'approval_requested',
  'approved', 'rejected', 'joined_squad', 'application_logged', 'raid_complete'
));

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
-- Step 11. Apply after the weekly raid migration on existing projects.
begin;

-- A zero-XP event written by the load RPC. It never counts as an active day.
create unique index if not exists xp_events_one_sample_load
  on public.xp_events (user_id) where reason = 'SAMPLE_LOADED';

drop policy if exists xp_events_reserve_raid on public.xp_events;
create policy xp_events_reserve_raid on public.xp_events as restrictive for insert
  with check (raid_squad_id is null and left(reason, 5) <> 'RAID_'
    and reason <> 'SAMPLE_LOADED' and amount between 1 and 500);

create or replace function public.load_my_sample_history(
  account_id uuid, expected_event_count bigint, variant text, sample jsonb
)
returns boolean language plpgsql security definer set search_path = '' as $$
declare
  actor uuid := auth.uid();
  squad uuid;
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
  select p.squad_id into squad from public.profiles p where p.id = actor for no key update;
  if not found or squad is null then
    raise exception 'Squad membership is required' using errcode = '42501';
  end if;
  if exists (select 1 from public.xp_events where user_id = actor and reason = 'SAMPLE_LOADED') then
    return false;
  end if;

  select case when created_by = actor then 'A' else 'B' end
    into expected_variant from public.squads where id = squad;
  if variant is distinct from expected_variant or expected_event_count is distinct from
    (select count(*) from public.xp_events where user_id = actor) then
    raise exception 'Progress changed during sample load' using errcode = '40001';
  end if;

  -- Associate sample interviews with the sample applications, even if a live log
  -- for the same company already exists.
  with added_applications as (
    insert into public.applications (user_id, company, role, job_url, tailoring_note, applied_on, status, created_at, updated_at)
    select actor, a.company, a.role, a.job_url, nullif(btrim(a.tailoring_note), ''), a.applied_on, a.status, a.created_at, a.created_at
    from jsonb_to_recordset(sample->'applications') as a(
      company text, role text, job_url text, tailoring_note text, applied_on date, status text, created_at timestamptz
    )
    returning id, company
  )
  insert into public.interviews (user_id, application_id, company, interview_date, round, outcome, created_at)
  select actor, a.id, i.company, i.interview_date, i.round, i.outcome, i.created_at
  from jsonb_to_recordset(sample->'interviews') as i(
    company text, interview_date date, round text, outcome text, created_at timestamptz
  )
  join added_applications a on a.company = i.company;

  insert into public.coffee_chats (user_id, person_name, company, chat_date, notes, created_at)
  select actor, c.person_name, c.company, c.chat_date, c.notes, c.created_at
  from jsonb_to_recordset(sample->'coffee_chats') as c(
    person_name text, company text, chat_date date, notes text, created_at timestamptz
  );

  for completion in
    select * from jsonb_to_recordset(sample->'completions') as c(
      mission_id uuid, template_key text, completed_at timestamptz, amount int, type text, url text, note text
    )
  loop
    update public.user_missions
    set status = 'completed', completed_at = completion.completed_at, xp_awarded = completion.amount
    where id = completion.mission_id and user_id = actor and source = 'base' and stage <= 3
      and template_key = completion.template_key and evidence_type = completion.type and status <> 'completed';
    if not found then
      raise exception 'Mission changed during sample load' using errcode = '40001';
    end if;

    insert into public.evidence (user_mission_id, user_id, type, url, note, created_at)
    values (completion.mission_id, actor, completion.type, completion.url, completion.note, completion.completed_at);

    -- Sample proof makes an outstanding request for this mission unnecessary.
    delete from public.confirmation_requests
    where requester_id = actor and user_mission_id = completion.mission_id and status = 'pending';
  end loop;

  -- Use real mission IDs as ledger IDs, as the normal mission award path does.
  insert into public.xp_events (id, user_id, amount, reason, user_mission_id, created_at)
  select coalesce(x.mission_id, gen_random_uuid()), actor, x.amount, x.reason, x.mission_id, x.created_at
  from jsonb_to_recordset(sample->'xp_events') as x(
    amount int, reason text, mission_id uuid, created_at timestamptz
  )
  where x.amount between 1 and 500 and left(x.reason, 5) <> 'RAID_' and x.reason <> 'SAMPLE_LOADED'
    and (x.mission_id is null or exists (
      select 1 from public.user_missions m where m.id = x.mission_id and m.user_id = actor
    ));

  insert into public.xp_events (user_id, amount, reason) values (actor, 0, 'SAMPLE_LOADED');

  select coalesce(min(stage), 5) into next_stage
    from public.user_missions where user_id = actor and source = 'base' and status <> 'completed';
  update public.user_missions set status = 'available'
    where user_id = actor and source = 'base' and stage <= next_stage and status = 'locked';

  select coalesce(sum(amount), 0) into total_xp from public.xp_events where user_id = actor;
  select * into streaks from jsonb_to_record(sample->'streaks') as s(
    daily_streak int, weekly_streak int, best_daily_streak int, best_weekly_streak int, last_active_date date
  );
  update public.profiles set
    current_stage = greatest(current_stage, next_stage),
    xp_total = total_xp, level = public.level_for_xp(total_xp),
    daily_streak = streaks.daily_streak, weekly_streak = streaks.weekly_streak,
    best_daily_streak = streaks.best_daily_streak, best_weekly_streak = streaks.best_weekly_streak,
    last_active_date = streaks.last_active_date
  where id = actor;

  with awarded as (
    insert into public.user_badges (user_id, badge_key)
    select actor, key from jsonb_array_elements_text(sample->'badges') as b(key)
    on conflict do nothing
    returning badge_key
  )
  select array(select badge_key from awarded) into new_badges;

  insert into public.activity_feed (squad_id, actor_id, type, message, created_at)
  select squad, actor, f.type, f.message, f.created_at
  from jsonb_to_recordset(sample->'feed') as f(type text, message text, created_at timestamptz)
  where f.type in ('mission_completed', 'level_up')
    or (f.type = 'badge_earned' and 'TEN_APPS_CLUB' = any(new_badges));

  return true;
end;
$$;

create or replace function public.reset_my_progress(account_id uuid, base_missions jsonb)
returns void language plpgsql security definer set search_path = '' as $$
declare
  actor uuid := auth.uid();
begin
  if actor is null or actor is distinct from account_id then
    raise exception 'A signed-in profile is required' using errcode = '42501';
  end if;
  perform 1 from public.profiles where id = actor for no key update;
  if not found then
    raise exception 'A signed-in profile is required' using errcode = '42501';
  end if;

  delete from public.confirmation_requests where requester_id = actor;
  delete from public.evidence where user_id = actor;
  delete from public.user_missions where user_id = actor;
  delete from public.interviews where user_id = actor;
  delete from public.applications where user_id = actor;
  delete from public.coffee_chats where user_id = actor;
  delete from public.xp_events where user_id = actor;
  delete from public.user_badges where user_id = actor;
  delete from public.activity_feed where actor_id = actor;

  insert into public.user_missions (
    user_id, template_key, stage, title, description, evidence_type, log_kind, target_count, difficulty, status, source
  )
  select actor, m.template_key, m.stage, m.title, m.description, m.evidence_type, m.log_kind, m.target_count,
    m.difficulty, case when m.stage = 1 then 'available' else 'locked' end, 'base'
  from jsonb_to_recordset(base_missions) as m(
    template_key text, stage int, title text, description text, evidence_type text,
    log_kind text, target_count int, difficulty int
  );

  update public.profiles set xp_total = 0, level = 1, current_stage = 1, last_active_date = null,
    daily_streak = 0, best_daily_streak = 0, weekly_streak = 0, best_weekly_streak = 0
  where id = actor;
end;
$$;

revoke all on function public.load_my_sample_history(uuid, bigint, text, jsonb) from public, anon, authenticated;
grant execute on function public.load_my_sample_history(uuid, bigint, text, jsonb) to authenticated;
revoke all on function public.reset_my_progress(uuid, jsonb) from public, anon, authenticated;
grant execute on function public.reset_my_progress(uuid, jsonb) to authenticated;

commit;
