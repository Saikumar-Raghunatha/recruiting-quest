-- Verifies both Launch 10 Applications targets and its permanent one-time XP award.
begin;

do $$
declare
  player uuid := gen_random_uuid();
  mission uuid := gen_random_uuid();
  third_note uuid;
  tenth_application uuid;
  completed_time timestamptz;
begin
  insert into public.profiles(id) values (player);
  perform set_config('request.jwt.claim.sub', player::text, true);
  insert into public.user_missions(id, user_id, template_key, stage, title, description,
    evidence_type, log_kind, target_count, difficulty, status, source)
  values (mission, player, 'S3_APPLICATIONS_10', 3, 'Log 10 applications', 'Tailor three',
    'log_count', 'application', 10, 2, 'available', 'base');

  set local role authenticated;
  insert into public.evidence(user_mission_id, user_id, type, note)
    values (mission, player, 'log_count', 'Tracking the number of applications and notes');
  insert into public.applications(user_id, company, role, tailoring_note)
    select player, 'Company ' || n, 'Analyst', case when n <= 3 then 'Highlighted a relevant result' else null end
    from generate_series(1, 9) n;
  select id into strict third_note from public.my_applications where company = 'Company 3';

  begin
    update public.user_missions set status = 'completed' where id = mission;
    raise exception 'Nine applications should not reach the target';
  exception when raise_exception then
    if sqlerrm <> 'MISSION_PROOF_REQUIRED' then raise; end if;
  end;

  update public.applications set tailoring_note = '   ' where id = third_note;
  insert into public.applications(user_id, company, role)
    values (player, 'Company 10', 'Analyst') returning id into tenth_application;
  begin
    update public.user_missions set status = 'completed' where id = mission;
    raise exception 'A blank tailoring note should not reach the target';
  exception when raise_exception then
    if sqlerrm <> 'MISSION_PROOF_REQUIRED' then raise; end if;
  end;

  update public.applications set tailoring_note = 'Matched a result to the posting' where id = third_note;
  update public.user_missions set status = 'completed' where id = mission returning completed_at into completed_time;
  if completed_time is null or public.award_mission_xp(mission) <> 120 then
    raise exception 'The first qualifying completion should award 120 XP';
  end if;
  if public.award_mission_xp(mission) <> 0 then
    raise exception 'Reopening the completed mission should never award XP again';
  end if;

  delete from public.applications where id in (third_note, tenth_application);
  update public.user_missions set status = 'available', completed_at = null where id = mission;
  if not exists (select from public.user_missions where id = mission and status = 'completed'
    and completed_at = completed_time) then
    raise exception 'Deleting applications should not regress a completed mission';
  end if;

  insert into public.applications(user_id, company, role, tailoring_note)
    values (player, 'Company 3', 'Analyst', 'Restored a tailored note'), (player, 'Company 10', 'Analyst', null);
  update public.user_missions set status = 'completed' where id = mission;
  if public.award_mission_xp(mission) <> 0
    or (select count(*) from public.xp_events where user_mission_id = mission) <> 1
    or (select xp_total from public.profiles where id = player) <> 120 then
    raise exception 'Deleting and re-adding entries should not award additional XP';
  end if;
end;
$$;

rollback;
