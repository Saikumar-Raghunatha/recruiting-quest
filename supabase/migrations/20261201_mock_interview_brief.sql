-- Adds private briefs and structured feedback for Mock Interview Quest.
begin;

create table if not exists public.mock_interview_reviews (
  request_id uuid primary key references public.confirmation_requests(id) on delete cascade,
  brief jsonb,
  feedback jsonb
);

alter table public.mock_interview_reviews enable row level security;
revoke all on public.mock_interview_reviews from public, anon, authenticated;

-- Keep the public approval row for Realtime and XP. Mock payloads use the private RPCs.
create or replace function public.guard_mock_interview_request()
returns trigger language plpgsql set search_path = '' as $$
begin
  if current_user in ('authenticated', 'anon') and exists (
    select 1 from public.user_missions m where m.id = new.user_mission_id and m.template_key = 'S4_MOCK_INTERVIEW'
  ) then
    raise insufficient_privilege using message = 'USE_MOCK_INTERVIEW_REVIEW';
  end if;
  return new;
end;
$$;

drop trigger if exists rq_guard_mock_interview_request on public.confirmation_requests;
create trigger rq_guard_mock_interview_request before insert or update on public.confirmation_requests
  for each row execute function public.guard_mock_interview_request();

create or replace function public.send_mock_interview_brief(mission_id uuid, squadmate_id uuid, brief jsonb)
returns uuid language plpgsql security definer set search_path = '' as $$
declare
  actor uuid := auth.uid();
  target_squad uuid;
  applicant text;
  request_key uuid;
  company text := nullif(btrim(brief->>'company'), '');
  role_title text := nullif(btrim(brief->>'role'), '');
  interview_type text := brief->>'type';
  jd text := nullif(btrim(brief->>'jobUrl'), '');
  topics jsonb := coalesce(brief->'topics', '[]'::jsonb);
  note_text text := coalesce(btrim(brief->>'note'), '');
begin
  -- Use the same squad lock as member removal so a new request cannot miss cancellation.
  select s.id into target_squad
    from public.squads s join public.user_missions m on m.squad_id = s.id
    where m.id = mission_id and m.user_id = actor and m.template_key = 'S4_MOCK_INTERVIEW'
      and s.archived_at is null
    for no key update of s;
  if not found or not public.in_active_squad(target_squad) then
    raise insufficient_privilege using message = 'MOCK_MISSION_UNAVAILABLE';
  end if;

  select coalesce(nullif(btrim(p.display_name), ''), 'A squadmate') into applicant
    from public.user_missions m join public.profiles p on p.id = m.user_id
    where m.id = mission_id and m.user_id = actor and m.squad_id = target_squad
      and m.squad_id = p.squad_id and m.template_key = 'S4_MOCK_INTERVIEW' and m.status = 'available'
    for update of m;
  if not found then raise insufficient_privilege using message = 'MOCK_MISSION_UNAVAILABLE'; end if;

  if squadmate_id = actor or not exists (
    select 1 from public.squad_members s join public.profiles p on p.id = s.user_id
    where s.squad_id = target_squad and s.user_id = squadmate_id and not p.is_bot
  ) then
    raise insufficient_privilege using message = 'MOCK_SQUADMATE_UNAVAILABLE';
  end if;

  if company is null or role_title is null or interview_type is null
    or interview_type not in ('behavioral', 'case', 'technical', 'product_sense', 'mixed')
    or char_length(note_text) > 280
    or jsonb_typeof(topics) <> 'array'
    or (jd is not null and (
      jd !~ '^https://(\[[0-9a-fA-F:.]+\]|[[:alnum:]][[:alnum:]._-]*)(:[0-9]+)?([/?#][^[:space:]]*)?$'
      or position(chr(92) in jd) > 0
    )) then
    raise exception 'INVALID_INTERVIEW_BRIEF' using errcode = '22023';
  end if;
  if jsonb_array_length(topics) > 3 or exists (
    select 1 from jsonb_array_elements(topics) as items(topic) where jsonb_typeof(topic) <> 'string'
  ) then
    raise exception 'INVALID_INTERVIEW_BRIEF' using errcode = '22023';
  end if;

  insert into public.confirmation_requests (squad_id, user_mission_id, requester_id, reviewer_id)
    values (target_squad, mission_id, actor, squadmate_id) returning id into request_key;
  insert into public.mock_interview_reviews (request_id, brief)
    values (request_key, jsonb_build_object('company', company, 'role', role_title, 'type', interview_type,
      'jobUrl', jd, 'topics', topics, 'note', note_text));

  insert into public.activity_feed (squad_id, actor_id, type, message)
    values (target_squad, actor, 'approval_requested', format('%s sent a mock interview brief.', applicant));
  return request_key;
