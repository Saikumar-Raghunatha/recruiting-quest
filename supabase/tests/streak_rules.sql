-- Tests durable qualifying activity, timezone conversion, and the optional freeze.
begin;

do $$
declare
  timezone_user uuid := gen_random_uuid();
  freeze_user uuid := gen_random_uuid();
  today date := (clock_timestamp() at time zone 'UTC')::date;
  timezone_squad public.squads;
  freeze_squad public.squads;
  before_freeze jsonb;
  after_activity jsonb;
begin
  insert into public.profiles(id) values (timezone_user), (freeze_user);
  perform set_config('request.jwt.claim.sub', timezone_user::text, true);
  timezone_squad := public.create_squad('Timezone streak', 10, null);
  perform set_config('request.jwt.claim.sub', freeze_user::text, true);
  freeze_squad := public.create_squad('Freeze streak', 10, null);
  insert into public.applications(user_id, squad_ids, company, role, applied_on, created_at)
    values (timezone_user, array[timezone_squad.id], 'Timezone test', 'Analyst', date '2026-06-15', '2026-07-01T02:00:00Z');
  insert into public.interviews(user_id, squad_ids, company, interview_date, round, created_at)
    values (timezone_user, array[timezone_squad.id], 'Timezone test', date '2026-06-15', 'screen', '2026-07-01T02:05:00Z');
  insert into public.user_missions(user_id, squad_id, template_key, title, description, stage, evidence_type, difficulty,
      status, source, completed_at)
    values (timezone_user, timezone_squad.id, 'S1_UPLOAD_RESUME', 'Resume', 'Resume', 1, 'link', 1, 'completed', 'base', '2026-07-02T02:00:00Z');
  insert into public.xp_events(user_id, squad_id, reason, amount, created_at)
    values (timezone_user, timezone_squad.id, 'Reviewed a request', 15, '2026-07-03T02:00:00Z');

  set local role authenticated;
  perform set_config('request.jwt.claim.sub', timezone_user::text, true);
  if public.my_streak_snapshot(timezone_squad.id, 'America/Chicago')->'active_days'
    is distinct from '["2026-06-30","2026-07-01"]'::jsonb
    or public.my_streak_snapshot(timezone_squad.id, 'Asia/Tokyo')->'active_days'
      is distinct from '["2026-07-01","2026-07-02"]'::jsonb then
    raise exception 'activity did not use local completion and creation days';
  end if;
  reset role;

  insert into public.coffee_chats(user_id, squad_ids, person_name, company, chat_date, created_at)
    values (freeze_user, array[freeze_squad.id], 'Test contact', 'Test', today - 3, (today - 3)::timestamp at time zone 'UTC'),
           (freeze_user, array[freeze_squad.id], 'Test contact', 'Test', today - 2, (today - 2)::timestamp at time zone 'UTC');

  set local role authenticated;
  perform set_config('request.jwt.claim.sub', freeze_user::text, true);
  before_freeze := public.my_streak_snapshot(freeze_squad.id, 'UTC');
  perform public.use_my_streak_freeze(freeze_squad.id, 'UTC');
  if public.my_streak_snapshot(freeze_squad.id, 'UTC')->'active_days' is distinct from before_freeze->'active_days' then
    raise exception 'a freeze counted as an actual streak day';
  end if;
  begin
    perform public.use_my_streak_freeze(freeze_squad.id, 'UTC');
    raise exception 'the same freeze could be used again';
  exception when raise_exception then
    if sqlerrm <> 'STREAK_FREEZE_UNAVAILABLE' then raise; end if;
  end;
  begin
    perform public.sync_my_streak(freeze_squad.id, 'UTC', before_freeze, false);
    raise exception 'a stale streak replay could overwrite a freeze';
  exception when serialization_failure then null;
  end;

  reset role;
  insert into public.applications(user_id, squad_ids, company, role, applied_on, created_at)
    values (freeze_user, array[freeze_squad.id], 'Today test', 'Analyst', today - 3, today::timestamp at time zone 'UTC');
  set local role authenticated;
  after_activity := public.my_streak_snapshot(freeze_squad.id, 'UTC');
  if public.sync_my_streak(freeze_squad.id, 'UTC', after_activity, true) < 20 then
    raise exception 'the resumed daily run did not receive its milestone';
  end if;
  if public.sync_my_streak(freeze_squad.id, 'UTC', after_activity, true) <> 0 then
    raise exception 'the same streak milestone was awarded twice';
  end if;
  if (select daily_streak from public.membership_progress where user_id = freeze_user and squad_id = freeze_squad.id) <> 3 then
    raise exception 'the freeze should bridge the gap without adding a day';
  end if;
  if (select count(*) from public.xp_events where user_id = freeze_user and reason = 'Daily streak reached 3' and amount = 20) <> 1 then
    raise exception 'the resumed daily run should have one daily milestone event';
  end if;

  perform public.reset_my_progress(freeze_user, '[]'::jsonb, freeze_squad.id);
  if public.my_streak_snapshot(freeze_squad.id, 'UTC') is distinct from '{"active_days":[],"frozen_days":[]}'::jsonb then
    raise exception 'progress reset left streak history behind';
  end if;
  reset role;
end;
$$;

rollback;
