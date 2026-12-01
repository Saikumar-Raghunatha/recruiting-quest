-- Checks requester cooldowns, reviewer privacy, and the scope of pending-request nudges.
begin;
do $$
declare
  sender uuid := gen_random_uuid();
  reviewer uuid := gen_random_uuid();
  peer uuid := gen_random_uuid();
  team public.squads;
  other_team public.squads;
  mission uuid;
  review uuid;
  notice uuid;
  first_notice uuid;
  last_notice uuid;
  result jsonb;
begin
  insert into public.profiles(id, display_name) values (sender, 'Sai'), (reviewer, 'Reviewer'), (peer, 'Squadmate');
  perform set_config('request.jwt.claim.sub', reviewer::text, true);
  other_team := public.create_squad('Unrelated squad', 5, null);
  perform set_config('request.jwt.claim.sub', sender::text, true);
  team := public.create_squad('Nudge squad', 5, null);
  perform set_config('request.jwt.claim.sub', reviewer::text, true);
  perform public.join_squad(team.invite_code);
  perform set_config('request.jwt.claim.sub', peer::text, true);
  perform public.join_squad(team.invite_code);

  insert into public.user_missions(user_id, squad_id, template_key, stage, title, description, evidence_type,
    target_count, difficulty, status, source)
  values (sender, team.id, 'S1_RESUME_FEEDBACK', 1, 'Résumé review', 'Résumé review', 'approval', 1, 2, 'available', 'base')
  returning id into mission;
  insert into public.confirmation_requests(squad_id, user_mission_id, requester_id, reviewer_id)
    values(team.id, mission, sender, reviewer) returning id into review;

  execute 'set local role authenticated';
  perform set_config('request.jwt.claim.sub', sender::text, true);
  begin
    perform public.send_request_nudge(review, other_team.id);
    raise exception 'Cross-squad send unexpectedly succeeded';
  exception when insufficient_privilege then null;
  end;
  result := public.send_request_nudge(review, team.id);
  if result->>'count' is distinct from '1' then raise exception 'First nudge failed'; end if;
  if public.send_request_nudge(review, team.id) is distinct from result then raise exception '24-hour cooldown failed'; end if;
  if not exists (select 1 from public.request_nudge_state where request_id = review and nudge_count = 1)
    or exists (select 1 from public.request_nudge_notices where request_id = review) then
    raise exception 'Sender cannot view own timing or can read reviewer inbox';
  end if;

  perform set_config('request.jwt.claim.sub', peer::text, true);
  if exists (select 1 from public.request_nudge_state where request_id = review)
    or exists (select 1 from public.request_nudge_notices where request_id = review)
    or exists (select 1 from public.activity_feed where squad_id = team.id and message ilike '%nudge:%') then
    raise exception 'Nudge leaked to the squad';
  end if;
  begin
    perform public.send_request_nudge(review, team.id);
    raise exception 'Another squadmate sent a nudge';
  exception when insufficient_privilege then null;
  end;

  perform set_config('request.jwt.claim.sub', reviewer::text, true);
  select id into first_notice from public.request_nudge_notices where request_id = review and seen_at is null
    and message like 'Gentle nudge: Sai is still waiting on your résumé review.%';
  if first_notice is null or exists (select 1 from public.request_nudge_state where request_id = review) then
    raise exception 'Reviewer missing notice or reading nudge count';
  end if;
  perform public.see_request_nudge(first_notice);
  if not exists (select 1 from public.request_nudge_notices where request_id = review and seen_at is not null)
    then raise exception 'Mark-as-seen failed'; end if;
  execute 'reset role';

  update public.request_nudge_state set last_at = clock_timestamp() - interval '24 hours' where request_id = review;
  perform set_config('request.jwt.claim.sub', sender::text, true);
  result := public.send_request_nudge(review, team.id);
  if result->>'count' is distinct from '2' then raise exception 'Second nudge after 24 hours failed'; end if;
  select id into notice from public.request_nudge_notices where request_id = review and seen_at is null;
  if notice is null or notice = first_notice then raise exception 'Latest notice did not replace the first'; end if;
  update public.request_nudge_state set last_at = clock_timestamp() - interval '24 hours' where request_id = review;
  result := public.send_request_nudge(review, team.id);
  if result->>'count' is distinct from '3' then raise exception 'Third nudge failed'; end if;
  select id into last_notice from public.request_nudge_notices where request_id = review;
  update public.request_nudge_state set last_at = clock_timestamp() - interval '24 hours' where request_id = review;
  if public.send_request_nudge(review, team.id)->>'count' is distinct from '3'
    or (select id from public.request_nudge_notices where request_id = review) is distinct from last_notice then
    raise exception 'Three total nudge limit failed';
  end if;

  if exists (select 1 from public.xp_events where user_id in (sender, reviewer))
    then raise exception 'Nudging paid XP'; end if;
  perform set_config('request.jwt.claim.sub', reviewer::text, true);
  update public.confirmation_requests set status = 'rejected', comment = 'Closed after testing.' where id = review;
  execute 'set local role authenticated';
  if exists (select 1 from public.request_nudge_notices where request_id = review)
    then raise exception 'Closed notice visible'; end if;
  perform set_config('request.jwt.claim.sub', sender::text, true);
  begin
    perform public.send_request_nudge(review, team.id);
    raise exception 'Closed request allowed another nudge';
  exception when insufficient_privilege then null;
  end;
  execute 'reset role';
