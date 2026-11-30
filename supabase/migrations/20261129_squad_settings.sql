-- Adds creator-managed squad capacity and Monday-effective weekly goals.
-- Apply after 20261127_weekly_raid.sql on an existing project.
begin;

alter table public.squads
  alter column max_size drop default,
  alter column weekly_raid_target drop default,
  drop constraint if exists squads_max_size_check,
  add constraint squads_max_size_check check (max_size >= 2);

drop policy if exists squads_update on public.squads;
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
  if squad_max_size is null or squad_max_size < 2 then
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

  select count(*) into member_count from profiles where squad_id = target_squad.id;

  if member_count >= target_squad.max_size then
    raise exception 'SQUAD_FULL:%', target_squad.max_size;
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
  if squad_max_size is null or squad_max_size < 2 then
    raise exception 'INVALID_MAX_SIZE';
  end if;
  if weekly_goal is not null and weekly_goal < 1 then
    raise exception 'INVALID_WEEKLY_GOAL';
  end if;

  select count(*) into member_count from public.profiles p where p.squad_id = squad.id;
  if squad_max_size < member_count then
    raise exception 'MAX_SIZE_BELOW_MEMBERS:%', member_count;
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

do $$
begin
  if not exists (
    select 1 from pg_publication_tables
    where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'squads'
  ) then
    alter publication supabase_realtime add table public.squads;
  end if;
end $$;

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
