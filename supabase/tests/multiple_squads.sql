-- Tests isolated mission credit, ownership transfer, and account-deletion succession.
begin;
do $$
declare
  owner_user uuid := gen_random_uuid();
  member_user uuid := gen_random_uuid();
  later_user uuid := gen_random_uuid();
  solo_user uuid := gen_random_uuid();
  mission uuid := gen_random_uuid();
  reviewed_mission uuid := gen_random_uuid();
  review uuid := gen_random_uuid();
  week_summary record;
  a public.squads;
  b public.squads;
  sole public.squads;
begin
  insert into auth.users (id) values (owner_user), (member_user), (later_user), (solo_user);
  insert into public.profiles (id) values (owner_user), (member_user), (later_user), (solo_user);
  perform set_config('request.jwt.claim.sub', owner_user::text, true);
  a := public.create_squad('Squad A', 5, null);
  b := public.create_squad('Squad B', 7, null);
  perform public.set_squad_mission(a.id, 'S1_UPLOAD_RESUME', true);
  perform public.set_squad_mission(b.id, 'S1_UPLOAD_RESUME', true);
  perform public.set_squad_mission(b.id, 'REC_NETWORK_SPRINT', true);
  perform set_config('request.jwt.claim.sub', member_user::text, true);
  perform public.join_squad(a.invite_code);
  perform public.join_squad(b.invite_code);
  if (select count(*) from public.squad_members where user_id = member_user) <> 2 then
    raise exception 'joining overwrote membership';
  end if;
  insert into public.user_missions (id,user_id,squad_id,template_key,stage,title,description,evidence_type,difficulty,status,source)
    values (mission,member_user,a.id,'S1_UPLOAD_RESUME',1,'Resume','Resume','link',1,'available','base');
  insert into public.evidence (user_mission_id,user_id,type,url) values (mission,member_user,'link','https://drive.google.com/example');
  update public.user_missions set status = 'completed', completed_at = now() where id = mission;
  update public.user_missions set status = 'completed' where id = mission;
  if (select count(*) from public.squad_mission_credits where mission_id = mission and squad_id = a.id) <> 1 then
    raise exception 'completion did not credit its squad';
  end if;
  if exists (select 1 from public.squad_mission_credits where mission_id = mission and squad_id = b.id) then
    raise exception 'completion credited the other squad';
  end if;
  if (select xp_total from public.membership_progress where user_id = member_user and squad_id = a.id) <> 30 then
    raise exception 'XP ledger did not update the profile at completion';
  end if;
  select * into week_summary from public.my_week_missions(a.id, now() - interval '1 day', now() + interval '1 day');
  if jsonb_array_length(week_summary.squads) <> 1 or
     exists (select 1 from public.my_week_missions(b.id, now() - interval '1 day', now() + interval '1 day')) or
     (select count(*) from public.my_week_missions(a.id, now() - interval '1 day', now() + interval '1 day')) <> 1 then
    raise exception 'My week did not return only the selected squad’s completion';
  end if;

  perform public.open_squad_mission(b.id, 'REC_NETWORK_SPRINT');
  insert into public.user_missions(user_id,squad_id,template_key,title,description,stage,evidence_type,log_kind,
    target_count,difficulty,status,source)
  values (member_user,b.id,'REC_NETWORK_SPRINT','Sprint','Sprint',2,'log_count','coffee_chat',2,2,'available','recommended');
  if (select count(*) from public.user_missions where user_id = member_user and template_key = 'REC_NETWORK_SPRINT') <> 1 then
    raise exception 'squad and recommendation created two instances of the same open mission';
  end if;

  set local role authenticated;
  begin
    perform public.transfer_squad_ownership(a.id, member_user);
    raise exception 'member could transfer ownership';
  exception when insufficient_privilege then
    if sqlerrm <> 'SQUAD_OWNER_REQUIRED' then raise; end if;
  end;
  reset role;
  if public.award_mission_xp(mission, a.id) <> 30 then raise exception 'first award failed'; end if;
  if public.award_mission_xp(mission, a.id) <> 0 then raise exception 'second award paid again'; end if;
  if (select count(*) from public.xp_events where user_mission_id = mission) <> 1 then
    raise exception 'shared completion did not award XP exactly once';
  end if;
  perform set_config('request.jwt.claim.sub', owner_user::text, true);
  perform public.set_squad_mission(a.id, 'S1_RESUME_FEEDBACK', true);
  insert into public.user_missions (id,user_id,squad_id,template_key,stage,title,description,evidence_type,difficulty,status,source)
    values (reviewed_mission,member_user,a.id,'S1_RESUME_FEEDBACK',1,'Feedback','Feedback','approval',2,'available','base');
  perform set_config('request.jwt.claim.sub', member_user::text, true);
  set local role authenticated;
  insert into public.confirmation_requests(id,squad_id,user_mission_id,requester_id,reviewer_id)
    values (review,a.id,reviewed_mission,member_user,owner_user);
  perform set_config('request.jwt.claim.sub', owner_user::text, true);
  update public.confirmation_requests set status = 'approved', comment = 'Verified the resume and its details.' where id = review;
  reset role;
  perform public.set_squad_mission(b.id, 'S1_RESUME_FEEDBACK', true);
  if (select status from public.user_missions where id = reviewed_mission) <> 'completed'
    or (select count(*) from public.squad_mission_credits where mission_id = reviewed_mission and squad_id = a.id) <> 1
    or exists (select 1 from public.squad_mission_credits where mission_id = reviewed_mission and squad_id = b.id) then
    raise exception 'offline approval did not freeze credit at the approval time';
  end if;
  perform set_config('request.jwt.claim.sub', owner_user::text, true);
  begin
    perform public.leave_squad(a.id);
    raise exception 'owner could leave without transferring';
  exception when raise_exception then
    if sqlerrm <> 'TRANSFER_REQUIRED' then raise; end if;
  end;
  begin
    perform public.transfer_squad_ownership(a.id, solo_user);
    raise exception 'ownership transferred to a nonmember';
  exception when raise_exception then
    if sqlerrm <> 'OWNER_MUST_BE_MEMBER' then raise; end if;
  end;
  perform public.transfer_squad_ownership(a.id, member_user);
  perform public.leave_squad(a.id);
  if (select owner_id from public.squads where id = a.id) is distinct from member_user
    or exists (select 1 from public.squad_members where squad_id = a.id and user_id = owner_user) then
    raise exception 'ownership transfer or subsequent leave failed';
  end if;
  perform set_config('request.jwt.claim.sub', later_user::text, true);
  perform public.join_squad(b.invite_code);
  update public.squad_members set joined_at = joined_at - interval '1 day' where squad_id = b.id and user_id = member_user;
  delete from auth.users where id = owner_user;
  if (select owner_id from public.squads where id = b.id) is distinct from member_user
    or exists (select 1 from public.squad_members where user_id = owner_user) then
    raise exception 'deletion did not promote the longest-standing member';
  end if;
  perform set_config('request.jwt.claim.sub', member_user::text, true);
  perform public.remove_squad_member(b.id, later_user);
  if exists (select 1 from public.squad_members where squad_id = b.id and user_id = later_user)
    or (select squad_id from public.profiles where id = later_user) is not null then
    raise exception 'the new owner could not remove a member and clear their active squad';
  end if;
  perform set_config('request.jwt.claim.sub', solo_user::text, true);
  sole := public.create_squad('Archive me', 5, null);
  perform public.archive_squad(sole.id);
  if (select archived_at from public.squads where id = sole.id) is null
    or (select squad_id from public.profiles where id = solo_user) is not null then
    raise exception 'sole owner could not archive';
  end if;
  set local role authenticated;
  if not exists (select 1 from public.squads where id = sole.id and archived_at is not null) then
    raise exception 'archive not visible to its former owner';
  end if;
  begin
    perform public.set_squad_mission(sole.id, 'S1_UPLOAD_RESUME', true);
    raise exception 'archive allowed a write';
  exception when insufficient_privilege then null;
  end;
  begin
    perform public.join_squad(sole.invite_code);
    raise exception 'archived invite still joined';
  exception when raise_exception then
    if sqlerrm <> 'CODE_NOT_FOUND' then raise; end if;
  end;
  reset role;
end;
$$;
rollback;
