-- Adds private application details, duplicate confirmation, and atomic status XP.
begin;

alter table public.applications
  add column if not exists source text check (source in ('linkedin', 'company_site', 'referral', 'event', 'other')),
  add column if not exists contact text,
  add column if not exists deadline date,
  add column if not exists follow_up_at timestamptz,
  add column if not exists follow_up_done boolean not null default false;

alter table public.interviews drop constraint if exists interviews_application_id_fkey;
alter table public.interviews add constraint interviews_application_id_fkey
  foreign key (application_id) references public.applications(id) on delete set null;

-- The shared row policy still covers squad counts. The API and Realtime can only
-- select these columns from the base table. The owner view supplies private columns.
drop policy if exists applications_select on public.applications;
create policy applications_select on public.applications for select to authenticated
  using (user_id = auth.uid() or public.shares_active_squad(user_id));
revoke select on public.applications from public, anon, authenticated;
grant select (id, user_id, company, role, status, applied_on) on public.applications to authenticated;
grant insert, update, delete on public.applications to authenticated;

create or replace view public.my_applications with (security_barrier = true, security_invoker = false) as
  select * from public.applications where user_id = auth.uid();
revoke all on public.my_applications from public, anon, authenticated;
grant select on public.my_applications to authenticated;

-- Keep claims when an application is deleted. The UUID prevents repeat awards
-- after edits, and the normalized identity prevents repeat awards after re-adding.
create table if not exists public.application_milestone_claims (
  user_id uuid not null references public.profiles(id) on delete cascade,
  application_id uuid not null,
  identity_key bytea not null,
  status text not null,
  primary key (user_id, identity_key, status)
);
create index if not exists application_milestone_claims_entry_idx
  on public.application_milestone_claims(user_id, application_id, status);
alter table public.application_milestone_claims enable row level security;
revoke all on public.application_milestone_claims from public, anon, authenticated;

drop policy if exists xp_events_reserve_application_milestones on public.xp_events;
create policy xp_events_reserve_application_milestones on public.xp_events as restrictive for insert
  to authenticated with check (reason not like 'Application milestone: %');

create or replace function public.application_identity(company text, role text, applied_on date)
returns bytea language sql immutable strict set search_path = '' as $$
  select sha256(convert_to(jsonb_build_array(
    lower(btrim(regexp_replace(company, '[[:space:]]+', ' ', 'g'))),
    lower(btrim(regexp_replace(role, '[[:space:]]+', ' ', 'g'))),
    applied_on - date '2000-01-01'
  )::text, 'UTF8'));
$$;

create or replace function public.save_my_application(
  entry_id uuid, details jsonb, allow_duplicate boolean, local_timezone text
)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  actor uuid := auth.uid();
  previous public.applications;
  draft public.applications := jsonb_populate_record(null::public.applications, details);
  saved public.applications;
  current_identity bytea;
  previous_identity bytea;
  milestone_xp integer := 0;
  total integer;
begin
  -- Serialize changes for this owner so concurrent saves cannot both get the
  -- same status reward or bypass the duplicate confirmation.
  perform 1 from public.profiles where id = actor for no key update;
  if not found then
    raise exception 'A signed-in profile is required' using errcode = '42501';
  end if;

  draft.company := nullif(btrim(draft.company), '');
  draft.role := nullif(btrim(draft.role), '');
  if draft.company is null or draft.role is null or draft.applied_on is null
     or draft.applied_on > (now() at time zone coalesce(local_timezone, 'UTC'))::date
     or (draft.job_url is not null and draft.job_url !~ '^https://[^/[:space:]?#]+') then
    raise exception 'Invalid application details' using errcode = '22023';
  end if;
  current_identity := public.application_identity(draft.company, draft.role, draft.applied_on);

  if entry_id is not null then
    select * into strict previous from public.applications
      where id = entry_id and user_id = actor for update;
    previous_identity := public.application_identity(previous.company, previous.role, previous.applied_on);
  end if;

  if not coalesce(allow_duplicate, false) and current_identity is distinct from previous_identity and exists (
    select 1 from public.applications a
    where a.user_id = actor and a.applied_on = draft.applied_on and a.id is distinct from entry_id
      and public.application_identity(a.company, a.role, a.applied_on) = current_identity
  ) then
    raise exception 'DUPLICATE_APPLICATION' using errcode = '23505';
  end if;

  if entry_id is null then
    insert into public.applications (user_id, company, role, applied_on, status, job_url, tailoring_note,
      source, contact, deadline, follow_up_at, follow_up_done)
    values (actor, draft.company, draft.role, draft.applied_on, coalesce(draft.status, 'applied'), draft.job_url,
      nullif(btrim(draft.tailoring_note), ''), draft.source, nullif(btrim(draft.contact), ''), draft.deadline,
      draft.follow_up_at, coalesce(draft.follow_up_done, false))
    returning * into saved;
  else
    update public.applications set company = draft.company, role = draft.role, applied_on = draft.applied_on,
      status = draft.status, job_url = draft.job_url, tailoring_note = nullif(btrim(draft.tailoring_note), ''),
      source = draft.source, contact = nullif(btrim(draft.contact), ''), deadline = draft.deadline,
      follow_up_at = draft.follow_up_at, follow_up_done = coalesce(draft.follow_up_done, false)
    where id = entry_id and user_id = actor returning * into saved;

    -- Preserve previously earned milestone claims under an edited identity.
    if current_identity is distinct from previous_identity then
      insert into public.application_milestone_claims (user_id, application_id, identity_key, status)
      select distinct actor, saved.id, current_identity, c.status from public.application_milestone_claims c
        where c.user_id = actor and (c.application_id = saved.id or c.identity_key = previous_identity)
      on conflict do nothing;
    end if;

    if saved.status <> previous.status then
      milestone_xp := case saved.status when 'responded' then 10 when 'interviewing' then 40 when 'offer' then 100 else 0 end;
      if milestone_xp > 0 then
        insert into public.application_milestone_claims (user_id, application_id, identity_key, status)
        select actor, saved.id, current_identity, saved.status
        where not exists (
          select 1 from public.application_milestone_claims c
            where c.user_id = actor and c.application_id = saved.id and c.status = saved.status
        )
        on conflict do nothing;
        if found then
          insert into public.xp_events(user_id, amount, reason)
            values (actor, milestone_xp, 'Application milestone: ' || saved.status);
          perform public.sync_my_xp();
        else
          milestone_xp := 0;
        end if;
      end if;
    end if;
  end if;

  select count(*) into total from public.applications where user_id = actor;
  return jsonb_build_object('application', to_jsonb(saved), 'milestone_xp', milestone_xp, 'total', total,
    'status_changed', coalesce(previous.status <> saved.status, false));
end;
$$;
revoke all on function public.save_my_application(uuid, jsonb, boolean, text) from public, anon, authenticated;
grant execute on function public.save_my_application(uuid, jsonb, boolean, text) to authenticated;

commit;
