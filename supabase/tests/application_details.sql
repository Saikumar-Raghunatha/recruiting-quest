-- Tests migrated rows, private reads, duplicates, and durable application XP.
begin;
do $$
declare
  owner_id uuid := gen_random_uuid();
  peer_id uuid := gen_random_uuid();
  squad uuid := gen_random_uuid();
  entry uuid := gen_random_uuid();
  other_entry uuid;
  renamed_input jsonb;
  linked_interview uuid := gen_random_uuid();
  result jsonb;
  input jsonb := '{"company":" Acme ","role":"Engineer","applied_on":"2025-01-02","status":"applied","contact":"private contact","source":"referral","job_url":"https://example.com/jobs","deadline":"2025-01-10","tailoring_note":"private note","follow_up_at":"2025-01-08T15:00:00Z","follow_up_done":true}';
  private_column text;
begin
  insert into public.profiles(id) values (owner_id), (peer_id);
  insert into public.squads(id, name, invite_code, weekly_raid_target, created_by)
    values (squad, 'Application test', upper(substr(squad::text, 1, 6)), 10, owner_id);
  insert into public.squad_members(squad_id, user_id) values (squad, owner_id), (squad, peer_id);
  -- A shared squad grants access even when it is not the selected squad.
  insert into public.xp_events(user_id, squad_id, amount, reason) values (owner_id, squad, 60, 'Logged an application');
  insert into public.applications(id, user_id, squad_ids, company, role, applied_on, job_url, tailoring_note)
    values (entry, owner_id, array[squad], 'Acme', 'Engineer', '2025-01-02', 'https://example.com/legacy', 'legacy note');
  insert into public.interviews(id, user_id, squad_ids, application_id, company, interview_date, round)
    values (linked_interview, owner_id, array[squad], entry, 'Acme', '2025-01-03', 'screen');
  set local role authenticated;
  perform set_config('request.jwt.claim.sub', owner_id::text, true);

  if not exists (select from public.my_applications where id = entry and job_url = 'https://example.com/legacy' and tailoring_note = 'legacy note'
      and contact is null and source is null and deadline is null and follow_up_at is null and not follow_up_done) then
    raise exception 'Legacy fields or defaults were lost';
  end if;

  begin
    perform public.save_my_application(null, input || '{"company":"ACME","role":" Engineer "}', false, 'UTC', squad, null);
    raise exception 'Expected duplicate warning';
  exception when unique_violation then
    if sqlerrm <> 'DUPLICATE_APPLICATION' then raise; end if;
  end;

  result := public.save_my_application(null, input, true, 'UTC', squad, null);
  other_entry := (result->'application'->>'id')::uuid;
  if result->>'total' <> '2' then raise exception 'Duplicate override did not save'; end if;
  perform public.delete_my_log_entry(squad, other_entry, 'application');
  result := public.save_my_application(entry, input || '{"status":"responded"}', false, 'UTC', squad, null);
  if result->>'milestone_xp' <> '10' then raise exception 'Expected 10 XP for response'; end if;
  result := public.save_my_application(entry, input || '{"status":"interviewing"}', false, 'UTC', squad, null);
  if result->>'milestone_xp' <> '40' then raise exception 'Expected 40 XP for interviewing'; end if;
  result := public.save_my_application(entry, input || '{"status":"offer"}', false, 'UTC', squad, null);
  if result->>'milestone_xp' <> '100' then raise exception 'Expected 100 XP for offer'; end if;
  result := public.save_my_application(entry, input || '{"status":"offer"}', false, 'UTC', squad, null);
  if result->>'milestone_xp' <> '0' then raise exception 'Resave paid again'; end if;
  result := public.save_my_application(entry, input || '{"status":"rejected"}', false, 'UTC', squad, null);
  if result->>'milestone_xp' <> '0' then raise exception 'Rejection paid'; end if;
  result := public.save_my_application(entry, input || '{"status":"responded"}', false, 'UTC', squad, null);
  if result->>'milestone_xp' <> '0' then raise exception 'Toggling paid again'; end if;
  renamed_input := input || '{"company":"Acme Inc."}';
  perform public.save_my_application(entry, renamed_input || '{"status":"responded"}', false, 'UTC', squad, null);
  perform public.delete_my_log_entry(squad, entry, 'application');
  if not exists (select from public.interviews where id = linked_interview and application_id is null) then
    raise exception 'Deleting an application should preserve its linked interview';
  end if;
  other_entry := (public.save_my_application(null, input, false, 'UTC', squad, null)->'application'->>'id')::uuid;
  result := public.save_my_application(other_entry, input || '{"status":"offer"}', false, 'UTC', squad, null);
  if result->>'milestone_xp' <> '0' then raise exception 'Deleting and re-adding paid again'; end if;
  entry := (public.save_my_application(null, renamed_input, false, 'UTC', squad, null)->'application'->>'id')::uuid;
  result := public.save_my_application(entry, renamed_input || '{"status":"offer"}', false, 'UTC', squad, null);
  if result->>'milestone_xp' <> '0' then raise exception 'Re-adding a renamed application paid again'; end if;
  if (select xp_total from public.membership_progress where user_id = owner_id and squad_id = squad) <> 210 then
    raise exception 'Milestone XP did not sync independently of the daily cap';
  end if;

  perform set_config('request.jwt.claim.sub', peer_id::text, true);
  if not exists (select from public.applications where id = other_entry and company = 'Acme'
    and role = 'Engineer' and status = 'offer' and applied_on = '2025-01-02') then
    raise exception 'Shared application summary is missing';
  end if;
  if exists (select from public.my_applications where id = other_entry) then
    raise exception 'Squadmate can read private owner view';
  end if;
  foreach private_column in array array['contact', 'source', 'deadline', 'job_url', 'tailoring_note', 'follow_up_at', 'follow_up_done'] loop
    begin
      execute format('select %I from public.applications where id = $1', private_column) using other_entry;
      raise exception 'Squadmate can read %', private_column;
    exception when insufficient_privilege then null;
    end;
  end loop;
  begin
    perform public.save_my_application(other_entry, input, false, 'UTC', squad, null);
    raise exception 'Squadmate can save someone else’s application';
  exception when no_data_found then null;
  end;
end;
$$;
rollback;
