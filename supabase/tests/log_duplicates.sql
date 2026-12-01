-- Verifies normalized warnings, single credit, owner-only merge, and reminder transfers.
begin;
do $$
declare
  squad public.squads;
  actor uuid := gen_random_uuid();
  outsider uuid := gen_random_uuid();
  first_chat uuid;
  second_chat uuid;
  first_app uuid;
  second_app uuid;
  interview uuid := gen_random_uuid();
  mission uuid := gen_random_uuid();
  value jsonb;
  chat jsonb := '{"person_name":"Aleyiah","company":"Amex","chat_date":"2026-11-13","notes":"Earlier notes","follow_up_date":"2026-12-10"}';
  application jsonb := '{"company":"Amex","role":"Analyst","applied_on":"2026-11-13","status":"applied","follow_up_at":"2026-12-10T09:00:00Z"}';
begin
  insert into public.profiles(id) values (actor), (outsider);
  perform set_config('request.jwt.claim.sub', actor::text, true);
  squad := public.create_squad('Duplicates test', 10, null);
  insert into public.user_missions(id,user_id,squad_id,template_key,stage,title,description,evidence_type,log_kind,target_count,difficulty,status,source)
    values (mission,actor,squad.id,'S2_COFFEE_CHATS_3',2,'Chats','Chats','log_count','coffee_chat',3,2,'available','base');
  set local role authenticated;
  perform set_config('request.jwt.claim.sub', actor::text, true);

  value := public.save_my_coffee_chat(null, chat, false, squad.id, null, 'UTC');
  first_chat := (value->'coffee_chat'->>'id')::uuid;
  if value->>'counts_as_new' <> 'true' then raise exception 'First chat should count'; end if;
  value := public.save_my_coffee_chat(null, chat || '{"person_name":" aLEYIAH ","company":" amEX "}', false, squad.id, null, 'UTC');
  if value->'duplicate'->>'chat_date' <> '2026-11-13' then raise exception 'Same-day warning missing'; end if;
  value := public.save_my_coffee_chat(null, chat || '{"chat_date":"2026-11-20"}', false, squad.id, null, 'UTC');
  if not (value ? 'duplicate') then raise exception 'Different-day warning missing'; end if;
  value := public.save_my_coffee_chat(null, chat || '{"chat_date":"2026-11-20","follow_up_date":"2026-12-15","notes":null,"role_title":"Analyst"}', true, squad.id, null, 'UTC');
  second_chat := (value->'coffee_chat'->>'id')::uuid;
  if value->>'counts_as_new' <> 'false' then raise exception 'Confirmed chat counted twice'; end if;
  value := public.save_my_coffee_chat(null, chat || '{"company":"Other"}', false, squad.id, null, 'UTC');
  if value->>'counts_as_new' <> 'true' then raise exception 'Another company should count'; end if;
  insert into public.evidence(user_mission_id,user_id,type,note) values (mission,actor,'log_count','QA proof');
  begin
    update public.user_missions set status='completed' where id=mission;
    raise exception 'Three rows with two identities should not complete';
  exception when raise_exception then
    if sqlerrm <> 'MISSION_PROOF_REQUIRED' then raise; end if;
  end;

  value := public.merge_my_log_entries('coffee_chat',second_chat,array[first_chat],true,squad.id);
  if value->>'id' <> second_chat::text or value->>'role_title' <> 'Analyst'
    or value->>'notes' <> 'Earlier notes' or value->>'follow_up_date' <> '2026-12-10'
    or (select count(*) from public.coffee_chats where user_id=actor) <> 2 then
    raise exception 'Coffee chat merge did not retain fields, reminder, and unrelated row';
  end if;
  perform public.save_my_coffee_chat(null, chat || '{"person_name":"Someone else"}', false, squad.id, null, 'UTC');
  update public.user_missions set status='completed' where id=mission;
  if public.award_mission_xp(mission, squad.id) <> 80 or public.award_mission_xp(mission, squad.id) <> 0 then
    raise exception 'Expected only one completed mission award';
  end if;

  value := public.save_my_application(null,application,false,'UTC',squad.id,null);
  first_app := (value->'application'->>'id')::uuid;
  if value->>'counts_as_new' <> 'true' then raise exception 'First application should count'; end if;
  begin
    perform public.save_my_application(null,application || '{"applied_on":"2026-11-20","company":" AMEX "}',false,'UTC',squad.id,null);
    raise exception 'Expected application warning across dates';
  exception when unique_violation then
    if sqlerrm <> 'DUPLICATE_APPLICATION' then raise; end if;
  end;
  value := public.save_my_application(null,application || '{"applied_on":"2026-11-20","follow_up_at":"2026-12-12T09:00:00Z","tailoring_note":"Useful"}',true,'UTC',squad.id,null);
  second_app := (value->'application'->>'id')::uuid;
  if value->>'counts_as_new' <> 'false' then raise exception 'Confirmed application counted twice'; end if;
  value := public.save_my_application(first_app,application || '{"status":"responded"}',false,'UTC',squad.id,null);
  if value->>'milestone_xp' <> '10' then raise exception 'First milestone should pay'; end if;
  value := public.save_my_application(second_app,application || '{"status":"responded","applied_on":"2026-11-20","tailoring_note":"Useful"}',false,'UTC',squad.id,null);
  if value->>'milestone_xp' <> '0' then raise exception 'Duplicate paid milestone again'; end if;
  value := public.create_my_interview(squad.id,
    jsonb_build_object('application_id', first_app, 'company', 'Amex', 'interview_date', '2026-11-20',
      'round', 'screen', 'outcome', 'pending'), 'UTC');
  interview := (value->'interview'->>'id')::uuid;

  perform set_config('request.jwt.claim.sub', outsider::text, true);
  begin
    perform public.merge_my_log_entries('application',second_app,array[first_app],false,squad.id);
    raise exception 'Outsider could merge a different owner’s entries';
  exception when insufficient_privilege then null;
  end;
  perform set_config('request.jwt.claim.sub', actor::text, true);

  value := public.merge_my_log_entries('application',second_app,array[first_app],false,squad.id);
  if value->>'tailoring_note' <> 'Useful' or (value->>'follow_up_at')::timestamptz <> '2026-12-10T09:00:00Z'
    or (select application_id from public.interviews where id=interview) is distinct from second_app
    or (select count(*) from public.my_applications) <> 1 then
    raise exception 'Application merge should keep the reminder, note, and link';
  end if;
end;
$$;
rollback;
