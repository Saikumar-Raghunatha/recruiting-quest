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

alter table public.coffee_chats
  add column if not exists role_title text,
  add column if not exists how_we_met text check (how_we_met in ('alumni', 'referral', 'event', 'cold_outreach')),
  add column if not exists follow_up_date date,
  add column if not exists thank_you_sent boolean not null default false;

create or replace function public.prevent_duplicate_coffee_chat()
returns trigger
language plpgsql
set search_path = ''
as $$
declare
  normalized_name text := lower(btrim(regexp_replace(new.person_name, '[[:space:]]+', ' ', 'g')));
begin
  -- Older entries remain editable when their duplicate key stays the same.
  if tg_op = 'UPDATE' and new.user_id = old.user_id and new.chat_date = old.chat_date
    and normalized_name = lower(btrim(regexp_replace(old.person_name, '[[:space:]]+', ' ', 'g'))) then
    return new;
  end if;

  -- Serialize saves for the same account, person, and day before checking.
  perform pg_advisory_xact_lock(hashtextextended(new.user_id::text || ':' || new.chat_date::text || ':' || normalized_name, 0));
  if exists (
    select 1 from public.coffee_chats c
    where c.user_id = new.user_id and c.chat_date = new.chat_date
      and c.id <> new.id
      and lower(btrim(regexp_replace(c.person_name, '[[:space:]]+', ' ', 'g'))) = normalized_name
  ) then
    raise exception using errcode = '23505', message = 'COFFEE_CHAT_DUPLICATE';
  end if;
  return new;
end;
$$;

drop trigger if exists prevent_duplicate_coffee_chat on public.coffee_chats;
create trigger prevent_duplicate_coffee_chat
  before insert or update of user_id, person_name, chat_date on public.coffee_chats
  for each row execute function public.prevent_duplicate_coffee_chat();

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
do $$
begin
  if to_regclass('public.xp_events_one_membership_sample') is null then
    create unique index if not exists xp_events_one_sample_load
      on public.xp_events (user_id) where reason = 'SAMPLE_LOADED';
  end if;
end;
$$;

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

-- Adds multi-squad membership, ownership, and shared catalog mission credit.
-- Apply after 20261129_squad_size_optional.sql.
begin;

alter table public.squads
  add column if not exists owner_id uuid references public.profiles(id),
  add column if not exists archived_at timestamptz,
  add column if not exists archive_summary jsonb;

create table if not exists public.squad_members (
  squad_id uuid not null references public.squads(id),
  user_id uuid not null references public.profiles(id),
  joined_at timestamptz not null default clock_timestamp(),
  primary key (squad_id, user_id)
);
create index if not exists squad_members_user_idx on public.squad_members(user_id);

-- Existing profile pointers are active selections after this one-time backfill.
do $$
begin
  if not exists (select 1 from pg_trigger where tgname = 'rq_squad_account_deleted'
      and tgrelid = 'auth.users'::regclass and not tgisinternal) then
    insert into public.squad_members (squad_id, user_id, joined_at)
    select s.id, p.id, coalesce(
      (select min(f.created_at) from public.activity_feed f
        where f.squad_id = s.id and f.actor_id = p.id and f.type = 'joined_squad'),
      greatest(s.created_at, p.created_at))
    from public.profiles p join public.squads s on s.id = p.squad_id
    on conflict do nothing;
    -- Old invite joins could strand a creator in another squad.
    update public.squads s set owner_id = coalesce(
      (select m.user_id from public.squad_members m where m.squad_id = s.id and m.user_id = s.created_by),
      (select m.user_id from public.squad_members m join public.profiles p on p.id = m.user_id
        where m.squad_id = s.id and not p.is_bot order by m.joined_at, m.user_id limit 1)
    );
    update public.squads set archived_at = now() where owner_id is null;
    insert into public.squad_members(squad_id, user_id, joined_at)
    select id, created_by, created_at from public.squads where owner_id is null
    on conflict do nothing;
  end if;
end;
$$;

create or replace function public.can_read_squad(target_squad uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.squad_members m
    where m.squad_id = target_squad and m.user_id = auth.uid());
$$;

create or replace function public.in_active_squad(target_squad uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select public.can_read_squad(target_squad) and exists (
    select 1 from public.squads s where s.id = target_squad and s.archived_at is null);
$$;

create or replace function public.shares_active_squad(other_user uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.squad_members mine
    join public.squad_members other using (squad_id)
    join public.squads s on s.id = mine.squad_id
    where mine.user_id = auth.uid() and other.user_id = other_user and s.archived_at is null
  );
$$;

alter table public.squad_members enable row level security;
revoke all on public.squad_members from public, anon, authenticated;
grant select on public.squad_members to authenticated;
drop policy if exists squad_members_select on public.squad_members;
create policy squad_members_select on public.squad_members for select to authenticated
  using (public.can_read_squad(squad_id));

drop policy if exists squads_select on public.squads;
create policy squads_select on public.squads for select to authenticated using (public.can_read_squad(id));
drop policy if exists squad_weekly_goals_select on public.squad_weekly_goals;
create policy squad_weekly_goals_select on public.squad_weekly_goals for select to authenticated
  using (public.can_read_squad(squad_id));
drop policy if exists profiles_select on public.profiles;
create policy profiles_select on public.profiles for select to authenticated
  using (id = auth.uid() or public.shares_active_squad(id));

do $$
declare
  table_name text;
begin
  foreach table_name in array array['user_missions','evidence','applications','coffee_chats','interviews','xp_events','user_badges'] loop
    execute format('drop policy if exists %I on public.%I', table_name || '_select', table_name);
    execute format('create policy %I on public.%I for select to authenticated using (user_id = auth.uid() or public.shares_active_squad(user_id))',
      table_name || '_select', table_name);
  end loop;
end;
$$;

drop policy if exists user_missions_insert on public.user_missions;
create policy user_missions_insert on public.user_missions for insert to authenticated
  with check (user_id = auth.uid() and status in ('locked', 'available'));

drop policy if exists confirmation_requests_select on public.confirmation_requests;
create policy confirmation_requests_select on public.confirmation_requests for select to authenticated
  using (requester_id = auth.uid() or public.can_read_squad(squad_id));
drop policy if exists confirmation_requests_insert on public.confirmation_requests;
create policy confirmation_requests_insert on public.confirmation_requests for insert to authenticated
  with check (requester_id = auth.uid() and status = 'pending' and public.in_active_squad(squad_id)
    and exists (select 1 from public.squad_members m where m.squad_id = confirmation_requests.squad_id
      and m.user_id = reviewer_id)
    and exists (select 1 from public.user_missions m where m.id = user_mission_id
      and m.user_id = auth.uid() and m.evidence_type = 'approval' and m.status = 'available'));
drop policy if exists confirmation_requests_update on public.confirmation_requests;
create policy confirmation_requests_update on public.confirmation_requests for update to authenticated
  using (reviewer_id = auth.uid() and status = 'pending' and public.in_active_squad(squad_id))
  with check (reviewer_id = auth.uid() and public.in_active_squad(squad_id));
revoke update on public.confirmation_requests from public, anon, authenticated;
grant update (status, comment, responded_at) on public.confirmation_requests to authenticated;

drop policy if exists activity_feed_select on public.activity_feed;
create policy activity_feed_select on public.activity_feed for select to authenticated
  using (public.can_read_squad(squad_id));
drop policy if exists activity_feed_insert on public.activity_feed;
create policy activity_feed_insert on public.activity_feed for insert to authenticated
  with check (actor_id = auth.uid() and public.in_active_squad(squad_id));

create or replace function public.next_active_squad(member uuid, excluded_squad uuid)
returns uuid language sql stable security definer set search_path = '' as $$
  select m.squad_id from public.squad_members m join public.squads s on s.id = m.squad_id
  where m.user_id = member and m.squad_id <> excluded_squad and s.archived_at is null
  order by m.joined_at, m.squad_id limit 1;
$$;

create or replace function public.select_active_squad(target_squad uuid)
returns void language plpgsql security definer set search_path = '' as $$
begin
  perform 1 from public.squads where id = target_squad and archived_at is null for no key update;
  if not found or not public.in_active_squad(target_squad) then
    raise insufficient_privilege using message = 'SQUAD_MEMBERSHIP_REQUIRED';
  end if;
  update public.profiles set squad_id = target_squad where id = auth.uid();
end;
$$;

create or replace function public.lock_owned_squad(target_squad uuid)
returns void language plpgsql security definer set search_path = '' as $$
begin
  perform 1 from public.squads where id = target_squad and archived_at is null
    and owner_id = auth.uid() for no key update;
  if not found then raise insufficient_privilege using message = 'SQUAD_OWNER_REQUIRED'; end if;
end;
$$;

create or replace function public.cancel_squad_member_reviews(target_squad uuid, member uuid)
returns void language sql security definer set search_path = '' as $$
  update public.confirmation_requests set status = 'rejected',
    comment = 'The review was canceled because a squad member left.',
    responded_at = clock_timestamp()
  where squad_id = target_squad and status = 'pending'
    and (requester_id = member or reviewer_id = member);
$$;

create or replace function public.remove_membership(target_squad uuid, member uuid)
returns void language plpgsql security definer set search_path = '' as $$
begin
  delete from public.squad_members where squad_id = target_squad and user_id = member;
  perform public.cancel_squad_member_reviews(target_squad, member);
  -- Serialize the fallback selection even when the current pointer is another squad.
  perform 1 from public.profiles where id = member for no key update;
  update public.profiles set squad_id = public.next_active_squad(member, target_squad)
    where id = member and squad_id = target_squad;
end;
$$;

create or replace function public.remove_squad_member(target_squad uuid, member uuid)
returns void language plpgsql security definer set search_path = '' as $$
begin
  perform public.lock_owned_squad(target_squad);
  if member = auth.uid() then raise exception 'TRANSFER_REQUIRED'; end if;
  perform public.remove_membership(target_squad, member);
end;
$$;

create or replace function public.transfer_squad_ownership(target_squad uuid, new_owner uuid)
returns void language plpgsql security definer set search_path = '' as $$
begin
  perform public.lock_owned_squad(target_squad);
  if not exists (select 1 from public.squad_members m join public.profiles p on p.id = m.user_id
    where m.squad_id = target_squad and m.user_id = new_owner and not p.is_bot) then
    raise exception 'OWNER_MUST_BE_MEMBER';
  end if;
  update public.squads set owner_id = new_owner where id = target_squad;
end;
$$;

create or replace function public.leave_squad(target_squad uuid)
returns void language plpgsql security definer set search_path = '' as $$
declare
  owner uuid;
begin
  select owner_id into owner from public.squads where id = target_squad and archived_at is null for no key update;
  if not found or not public.in_active_squad(target_squad) then
    raise insufficient_privilege using message = 'SQUAD_MEMBERSHIP_REQUIRED';
  end if;
  if owner = auth.uid() then
    if exists (select 1 from public.squad_members where squad_id = target_squad and user_id <> owner) then
      raise exception 'TRANSFER_REQUIRED';
    end if;
    raise exception 'ARCHIVE_REQUIRED';
  end if;
  perform public.remove_membership(target_squad, auth.uid());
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
        select count(*) from public.applications a where a.user_id = p.id
          and a.applied_on >= monday and a.applied_on < monday + 7
      )) order by m.joined_at, p.id)
      from public.squad_members m join public.profiles p on p.id = m.user_id where m.squad_id = s.id
    ), '[]'::jsonb)
  ) where s.id = target_squad and s.archived_at is null;
  perform 1 from public.profiles p join public.squad_members m on m.user_id = p.id
    where m.squad_id = target_squad order by p.id for no key update of p;
  update public.profiles p set squad_id = public.next_active_squad(p.id, target_squad)
    where p.squad_id = target_squad;
end;
$$;

create or replace function public.archive_squad(target_squad uuid)
returns void language plpgsql security definer set search_path = '' as $$
begin
  perform public.lock_owned_squad(target_squad);
  if exists (select 1 from public.squad_members where squad_id = target_squad and user_id <> auth.uid()) then
    raise exception 'TRANSFER_REQUIRED';
  end if;
  perform public.freeze_squad(target_squad);
end;
$$;

-- Keep historical records when Supabase deletes a login. Active ownership goes to
-- the earliest current member; UUID provides a stable tie-break for legacy dates.
create or replace function public.on_squad_account_deleted()
returns trigger language plpgsql security definer set search_path = '' as $$
declare
  membership record;
  replacement uuid;
begin
  for membership in
    select s.id, s.owner_id, s.archived_at from public.squads s
    join public.squad_members m on m.squad_id = s.id
    where m.user_id = old.id order by s.id for no key update of s
  loop
    if membership.owner_id = old.id then
      select m.user_id into replacement from public.squad_members m
      join public.profiles p on p.id = m.user_id
      where m.squad_id = membership.id and m.user_id <> old.id and not p.is_bot
      order by m.joined_at, m.user_id limit 1;
      if replacement is null then perform public.freeze_squad(membership.id); end if;
      update public.squads set owner_id = replacement where id = membership.id;
    end if;
    perform public.remove_membership(membership.id, old.id);
  end loop;
  return old;
end;
$$;

