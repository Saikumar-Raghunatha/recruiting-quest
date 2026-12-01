-- Exercises isolated progress, explicit sharing, and restoration on rejoin.
begin;
do $$
declare
  member uuid := gen_random_uuid();
  peer uuid := gen_random_uuid();
  a public.squads;
  b public.squads;
  entry uuid;
  other_entry uuid;
  mission_a uuid;
  mission_b uuid;
  index int;
  result jsonb;
begin
  insert into public.profiles(id, display_name) values (member, 'Member'), (peer, 'Peer');
  perform set_config('request.jwt.claim.sub', peer::text, true);
  a := public.create_squad('Progress A', 5, null);
  perform set_config('request.jwt.claim.sub', member::text, true);
  perform public.join_squad(a.invite_code);
  b := public.create_squad('Progress B', 5, null);
  result := public.save_my_application(null,
    jsonb_build_object('company', 'Company', 'role', 'Role', 'applied_on', current_date),
    false, 'UTC', a.id, array[a.id]);
  entry := (result->'application'->>'id')::uuid;
  if (select xp_total from public.membership_progress where user_id = member and squad_id = a.id) <> 5
    or (select xp_total from public.membership_progress where user_id = member and squad_id = b.id) <> 0 then
    raise exception 'Application XP escaped its selected membership';
  end if;
  if not exists (select 1 from public.applications where id = entry and squad_ids = array[a.id]
    and shared_squad_ids = array[a.id]) then raise exception 'Application attribution is incorrect'; end if;
  result := public.save_my_application(entry,
    jsonb_build_object('company', 'Company', 'role', 'Role', 'applied_on', current_date, 'status', 'offer'),
    false, 'UTC', a.id, null);
  perform public.save_my_application(entry,
    jsonb_build_object('company', 'Company', 'role', 'Role', 'applied_on', current_date, 'status', 'responded'),
    false, 'UTC', a.id, null);
  result := public.save_my_application(entry,
    jsonb_build_object('company', 'Company', 'role', 'Role', 'applied_on', current_date, 'status', 'offer'),
    false, 'UTC', a.id, null);
  if (result->>'milestone_xp')::int <> 0 then raise exception 'Repeated offer paid twice'; end if;
  -- Scope roster, ledger, and weekly reads even when the active selection is another squad.
  execute 'set local role authenticated';
  perform set_config('request.jwt.claim.sub', peer::text, true);
  if (select count(*) from public.applications where id = entry) <> 1
    or (select count(*) from public.list_membership_week_applications(a.id, current_date - 7, current_date + 1)) <> 1
    or (select count(*) from public.list_membership_week_applications(b.id, current_date - 7, current_date + 1)) <> 0
    or exists (select 1 from public.membership_progress where user_id = member)
    or exists (select 1 from public.xp_events where user_id = member) then
    raise exception 'Squadmate visibility was incorrect';
  end if;
  execute 'reset role';
  perform set_config('request.jwt.claim.sub', member::text, true);

  perform public.leave_squad(a.id);
  if not exists (select 1 from public.membership_progress where user_id = member and squad_id = a.id and archived_at is not null)
    then raise exception 'Leaving did not archive progress'; end if;
  perform public.join_squad(a.invite_code);
  if not exists (select 1 from public.membership_progress where user_id = member and squad_id = a.id
    and archived_at is null and xp_total = 115) then raise exception 'Rejoin did not restore progress'; end if;

  result := public.save_my_application(null,
    jsonb_build_object('company', 'Multi', 'role', 'Role', 'applied_on', current_date), false, 'UTC', a.id, array[a.id, b.id]);
  other_entry := (result->'application'->>'id')::uuid;
  if (result->'xp_by_squad'->>a.id::text)::int <> 5 or (result->'xp_by_squad'->>b.id::text)::int <> 5
    then raise exception 'Explicit multi-squad tag did not earn separate XP'; end if;
  result := public.save_my_application(other_entry,
    jsonb_build_object('company', 'Multi', 'role', 'Role', 'applied_on', current_date, 'status', 'interviewing'),
    false, 'UTC', b.id, null);
  if (result->'xp_by_squad'->>a.id::text)::int <> 40 or (result->'xp_by_squad'->>b.id::text)::int <> 40
    then raise exception 'Status XP did not apply separately'; end if;
  perform public.save_my_application(other_entry,
    jsonb_build_object('company', 'Multi', 'role', 'Role', 'applied_on', current_date, 'status', 'applied'),
    false, 'UTC', b.id, null);
  result := public.save_my_application(other_entry,
    jsonb_build_object('company', 'Multi', 'role', 'Role', 'applied_on', current_date, 'status', 'interviewing'),
    false, 'UTC', a.id, null);
  if (result->'xp_by_squad'->>a.id::text)::int <> 0 or (result->'xp_by_squad'->>b.id::text)::int <> 0
    then raise exception 'Status XP replayed'; end if;
  for index in 1..7 loop
    perform public.save_my_coffee_chat(null,
      jsonb_build_object('person_name', 'Person ' || index, 'company', 'Acme', 'chat_date', current_date),
      false, a.id, array[a.id], 'UTC');
  end loop;
  if (select sum(amount) from public.xp_events where user_id = member and squad_id = a.id and reason like 'Logged a%') <> 60
    or (select sum(amount) from public.xp_events where user_id = member and squad_id = b.id and reason like 'Logged a%') <> 5 then
    raise exception 'Daily cap crossed membership boundaries';
  end if;

  insert into public.user_missions(user_id, squad_id, template_key, title, description, stage, evidence_type, log_kind,
    target_count, difficulty, status, source)
  select member, id, 'S2_COFFEE_CHATS_3', 'Log chats', 'Count chats', 2, 'log_count', 'coffee_chat', 3, 1, 'available', 'base'
  from unnest(array[a.id, b.id]) as squads(id);
  select id into mission_a from public.user_missions where user_id = member and squad_id = a.id and template_key = 'S2_COFFEE_CHATS_3';
  select id into mission_b from public.user_missions where user_id = member and squad_id = b.id and template_key = 'S2_COFFEE_CHATS_3';
  insert into public.evidence(user_id, user_mission_id, type, note)
    values (member, mission_a, 'log_count', 'Chats'), (member, mission_b, 'log_count', 'Chats');
  update public.user_missions set status = 'completed' where id = mission_a;
  begin
    update public.user_missions set status = 'completed' where id = mission_b;
    raise exception 'Other squad accepted application proof';
  exception when raise_exception then
    if sqlerrm <> 'MISSION_PROOF_REQUIRED' then raise; end if;
  end;
  if public.award_mission_xp(mission_a, b.id) <> 0 or public.award_mission_xp(mission_a, a.id) = 0
    or public.award_mission_xp(mission_a, a.id) <> 0 then raise exception 'Mission XP receipt was not scoped and one-time'; end if;

  -- The other tag still exists after deletion in the currently selected squad.
  if public.delete_my_log_entry(a.id, other_entry, 'application') then
    raise exception 'Removing one of several tags deleted the whole entry';
  end if;
  if not exists (select 1 from public.applications where id = other_entry and squad_ids = array[b.id]) then
    raise exception 'Removing one tag deleted the other membership’s log';
  end if;
  result := public.save_my_application(null,
    jsonb_build_object('company', 'Keep after reset', 'role', 'Role', 'applied_on', current_date),
    false, 'UTC', a.id, array[a.id, b.id]);
  other_entry := (result->'application'->>'id')::uuid;
  -- Reset detaches the multi-squad application and leaves the other membership intact.
  perform public.reset_my_progress(member, '[]', a.id);
  if (select xp_total from public.membership_progress where user_id = member and squad_id = b.id) <> 50
    or not exists (select 1 from public.applications where id = other_entry and squad_ids = array[b.id]
      and shared_squad_ids = array[b.id]) then raise exception 'Reset affected another membership'; end if;
  perform public.create_my_test_applications(a.id, current_date, 2);
  if (select xp_total from public.membership_progress where user_id = member and squad_id = a.id) <> 0
    or (select count(*) from public.applications where user_id = member and squad_ids @> array[a.id]) <> 2
    then raise exception 'Demo applications were not scoped or changed the XP behavior'; end if;
  if not public.load_my_sample_history(member, 0, 'B',
    '{"applications":[],"interviews":[],"coffee_chats":[],"completions":[],"xp_events":[],
      "streaks":{"daily_streak":0,"weekly_streak":0,"best_daily_streak":0,"best_weekly_streak":0},
      "badges":[],"feed":[]}', a.id) then raise exception 'Sample history could not load in its membership'; end if;
  if (select count(*) from public.xp_events where user_id = member and squad_id = a.id and reason = 'SAMPLE_LOADED') <> 1
    or exists (select 1 from public.xp_events where user_id = member and squad_id = b.id and reason = 'SAMPLE_LOADED')
    then raise exception 'Sample marker crossed membership boundaries'; end if;
end;
$$;
rollback;
