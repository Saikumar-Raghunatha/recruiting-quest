-- Checks the mock prerequisite, private interview rows, celebration, and one-time rewards.
begin;

do $$
declare
  owner_id uuid := gen_random_uuid();
  peer_id uuid := gen_random_uuid();
  team public.squads;
  mock_id uuid;
  real_id uuid;
  linked_application uuid;
  first_interview uuid;
  result jsonb;
  form jsonb;
begin
  insert into public.profiles(id, display_name) values (owner_id, 'Interview owner'), (peer_id, 'Interview peer');
  perform set_config('request.jwt.claim.sub', owner_id::text, true);
  team := public.create_squad('Interview test', 5, null);
  perform set_config('request.jwt.claim.sub', peer_id::text, true);
  perform public.join_squad(team.invite_code);
  perform set_config('request.jwt.claim.sub', owner_id::text, true);

  insert into public.user_missions(user_id, squad_id, template_key, title, description, stage, evidence_type,
    target_count, difficulty, status, source)
  values
    (owner_id, team.id, 'S4_REAL_INTERVIEW', 'Real interview', 'Real interview', 4, 'approval', 1, 3, 'available', 'base'),
    (owner_id, team.id, 'S4_MOCK_INTERVIEW', 'Mock interview', 'Mock interview', 4, 'approval', 1, 2, 'available', 'base');
  select id into real_id from public.user_missions where user_id = owner_id and template_key = 'S4_REAL_INTERVIEW';
  select id into mock_id from public.user_missions where user_id = owner_id and template_key = 'S4_MOCK_INTERVIEW';
  if not exists (select 1 from public.user_missions where id = real_id
    and status = 'locked' and evidence_type = 'log_count' and log_kind = 'interview') then
    raise exception 'Real interview mission did not start locked with log evidence';
  end if;
  begin
    update public.user_missions set status = 'completed' where id = real_id;
    raise exception 'Skipped the mock prerequisite';
  exception when raise_exception then
    if sqlerrm <> 'MOCK_INTERVIEW_REQUIRED' then raise; end if;
  end;

  result := public.save_my_application(null, '{"company":"Example Company","role":"Data Analyst","applied_on":"2026-12-01"}',
    false, 'UTC', team.id, array[team.id]);
  linked_application := (result->'application'->>'id')::uuid;
  form := jsonb_build_object('company', 'Example Company', 'role', 'Data Analyst', 'application_id', linked_application,
    'interview_date', '2026-12-02', 'round', 'screen', 'interview_time', '14:30', 'prep', 'both',
    'reminder_at', '2026-12-02T14:30:00Z', 'notes', jsonb_build_object('story', 'Private story', 'evidenceLink', 'https://example.com/private'));
  result := public.create_my_interview(team.id, form, 'UTC');
  first_interview := (result->'interview'->>'id')::uuid;
  if result->>'xp' <> '10' then raise exception 'Interview log missed its XP'; end if;
  perform public.create_my_interview(team.id, form - 'notes' - 'interview_time' - 'prep' - 'reminder_at'
    || '{"round":"other","interview_date":"2026-12-03"}', 'UTC');
  if (select count(*) from public.interviews where application_id = linked_application) <> 2 then
    raise exception 'The application did not retain both rounds';
  end if;

  execute 'set local role authenticated';
  update public.interviews set role = 'Senior Data Analyst', notes = notes || '{"thankYouSent":true}'::jsonb
    where id = first_interview;
  if not exists (select 1 from public.interviews where id = first_interview and notes->>'thankYouSent' = 'true') then
    raise exception 'The owner could not update the interview';
  end if;
  perform set_config('request.jwt.claim.sub', peer_id::text, true);
  if exists (select 1 from public.interviews where id = first_interview) then
    raise exception 'Squadmate read a private interview';
  end if;
  if (select count(*) from public.activity_feed where squad_id = team.id and type = 'interview_logged'
    and message = 'Interview owner got an interview for Data Analyst at Example Company! 🎉') <> 2 then
    raise exception 'Missing an interview celebration with the public summary';
  end if;
  if exists (select 1 from public.activity_feed where squad_id = team.id and message like '%Private story%') then
    raise exception 'Private interview notes reached the feed';
  end if;
  execute 'reset role';

  perform set_config('request.jwt.claim.sub', owner_id::text, true);
  insert into public.confirmation_requests(user_mission_id, squad_id, requester_id, reviewer_id, status)
    values (mock_id, team.id, owner_id, peer_id, 'pending');
  perform set_config('request.jwt.claim.sub', peer_id::text, true);
  update public.confirmation_requests set status = 'approved', comment = 'Explain the reasoning behind the metric.'
    where user_mission_id = mock_id;
  perform set_config('request.jwt.claim.sub', owner_id::text, true);
  update public.user_missions set status = 'available' where id = real_id;
  begin
    insert into public.confirmation_requests(user_mission_id, squad_id, requester_id, reviewer_id, status)
      values (real_id, team.id, owner_id, peer_id, 'pending');
    raise exception 'Real interview accepted a squad review';
  exception when raise_exception then
    if sqlerrm <> 'MISSION_REVIEW_UNAVAILABLE' then raise; end if;
  end;
  insert into public.evidence(user_id, user_mission_id, type) values (owner_id, real_id, 'log_count');
  update public.user_missions set status = 'completed' where id = real_id;
  if public.award_mission_xp(real_id, team.id) <> 250 or public.award_mission_xp(real_id, team.id) <> 0 then
    raise exception 'Real interview mission reward was missing or paid twice';
  end if;
end;
$$;

rollback;