drop trigger if exists rq_squad_account_deleted on auth.users;
create trigger rq_squad_account_deleted before delete on auth.users
  for each row execute function public.on_squad_account_deleted();

create table if not exists public.squad_catalog (
  template_key text primary key,
  title text not null,
  description text not null,
  stage int not null,
  evidence_type text not null,
  log_kind text,
  target_count int not null,
  difficulty int not null,
  is_recommendation boolean not null,
  xp int not null
);
alter table public.squad_catalog enable row level security;
revoke all on public.squad_catalog from public, anon, authenticated;

-- Catalog mirror for server-side validation, proof setup, and XP amounts.
insert into public.squad_catalog values
  ('S1_UPLOAD_RESUME', 'Upload your résumé', 'Share a link to your résumé so your squad and the app can see it.', 1, 'link', null, 1, 1, false, 30),
  ('S1_RESUME_FEEDBACK', 'Get résumé feedback from your squad', 'Ask a squadmate to review your résumé and confirm it''s ready.', 1, 'approval', null, 1, 2, false, 60),
  ('S1_UPDATE_LINKEDIN', 'Update your LinkedIn', 'Bring your LinkedIn profile up to date for your target role.', 1, 'link', null, 1, 1, false, 30),
  ('S2_COFFEE_CHATS_3', 'Log 3 coffee chats', 'Reach out to alumni or people at your target companies and log 3 conversations.', 2, 'log_count', 'coffee_chat', 3, 2, false, 80),
  ('S3_APPLICATIONS_10', 'Log 10 applications', 'Log 10 applications and add a short résumé tailoring note to at least 3 of them.', 3, 'log_count', 'application', 10, 2, false, 120),
  ('S4_MOCK_INTERVIEW', 'Do a mock interview with a squadmate', 'Practice a full interview with a squadmate and get their feedback.', 4, 'approval', null, 1, 2, false, 60),
  ('S4_REAL_INTERVIEW', 'Land your first real interview', 'Get invited to a real interview, confirmed by a squadmate who sees the invite.', 4, 'approval', null, 1, 3, false, 250),
  ('S5_LOG_OUTCOME', 'Get an offer or final decision', 'Reach an offer or final decision on an application, confirmed by a squadmate who sees it.', 5, 'approval', null, 1, 3, false, 500),
  ('REC_REWORK_RESUME', 'Rework your résumé', 'Revise your résumé and get a squadmate to approve it.', 1, 'approval', null, 1, 2, true, 60),
  ('REC_GET_REFERRALS', 'Get 2 referrals', 'Ask 2 different contacts for a referral and have a squadmate confirm their messages.', 2, 'approval', null, 1, 3, true, 250),
  ('REC_PRACTICE_BEHAVIORAL', 'Practice 3 behavioral questions with your squad', 'Run 3+ behavioral practice questions with a squadmate and get their feedback.', 4, 'approval', null, 1, 2, true, 60),
  ('REC_PRACTICE_CASE', 'Run a case/product-sense mock', 'Run a full case or product-sense question with a squadmate and get their feedback.', 4, 'approval', null, 1, 3, true, 60),
  ('REC_NETWORK_SPRINT', 'Networking sprint: 2 more coffee chats', 'Log 2 more coffee chats to keep building your network.', 2, 'log_count', 'coffee_chat', 2, 2, true, 60),
  ('REC_APPLICATION_PUSH', 'Application push: 5 more this week', 'Log 5 more applications this week to stay on pace.', 3, 'log_count', 'application', 5, 2, true, 80),
  ('REC_STRETCH_ROLES', 'Apply to 3 stretch roles', 'Apply to 3 roles one level above your target and log them.', 3, 'log_count', 'application', 3, 3, true, 100)
on conflict (template_key) do update set title = excluded.title, description = excluded.description,
  stage = excluded.stage, evidence_type = excluded.evidence_type, log_kind = excluded.log_kind,
  target_count = excluded.target_count, difficulty = excluded.difficulty,
  is_recommendation = excluded.is_recommendation, xp = excluded.xp;

create table if not exists public.squad_missions (
  squad_id uuid not null references public.squads(id),
  template_key text not null references public.squad_catalog(template_key),
  assigned_at timestamptz not null default clock_timestamp(),
  primary key (squad_id, template_key)
);
create table if not exists public.squad_mission_credits (
  squad_id uuid not null references public.squads(id),
  mission_id uuid not null,
  user_id uuid not null references public.profiles(id),
  template_key text not null references public.squad_catalog(template_key),
  completed_at timestamptz not null,
  primary key (squad_id, mission_id)
);
create index if not exists squad_mission_credits_user_idx on public.squad_mission_credits(user_id, completed_at);
alter table public.squad_missions enable row level security;
alter table public.squad_mission_credits enable row level security;
revoke all on public.squad_missions, public.squad_mission_credits from public, anon, authenticated;
grant select on public.squad_missions, public.squad_mission_credits to authenticated;
drop policy if exists squad_missions_select on public.squad_missions;
create policy squad_missions_select on public.squad_missions for select to authenticated
  using (public.can_read_squad(squad_id));
drop policy if exists squad_mission_credits_select on public.squad_mission_credits;
create policy squad_mission_credits_select on public.squad_mission_credits for select to authenticated
  using (user_id = auth.uid() or public.can_read_squad(squad_id));

create or replace function public.squad_mission_progress(target_squad uuid)
returns table(template_key text, credited boolean, completions bigint)
language sql stable security definer set search_path = '' as $$
  select a.template_key, coalesce(bool_or(c.user_id = auth.uid()), false), count(c.mission_id)
  from public.squad_missions a left join public.squad_mission_credits c
    on c.squad_id = a.squad_id and c.template_key = a.template_key
  where a.squad_id = target_squad and public.can_read_squad(target_squad)
  group by a.template_key, a.assigned_at order by a.assigned_at, a.template_key;
$$;

create or replace function public.set_squad_mission(target_squad uuid, mission_key text, assigned boolean)
returns void language plpgsql security definer set search_path = '' as $$
begin
  perform public.lock_owned_squad(target_squad);
  if not exists (select 1 from public.squad_catalog where template_key = mission_key) then
    raise exception 'UNKNOWN_MISSION';
  end if;
  if assigned then
    insert into public.squad_missions(squad_id, template_key) values (target_squad, mission_key) on conflict do nothing;
  else
    delete from public.squad_missions where squad_id = target_squad and template_key = mission_key;
  end if;
  -- Notify the squad even when only its catalog selection changed.
  update public.squads set owner_id = owner_id where id = target_squad;
end;
$$;

-- The recommendation engine and the squad assignment can both open the same template.
-- Keep at most one unfinished instance without blocking a later, repeatable recommendation.
create or replace function public.keep_one_open_mission()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  perform 1 from public.profiles where id = new.user_id for no key update;
  if exists (select 1 from public.user_missions m where m.user_id = new.user_id
      and m.template_key = new.template_key and (new.source = 'base' or m.status <> 'completed')) then
    return null;
  end if;
  return new;
end;
$$;
drop trigger if exists rq_keep_one_open_mission on public.user_missions;
create trigger rq_keep_one_open_mission before insert on public.user_missions
  for each row execute function public.keep_one_open_mission();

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
  select p.current_stage into current_stage from public.profiles p where p.id = actor for no key update;
  select m.id into mission from public.user_missions m join public.squad_catalog c using (template_key)
  where m.user_id = actor and m.template_key = mission_key and (
    not c.is_recommendation or m.status <> 'completed' or exists (
      select 1 from public.squad_mission_credits credit where credit.squad_id = target_squad
        and credit.mission_id = m.id
    )
  )
  order by (m.status <> 'completed') desc, m.created_at desc, m.id limit 1;
  if mission is not null then return mission; end if;
  insert into public.user_missions (user_id,template_key,title,description,stage,evidence_type,log_kind,
    target_count,difficulty,status,source,reason)
  select actor,template_key,title,description,stage,evidence_type,log_kind,target_count,difficulty,
    case when is_recommendation or stage <= current_stage then 'available' else 'locked' end,
    case when is_recommendation then 'recommended' else 'base' end,
    case when is_recommendation then 'Assigned by your squad.' end
  from public.squad_catalog where template_key = mission_key returning id into mission;
  return mission;
end;
$$;

alter table public.xp_events add column if not exists mission_receipt_claimed boolean not null default true;

-- Mission state, shared credit, and the mission ledger entry are one transaction.
-- The client later consumes the receipt to display the award once.
create or replace function public.capture_squad_mission_credit()
returns trigger language plpgsql security definer set search_path = '' as $$
declare
  template public.squad_catalog;
  qualifying_logs int;
  tailored_logs int;
  total int;
  completion_time timestamptz := clock_timestamp();
begin
  if old.template_key is distinct from new.template_key or old.user_id is distinct from new.user_id then
    raise exception 'MISSION_IDENTITY_CHANGED';
  end if;
  if current_setting('rq.loading_sample', true) = 'yes' then return new; end if;
  if old.status = 'completed' then
    new.status := old.status;
    new.completed_at := old.completed_at;
    return new;
  end if;
  if new.status <> 'completed' then return new; end if;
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
      and r.requester_id = new.user_id and r.status = 'approved';
    if completion_time is null then raise exception 'MISSION_PROOF_REQUIRED'; end if;
  end if;

  if template.evidence_type = 'log_count' then
    if template.log_kind = 'application' then
      select count(*), count(*) filter (where nullif(btrim(tailoring_note), '') is not null)
        into qualifying_logs, tailored_logs from public.applications
      where user_id = new.user_id and (not template.is_recommendation or created_at >= new.created_at);
    elsif template.log_kind = 'coffee_chat' then
      select count(*) into qualifying_logs from public.coffee_chats
      where user_id = new.user_id and (not template.is_recommendation or created_at >= new.created_at);
    elsif template.log_kind = 'interview' then
      select count(*) into qualifying_logs from public.interviews
      where user_id = new.user_id and (not template.is_recommendation or created_at >= new.created_at);
    elsif template.log_kind = 'offer' then
      select count(*) into qualifying_logs from public.applications where user_id = new.user_id and status = 'offer'
        and (not template.is_recommendation or created_at >= new.created_at);
    end if;
    if coalesce(qualifying_logs, 0) < template.target_count
      or (template.template_key = 'S3_APPLICATIONS_10' and tailored_logs < 3) then
      raise exception 'MISSION_PROOF_REQUIRED';
    end if;
  end if;

  new.completed_at := completion_time;
  new.xp_awarded := template.xp;
  insert into public.squad_mission_credits(squad_id, mission_id, user_id, template_key, completed_at)
  select a.squad_id, new.id, new.user_id, new.template_key, new.completed_at
  from public.squad_missions a join public.squad_members m on m.squad_id = a.squad_id
  join public.squads s on s.id = a.squad_id
  where a.template_key = new.template_key and m.user_id = new.user_id and s.archived_at is null
    and a.assigned_at <= completion_time and m.joined_at <= completion_time
  on conflict do nothing;

  if template.xp > 0 and not exists (
    select 1 from public.xp_events where user_id = new.user_id and user_mission_id = new.id
  ) then
    insert into public.xp_events(id, user_id, amount, reason, user_mission_id, mission_receipt_claimed)
    values (new.id, new.user_id, template.xp, 'Completed: ' || new.title, new.id, false);
    perform 1 from public.profiles where id = new.user_id for no key update;
    select coalesce(sum(amount), 0)::int into total from public.xp_events where user_id = new.user_id;
    update public.profiles set xp_total = total, level = public.level_for_xp(total) where id = new.user_id;
  end if;
  return new;
end;
$$;
drop trigger if exists rq_capture_squad_credit on public.user_missions;
create trigger rq_capture_squad_credit before update of status, completed_at, template_key, user_id on public.user_missions
  for each row execute function public.capture_squad_mission_credit();

create or replace function public.set_squad_review_timestamp()
returns trigger language plpgsql set search_path = '' as $$
begin
  if old.status = 'pending' and new.status <> 'pending' then
    new.responded_at := clock_timestamp();
  end if;
  return new;
end;
$$;
drop trigger if exists rq_set_squad_review_timestamp on public.confirmation_requests;
create trigger rq_set_squad_review_timestamp before update of status on public.confirmation_requests
  for each row execute function public.set_squad_review_timestamp();

create or replace function public.sync_reviewed_squad_mission()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if tg_op = 'INSERT' then
    if new.status <> 'pending' then return new; end if;
    update public.user_missions set status = 'pending_approval'
    where id = new.user_mission_id and user_id = new.requester_id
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
      where id = new.user_mission_id and user_id = new.requester_id
        and evidence_type = 'approval' and status in ('pending_approval', 'available');
  elsif new.status = 'rejected' and not exists (
    select 1 from public.confirmation_requests
    where user_mission_id = new.user_mission_id and status in ('pending', 'approved')
  ) then
    update public.user_missions set status = 'available'
      where id = new.user_mission_id and user_id = new.requester_id and status = 'pending_approval';
  end if;
  return new;
end;
$$;
drop trigger if exists rq_complete_reviewed_mission on public.confirmation_requests;
create trigger rq_complete_reviewed_mission after insert or update of status on public.confirmation_requests
  for each row execute function public.sync_reviewed_squad_mission();

