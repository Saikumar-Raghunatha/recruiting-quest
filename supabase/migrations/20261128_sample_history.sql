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
    insert into public.applications (user_id, company, role, job_url, applied_on, status, created_at, updated_at)
    select actor, a.company, a.role, a.job_url, a.applied_on, a.status, a.created_at, a.created_at
    from jsonb_to_recordset(sample->'applications') as a(
      company text, role text, job_url text, applied_on date, status text, created_at timestamptz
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
