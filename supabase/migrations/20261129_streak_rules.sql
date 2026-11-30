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
