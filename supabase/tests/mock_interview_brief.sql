-- Verifies selected review routing, private payloads, feedback, and the existing 60 XP payout.
begin;
do $$
declare
  candidate uuid := gen_random_uuid();
  coach uuid := gen_random_uuid();
  peer uuid := gen_random_uuid();
  outsider uuid := gen_random_uuid();
  team public.squads;
  mission uuid;
  review_id uuid;
  result jsonb;
  brief jsonb := '{"company":"Private Company","role":"Data Analyst","type":"technical",
    "jobUrl":"https://example.com/only-the-coach-sees-this","topics":["SQL","metrics"],"note":"Private note"}';
  feedback jsonb := '{"strongestAnswer":"Private strongest answer","improvement":"Private improvement","score":4,"comment":""}';
begin
  insert into public.profiles(id, display_name) values
    (candidate, 'Candidate'), (coach, 'Coach'), (peer, 'Squadmate'), (outsider, 'Outsider');
  perform set_config('request.jwt.claim.sub', candidate::text, true);
  team := public.create_squad('Mock interview test', 5, null);
  perform set_config('request.jwt.claim.sub', coach::text, true);
  perform public.join_squad(team.invite_code);
  perform set_config('request.jwt.claim.sub', peer::text, true);
  perform public.join_squad(team.invite_code);
  insert into public.user_missions(user_id, squad_id, template_key, stage, title, description,
    evidence_type, target_count, difficulty, status, source)
  values(candidate, team.id, 'S4_MOCK_INTERVIEW', 4, 'Mock Interview Quest', 'Mock', 'approval', 1, 2, 'available', 'base')
  returning id into mission;

  execute 'set local role authenticated';
  perform set_config('request.jwt.claim.sub', candidate::text, true);
  begin
    perform public.send_mock_interview_brief(mission, outsider, brief);
    raise exception 'Outsider selected as squadmate';
  exception when insufficient_privilege then null;
  end;
  begin
    perform public.send_mock_interview_brief(mission, candidate, brief);
    raise exception 'Candidate selected themself';
  exception when insufficient_privilege then null;
  end;
  begin
    perform public.send_mock_interview_brief(mission, coach, brief || '{"jobUrl":"http://example.com"}');
    raise exception 'Non-HTTPS link was saved';
  exception when invalid_parameter_value then null;
  end;
  begin
    insert into public.confirmation_requests(squad_id, user_mission_id, requester_id, reviewer_id)
      values (team.id, mission, candidate, coach);
    raise exception 'Generic approval endpoint bypassed the brief';
  exception when insufficient_privilege then null;
  end;
  review_id := public.send_mock_interview_brief(mission, coach, brief);
  if not exists (select 1 from public.confirmation_requests r where r.id = review_id and r.reviewer_id = coach
    and r.status = 'pending' and r.attachment_url is null) then raise exception 'Brief went to the wrong reviewer'; end if;
  if not exists(select 1 from public.user_missions m where m.id = mission and m.status = 'pending_approval')
    then raise exception 'Mission did not start waiting for feedback'; end if;

  perform set_config('request.jwt.claim.sub', peer::text, true);
  begin
    perform public.get_mock_interview_review(review_id);
    raise exception 'A squadmate could read the private brief';
  exception when insufficient_privilege then null;
  end;
  begin
    perform public.submit_mock_interview_feedback(review_id, feedback);
    raise exception 'A squadmate could send feedback';
  exception when insufficient_privilege then null;
  end;

  perform set_config('request.jwt.claim.sub', coach::text, true);
  result := public.get_mock_interview_review(review_id);
  if result->'brief' is distinct from brief then raise exception 'Reviewer received the wrong interview brief'; end if;
  begin
    select to_jsonb(d) into result from public.mock_interview_reviews d where d.request_id = review_id;
    raise exception 'Reviewer can read private storage directly';
  exception when insufficient_privilege then null;
  end;
  begin
    update public.confirmation_requests set status = 'approved', comment = 'Skipped private feedback' where id = review_id;
    raise exception 'Generic review bypassed feedback';
  exception when insufficient_privilege then null;
  end;
  begin
    perform public.submit_mock_interview_feedback(review_id, feedback || '{"score":6}');
    raise exception 'Out-of-range score accepted';
  exception when invalid_parameter_value then null;
  end;
  perform public.submit_mock_interview_feedback(review_id, feedback);
  if public.get_mock_interview_review(review_id)->'feedback' is distinct from 'null'::jsonb then
    raise exception 'Reviewer could read saved private feedback';
  end if;
  begin
    perform public.submit_mock_interview_feedback(review_id, feedback);
    raise exception 'Feedback could be submitted twice';
  exception when insufficient_privilege then null;
  end;

  perform set_config('request.jwt.claim.sub', candidate::text, true);
  result := public.get_mock_interview_review(review_id);
  if result->'feedback' is distinct from feedback then raise exception 'Candidate could not read feedback'; end if;
  if not exists (select 1 from public.user_missions m where m.id = mission and m.status = 'completed' and m.xp_awarded = 60)
    then raise exception 'Feedback did not complete the mock'; end if;
  if public.award_mission_xp(mission, team.id) <> 60 or public.award_mission_xp(mission, team.id) <> 0 then
    raise exception 'Mission XP was missing or paid twice';
  end if;

  perform set_config('request.jwt.claim.sub', peer::text, true);
  if exists (select 1 from public.confirmation_requests r where r.id = review_id
    and (coalesce(r.comment, '') like '%Private %' or r.attachment_url is not null))
    or exists (select 1 from public.activity_feed f where f.squad_id = team.id and f.message like '%Private %')
  then raise exception 'The squad can see brief or feedback content'; end if;
  execute 'reset role';
end;
$$;

-- Pending requests from before the migration can still receive private feedback.
do $$
declare
  candidate uuid := gen_random_uuid();
  coach uuid := gen_random_uuid();
  team public.squads;
  mission uuid;
  old_request uuid;
begin
  insert into public.profiles(id) values (candidate), (coach);
  perform set_config('request.jwt.claim.sub', candidate::text, true);
  team := public.create_squad('Legacy mock brief test', 5, null);
  perform set_config('request.jwt.claim.sub', coach::text, true);
  perform public.join_squad(team.invite_code);
  insert into public.user_missions(user_id, squad_id, template_key, stage, title, description,
    evidence_type, target_count, difficulty, status, source)
    values(candidate, team.id, 'S4_MOCK_INTERVIEW', 4, 'Mock Interview Quest', 'Mock', 'approval', 1, 2, 'available', 'base')
    returning id into mission;
  insert into public.confirmation_requests(squad_id, user_mission_id, requester_id, reviewer_id)
    values (team.id, mission, candidate, coach) returning id into old_request;
  execute 'set local role authenticated';
  if public.get_mock_interview_review(old_request)->'brief' is distinct from 'null'::jsonb then
    raise exception 'A pending legacy request should have no brief';
  end if;
  perform public.submit_mock_interview_feedback(old_request,
    '{"strongestAnswer":"Example", "improvement":"Mention timing", "score":1}');
  perform set_config('request.jwt.claim.sub', candidate::text, true);
  if public.get_mock_interview_review(old_request)->'feedback'->>'improvement' is distinct from 'Mention timing'
    then raise exception 'Legacy pending review could not save feedback'; end if;
  if public.award_mission_xp(mission, team.id) <> 60 then raise exception 'Legacy pending review missed the reward'; end if;
  execute 'reset role';
end;
$$;

rollback;