-- Clear unresolved legacy rejections. New reviews transition the mission transactionally.
update public.user_missions m set status = 'available'
where m.status = 'pending_approval'
  and exists (select 1 from public.confirmation_requests r where r.user_mission_id = m.id and r.status = 'rejected')
  and not exists (select 1 from public.confirmation_requests r where r.user_mission_id = m.id
    and r.status in ('pending', 'approved'));

create or replace function public.award_mission_xp(mission uuid)
returns int language sql security definer set search_path = '' as $$
  with claimed as (
    update public.xp_events set mission_receipt_claimed = true
    where id = mission and user_mission_id = mission and user_id = auth.uid() and not mission_receipt_claimed
    returning amount
  )
  select coalesce((select amount from claimed), 0);
$$;
drop policy if exists xp_events_mission_rpc on public.xp_events;
create policy xp_events_mission_rpc on public.xp_events as restrictive for insert to authenticated
  with check (user_mission_id is null);

create or replace function public.my_week_missions(week_from timestamptz, week_until timestamptz)
returns table(mission_id uuid, title text, completed_at timestamptz, squads jsonb)
language sql stable security definer set search_path = '' as $$
  select m.id, m.title, m.completed_at, coalesce((
    select jsonb_agg(jsonb_build_object('id',s.id,'name',s.name) order by s.name,s.id)
    from public.squad_mission_credits c join public.squads s on s.id = c.squad_id
    where c.mission_id = m.id and c.user_id = auth.uid()
  ), '[]'::jsonb)
  from public.user_missions m where m.user_id = auth.uid() and m.status = 'completed'
    and m.completed_at >= week_from and m.completed_at < week_until
  order by m.completed_at desc, m.id;
$$;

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
  loop
    attempt := attempt + 1;
    code := '';
    for i in 1..6 loop
      code := code || substr(code_alphabet, 1 + floor(random() * length(code_alphabet))::int, 1);
    end loop;

    begin
      insert into squads (name, invite_code, created_by, owner_id, weekly_raid_target, max_size)
      values (btrim(squad_name), code, auth.uid(), auth.uid(), weekly_goal, squad_max_size)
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

  insert into squad_members(squad_id, user_id) values (new_squad.id, auth.uid());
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

create or replace function public.join_squad(code text)
returns squads
language plpgsql
security definer
set search_path = public
as $$
declare
  target_squad squads;
  member_count int;
  actor_name text;
begin
  -- Serialize joins, capacity edits and raid claims on the squad row.
  select * into target_squad from squads where invite_code = upper(btrim(code)) for no key update;

  if target_squad.id is null or target_squad.archived_at is not null then
    raise exception 'CODE_NOT_FOUND';
  end if;

  perform 1 from profiles where id = auth.uid() for no key update;
  if not found then
    raise insufficient_privilege using message = 'PROFILE_REQUIRED';
  end if;

  if exists (select 1 from squad_members where squad_id = target_squad.id and user_id = auth.uid()) then
    update profiles set squad_id = target_squad.id where id = auth.uid();
    return target_squad;
  end if;

  if target_squad.max_size is not null then
    select count(*) into member_count from squad_members where squad_id = target_squad.id;
    if member_count >= target_squad.max_size then
      raise exception 'SQUAD_FULL';
    end if;
  end if;

  insert into squad_members(squad_id, user_id) values (target_squad.id, auth.uid());
  update profiles set squad_id = target_squad.id where id = auth.uid();
  select display_name into actor_name from profiles where id = auth.uid();
  insert into activity_feed(squad_id, actor_id, type, message)
  values (target_squad.id, auth.uid(), 'joined_squad',
    coalesce(nullif(btrim(actor_name), ''), 'A new squadmate') || ' joined the squad 🎉');

  return target_squad;
end;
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
  select * into squad from public.squads s where s.id = $1 and s.archived_at is null for no key update;
  if squad.owner_id is distinct from auth.uid() or auth.uid() is null then
    raise insufficient_privilege using message = 'SQUAD_CREATOR_REQUIRED';
  end if;
  if squad_max_size < 2 then
    raise exception 'INVALID_MAX_SIZE';
  end if;
  if weekly_goal is not null and weekly_goal < 1 then
    raise exception 'INVALID_WEEKLY_GOAL';
  end if;

  if squad_max_size is not null then
    select count(*) into member_count from public.squad_members m where m.squad_id = squad.id;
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

  perform set_config('rq.loading_sample', 'yes', true);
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

  perform set_config('rq.loading_sample', 'no', true);
  return true;
end;
$$;

revoke all on function public.keep_one_open_mission() from public, anon, authenticated;
revoke all on function public.set_squad_review_timestamp() from public, anon, authenticated;
revoke all on function public.sync_reviewed_squad_mission() from public, anon, authenticated;
revoke all on function public.squad_mission_progress(uuid) from public, anon, authenticated;
grant execute on function public.squad_mission_progress(uuid) to authenticated;
revoke all on function public.can_read_squad(uuid) from public, anon, authenticated;
grant execute on function public.can_read_squad(uuid) to authenticated;
revoke all on function public.in_active_squad(uuid) from public, anon, authenticated;
grant execute on function public.in_active_squad(uuid) to authenticated;
revoke all on function public.shares_active_squad(uuid) from public, anon, authenticated;
grant execute on function public.shares_active_squad(uuid) to authenticated;
revoke all on function public.select_active_squad(uuid) from public, anon, authenticated;
grant execute on function public.select_active_squad(uuid) to authenticated;
revoke all on function public.leave_squad(uuid) from public, anon, authenticated;
grant execute on function public.leave_squad(uuid) to authenticated;
revoke all on function public.archive_squad(uuid) from public, anon, authenticated;
grant execute on function public.archive_squad(uuid) to authenticated;
revoke all on function public.remove_squad_member(uuid, uuid) from public, anon, authenticated;
grant execute on function public.remove_squad_member(uuid, uuid) to authenticated;
revoke all on function public.transfer_squad_ownership(uuid, uuid) from public, anon, authenticated;
grant execute on function public.transfer_squad_ownership(uuid, uuid) to authenticated;
revoke all on function public.set_squad_mission(uuid, text, boolean) from public, anon, authenticated;
grant execute on function public.set_squad_mission(uuid, text, boolean) to authenticated;
revoke all on function public.open_squad_mission(uuid, text) from public, anon, authenticated;
grant execute on function public.open_squad_mission(uuid, text) to authenticated;
revoke all on function public.award_mission_xp(uuid) from public, anon, authenticated;
grant execute on function public.award_mission_xp(uuid) to authenticated;
revoke all on function public.my_week_missions(timestamptz, timestamptz) from public, anon, authenticated;
grant execute on function public.my_week_missions(timestamptz, timestamptz) to authenticated;
revoke all on function public.next_active_squad(uuid, uuid) from public, anon, authenticated;
revoke all on function public.lock_owned_squad(uuid) from public, anon, authenticated;
revoke all on function public.cancel_squad_member_reviews(uuid, uuid) from public, anon, authenticated;
revoke all on function public.remove_membership(uuid, uuid) from public, anon, authenticated;
revoke all on function public.freeze_squad(uuid) from public, anon, authenticated;
revoke all on function public.on_squad_account_deleted() from public, anon, authenticated;
revoke all on function public.capture_squad_mission_credit() from public, anon, authenticated;

do $$
declare
  table_name text;
begin
  foreach table_name in array array['squad_members', 'squad_mission_credits'] loop
    if not exists (select 1 from pg_publication_tables where pubname = 'supabase_realtime'
      and schemaname = 'public' and tablename = table_name) then
      execute format('alter publication supabase_realtime add table public.%I', table_name);
    end if;
  end loop;
end;
$$;

commit;
-- Derives streaks from saved actions and stores optional one-day freezes.
begin;

alter table public.profiles add column if not exists streak_frozen_on date;

create table if not exists public.streak_freezes (
  user_id uuid not null references public.profiles(id),
  frozen_on date not null,
  primary key (user_id, frozen_on)
);
alter table public.streak_freezes enable row level security;
revoke all on public.streak_freezes from public, anon, authenticated;

create or replace function public.my_streak_snapshot(local_zone text)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare
  actor uuid := auth.uid();
begin
  if actor is null then raise insufficient_privilege; end if;
  if local_zone is null or not exists (select 1 from pg_catalog.pg_timezone_names where name = local_zone) then
    raise exception 'INVALID_STREAK_TIMEZONE';
  end if;
  return jsonb_build_object(
    'active_days', array(
      select distinct (activity_at at time zone local_zone)::date from (
        select completed_at as activity_at from public.user_missions
          where user_id = actor and status = 'completed' and completed_at is not null
        union all select created_at from public.applications where user_id = actor
        union all select created_at from public.coffee_chats where user_id = actor
        union all select created_at from public.interviews where user_id = actor
      ) actions order by 1
    ),
    'frozen_days', array(select frozen_on from public.streak_freezes where user_id = actor order by 1)
  );
end;
$$;

create or replace function public.use_my_streak_freeze(local_zone text)
returns void language plpgsql security definer set search_path = '' as $$
declare
  actor uuid := auth.uid();
  activity jsonb;
  active_days date[];
  frozen_days date[];
  today date;
  day_to_check date;
begin
  perform 1 from public.profiles where id = actor for no key update;
  if not found then raise insufficient_privilege; end if;
  activity := public.my_streak_snapshot(local_zone);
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

  insert into public.streak_freezes(user_id, frozen_on) values (actor, today - 1);
  perform public.sync_my_streak(local_zone, public.my_streak_snapshot(local_zone), false);
end;
$$;

-- Lock summary writes against other devices, then compute from the same saved days
-- used in the app. The caller cannot provide counters, freeze dates, or XP amounts.
create or replace function public.sync_my_streak(
  local_zone text, observed jsonb, award_milestones boolean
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
  perform 1 from public.profiles where id = actor for no key update;
  if not found then raise insufficient_privilege; end if;
  if public.my_streak_snapshot(local_zone) is distinct from observed then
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

  update public.profiles p set
    daily_streak = daily, weekly_streak = weekly,
    best_daily_streak = greatest(p.best_daily_streak, best_daily),
    best_weekly_streak = greatest(p.best_weekly_streak, best_weekly),
    last_active_date = prior_day, streak_frozen_on = frozen_on
  where p.id = actor;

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
      select 1 from public.xp_events where user_id = actor and reason = award.reason
        and (created_at at time zone local_zone)::date between run_start and prior_day
    ) then continue; end if;
    insert into public.xp_events(id, user_id, reason, amount, created_at)
    values (md5(actor::text || ':streak:' || award.key || ':' || run_start::text)::uuid, actor,
      award.reason, award.amount, least(clock_timestamp(), (earned_on + time '12:00') at time zone local_zone))
    on conflict do nothing;
    if found then awarded := awarded + award.amount; end if;
  end loop;
  return awarded;
end;
$$;

-- The progress reset clears the actual actions before it resets the summary.
create or replace function public.clear_streak_freezes_when_reset()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if new.last_active_date is null and new.best_daily_streak = 0 then
    delete from public.streak_freezes where user_id = new.id;
    new.streak_frozen_on := null;
  end if;
  return new;
end;
$$;
drop trigger if exists rq_clear_streak_freezes_when_reset on public.profiles;
create trigger rq_clear_streak_freezes_when_reset before update of last_active_date on public.profiles
  for each row execute function public.clear_streak_freezes_when_reset();

revoke all on function public.clear_streak_freezes_when_reset() from public, anon, authenticated;
revoke all on function public.my_streak_snapshot(text) from public, anon, authenticated;
revoke all on function public.use_my_streak_freeze(text) from public, anon, authenticated;
revoke all on function public.sync_my_streak(text,jsonb,boolean) from public, anon, authenticated;
grant execute on function public.my_streak_snapshot(text) to authenticated;
grant execute on function public.use_my_streak_freeze(text) to authenticated;
grant execute on function public.sync_my_streak(text,jsonb,boolean) to authenticated;

commit;

-- Adds private application details, duplicate confirmation, and atomic status XP.
alter table public.applications
  add column if not exists source text check (source in ('linkedin', 'company_site', 'referral', 'event', 'other')),
  add column if not exists contact text,
  add column if not exists deadline date,
  add column if not exists follow_up_at timestamptz,
  add column if not exists follow_up_done boolean not null default false;

alter table public.interviews drop constraint if exists interviews_application_id_fkey;
alter table public.interviews add constraint interviews_application_id_fkey
  foreign key (application_id) references public.applications(id) on delete set null;

-- The shared row policy still covers squad counts. The API and Realtime can only
-- select these columns from the base table. The owner view supplies private columns.
drop policy if exists applications_select on public.applications;
create policy applications_select on public.applications for select to authenticated
  using (user_id = auth.uid() or public.shares_active_squad(user_id));
revoke select on public.applications from public, anon, authenticated;
grant select (id, user_id, company, role, status, applied_on) on public.applications to authenticated;
grant insert, update, delete on public.applications to authenticated;

create or replace view public.my_applications with (security_barrier = true, security_invoker = false) as
  select * from public.applications where user_id = auth.uid();