end;
$$;

create or replace function public.get_mock_interview_review(request_id uuid)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare
  actor uuid := auth.uid();
  review jsonb;
begin
  select jsonb_build_object('brief', details.brief,
    'feedback', case when r.requester_id = actor then details.feedback end)
    into review
    from public.confirmation_requests r
    join public.user_missions m on m.id = r.user_mission_id
    left join public.mock_interview_reviews details on details.request_id = r.id
    where r.id = get_mock_interview_review.request_id and m.template_key = 'S4_MOCK_INTERVIEW'
      and (r.requester_id = actor or (r.reviewer_id = actor and public.in_active_squad(r.squad_id)));
  if not found then raise insufficient_privilege; end if;
  return review;
end;
$$;

create or replace function public.submit_mock_interview_feedback(request_id uuid, feedback jsonb)
returns void language plpgsql security definer set search_path = '' as $$
declare
  actor uuid := auth.uid();
  review public.confirmation_requests;
  strongest text := nullif(btrim(feedback->>'strongestAnswer'), '');
  improvement text := nullif(btrim(feedback->>'improvement'), '');
  score_number numeric;
  note_text text := coalesce(btrim(feedback->>'comment'), '');
  reviewer_name text;
begin
  select r.* into review
    from public.confirmation_requests r join public.user_missions m on m.id = r.user_mission_id
    where r.id = submit_mock_interview_feedback.request_id and r.reviewer_id = actor
      and r.status = 'pending' and m.status = 'pending_approval' and m.template_key = 'S4_MOCK_INTERVIEW'
    for update of r;
  if not found or not public.in_active_squad(review.squad_id) then
    raise insufficient_privilege using message = 'MOCK_REQUEST_UNAVAILABLE';
  end if;

  if strongest is null or improvement is null or jsonb_typeof(feedback->'score') is distinct from 'number' then
    raise exception 'INVALID_MOCK_FEEDBACK' using errcode = '22023';
  end if;
  score_number := (feedback->>'score')::numeric;
  if score_number < 1 or score_number > 5 or score_number <> trunc(score_number) then
    raise exception 'INVALID_MOCK_FEEDBACK' using errcode = '22023';
  end if;

  -- The upsert also supports a pending request created before briefs were introduced.
  insert into public.mock_interview_reviews (request_id, feedback)
    values (review.id, jsonb_build_object('strongestAnswer', strongest, 'improvement', improvement,
      'score', score_number::int, 'comment', note_text))
    on conflict on constraint mock_interview_reviews_pkey do update set feedback = excluded.feedback;

  update public.confirmation_requests set status = 'approved', comment = 'Mock feedback submitted.'
    where id = review.id;

  select coalesce(nullif(btrim(display_name), ''), 'A squadmate') into reviewer_name
    from public.profiles where id = actor;
  insert into public.activity_feed (squad_id, actor_id, type, message)
    values (review.squad_id, actor, 'approved', format('%s sent private mock interview feedback.', reviewer_name));
end;
$$;

revoke all on function public.send_mock_interview_brief(uuid, uuid, jsonb),
  public.get_mock_interview_review(uuid), public.submit_mock_interview_feedback(uuid, jsonb) from public, anon, authenticated;
grant execute on function public.send_mock_interview_brief(uuid, uuid, jsonb),
  public.get_mock_interview_review(uuid), public.submit_mock_interview_feedback(uuid, jsonb) to authenticated;

commit;