end;
$$;
-- A disposable database without pg_net can check the full outgoing payload without sending it.
do $test$
declare
  sender uuid := gen_random_uuid();
  reviewer uuid := gen_random_uuid();
  other_user uuid := gen_random_uuid();
  reviewer_session uuid := gen_random_uuid();
  other_session uuid := gen_random_uuid();
  team public.squads;
  mission uuid;
  review uuid;
  body jsonb;
begin
  if to_regclass('net.http_request_queue') is not null or to_regclass('vault.decrypted_secrets') is not null
    or to_regclass('auth.sessions') is not null then return; end if;
  create schema net;
  create schema vault;
  create table auth.sessions (id uuid primary key, user_id uuid, not_after timestamptz);
  create table vault.decrypted_secrets (name text, decrypted_secret text);
  create table net.http_request_queue (body jsonb);
  create table net._http_response (body text);
  execute $stub$
    create function net.http_post(url text, body jsonb, headers jsonb) returns bigint language sql as $$
      insert into net.http_request_queue (body) values ($2) returning 1::bigint
    $$
  $stub$;
  insert into vault.decrypted_secrets values ('request_nudge_expo_access_token', 'test-only');
  insert into public.profiles(id, display_name) values (sender, 'Requester'), (reviewer, 'Reviewer'), (other_user, 'Other');
  insert into auth.sessions(id, user_id) values (reviewer_session, reviewer), (other_session, other_user);
  perform set_config('request.jwt.claim.sub', sender::text, true);
  team := public.create_squad('Push fixture', 5, null);
  perform set_config('request.jwt.claim.sub', reviewer::text, true);
  perform public.join_squad(team.invite_code);
  perform set_config('request.jwt.claims', jsonb_build_object('session_id', reviewer_session)::text, true);
  perform public.set_request_nudge_device('ExpoPushToken[reviewer]', true);
  perform set_config('request.jwt.claim.sub', other_user::text, true);
  perform set_config('request.jwt.claims', jsonb_build_object('session_id', other_session)::text, true);
  perform public.set_request_nudge_device('ExpoPushToken[other]', true);

  insert into public.user_missions(user_id, squad_id, template_key, stage, title, description, evidence_type,
    target_count, difficulty, status, source)
    values (sender, team.id, 'S1_RESUME_FEEDBACK', 1, 'Résumé review', 'Résumé review', 'approval', 1, 2, 'available', 'base')
    returning id into mission;
  insert into public.confirmation_requests(squad_id, user_mission_id, requester_id, reviewer_id)
    values (team.id, mission, sender, reviewer) returning id into review;

  perform set_config('request.jwt.claim.sub', sender::text, true);
  perform public.send_request_nudge(review, team.id);
  perform public.send_request_nudge(review, team.id);
  select q.body into strict body from net.http_request_queue q;
  if jsonb_array_length(body) <> 1 or body->0->>'to' is distinct from 'ExpoPushToken[reviewer]'
    or body->0->'data'->>'requestId' is distinct from review::text or body->0->'data'->>'userId' is distinct from reviewer::text
    or body->0->>'collapseId' is distinct from review::text or body->0->>'tag' is distinct from review::text then
    raise exception 'Push was routed incorrectly';
  end if;

  perform set_config('request.jwt.claim.sub', reviewer::text, true);
  perform public.set_request_nudge_device('ExpoPushToken[reviewer]', false);
  update public.request_nudge_state set last_at = clock_timestamp() - interval '24 hours' where request_id = review;
  perform set_config('request.jwt.claim.sub', sender::text, true);
  perform public.send_request_nudge(review, team.id);
  if (select count(*) from net.http_request_queue) <> 1 or
    (select id::text from public.request_nudge_notices where request_id = review) = body->0->'data'->>'noticeId'
    or (select nudge_count from public.request_nudge_state where request_id = review) <> 2 then
    raise exception 'Disabled push changed in-app notification delivery';
  end if;
end;
$test$;

rollback;