revoke all on public.my_applications from public, anon, authenticated;
grant select on public.my_applications to authenticated;

-- Keep claims when an application is deleted. The UUID prevents repeat awards
-- after edits, and the normalized identity prevents repeat awards after re-adding.
create table if not exists public.application_milestone_claims (
  user_id uuid not null references public.profiles(id) on delete cascade,
  application_id uuid not null,
  identity_key bytea not null,
  status text not null,
  primary key (user_id, identity_key, status)
);
create index if not exists application_milestone_claims_entry_idx
  on public.application_milestone_claims(user_id, application_id, status);
alter table public.application_milestone_claims enable row level security;
revoke all on public.application_milestone_claims from public, anon, authenticated;

drop policy if exists xp_events_reserve_application_milestones on public.xp_events;
create policy xp_events_reserve_application_milestones on public.xp_events as restrictive for insert
  to authenticated with check (reason not like 'Application milestone: %');

create or replace function public.application_identity(company text, role text, applied_on date)
returns bytea language sql immutable strict set search_path = '' as $$
  select sha256(convert_to(jsonb_build_array(
    lower(btrim(regexp_replace(company, '[[:space:]]+', ' ', 'g'))),
    lower(btrim(regexp_replace(role, '[[:space:]]+', ' ', 'g'))),
    applied_on - date '2000-01-01'
  )::text, 'UTF8'));
$$;

create or replace function public.save_my_application(
  entry_id uuid, details jsonb, allow_duplicate boolean, local_timezone text
)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  actor uuid := auth.uid();
  previous public.applications;
  draft public.applications := jsonb_populate_record(null::public.applications, details);
  saved public.applications;
  current_identity bytea;
  previous_identity bytea;
  milestone_xp integer := 0;
  total integer;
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

  if entry_id is not null then
    select * into strict previous from public.applications
      where id = entry_id and user_id = actor for update;
    previous_identity := public.application_identity(previous.company, previous.role, previous.applied_on);
  end if;

  if not coalesce(allow_duplicate, false) and current_identity is distinct from previous_identity and exists (
    select 1 from public.applications a
    where a.user_id = actor and a.applied_on = draft.applied_on and a.id is distinct from entry_id
      and public.application_identity(a.company, a.role, a.applied_on) = current_identity
  ) then
    raise exception 'DUPLICATE_APPLICATION' using errcode = '23505';
  end if;

  if entry_id is null then
    insert into public.applications (user_id, company, role, applied_on, status, job_url, tailoring_note,
      source, contact, deadline, follow_up_at, follow_up_done)
    values (actor, draft.company, draft.role, draft.applied_on, coalesce(draft.status, 'applied'), draft.job_url,
      nullif(btrim(draft.tailoring_note), ''), draft.source, nullif(btrim(draft.contact), ''), draft.deadline,
      draft.follow_up_at, coalesce(draft.follow_up_done, false))
    returning * into saved;
  else
    update public.applications set company = draft.company, role = draft.role, applied_on = draft.applied_on,
      status = draft.status, job_url = draft.job_url, tailoring_note = nullif(btrim(draft.tailoring_note), ''),
      source = draft.source, contact = nullif(btrim(draft.contact), ''), deadline = draft.deadline,
      follow_up_at = draft.follow_up_at, follow_up_done = coalesce(draft.follow_up_done, false)
    where id = entry_id and user_id = actor returning * into saved;

    -- Preserve previously earned milestone claims under an edited identity.
    if current_identity is distinct from previous_identity then
      insert into public.application_milestone_claims (user_id, application_id, identity_key, status)
      select distinct actor, saved.id, current_identity, c.status from public.application_milestone_claims c
        where c.user_id = actor and (c.application_id = saved.id or c.identity_key = previous_identity)
      on conflict do nothing;
    end if;

    if saved.status <> previous.status then
      milestone_xp := case saved.status when 'responded' then 10 when 'interviewing' then 40 when 'offer' then 100 else 0 end;
      if milestone_xp > 0 then
        insert into public.application_milestone_claims (user_id, application_id, identity_key, status)
        select actor, saved.id, current_identity, saved.status
        where not exists (
          select 1 from public.application_milestone_claims c
            where c.user_id = actor and c.application_id = saved.id and c.status = saved.status
        )
        on conflict do nothing;
        if found then
          insert into public.xp_events(user_id, amount, reason)
            values (actor, milestone_xp, 'Application milestone: ' || saved.status);
          perform public.sync_my_xp();
        else
          milestone_xp := 0;
        end if;
      end if;
    end if;
  end if;

  select count(*) into total from public.applications where user_id = actor;
  return jsonb_build_object('application', to_jsonb(saved), 'milestone_xp', milestone_xp, 'total', total,
    'status_changed', coalesce(previous.status <> saved.status, false));
end;
$$;
revoke all on function public.save_my_application(uuid, jsonb, boolean, text) from public, anon, authenticated;
grant execute on function public.save_my_application(uuid, jsonb, boolean, text) to authenticated;

-- Matches saved logs by normalized pairs and lets owners review duplicates without automatic deletion.
drop trigger if exists prevent_duplicate_coffee_chat on public.coffee_chats;
drop function if exists public.prevent_duplicate_coffee_chat();

create or replace function public.log_pair_key(first_value text, second_value text)
returns text language sql immutable strict set search_path = '' as $$
  select jsonb_build_array(
    lower(regexp_replace(first_value, '^[[:space:]]+|[[:space:]]+$', '', 'g')),
    lower(regexp_replace(second_value, '^[[:space:]]+|[[:space:]]+$', '', 'g'))
  )::text;
$$;

create or replace function public.application_pair_claim(company text, role text)
returns bytea language sql immutable strict set search_path = '' as $$
  select sha256(convert_to('pair:' || public.log_pair_key(company, role), 'UTF8'));
$$;

-- Keep status milestones already awarded for any still-saved application in this pair.
do $$
begin
  if not exists (select 1 from information_schema.columns where table_schema = 'public'
    and table_name = 'application_milestone_claims' and column_name = 'squad_id') then
    insert into public.application_milestone_claims(user_id, application_id, identity_key, status)
    select distinct a.user_id, a.id, public.application_pair_claim(a.company, a.role), c.status
    from public.applications a join public.application_milestone_claims c on c.user_id = a.user_id and (
      c.application_id = a.id or c.identity_key = public.application_identity(a.company, a.role, a.applied_on)
    )
    on conflict do nothing;
  end if;
end;
$$;

create or replace function public.save_my_coffee_chat(entry_id uuid, details jsonb, allow_duplicate boolean)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  actor uuid := auth.uid();
  draft public.coffee_chats := jsonb_populate_record(null::public.coffee_chats, details);
  previous public.coffee_chats;
  matched public.coffee_chats;
  saved public.coffee_chats;
  pair text := public.log_pair_key(draft.person_name, draft.company);
begin
  perform 1 from public.profiles where id = actor for no key update;
  if not found then raise exception 'A signed-in profile is required' using errcode = '42501'; end if;
  if nullif(btrim(draft.person_name), '') is null or nullif(btrim(draft.company), '') is null
    or draft.chat_date is null then
    raise exception 'Invalid coffee chat details' using errcode = '22023';
  end if;
  if entry_id is not null then
    select * into strict previous from public.coffee_chats where id = entry_id and user_id = actor for update;
  end if;

  select * into matched from public.coffee_chats c
    where c.user_id = actor and c.id is distinct from entry_id and public.log_pair_key(c.person_name, c.company) = pair
    order by c.chat_date, c.created_at, c.id limit 1;
  if matched.id is not null and not coalesce(allow_duplicate, false)
    and pair is distinct from public.log_pair_key(previous.person_name, previous.company) then
    return jsonb_build_object('duplicate', jsonb_build_object(
      'person_name', matched.person_name, 'company', matched.company, 'chat_date', matched.chat_date));
  end if;

  if entry_id is null then
    insert into public.coffee_chats(user_id, person_name, company, chat_date, role_title, how_we_met,
      follow_up_date, thank_you_sent, notes)
    values (actor, btrim(draft.person_name), btrim(draft.company), draft.chat_date, draft.role_title,
      draft.how_we_met, draft.follow_up_date, coalesce(draft.thank_you_sent, false), draft.notes) returning * into saved;
  else
    update public.coffee_chats set person_name = btrim(draft.person_name), company = btrim(draft.company),
      chat_date = draft.chat_date, role_title = draft.role_title, how_we_met = draft.how_we_met,
      follow_up_date = draft.follow_up_date, thank_you_sent = coalesce(draft.thank_you_sent, false), notes = draft.notes
    where id = entry_id and user_id = actor returning * into saved;
  end if;
  return jsonb_build_object('coffee_chat', to_jsonb(saved), 'counts_as_new', entry_id is null and matched.id is null);
end;
$$;
revoke all on function public.save_my_coffee_chat(uuid, jsonb, boolean) from public, anon, authenticated;
grant execute on function public.save_my_coffee_chat(uuid, jsonb, boolean) to authenticated;

