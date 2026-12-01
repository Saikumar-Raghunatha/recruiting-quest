-- Locks the real interview behind the mock and keeps real-interview logs private.
begin;

alter table public.interviews
  add column if not exists role text,
  add column if not exists interview_time time,
  add column if not exists prep text check (prep in ('day', 'hours', 'both')),
  add column if not exists reminder_at timestamptz,
  add column if not exists notes jsonb not null default '{}'::jsonb check (jsonb_typeof(notes) = 'object');

alter table public.interviews drop constraint if exists interviews_round_check;
alter table public.interviews add constraint interviews_round_check
  check (round in ('screen', 'case', 'technical', 'behavioral', 'final', 'other'));

update public.interviews i set role = a.role
from public.applications a
where i.application_id = a.id and i.user_id = a.user_id and i.role is null;

drop policy if exists interviews_select on public.interviews;
create policy interviews_select on public.interviews for select to authenticated
  using (user_id = auth.uid());

create or replace function public.check_interview_details()
returns trigger language plpgsql set search_path = '' as $$
begin
  -- History imports may have a linked application with the role still blank.
  if tg_op = 'INSERT' and new.role is null and new.application_id is not null then
    select a.role into new.role from public.applications a
      where a.id = new.application_id and a.user_id = new.user_id;
  end if;
  if tg_op = 'UPDATE' and current_user = 'authenticated' then
    if nullif(btrim(new.company), '') is null or nullif(btrim(new.role), '') is null then
      raise exception 'INTERVIEW_COMPANY_AND_ROLE_REQUIRED' using errcode = '22023';
    end if;
    if new.application_id is distinct from old.application_id and new.application_id is not null
      and not exists (select 1 from public.my_applications a where a.id = new.application_id
        and a.user_id = new.user_id and a.squad_ids && new.squad_ids) then
      raise insufficient_privilege;
    end if;
  end if;
  return new;
end;
$$;

drop trigger if exists rq_check_interview_details on public.interviews;
create trigger rq_check_interview_details before insert or update of application_id, company, role
  on public.interviews for each row execute function public.check_interview_details();

-- Preserve historical feed types on replay while restricting new writes.
alter table public.activity_feed drop constraint if exists activity_feed_type_check;
alter table public.activity_feed add constraint activity_feed_type_check check (type in (
  'mission_completed', 'badge_earned', 'level_up', 'approval_requested',
  'approved', 'rejected', 'joined_squad', 'application_logged', 'raid_complete', 'interview_logged'
)) not valid;

do $$
begin
  alter table public.activity_feed validate constraint activity_feed_type_check;
exception when check_violation then
  raise notice 'Existing activity feed rows were preserved. New writes still require an allowed feed type.';
end;
$$;

create or replace function public.create_my_interview(target_squad uuid, details jsonb, local_zone text)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  actor uuid := auth.uid();
  actor_name text;
  draft public.interviews := jsonb_populate_record(null::public.interviews, details);
  saved public.interviews;
  linked_role text;
  awarded int;
begin
  select coalesce(nullif(btrim(display_name), ''), 'A squadmate') into actor_name
    from public.profiles where id = actor for no key update;
  if not found or not public.in_active_squad(target_squad) then raise insufficient_privilege; end if;
  if draft.application_id is not null then
    select role into linked_role from public.applications
      where id = draft.application_id and user_id = actor and squad_ids @> array[target_squad];
    if not found then raise insufficient_privilege; end if;
  end if;
  draft.company := nullif(btrim(draft.company), '');
  draft.role := coalesce(nullif(btrim(draft.role), ''), linked_role);
  if draft.company is null or draft.role is null then
    raise exception 'INTERVIEW_COMPANY_AND_ROLE_REQUIRED' using errcode = '22023';
  end if;

  insert into public.interviews(user_id, squad_ids, shared_squad_ids, application_id, company, role,
    interview_date, interview_time, round, outcome, prep, reminder_at, notes)
  values (actor, array[target_squad], array[target_squad], draft.application_id, draft.company, draft.role,
    draft.interview_date, draft.interview_time, draft.round, coalesce(draft.outcome, 'pending'),
    draft.prep, draft.reminder_at, coalesce(draft.notes, '{}'::jsonb)) returning * into saved;
  awarded := public.award_membership_log_xp(target_squad, saved.id, 'interview', local_zone);

  insert into public.activity_feed (squad_id, actor_id, type, message)
    values (target_squad, actor, 'interview_logged',
      format('%s got an interview for %s at %s! 🎉', actor_name, saved.role, saved.company));

  return jsonb_build_object('interview', to_jsonb(saved), 'xp', awarded);
end;
$$;

update public.squad_catalog set title = 'Mock Interview Quest' where template_key = 'S4_MOCK_INTERVIEW';
update public.squad_catalog set
  description = 'Log your first real interview and save anything you want to remember for next time.',
  evidence_type = 'log_count', log_kind = 'interview'
where template_key = 'S4_REAL_INTERVIEW';

-- The guard runs ahead of the existing proof and XP trigger.
create or replace function public.check_mock_interview_prerequisite()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if new.template_key <> 'S4_REAL_INTERVIEW' then return new; end if;

  new.evidence_type := 'log_count';
  new.log_kind := 'interview';
  if tg_op = 'UPDATE' and old.status = 'completed' then return new; end if;
  if new.status = 'completed' and tg_op = 'INSERT' then raise exception 'MISSION_PROOF_REQUIRED'; end if;
  if new.status <> 'locked' and not exists (
    select 1 from public.user_missions mock
    where mock.user_id = new.user_id and mock.squad_id = new.squad_id
      and mock.template_key = 'S4_MOCK_INTERVIEW' and mock.status = 'completed'
  ) then
    if new.status = 'completed' then raise exception 'MOCK_INTERVIEW_REQUIRED'; end if;
    new.status := 'locked';
  end if;
  return new;
end;
$$;

drop trigger if exists rq_before_real_interview on public.user_missions;
create trigger rq_before_real_interview before insert or update of status, evidence_type, log_kind, template_key
  on public.user_missions for each row execute function public.check_mock_interview_prerequisite();

delete from public.confirmation_requests r using public.user_missions m
where r.user_mission_id = m.id and m.template_key = 'S4_REAL_INTERVIEW' and r.status = 'pending';

update public.user_missions set title = 'Mock Interview Quest' where template_key = 'S4_MOCK_INTERVIEW';
update public.user_missions m set
  description = 'Log your first real interview and save anything you want to remember for next time.',
  evidence_type = 'log_count',
  log_kind = 'interview',
  status = case when m.status = 'completed' then 'completed'
    when exists (
      select 1 from public.user_missions mock
      where mock.user_id = m.user_id and mock.squad_id = m.squad_id
        and mock.template_key = 'S4_MOCK_INTERVIEW' and mock.status = 'completed'
    ) then 'available' else 'locked' end
where m.template_key = 'S4_REAL_INTERVIEW';

commit;
