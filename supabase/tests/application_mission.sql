-- Verifies both Launch 10 Applications targets and its permanent one-time XP award.
begin;

do $$
declare
  squad public.squads;
  player uuid := gen_random_uuid();
  mission uuid := gen_random_uuid();
  third_note uuid;
  tenth_application uuid;
  completed_time timestamptz;
begin
  insert into public.profiles(id) values (player);
  perform set_config('request.jwt.claim.sub', player::text, true);
  squad := public.create_squad('Application mission', 10, null);
  insert into public.user_missions(id, user_id, squad_id, template_key, stage, title, description,
    evidence_type, log_kind, target_count, difficulty, status, source)
  values (mission, player, squad.id, 'S3_APPLICATIONS_10', 3, 'Log 10 applications', 'Tailor three',
    'log_count', 'application', 10, 2, 'available', 'base');

  set local role authenticated;
  insert into public.evidence(user_mission_id, user_id, type, note)
    values (mission, player, 'log_count', 'Tracking the number of applications and notes');
  reset role;
  insert into public.applications(user_id, squad_ids, shared_squad_ids, company, role, tailoring_note)
    select player, array[squad.id], array[squad.id], 'Company ' || n, 'Analyst', case when n <= 3 then 'Highlighted a relevant result' else null end
    from generate_series(1, 9) n;
  set local role authenticated;
  select id into strict third_note from public.my_applications where company = 'Company 3';

  begin
    update public.user_missions set status = 'completed' where id = mission;
    raise exception 'Nine applications should not reach the target';
  exception when raise_exception then
    if sqlerrm <> 'MISSION_PROOF_REQUIRED' then raise; end if;
  end;

  reset role;
  update public.applications set tailoring_note = '   ' where id = third_note;
  insert into public.applications(user_id, squad_ids, shared_squad_ids, company, role)
    values (player, array[squad.id], array[squad.id], 'Company 10', 'Analyst') returning id into tenth_application;
  set local role authenticated;
  begin
    update public.user_missions set status = 'completed' where id = mission;
    raise exception 'A blank tailoring note should not reach the target';
  exception when raise_exception then
    if sqlerrm <> 'MISSION_PROOF_REQUIRED' then raise; end if;
  end;

  reset role;
  update public.applications set tailoring_note = 'Matched a result to the posting' where id = third_note;
  set local role authenticated;
  update public.user_missions set status = 'completed' where id = mission returning completed_at into completed_time;
  if completed_time is null or public.award_mission_xp(mission, squad.id) <> 120 then
    raise exception 'The first qualifying completion should award 120 XP';
  end if;
  if public.award_mission_xp(mission, squad.id) <> 0 then
    raise exception 'Reopening the completed mission should never award XP again';
  end if;

  perform public.delete_my_log_entry(squad.id, third_note, 'application');
  perform public.delete_my_log_entry(squad.id, tenth_application, 'application');
  update public.user_missions set status = 'available', completed_at = null where id = mission;
  if not exists (select from public.user_missions where id = mission and status = 'completed'
    and completed_at = completed_time) then
    raise exception 'Deleting applications should not regress a completed mission';
  end if;

  reset role;
  insert into public.applications(user_id, squad_ids, shared_squad_ids, company, role, tailoring_note)
    values (player, array[squad.id], array[squad.id], 'Company 3', 'Analyst', 'Restored a tailored note'), (player, array[squad.id], array[squad.id], 'Company 10', 'Analyst', null);
  set local role authenticated;
  update public.user_missions set status = 'completed' where id = mission;
  if public.award_mission_xp(mission, squad.id) <> 0
    or (select count(*) from public.xp_events where user_mission_id = mission) <> 1
    or (select xp_total from public.membership_progress where user_id = player and squad_id = squad.id) <> 120 then
    raise exception 'Deleting and re-adding entries should not award additional XP';
  end if;
end;
$$;

rollback;