create or replace function public.save_my_application(
  entry_id uuid, details jsonb, allow_duplicate boolean, local_timezone text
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

  if entry_id is not null then
    select * into strict previous from public.applications
      where id = entry_id and user_id = actor for update;
    previous_identity := public.application_identity(previous.company, previous.role, previous.applied_on);
    previous_pair := public.application_pair_claim(previous.company, previous.role);
  end if;

  select exists (
    select 1 from public.applications a
    where a.user_id = actor and a.id is distinct from entry_id
      and public.application_pair_claim(a.company, a.role) = current_pair
  ) into has_duplicate;
  if has_duplicate and not coalesce(allow_duplicate, false) and current_pair is distinct from previous_pair then
    raise exception 'DUPLICATE_APPLICATION' using errcode = '23505';
  end if;

  if entry_id is null then
    insert into public.applications (user_id, company, role, applied_on, status, job_url, tailoring_note,
      source, contact, deadline, follow_up_at, follow_up_done)
    values (actor, draft.company, draft.role, draft.applied_on, coalesce(draft.status, 'applied'), draft.job_url,
      nullif(btrim(draft.tailoring_note), ''), draft.source, nullif(btrim(draft.contact), ''), draft.deadline,
      draft.follow_up_at, coalesce(draft.follow_up_done, false))
    returning * into saved;
  else
    update public.applications set company = draft.company, role = draft.role, applied_on = draft.applied_on,
      status = draft.status, job_url = draft.job_url, tailoring_note = nullif(btrim(draft.tailoring_note), ''),
      source = draft.source, contact = nullif(btrim(draft.contact), ''), deadline = draft.deadline,
      follow_up_at = draft.follow_up_at, follow_up_done = coalesce(draft.follow_up_done, false)
    where id = entry_id and user_id = actor returning * into saved;

    -- Preserve previously earned milestone claims under an edited identity.
    if current_pair is distinct from previous_pair then
      insert into public.application_milestone_claims (user_id, application_id, identity_key, status)
      select distinct actor, saved.id, current_pair, c.status from public.application_milestone_claims c
        where c.user_id = actor and (c.application_id = saved.id or c.identity_key in (previous_identity, previous_pair))
      on conflict do nothing;
    end if;

    if saved.status <> previous.status then
      milestone_xp := case saved.status when 'responded' then 10 when 'interviewing' then 40 when 'offer' then 100 else 0 end;
      if milestone_xp > 0 then
        insert into public.application_milestone_claims (user_id, application_id, identity_key, status)
        select actor, saved.id, current_pair, saved.status
        where not exists (
          select 1 from public.application_milestone_claims c
            where c.user_id = actor and (c.application_id = saved.id or c.identity_key in (current_identity, previous_identity)) and c.status = saved.status
        )
        on conflict do nothing;
        if found then
          insert into public.xp_events(user_id, amount, reason)
            values (actor, milestone_xp, 'Application milestone: ' || saved.status);
          perform public.sync_my_xp();
        else
          milestone_xp := 0;
        end if;
      end if;
    end if;
  end if;

  select count(*) into total from public.applications where user_id = actor;
  return jsonb_build_object('application', to_jsonb(saved), 'milestone_xp', milestone_xp, 'total', total,
    'status_changed', coalesce(previous.status <> saved.status, false),
    'counts_as_new', entry_id is null and not has_duplicate);
end;
$$;
revoke all on function public.save_my_application(uuid, jsonb, boolean, text) from public, anon, authenticated;
grant execute on function public.save_my_application(uuid, jsonb, boolean, text) to authenticated;

create or replace function public.merge_my_log_entries(entry_kind text, keep_id uuid, remove_ids uuid[], keep_chat_reminder boolean)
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
  if coalesce(cardinality(remove_ids), 0) = 0 or keep_id = any(remove_ids) then
    raise exception 'Invalid merge' using errcode = '22023';
  end if;

  if entry_kind = 'coffee_chat' then
    select * into strict chat from public.coffee_chats where id = keep_id and user_id = actor for update;
    foreach removed in array remove_ids loop
      select * into strict other_chat from public.coffee_chats where id = removed and user_id = actor for update;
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
    select * into strict application from public.applications where id = keep_id and user_id = actor for update;
    foreach removed in array remove_ids loop
      select * into strict other_application from public.applications where id = removed and user_id = actor for update;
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
revoke all on function public.merge_my_log_entries(text, uuid, uuid[], boolean) from public, anon, authenticated;
grant execute on function public.merge_my_log_entries(text, uuid, uuid[], boolean) to authenticated;

create or replace function public.capture_squad_mission_credit()
returns trigger language plpgsql security definer set search_path = '' as $$
declare
  template public.squad_catalog;
  qualifying_logs int;
  tailored_logs int;
  total int;
  completion_time timestamptz := clock_timestamp();
begin
  if old.template_key is distinct from new.template_key or old.user_id is distinct from new.user_id then
    raise exception 'MISSION_IDENTITY_CHANGED';
  end if;
  if current_setting('rq.loading_sample', true) = 'yes' then return new; end if;
  if old.status = 'completed' then
    new.status := old.status;
    new.completed_at := old.completed_at;
    return new;
  end if;
  if new.status <> 'completed' then return new; end if;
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
      and r.requester_id = new.user_id and r.status = 'approved';
    if completion_time is null then raise exception 'MISSION_PROOF_REQUIRED'; end if;
  end if;

  if template.evidence_type = 'log_count' then
    if template.log_kind = 'application' then
      select count(distinct public.log_pair_key(company, role)),
        count(distinct public.log_pair_key(company, role)) filter (where tailoring_note ~ '[^[:space:]]')
        into qualifying_logs, tailored_logs from public.applications
      where user_id = new.user_id and (not template.is_recommendation or created_at >= new.created_at);
    elsif template.log_kind = 'coffee_chat' then
      select count(distinct public.log_pair_key(person_name, company)) into qualifying_logs from public.coffee_chats
      where user_id = new.user_id and (not template.is_recommendation or created_at >= new.created_at);
    elsif template.log_kind = 'interview' then
      select count(*) into qualifying_logs from public.interviews
      where user_id = new.user_id and (not template.is_recommendation or created_at >= new.created_at);
    elsif template.log_kind = 'offer' then
      select count(distinct public.log_pair_key(company, role)) into qualifying_logs from public.applications where user_id = new.user_id and status = 'offer'
        and (not template.is_recommendation or created_at >= new.created_at);
    end if;
    if coalesce(qualifying_logs, 0) < template.target_count
      or (template.template_key = 'S3_APPLICATIONS_10' and tailored_logs < 3) then
      raise exception 'MISSION_PROOF_REQUIRED';
    end if;
  end if;

  new.completed_at := completion_time;
  new.xp_awarded := template.xp;
  insert into public.squad_mission_credits(squad_id, mission_id, user_id, template_key, completed_at)
  select a.squad_id, new.id, new.user_id, new.template_key, new.completed_at
  from public.squad_missions a join public.squad_members m on m.squad_id = a.squad_id
  join public.squads s on s.id = a.squad_id
  where a.template_key = new.template_key and m.user_id = new.user_id and s.archived_at is null
    and a.assigned_at <= completion_time and m.joined_at <= completion_time
  on conflict do nothing;

  if template.xp > 0 and not exists (
    select 1 from public.xp_events where user_id = new.user_id and user_mission_id = new.id
  ) then
    insert into public.xp_events(id, user_id, amount, reason, user_mission_id, mission_receipt_claimed)
    values (new.id, new.user_id, template.xp, 'Completed: ' || new.title, new.id, false);
    perform 1 from public.profiles where id = new.user_id for no key update;
    select coalesce(sum(amount), 0)::int into total from public.xp_events where user_id = new.user_id;
    update public.profiles set xp_total = total, level = public.level_for_xp(total) where id = new.user_id;
  end if;
  return new;
end;
$$;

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
-- Locks the real interview behind the mock and keeps real-interview logs private.
begin;

alter table public.interviews
  add column if not exists role text,
  add column if not exists interview_time time,
  add column if not exists prep text check (prep in ('day', 'hours', 'both')),
  add column if not exists reminder_at timestamptz,
  add column if not exists notes jsonb not null default '{}'::jsonb check (jsonb_typeof(notes) = 'object');

alter table public.interviews drop constraint if exists interviews_round_check;
alter table public.interviews add constraint interviews_round_check
  check (round in ('screen', 'case', 'technical', 'behavioral', 'final', 'other'));

update public.interviews i set role = a.role
from public.applications a
where i.application_id = a.id and i.user_id = a.user_id and i.role is null;

drop policy if exists interviews_select on public.interviews;
create policy interviews_select on public.interviews for select to authenticated
  using (user_id = auth.uid());

create or replace function public.check_interview_details()
returns trigger language plpgsql set search_path = '' as $$
begin
  -- History imports may have a linked application with the role still blank.
  if tg_op = 'INSERT' and new.role is null and new.application_id is not null then
    select a.role into new.role from public.applications a
      where a.id = new.application_id and a.user_id = new.user_id;
  end if;
  if tg_op = 'UPDATE' and current_user = 'authenticated' then
    if nullif(btrim(new.company), '') is null or nullif(btrim(new.role), '') is null then
      raise exception 'INTERVIEW_COMPANY_AND_ROLE_REQUIRED' using errcode = '22023';
    end if;
    if new.application_id is distinct from old.application_id and new.application_id is not null
      and not exists (select 1 from public.my_applications a where a.id = new.application_id
        and a.user_id = new.user_id and a.squad_ids && new.squad_ids) then
      raise insufficient_privilege;
    end if;
  end if;
  return new;
end;
$$;

drop trigger if exists rq_check_interview_details on public.interviews;
create trigger rq_check_interview_details before insert or update of application_id, company, role
  on public.interviews for each row execute function public.check_interview_details();

-- Preserve historical feed types on replay while restricting new writes.
alter table public.activity_feed drop constraint if exists activity_feed_type_check;
alter table public.activity_feed add constraint activity_feed_type_check check (type in (
  'mission_completed', 'badge_earned', 'level_up', 'approval_requested',
  'approved', 'rejected', 'joined_squad', 'application_logged', 'raid_complete', 'interview_logged'
)) not valid;

do $$
begin
  alter table public.activity_feed validate constraint activity_feed_type_check;
exception when check_violation then
  raise notice 'Existing activity feed rows were preserved. New writes still require an allowed feed type.';
end;
$$;

create or replace function public.create_my_interview(target_squad uuid, details jsonb, local_zone text)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  actor uuid := auth.uid();
  actor_name text;
  draft public.interviews := jsonb_populate_record(null::public.interviews, details);
  saved public.interviews;
  linked_role text;
  awarded int;
begin
  select coalesce(nullif(btrim(display_name), ''), 'A squadmate') into actor_name
    from public.profiles where id = actor for no key update;
  if not found or not public.in_active_squad(target_squad) then raise insufficient_privilege; end if;
  if draft.application_id is not null then
    select role into linked_role from public.applications
      where id = draft.application_id and user_id = actor and squad_ids @> array[target_squad];
    if not found then raise insufficient_privilege; end if;
  end if;
  draft.company := nullif(btrim(draft.company), '');
  draft.role := coalesce(nullif(btrim(draft.role), ''), linked_role);
  if draft.company is null or draft.role is null then
    raise exception 'INTERVIEW_COMPANY_AND_ROLE_REQUIRED' using errcode = '22023';
  end if;

  insert into public.interviews(user_id, squad_ids, shared_squad_ids, application_id, company, role,
    interview_date, interview_time, round, outcome, prep, reminder_at, notes)
  values (actor, array[target_squad], array[target_squad], draft.application_id, draft.company, draft.role,
    draft.interview_date, draft.interview_time, draft.round, coalesce(draft.outcome, 'pending'),
    draft.prep, draft.reminder_at, coalesce(draft.notes, '{}'::jsonb)) returning * into saved;
  awarded := public.award_membership_log_xp(target_squad, saved.id, 'interview', local_zone);

  insert into public.activity_feed (squad_id, actor_id, type, message)
    values (target_squad, actor, 'interview_logged',
      format('%s got an interview for %s at %s! 🎉', actor_name, saved.role, saved.company));

  return jsonb_build_object('interview', to_jsonb(saved), 'xp', awarded);
end;
$$;

update public.squad_catalog set title = 'Mock Interview Quest' where template_key = 'S4_MOCK_INTERVIEW';
update public.squad_catalog set
  description = 'Log your first real interview and save anything you want to remember for next time.',
  evidence_type = 'log_count', log_kind = 'interview'
where template_key = 'S4_REAL_INTERVIEW';

-- The guard runs ahead of the existing proof and XP trigger.
create or replace function public.check_mock_interview_prerequisite()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if new.template_key <> 'S4_REAL_INTERVIEW' then return new; end if;

  new.evidence_type := 'log_count';
  new.log_kind := 'interview';
  if tg_op = 'UPDATE' and old.status = 'completed' then return new; end if;
  if new.status = 'completed' and tg_op = 'INSERT' then raise exception 'MISSION_PROOF_REQUIRED'; end if;
  if new.status <> 'locked' and not exists (
    select 1 from public.user_missions mock
    where mock.user_id = new.user_id and mock.squad_id = new.squad_id
      and mock.template_key = 'S4_MOCK_INTERVIEW' and mock.status = 'completed'
  ) then
    if new.status = 'completed' then raise exception 'MOCK_INTERVIEW_REQUIRED'; end if;
    new.status := 'locked';
  end if;
  return new;
end;
$$;

drop trigger if exists rq_before_real_interview on public.user_missions;
create trigger rq_before_real_interview before insert or update of status, evidence_type, log_kind, template_key
  on public.user_missions for each row execute function public.check_mock_interview_prerequisite();

delete from public.confirmation_requests r using public.user_missions m
where r.user_mission_id = m.id and m.template_key = 'S4_REAL_INTERVIEW' and r.status = 'pending';

update public.user_missions set title = 'Mock Interview Quest' where template_key = 'S4_MOCK_INTERVIEW';
update public.user_missions m set
  description = 'Log your first real interview and save anything you want to remember for next time.',
  evidence_type = 'log_count',
  log_kind = 'interview',
  status = case when m.status = 'completed' then 'completed'
    when exists (
      select 1 from public.user_missions mock
      where mock.user_id = m.user_id and mock.squad_id = m.squad_id
        and mock.template_key = 'S4_MOCK_INTERVIEW' and mock.status = 'completed'
    ) then 'available' else 'locked' end
where m.template_key = 'S4_REAL_INTERVIEW';

commit;

-- Adds private briefs and structured feedback for Mock Interview Quest.
begin;

create table if not exists public.mock_interview_reviews (
  request_id uuid primary key references public.confirmation_requests(id) on delete cascade,
  brief jsonb,
  feedback jsonb
);

alter table public.mock_interview_reviews enable row level security;
revoke all on public.mock_interview_reviews from public, anon, authenticated;

-- Keep the public approval row for Realtime and XP. Mock payloads use the private RPCs.
create or replace function public.guard_mock_interview_request()
returns trigger language plpgsql set search_path = '' as $$
begin
  if current_user in ('authenticated', 'anon') and exists (
    select 1 from public.user_missions m where m.id = new.user_mission_id and m.template_key = 'S4_MOCK_INTERVIEW'
  ) then
    raise insufficient_privilege using message = 'USE_MOCK_INTERVIEW_REVIEW';
  end if;
  return new;
end;
$$;

drop trigger if exists rq_guard_mock_interview_request on public.confirmation_requests;
create trigger rq_guard_mock_interview_request before insert or update on public.confirmation_requests
  for each row execute function public.guard_mock_interview_request();

create or replace function public.send_mock_interview_brief(mission_id uuid, squadmate_id uuid, brief jsonb)
returns uuid language plpgsql security definer set search_path = '' as $$
declare
  actor uuid := auth.uid();
  target_squad uuid;
  applicant text;
  request_key uuid;
  company text := nullif(btrim(brief->>'company'), '');
  role_title text := nullif(btrim(brief->>'role'), '');
  interview_type text := brief->>'type';
  jd text := nullif(btrim(brief->>'jobUrl'), '');
  topics jsonb := coalesce(brief->'topics', '[]'::jsonb);
  note_text text := coalesce(btrim(brief->>'note'), '');
begin
  -- Use the same squad lock as member removal so a new request cannot miss cancellation.
  select s.id into target_squad
    from public.squads s join public.user_missions m on m.squad_id = s.id
    where m.id = mission_id and m.user_id = actor and m.template_key = 'S4_MOCK_INTERVIEW'
      and s.archived_at is null
    for no key update of s;
  if not found or not public.in_active_squad(target_squad) then
    raise insufficient_privilege using message = 'MOCK_MISSION_UNAVAILABLE';
  end if;

  select coalesce(nullif(btrim(p.display_name), ''), 'A squadmate') into applicant
    from public.user_missions m join public.profiles p on p.id = m.user_id
    where m.id = mission_id and m.user_id = actor and m.squad_id = target_squad
      and m.squad_id = p.squad_id and m.template_key = 'S4_MOCK_INTERVIEW' and m.status = 'available'
    for update of m;
  if not found then raise insufficient_privilege using message = 'MOCK_MISSION_UNAVAILABLE'; end if;

  if squadmate_id = actor or not exists (
    select 1 from public.squad_members s join public.profiles p on p.id = s.user_id
    where s.squad_id = target_squad and s.user_id = squadmate_id and not p.is_bot
  ) then
    raise insufficient_privilege using message = 'MOCK_SQUADMATE_UNAVAILABLE';
  end if;

  if company is null or role_title is null or interview_type is null
    or interview_type not in ('behavioral', 'case', 'technical', 'product_sense', 'mixed')
    or char_length(note_text) > 280
    or jsonb_typeof(topics) <> 'array'
    or (jd is not null and (
      jd !~ '^https://(\[[0-9a-fA-F:.]+\]|[[:alnum:]][[:alnum:]._-]*)(:[0-9]+)?([/?#][^[:space:]]*)?$'
      or position(chr(92) in jd) > 0
    )) then
    raise exception 'INVALID_INTERVIEW_BRIEF' using errcode = '22023';
  end if;
  if jsonb_array_length(topics) > 3 or exists (
    select 1 from jsonb_array_elements(topics) as items(topic) where jsonb_typeof(topic) <> 'string'
  ) then
    raise exception 'INVALID_INTERVIEW_BRIEF' using errcode = '22023';
  end if;

  insert into public.confirmation_requests (squad_id, user_mission_id, requester_id, reviewer_id)
    values (target_squad, mission_id, actor, squadmate_id) returning id into request_key;
  insert into public.mock_interview_reviews (request_id, brief)
    values (request_key, jsonb_build_object('company', company, 'role', role_title, 'type', interview_type,
      'jobUrl', jd, 'topics', topics, 'note', note_text));

  insert into public.activity_feed (squad_id, actor_id, type, message)
    values (target_squad, actor, 'approval_requested', format('%s sent a mock interview brief.', applicant));
  return request_key;
end;
$$;

create or replace function public.get_mock_interview_review(request_id uuid)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare
  actor uuid := auth.uid();
  review jsonb;
begin
  select jsonb_build_object('brief', details.brief,
    'feedback', case when r.requester_id = actor then details.feedback end)
    into review
    from public.confirmation_requests r
    join public.user_missions m on m.id = r.user_mission_id
    left join public.mock_interview_reviews details on details.request_id = r.id
    where r.id = get_mock_interview_review.request_id and m.template_key = 'S4_MOCK_INTERVIEW'
      and (r.requester_id = actor or (r.reviewer_id = actor and public.in_active_squad(r.squad_id)));
  if not found then raise insufficient_privilege; end if;
  return review;
end;
$$;

create or replace function public.submit_mock_interview_feedback(request_id uuid, feedback jsonb)
returns void language plpgsql security definer set search_path = '' as $$
declare
  actor uuid := auth.uid();
  review public.confirmation_requests;
  strongest text := nullif(btrim(feedback->>'strongestAnswer'), '');
  improvement text := nullif(btrim(feedback->>'improvement'), '');
  score_number numeric;
  note_text text := coalesce(btrim(feedback->>'comment'), '');
  reviewer_name text;
begin
  select r.* into review
    from public.confirmation_requests r join public.user_missions m on m.id = r.user_mission_id
    where r.id = submit_mock_interview_feedback.request_id and r.reviewer_id = actor
      and r.status = 'pending' and m.status = 'pending_approval' and m.template_key = 'S4_MOCK_INTERVIEW'
    for update of r;
  if not found or not public.in_active_squad(review.squad_id) then
    raise insufficient_privilege using message = 'MOCK_REQUEST_UNAVAILABLE';
  end if;

  if strongest is null or improvement is null or jsonb_typeof(feedback->'score') is distinct from 'number' then
    raise exception 'INVALID_MOCK_FEEDBACK' using errcode = '22023';
  end if;
  score_number := (feedback->>'score')::numeric;
  if score_number < 1 or score_number > 5 or score_number <> trunc(score_number) then
    raise exception 'INVALID_MOCK_FEEDBACK' using errcode = '22023';
  end if;

  -- The upsert also supports a pending request created before briefs were introduced.
  insert into public.mock_interview_reviews (request_id, feedback)
    values (review.id, jsonb_build_object('strongestAnswer', strongest, 'improvement', improvement,
      'score', score_number::int, 'comment', note_text))
    on conflict on constraint mock_interview_reviews_pkey do update set feedback = excluded.feedback;

  update public.confirmation_requests set status = 'approved', comment = 'Mock feedback submitted.'
    where id = review.id;

  select coalesce(nullif(btrim(display_name), ''), 'A squadmate') into reviewer_name
    from public.profiles where id = actor;
  insert into public.activity_feed (squad_id, actor_id, type, message)
    values (review.squad_id, actor, 'approved', format('%s sent private mock interview feedback.', reviewer_name));
end;
$$;

revoke all on function public.send_mock_interview_brief(uuid, uuid, jsonb),
  public.get_mock_interview_review(uuid), public.submit_mock_interview_feedback(uuid, jsonb) from public, anon, authenticated;
grant execute on function public.send_mock_interview_brief(uuid, uuid, jsonb),
  public.get_mock_interview_review(uuid), public.submit_mock_interview_feedback(uuid, jsonb) to authenticated;

commit;

-- ============================================================================
-- Merge bridge (squad_matters -> main, merged with sas_changes): sas_changes'
-- rewrite above moved most client access behind RPCs and dropped the direct
-- table GRANTs main's "Fix: grant base table privileges to authenticated"
-- commit had added. These repo functions still call these tables directly
-- (missionsRepo.ts, badgesRepo.ts, xpRepo.ts, logsRepo.ts) and were never
-- converted to RPCs on either branch, so the grants must stay.
-- ============================================================================
grant select, insert, update on public.user_missions to authenticated;
grant select, insert, update on public.evidence to authenticated;
grant select, insert on public.user_badges to authenticated;
grant select on public.xp_events to authenticated;
grant select, insert on public.activity_feed to authenticated;
grant select on public.coffee_chats to authenticated;
grant select on public.interviews to authenticated;

-- ============================================================================
-- 7. Nudge & Cheer: in-app squad encouragements (docs/02 §4.13, docs/03 Squad tab)
-- supabase/migrations/20261130_squad_encouragements.sql folded in below.
-- ============================================================================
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

-- Client-side activity_feed inserts (xpRepo.postActivityFeedItem) stay off the 'cheer' type
-- — only send_encouragement() may post it, the same pattern already used for 'raid_complete'.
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

-- ============================================================================
-- 8. Shared job leads (docs/02 §4.15, docs/03 Squad tab, docs/04 §4 REC_GET_REFERRALS)
-- supabase/migrations/20261201_shared_job_leads.sql folded in below.
-- ============================================================================
-- Shared job leads: a squad-wide board of job leads, "I'm interested" toggles, and
-- referrals a poster can mark for interested squadmates. A referral also counts toward the
-- receiver's REC_GET_REFERRALS mission (docs/04 §4), as an alternate to the existing
-- squadmate-approval proof path, not a replacement for it.
begin;

create table if not exists public.squad_leads (
  id uuid primary key default gen_random_uuid(),
  squad_id uuid not null references public.squads(id),
  poster_id uuid not null references public.profiles(id),
  company text not null check (char_length(btrim(company)) between 1 and 120),
  role text not null check (char_length(btrim(role)) between 1 and 120),
  job_url text check (job_url is null or job_url ~ '^https://[^ /]+'),
  note text check (note is null or char_length(btrim(note)) <= 200),
  can_refer boolean not null default false,
  created_at timestamptz not null default now(),
  deleted_at timestamptz
);
create index if not exists squad_leads_squad_idx on public.squad_leads(squad_id, created_at desc);

create table if not exists public.lead_interests (
  lead_id uuid not null references public.squad_leads(id),
  member_id uuid not null references public.profiles(id),
  created_at timestamptz not null default now(),
  primary key (lead_id, member_id)
);

create table if not exists public.lead_referrals (
  id uuid primary key default gen_random_uuid(),
  lead_id uuid not null references public.squad_leads(id),
  member_id uuid not null references public.profiles(id),
  poster_id uuid not null references public.profiles(id),
  created_at timestamptz not null default now(),
  unique (lead_id, member_id),
  check (member_id <> poster_id)
);
create index if not exists lead_referrals_member_idx on public.lead_referrals(member_id, created_at);

alter table public.squad_leads enable row level security;
alter table public.lead_interests enable row level security;
alter table public.lead_referrals enable row level security;
revoke all on public.squad_leads, public.lead_interests, public.lead_referrals from public, anon, authenticated;
grant select, insert, update on public.squad_leads to authenticated;
grant select, insert, delete on public.lead_interests to authenticated;
-- No insert/update/delete grant on lead_referrals: every row is written by mark_referral()
-- below, which does the cross-row checks (poster-only, can_refer, not-self, uniqueness)
-- that a plain RLS policy can't express cleanly — same reasoning as send_encouragement().
grant select on public.lead_referrals to authenticated;

drop policy if exists squad_leads_select on public.squad_leads;
create policy squad_leads_select on public.squad_leads for select to authenticated
  using (public.in_active_squad(squad_id));

drop policy if exists squad_leads_insert on public.squad_leads;
create policy squad_leads_insert on public.squad_leads for insert to authenticated
  with check (poster_id = auth.uid() and public.in_active_squad(squad_id));

drop policy if exists squad_leads_update on public.squad_leads;
create policy squad_leads_update on public.squad_leads for update to authenticated
  using (poster_id = auth.uid())
  with check (poster_id = auth.uid());

-- The update policy above only checks WHO may update a lead, not WHICH columns — this
-- trigger pins every column except deleted_at to its old value, so the poster's own
-- "delete my lead" update can never also rewrite the company/role/can_refer/etc. Same
-- pattern as squad_encouragements' read_at lock.
create or replace function public.lock_lead_fields()
returns trigger language plpgsql set search_path = '' as $$
begin
  new.squad_id := old.squad_id;
  new.poster_id := old.poster_id;
  new.company := old.company;
  new.role := old.role;
  new.job_url := old.job_url;
  new.note := old.note;
  new.can_refer := old.can_refer;
  new.created_at := old.created_at;
  return new;
end;
$$;
drop trigger if exists rq_lock_lead_fields on public.squad_leads;
create trigger rq_lock_lead_fields before update on public.squad_leads
  for each row execute function public.lock_lead_fields();

drop policy if exists lead_interests_select on public.lead_interests;
create policy lead_interests_select on public.lead_interests for select to authenticated
  using (exists (select 1 from public.squad_leads l where l.id = lead_id and public.in_active_squad(l.squad_id)));

drop policy if exists lead_interests_insert on public.lead_interests;
create policy lead_interests_insert on public.lead_interests for insert to authenticated
  with check (member_id = auth.uid() and exists (
    select 1 from public.squad_leads l where l.id = lead_id and l.deleted_at is null
      and public.in_active_squad(l.squad_id)
  ));

drop policy if exists lead_interests_delete on public.lead_interests;
create policy lead_interests_delete on public.lead_interests for delete to authenticated
  using (member_id = auth.uid());

drop policy if exists lead_referrals_select on public.lead_referrals;
create policy lead_referrals_select on public.lead_referrals for select to authenticated
  using (member_id = auth.uid() or poster_id = auth.uid()
    or exists (select 1 from public.squad_leads l where l.id = lead_id and public.in_active_squad(l.squad_id)));

drop policy if exists activity_feed_reserve_referral on public.activity_feed;
create policy activity_feed_reserve_referral on public.activity_feed as restrictive for insert
  with check (type <> 'referral_sent');

-- Marks one referral on the caller's own lead for `member`. Enforces, server-side, every
-- rule the UI also checks: only the poster can mark a referral on their own lead, the lead
-- must still allow referrals, a member can't refer themselves, and both people must be in
-- that squad. Idempotent per (lead, member) — a retried call returns the existing row
-- instead of erroring or double-paying. Pays the poster's own +15 XP, capped at 3 per local
-- day (one xp_events row per referral, id = the referral's own id). `local_zone` is the
-- caller's IANA timezone, same pattern as send_encouragement()/my_streak_snapshot().
--
-- Adapted for the membership_progress model: the poster's XP/level now live per (user_id,
-- squad_id) in membership_progress rather than on profiles, so the credit is scoped to the
-- lead's own squad — same pattern as capture_squad_mission_credit()'s XP step below.
create or replace function public.mark_referral(target_lead uuid, member uuid, local_zone text)
returns public.lead_referrals
language plpgsql security definer set search_path = '' as $$
declare
  actor uuid := auth.uid();
  lead_row public.squad_leads;
  poster_name text;
  member_name text;
  today date;
  rewarded_today int;
  total int;
  result public.lead_referrals;
begin
  if actor is null then raise insufficient_privilege; end if;
  if local_zone is null or not exists (select 1 from pg_catalog.pg_timezone_names where name = local_zone) then
    raise exception 'INVALID_TIMEZONE';
  end if;
  select * into lead_row from public.squad_leads where id = target_lead for update;
  if not found or lead_row.deleted_at is not null then raise exception 'LEAD_NOT_FOUND'; end if;
  if lead_row.poster_id <> actor then raise exception 'NOT_LEAD_POSTER'; end if;
  if not lead_row.can_refer then raise exception 'LEAD_CANNOT_REFER'; end if;
  if member = actor then raise exception 'CANNOT_REFER_SELF'; end if;
  if not public.in_active_squad(lead_row.squad_id) then raise exception 'NOT_IN_SQUAD'; end if;
  if not exists (select 1 from public.squad_members where squad_id = lead_row.squad_id and user_id = member) then
    raise exception 'MEMBER_NOT_IN_SQUAD';
  end if;

  insert into public.lead_referrals(lead_id, member_id, poster_id)
  values (target_lead, member, actor)
  on conflict (lead_id, member_id) do nothing
  returning * into result;

  if result.id is null then
    -- Already marked earlier — idempotent no-op, no duplicate XP or feed post.
    select * into result from public.lead_referrals where lead_id = target_lead and member_id = member;
    return result;
  end if;

  today := (clock_timestamp() at time zone local_zone)::date;
  select count(*) into rewarded_today from public.xp_events
    where user_id = actor and reason = 'Marked a referral sent'
      and (created_at at time zone local_zone)::date = today;
  if rewarded_today < 3 then
    perform 1 from public.membership_progress where user_id = actor and squad_id = lead_row.squad_id
      and archived_at is null for no key update;
    if found then
      insert into public.xp_events(id, user_id, squad_id, amount, reason)
        values (result.id, actor, lead_row.squad_id, 15, 'Marked a referral sent');
      select coalesce(sum(amount), 0)::int into total from public.xp_events
        where user_id = actor and squad_id = lead_row.squad_id;
      update public.membership_progress set
        xp_total = greatest(0, total + legacy_xp_adjustment),
        level = public.level_for_xp(greatest(0, total + legacy_xp_adjustment))
      where user_id = actor and squad_id = lead_row.squad_id;
    end if;
  end if;

  select display_name into poster_name from public.profiles where id = actor;
  select display_name into member_name from public.profiles where id = member;
  insert into public.activity_feed(squad_id, actor_id, type, message)
  values (lead_row.squad_id, actor, 'referral_sent', coalesce(nullif(btrim(poster_name), ''), 'A squadmate')
    || ' referred ' || coalesce(nullif(btrim(member_name), ''), 'a squadmate') || ' to ' || lead_row.company);

  return result;
end;
$$;

revoke all on function public.mark_referral(uuid, uuid, text) from public, anon, authenticated;
grant execute on function public.mark_referral(uuid, uuid, text) to authenticated;

do $$
begin
  if not exists (
    select 1 from pg_publication_tables
    where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'squad_leads'
  ) then
    alter publication supabase_realtime add table public.squad_leads;
  end if;
  if not exists (
    select 1 from pg_publication_tables
    where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'lead_interests'
  ) then
    alter publication supabase_realtime add table public.lead_interests;
  end if;
  if not exists (
    select 1 from pg_publication_tables
    where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'lead_referrals'
  ) then
    alter publication supabase_realtime add table public.lead_referrals;
  end if;
end $$;

commit;

-- ============================================================================
-- 9. Reconcile activity_feed types and capture_squad_mission_credit() for
-- Shared Job Leads on top of the membership_progress model (sas_changes'
-- squad-scoped rewrite above didn't know about 'cheer'/'lead_shared'/
-- 'referral_sent', or that REC_GET_REFERRALS now has a second proof path).
-- ============================================================================
begin;

-- Preserve historical feed types on replay while restricting new writes (same pattern
-- sas_changes used above) — union of every type either branch's features write.
alter table public.activity_feed drop constraint if exists activity_feed_type_check;
alter table public.activity_feed add constraint activity_feed_type_check check (type in (
  'mission_completed', 'badge_earned', 'level_up', 'approval_requested',
  'approved', 'rejected', 'joined_squad', 'application_logged', 'raid_complete',
  'interview_logged', 'cheer', 'lead_shared', 'referral_sent'
)) not valid;

do $$
begin
  alter table public.activity_feed validate constraint activity_feed_type_check;
exception when check_violation then
  raise notice 'Existing activity feed rows were preserved. New writes still require an allowed feed type.';
end;
$$;

-- Final, authoritative redefinition: sas_changes' latest version (log-duplicate-aware,
-- squad-scoped) plus main's REC_GET_REFERRALS alternate proof path. Shared job leads give
-- that mission a second, equally valid proof: 2+ referrals received in this mission's own
-- squad at/after the mission's own creation (docs/04 §2's "recommended missions count only
-- entries created after the mission was created" rule), instead of the usual evidence row +
-- confirmation_requests approval. Everything else is unchanged — the usual squadmate-
-- approval flow still works for this mission too, this is an "or", not a replacement.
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
  referral_proof_ok boolean := false;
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

  if new.template_key = 'REC_GET_REFERRALS' then
    referral_proof_ok := (select count(*) from public.lead_referrals r
      join public.squad_leads l on l.id = r.lead_id
      where r.member_id = new.user_id and l.squad_id = new.squad_id and r.created_at >= new.created_at) >= 2;
  end if;

  if referral_proof_ok then
    completion_time := clock_timestamp();
  else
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

commit;

-- Adds private reminders for pending squad requests and optional reviewer push delivery.
begin;

-- Realtime DELETE records can expose the primary key. Use independent opaque keys
-- so those records cannot identify a shared confirmation request.
create table if not exists public.request_nudge_state (
  id uuid primary key default gen_random_uuid(),
  request_id uuid not null unique references public.confirmation_requests(id) on delete cascade,
  squad_id uuid not null references public.squads(id),
  requester_id uuid not null references public.profiles(id),
  nudge_count smallint not null check (nudge_count between 1 and 3),
  last_at timestamptz not null
);

create table if not exists public.request_nudge_notices (
  id uuid primary key,
  request_id uuid not null unique references public.confirmation_requests(id) on delete cascade,
  squad_id uuid not null references public.squads(id),
  reviewer_id uuid not null references public.profiles(id),
  message text not null,
  sent_at timestamptz not null,
  seen_at timestamptz
);

create index if not exists request_nudge_state_requester_idx on public.request_nudge_state(requester_id, squad_id);
create index if not exists request_nudge_notices_reviewer_idx on public.request_nudge_notices(reviewer_id, squad_id, sent_at desc);

create table if not exists public.request_nudge_push_devices (
  token text primary key,
  user_id uuid not null references public.profiles(id) on delete cascade,
  session_id uuid not null
);

create index if not exists request_nudge_push_devices_user_idx on public.request_nudge_push_devices(user_id);

alter table public.request_nudge_state enable row level security;
alter table public.request_nudge_notices enable row level security;
alter table public.request_nudge_push_devices enable row level security;

revoke all on public.request_nudge_state, public.request_nudge_notices, public.request_nudge_push_devices from public, anon, authenticated;
grant select on public.request_nudge_state, public.request_nudge_notices to authenticated;

drop policy if exists read_my_request_nudge_state on public.request_nudge_state;
create policy read_my_request_nudge_state on public.request_nudge_state for select to authenticated
  using (requester_id = auth.uid() and public.in_active_squad(squad_id) and exists (
    select 1 from public.confirmation_requests r where r.id = request_nudge_state.request_id and r.status = 'pending'
  ));

drop policy if exists read_my_request_nudge_notice on public.request_nudge_notices;
create policy read_my_request_nudge_notice on public.request_nudge_notices for select to authenticated
  using (reviewer_id = auth.uid() and public.in_active_squad(squad_id) and exists (
    select 1 from public.confirmation_requests r where r.id = request_nudge_notices.request_id and r.status = 'pending'
  ));

do $$
declare
  relation text;
begin
  foreach relation in array array['request_nudge_state', 'request_nudge_notices'] loop
    if not exists (select 1 from pg_publication_tables where pubname = 'supabase_realtime'
      and schemaname = 'public' and tablename = relation) then
      execute format('alter publication supabase_realtime add table public.%I', relation);
    end if;
  end loop;
end;
$$;

create or replace function public.set_request_nudge_device(device_token text, enabled boolean)
returns void language plpgsql security definer set search_path = '' as $$
declare
  actor uuid := auth.uid();
  login_session uuid := (nullif(current_setting('request.jwt.claims', true), '')::jsonb->>'session_id')::uuid;
begin
  if actor is null then raise insufficient_privilege; end if;
  if enabled is not true then
    delete from public.request_nudge_push_devices where token = device_token and user_id = actor;
    return;
  end if;
  if device_token is null or device_token !~ '^(ExponentPushToken|ExpoPushToken)\[[a-zA-Z0-9_-]{1,200}\]$' or login_session is null then
    raise invalid_parameter_value using message = 'INVALID_NUDGE_DEVICE';
  end if;
  if not exists (select 1 from auth.sessions s where s.id = login_session and s.user_id = actor) then
    raise insufficient_privilege;
  end if;
  insert into public.request_nudge_push_devices(token, user_id, session_id) values (device_token, actor, login_session)
    on conflict (token) do update set user_id = excluded.user_id, session_id = excluded.session_id;
end;
$$;

-- Delivery is optional. A hosted project must enable pg_net, protect its queue and
-- response tables, and store a secured Expo access token in Vault before sending.
create or replace function public.queue_request_nudge_push(notice public.request_nudge_notices)
returns void language plpgsql security definer set search_path = '' as $$
declare
  expo_access_token text;
  payload jsonb;
begin
  if to_regclass('vault.decrypted_secrets') is null or to_regclass('auth.sessions') is null
    or to_regclass('net.http_request_queue') is null or to_regclass('net._http_response') is null then return; end if;
  if has_table_privilege('authenticated', 'net.http_request_queue', 'SELECT')
    or has_table_privilege('anon', 'net.http_request_queue', 'SELECT')
    or has_table_privilege('authenticated', 'net._http_response', 'SELECT')
    or has_table_privilege('anon', 'net._http_response', 'SELECT')
    or has_table_privilege('authenticated', 'vault.decrypted_secrets', 'SELECT')
    or has_table_privilege('anon', 'vault.decrypted_secrets', 'SELECT') then return; end if;

  execute 'select decrypted_secret from vault.decrypted_secrets where name = $1 limit 1'
    into expo_access_token using 'request_nudge_expo_access_token';
  if nullif(expo_access_token, '') is null then return; end if;

  select jsonb_agg(jsonb_build_object(
    'to', d.token,
    'title', 'Recruiting Quest',
    'body', 'A squadmate sent you a gentle reminder about a pending request.',
    'channelId', 'coffee-chat-follow-ups',
    'collapseId', notice.request_id,
    'tag', notice.request_id,
    'ttl', 3600,
    'data', jsonb_build_object('kind', 'request-nudge', 'userId', notice.reviewer_id,
      'requestId', notice.request_id, 'noticeId', notice.id)
  )) into payload
  from public.request_nudge_push_devices d join auth.sessions s on s.id = d.session_id and s.user_id = d.user_id
  where d.user_id = notice.reviewer_id and (s.not_after is null or s.not_after > clock_timestamp());

  if payload is null then return; end if;

  execute 'select net.http_post(url := $1, body := $2, headers := $3)'
    using 'https://exp.host/--/api/v2/push/send', payload,
      jsonb_build_object('Content-Type', 'application/json', 'Authorization', 'Bearer ' || expo_access_token);
exception when others then
  -- A push scheduling problem leaves the in-app notification and cooldown intact.
  raise log 'Request nudge push could not be queued (SQLSTATE %)', sqlstate;
end;
$$;

create or replace function public.send_request_nudge(target_request uuid, target_squad uuid)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  actor uuid := auth.uid();
  request_row public.confirmation_requests;
  prior public.request_nudge_state;
  notice public.request_nudge_notices;
  actor_name text;
  mission_kind text;
  review_label text;
  nudged_at timestamptz;
  count_after integer;
begin
  -- Follow the existing squad lock order so member removal cannot race this send.
  perform 1 from public.squads s
    join public.confirmation_requests r on r.squad_id = s.id
    where s.id = target_squad and s.archived_at is null and r.id = target_request and r.requester_id = actor
    for no key update of s;
  if not found or not public.in_active_squad(target_squad) then
    raise insufficient_privilege using message = 'REQUEST_NUDGE_UNAVAILABLE';
  end if;

  select r.* into request_row from public.confirmation_requests r
    where r.id = target_request and r.squad_id = target_squad and r.requester_id = actor and r.status = 'pending'
    for update of r;
  if not found or not exists (select 1 from public.squad_members
    where squad_id = target_squad and user_id = request_row.reviewer_id) then
    raise insufficient_privilege using message = 'REQUEST_NUDGE_UNAVAILABLE';
  end if;

  nudged_at := clock_timestamp();
  select * into prior from public.request_nudge_state where request_id = target_request;
  if prior.nudge_count >= 3 or prior.last_at + interval '24 hours' > nudged_at then
    return jsonb_build_object('count', prior.nudge_count, 'lastAt', prior.last_at);
  end if;

  count_after := coalesce(prior.nudge_count, 0) + 1;
  select coalesce(nullif(btrim(display_name), ''), 'A squadmate') into actor_name from public.profiles where id = actor;
  select template_key into mission_kind from public.user_missions where id = request_row.user_mission_id;
  review_label := case mission_kind
    when 'S1_RESUME_FEEDBACK' then 'résumé review'
    when 'S4_MOCK_INTERVIEW' then 'mock interview feedback'
    else 'review'
  end;

  insert into public.request_nudge_state(request_id, squad_id, requester_id, nudge_count, last_at)
    values(target_request, target_squad, actor, count_after, nudged_at)
    on conflict (request_id) do update set nudge_count = excluded.nudge_count, last_at = excluded.last_at;

  insert into public.request_nudge_notices(request_id, id, squad_id, reviewer_id, message, sent_at)
    values(target_request, gen_random_uuid(), target_squad, request_row.reviewer_id,
      format('Gentle nudge: %s is still waiting on your %s. When you have a moment.', actor_name, review_label), nudged_at)
    on conflict (request_id) do update set id = excluded.id, message = excluded.message,
      reviewer_id = excluded.reviewer_id, sent_at = excluded.sent_at, seen_at = null
    returning * into notice;

  perform public.queue_request_nudge_push(notice);
  return jsonb_build_object('count', count_after, 'lastAt', nudged_at);
end;
$$;

create or replace function public.see_request_nudge(notice_id uuid)
returns void language sql security definer set search_path = '' as $$
  update public.request_nudge_notices n set seen_at = clock_timestamp()
  where n.id = notice_id and n.reviewer_id = auth.uid() and n.seen_at is null and public.in_active_squad(n.squad_id);
$$;

revoke all on function public.queue_request_nudge_push(public.request_nudge_notices),
  public.send_request_nudge(uuid, uuid), public.see_request_nudge(uuid),
  public.set_request_nudge_device(text, boolean) from public, anon, authenticated;
grant execute on function public.send_request_nudge(uuid, uuid), public.see_request_nudge(uuid),
  public.set_request_nudge_device(text, boolean) to authenticated;

commit;

-- Adds squad-only sponsorship reports, confirmations, and capped membership XP.
begin;

create or replace function public.sponsorship_company_key(company text)
returns text language sql immutable strict set search_path = '' as $$
  select lower(btrim(regexp_replace(company, '[[:space:]]+', ' ', 'g')));
$$;

create table if not exists public.sponsorship_reports (
  id uuid primary key default gen_random_uuid(),
  squad_id uuid not null references public.squads(id),
  company text not null check (char_length(btrim(company)) between 1 and 120),
  company_key text generated always as (public.sponsorship_company_key(company)) stored,
  role_type text check (char_length(role_type) <= 120),
  reported_by uuid not null references public.profiles(id),
  sponsors text not null check (sponsors in ('yes', 'no', 'unsure')),
  visa_types text[] not null default '{}' check (visa_types <@ array['cpt', 'opt', 'stem_opt', 'h1b', 'other']::text[]
    and array_position(visa_types, null) is null),
  evidence_type text not null check (evidence_type in ('job_posting', 'recruiter', 'employee', 'past_hires', 'public_data', 'other')),
  evidence_note text not null default '' check (char_length(evidence_note) <= 280
    and (evidence_type <> 'other' or btrim(evidence_note) <> '')),
  evidence_link text check (evidence_link ~ '^https://(\[[0-9a-fA-F:.]+\]|[[:alnum:]][[:alnum:]._-]*)(:[0-9]+)?([/?#][^[:space:]]*)?$'
    and position(chr(92) in evidence_link) = 0),
  report_date date not null,
  show_name boolean not null default false,
  created_at timestamptz not null default clock_timestamp(),
  xp_awarded smallint not null default 0 check (xp_awarded in (0, 15)),
  award_zone text,
  check ((xp_awarded = 0) = (award_zone is null))
);

create table if not exists public.sponsorship_confirmations (
  report_id uuid not null references public.sponsorship_reports(id) on delete cascade,
  user_id uuid not null references public.profiles(id),
  created_at timestamptz not null default clock_timestamp(),
  xp_awarded smallint not null default 0 check (xp_awarded in (0, 5)),
  award_zone text,
  check ((xp_awarded = 0) = (award_zone is null)),
  primary key (report_id, user_id)
);

create index if not exists sponsorship_reports_squad_company_idx on public.sponsorship_reports(squad_id, company_key);
create index if not exists sponsorship_reports_awards_idx on public.sponsorship_reports(reported_by, squad_id) where xp_awarded > 0;
create index if not exists sponsorship_confirmations_awards_idx on public.sponsorship_confirmations(user_id) where xp_awarded > 0;

alter table public.sponsorship_reports enable row level security;
alter table public.sponsorship_confirmations enable row level security;
revoke all on public.sponsorship_reports, public.sponsorship_confirmations from public, anon, authenticated;

-- Project identities only when the reporter explicitly opted in (or is reading their own row).
create or replace function public.list_sponsorship_reports(target_squad uuid, target_company text default null)
returns table (
  id uuid, squad_id uuid, company text, role_type text, reported_by uuid, reporter_name text,
  sponsors text, visa_types text[], evidence_type text, evidence_note text, evidence_link text, report_date date,
  show_name boolean, created_at timestamptz, confirmation_count integer, confirmed_by_me boolean, is_mine boolean
)
language sql stable security definer set search_path = '' as $$
  select r.id, r.squad_id, r.company, r.role_type,
    case when r.show_name or r.reported_by = auth.uid() then r.reported_by end,
    case when r.show_name then nullif(btrim(p.display_name), '') end,
    r.sponsors, r.visa_types, r.evidence_type, r.evidence_note, r.evidence_link, r.report_date,
    r.show_name, r.created_at, c.total, c.mine, r.reported_by = auth.uid()
  from public.sponsorship_reports r
  join public.profiles p on p.id = r.reported_by
  cross join lateral (
    select count(*)::int as total, coalesce(bool_or(user_id = auth.uid()), false) as mine
    from public.sponsorship_confirmations where report_id = r.id
  ) c
  where r.squad_id = target_squad and public.in_active_squad(target_squad)
    and (target_company is null or r.company_key = public.sponsorship_company_key(target_company))
  order by r.report_date desc, r.created_at desc, r.id;
$$;

create or replace function public.lock_sponsorship_membership(target_squad uuid, local_zone text)
returns void language plpgsql set search_path = '' as $$
begin
  if not public.in_active_squad(target_squad) then raise insufficient_privilege; end if;
  if not exists (select 1 from pg_timezone_names where name = local_zone) then
    raise invalid_parameter_value using message = 'INVALID_SPONSORSHIP_TIME_ZONE';
  end if;
  perform 1 from public.squads where id = target_squad and archived_at is null for no key update;
  if not found or not public.in_active_squad(target_squad) then raise insufficient_privilege; end if;
  perform 1 from public.membership_progress where squad_id = target_squad and user_id = auth.uid()
    and archived_at is null for no key update;
  if not found then raise insufficient_privilege; end if;
end;
$$;

-- Called with the member locked so report and confirmation awards share one atomic cap.
create or replace function public.award_sponsorship_xp(target_squad uuid, local_zone text, points int, at_time timestamptz)
returns table (awarded int, calendar_zone text) language plpgsql set search_path = '' as $$
declare
  actor uuid := auth.uid();
  awards int;
begin
  -- Keep the current award day in the zone that started it. A later day can use
  -- the new device zone, including when the member travels.
  with history as materialized (
    select r.created_at, r.award_zone from public.sponsorship_reports r
      where r.squad_id = target_squad and r.reported_by = actor and r.xp_awarded > 0
    union all
    select c.created_at, c.award_zone
    from public.sponsorship_confirmations c join public.sponsorship_reports r on r.id = c.report_id
      where r.squad_id = target_squad and c.user_id = actor and c.xp_awarded > 0
  ), latest as (
    select * from history order by created_at desc limit 1
  ), calendar as (
    select coalesce((select l.award_zone from latest l
      where (l.created_at at time zone l.award_zone)::date = (at_time at time zone l.award_zone)::date), local_zone) as zone
  )
  select cal.zone, count(h.created_at) into calendar_zone, awards
  from calendar cal left join history h
    on (h.created_at at time zone cal.zone)::date = (at_time at time zone cal.zone)::date
  group by cal.zone;

  awarded := 0;
  if awards < 3 then
    insert into public.xp_events(user_id, squad_id, amount, reason, shared, created_at)
      values (actor, target_squad, points, case points when 15 then 'Sponsorship: Shared a report'
        else 'Sponsorship: Confirmed a report' end, false, at_time);
    perform public.sync_my_xp(target_squad);
    awarded := points;
  end if;
  return next;
end;
$$;

create or replace function public.save_sponsorship_report(target_squad uuid, details jsonb, local_zone text)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  actor uuid := auth.uid();
  draft public.sponsorship_reports := jsonb_populate_record(null::public.sponsorship_reports, details);
  report_id uuid;
  at_time timestamptz;
  award int;
  used_zone text;
begin
  perform public.lock_sponsorship_membership(target_squad, local_zone);
  at_time := clock_timestamp();
  draft.company := btrim(regexp_replace(draft.company, '[[:space:]]+', ' ', 'g'));
  draft.role_type := nullif(btrim(draft.role_type), '');
  draft.evidence_note := coalesce(btrim(regexp_replace(draft.evidence_note, '^[[:space:]]+|[[:space:]]+$', '', 'g')), '');
  draft.evidence_link := nullif(btrim(draft.evidence_link), '');
  draft.show_name := coalesce(draft.show_name, false);
  draft.report_date := coalesce(draft.report_date, (at_time at time zone local_zone)::date);
  if nullif(draft.company, '') is null or draft.sponsors is null or draft.evidence_type is null
    or (draft.evidence_type = 'other' and draft.evidence_note = '')
    or draft.report_date > (at_time at time zone local_zone)::date
    or array_position(draft.visa_types, null) is not null
    or (draft.evidence_link is not null and (
      draft.evidence_link !~ '^https://(\[[0-9a-fA-F:.]+\]|[[:alnum:]][[:alnum:]._-]*)(:[0-9]+)?([/?#][^[:space:]]*)?$'
      or position(chr(92) in draft.evidence_link) > 0
    )) then
    raise invalid_parameter_value using message = 'INVALID_SPONSORSHIP_REPORT';
  end if;
  select coalesce(array_agg(distinct visa order by visa), '{}') into draft.visa_types from unnest(draft.visa_types) as types(visa);

  select r.id into report_id from public.sponsorship_reports r
    where r.squad_id = target_squad and r.reported_by = actor and r.company_key = public.sponsorship_company_key(draft.company)
      and r.role_type is not distinct from draft.role_type and r.sponsors = draft.sponsors and r.visa_types = draft.visa_types
      and r.evidence_type = draft.evidence_type and r.evidence_note = draft.evidence_note
      and r.evidence_link is not distinct from draft.evidence_link and r.report_date = draft.report_date
      and r.show_name = draft.show_name limit 1;
  if found then return jsonb_build_object('id', report_id, 'xp', 0, 'alreadySaved', true); end if;

  insert into public.sponsorship_reports(squad_id, company, role_type, reported_by, sponsors, visa_types,
    evidence_type, evidence_note, evidence_link, report_date, show_name, created_at)
  values (target_squad, draft.company, draft.role_type, actor, draft.sponsors, draft.visa_types,
    draft.evidence_type, draft.evidence_note, draft.evidence_link, draft.report_date, draft.show_name, at_time)
  returning id into report_id;

  select rewarded.awarded, rewarded.calendar_zone into award, used_zone
    from public.award_sponsorship_xp(target_squad, local_zone, 15, at_time) rewarded;
  if award > 0 then update public.sponsorship_reports set xp_awarded = award, award_zone = used_zone where id = report_id; end if;
  return jsonb_build_object('id', report_id, 'xp', award, 'alreadySaved', false);
end;
$$;

create or replace function public.confirm_sponsorship_report(target_squad uuid, target_report uuid, local_zone text)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  actor uuid := auth.uid();
  at_time timestamptz;
  award int;
  used_zone text;
begin
  perform public.lock_sponsorship_membership(target_squad, local_zone);
  if not exists (select 1 from public.sponsorship_reports where id = target_report and squad_id = target_squad
    and reported_by <> actor) then raise insufficient_privilege; end if;

  at_time := clock_timestamp();
  insert into public.sponsorship_confirmations(report_id, user_id, created_at)
    values (target_report, actor, at_time) on conflict do nothing;
  if not found then return jsonb_build_object('xp', 0, 'alreadySaved', true); end if;

  select rewarded.awarded, rewarded.calendar_zone into award, used_zone
    from public.award_sponsorship_xp(target_squad, local_zone, 5, at_time) rewarded;
  if award > 0 then update public.sponsorship_confirmations set xp_awarded = award, award_zone = used_zone
    where report_id = target_report and user_id = actor; end if;
  return jsonb_build_object('xp', award, 'alreadySaved', false);
end;
$$;

revoke all on function public.lock_sponsorship_membership(uuid, text), public.award_sponsorship_xp(uuid, text, int, timestamptz),
  public.list_sponsorship_reports(uuid, text), public.save_sponsorship_report(uuid, jsonb, text),
  public.confirm_sponsorship_report(uuid, uuid, text) from public, anon, authenticated;
grant execute on function public.list_sponsorship_reports(uuid, text), public.save_sponsorship_report(uuid, jsonb, text),
  public.confirm_sponsorship_report(uuid, uuid, text) to authenticated;

commit;
