-- Adds multi-squad membership, ownership, and shared catalog mission credit.
-- Apply after 20261129_squad_size_optional.sql.
begin;

alter table public.squads
  add column if not exists owner_id uuid references public.profiles(id),
  add column if not exists archived_at timestamptz,
  add column if not exists archive_summary jsonb;

create table if not exists public.squad_members (
  squad_id uuid not null references public.squads(id),
  user_id uuid not null references public.profiles(id),
  joined_at timestamptz not null default clock_timestamp(),
  primary key (squad_id, user_id)
);
create index if not exists squad_members_user_idx on public.squad_members(user_id);

-- Existing profile pointers are active selections after this one-time backfill.
do $$
begin
  if not exists (select 1 from pg_trigger where tgname = 'rq_squad_account_deleted'
      and tgrelid = 'auth.users'::regclass and not tgisinternal) then
    insert into public.squad_members (squad_id, user_id, joined_at)
    select s.id, p.id, coalesce(
      (select min(f.created_at) from public.activity_feed f
        where f.squad_id = s.id and f.actor_id = p.id and f.type = 'joined_squad'),
      greatest(s.created_at, p.created_at))
    from public.profiles p join public.squads s on s.id = p.squad_id
    on conflict do nothing;
    -- Old invite joins could strand a creator in another squad.
    update public.squads s set owner_id = coalesce(
      (select m.user_id from public.squad_members m where m.squad_id = s.id and m.user_id = s.created_by),
      (select m.user_id from public.squad_members m join public.profiles p on p.id = m.user_id
        where m.squad_id = s.id and not p.is_bot order by m.joined_at, m.user_id limit 1)
    );
    update public.squads set archived_at = now() where owner_id is null;
    insert into public.squad_members(squad_id, user_id, joined_at)
    select id, created_by, created_at from public.squads where owner_id is null
    on conflict do nothing;
  end if;
end;
$$;

create or replace function public.can_read_squad(target_squad uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.squad_members m
    where m.squad_id = target_squad and m.user_id = auth.uid());
$$;

create or replace function public.in_active_squad(target_squad uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select public.can_read_squad(target_squad) and exists (
    select 1 from public.squads s where s.id = target_squad and s.archived_at is null);
$$;

create or replace function public.shares_active_squad(other_user uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.squad_members mine
    join public.squad_members other using (squad_id)
    join public.squads s on s.id = mine.squad_id
    where mine.user_id = auth.uid() and other.user_id = other_user and s.archived_at is null
  );
$$;

alter table public.squad_members enable row level security;
revoke all on public.squad_members from public, anon, authenticated;
grant select on public.squad_members to authenticated;
drop policy if exists squad_members_select on public.squad_members;
create policy squad_members_select on public.squad_members for select to authenticated
  using (public.can_read_squad(squad_id));

drop policy if exists squads_select on public.squads;
create policy squads_select on public.squads for select to authenticated using (public.can_read_squad(id));
drop policy if exists squad_weekly_goals_select on public.squad_weekly_goals;
create policy squad_weekly_goals_select on public.squad_weekly_goals for select to authenticated
  using (public.can_read_squad(squad_id));
drop policy if exists profiles_select on public.profiles;
create policy profiles_select on public.profiles for select to authenticated
  using (id = auth.uid() or public.shares_active_squad(id));

do $$
declare
  table_name text;
begin
  foreach table_name in array array['user_missions','evidence','applications','coffee_chats','interviews','xp_events','user_badges'] loop
    execute format('drop policy if exists %I on public.%I', table_name || '_select', table_name);
    execute format('create policy %I on public.%I for select to authenticated using (user_id = auth.uid() or public.shares_active_squad(user_id))',
      table_name || '_select', table_name);
  end loop;
end;
$$;

drop policy if exists user_missions_insert on public.user_missions;
create policy user_missions_insert on public.user_missions for insert to authenticated
  with check (user_id = auth.uid() and status in ('locked', 'available'));

drop policy if exists confirmation_requests_select on public.confirmation_requests;
create policy confirmation_requests_select on public.confirmation_requests for select to authenticated
  using (requester_id = auth.uid() or public.can_read_squad(squad_id));
drop policy if exists confirmation_requests_insert on public.confirmation_requests;
create policy confirmation_requests_insert on public.confirmation_requests for insert to authenticated
  with check (requester_id = auth.uid() and status = 'pending' and public.in_active_squad(squad_id)
    and exists (select 1 from public.squad_members m where m.squad_id = confirmation_requests.squad_id
      and m.user_id = reviewer_id)
    and exists (select 1 from public.user_missions m where m.id = user_mission_id
      and m.user_id = auth.uid() and m.evidence_type = 'approval' and m.status = 'available'));
drop policy if exists confirmation_requests_update on public.confirmation_requests;
create policy confirmation_requests_update on public.confirmation_requests for update to authenticated
  using (reviewer_id = auth.uid() and status = 'pending' and public.in_active_squad(squad_id))
  with check (reviewer_id = auth.uid() and public.in_active_squad(squad_id));
revoke update on public.confirmation_requests from public, anon, authenticated;
grant update (status, comment, responded_at) on public.confirmation_requests to authenticated;

drop policy if exists activity_feed_select on public.activity_feed;
create policy activity_feed_select on public.activity_feed for select to authenticated
  using (public.can_read_squad(squad_id));
drop policy if exists activity_feed_insert on public.activity_feed;
create policy activity_feed_insert on public.activity_feed for insert to authenticated
  with check (actor_id = auth.uid() and public.in_active_squad(squad_id));

create or replace function public.next_active_squad(member uuid, excluded_squad uuid)
returns uuid language sql stable security definer set search_path = '' as $$
  select m.squad_id from public.squad_members m join public.squads s on s.id = m.squad_id
  where m.user_id = member and m.squad_id <> excluded_squad and s.archived_at is null
  order by m.joined_at, m.squad_id limit 1;
$$;

create or replace function public.select_active_squad(target_squad uuid)
returns void language plpgsql security definer set search_path = '' as $$
begin
  perform 1 from public.squads where id = target_squad and archived_at is null for no key update;
  if not found or not public.in_active_squad(target_squad) then
    raise insufficient_privilege using message = 'SQUAD_MEMBERSHIP_REQUIRED';
  end if;
  update public.profiles set squad_id = target_squad where id = auth.uid();
end;
$$;

create or replace function public.lock_owned_squad(target_squad uuid)
returns void language plpgsql security definer set search_path = '' as $$
begin
  perform 1 from public.squads where id = target_squad and archived_at is null
    and owner_id = auth.uid() for no key update;
  if not found then raise insufficient_privilege using message = 'SQUAD_OWNER_REQUIRED'; end if;
end;
$$;

create or replace function public.cancel_squad_member_reviews(target_squad uuid, member uuid)
returns void language sql security definer set search_path = '' as $$
  update public.confirmation_requests set status = 'rejected',
    comment = 'The review was canceled because a squad member left.',
    responded_at = clock_timestamp()
  where squad_id = target_squad and status = 'pending'
    and (requester_id = member or reviewer_id = member);
$$;

create or replace function public.remove_membership(target_squad uuid, member uuid)
returns void language plpgsql security definer set search_path = '' as $$
begin
  delete from public.squad_members where squad_id = target_squad and user_id = member;
  perform public.cancel_squad_member_reviews(target_squad, member);
  -- Serialize the fallback selection even when the current pointer is another squad.
  perform 1 from public.profiles where id = member for no key update;
  update public.profiles set squad_id = public.next_active_squad(member, target_squad)
    where id = member and squad_id = target_squad;
end;
$$;

create or replace function public.remove_squad_member(target_squad uuid, member uuid)
returns void language plpgsql security definer set search_path = '' as $$
begin
  perform public.lock_owned_squad(target_squad);
  if member = auth.uid() then raise exception 'TRANSFER_REQUIRED'; end if;
  perform public.remove_membership(target_squad, member);
end;
$$;

create or replace function public.transfer_squad_ownership(target_squad uuid, new_owner uuid)
returns void language plpgsql security definer set search_path = '' as $$
begin
  perform public.lock_owned_squad(target_squad);
  if not exists (select 1 from public.squad_members m join public.profiles p on p.id = m.user_id
    where m.squad_id = target_squad and m.user_id = new_owner and not p.is_bot) then
    raise exception 'OWNER_MUST_BE_MEMBER';
  end if;
  update public.squads set owner_id = new_owner where id = target_squad;
end;
$$;

create or replace function public.leave_squad(target_squad uuid)
returns void language plpgsql security definer set search_path = '' as $$
declare
  owner uuid;
begin
  select owner_id into owner from public.squads where id = target_squad and archived_at is null for no key update;
  if not found or not public.in_active_squad(target_squad) then
    raise insufficient_privilege using message = 'SQUAD_MEMBERSHIP_REQUIRED';
  end if;
  if owner = auth.uid() then
    if exists (select 1 from public.squad_members where squad_id = target_squad and user_id <> owner) then
      raise exception 'TRANSFER_REQUIRED';
    end if;
    raise exception 'ARCHIVE_REQUIRED';
  end if;
  perform public.remove_membership(target_squad, auth.uid());
end;
$$;

create or replace function public.freeze_squad(target_squad uuid)
returns void language plpgsql security definer set search_path = '' as $$
declare
  monday date := date_trunc('week', statement_timestamp() at time zone 'America/Chicago')::date;
begin
  update public.squads s set archived_at = clock_timestamp(), archive_summary = jsonb_build_object(
    'goal', public.squad_goal_for_week(s.id, monday, s.weekly_raid_target),
    'members', coalesce((
      select jsonb_agg(jsonb_build_object('id', p.id, 'name', p.display_name, 'applications', (
        select count(*) from public.applications a where a.user_id = p.id
          and a.applied_on >= monday and a.applied_on < monday + 7
      )) order by m.joined_at, p.id)
      from public.squad_members m join public.profiles p on p.id = m.user_id where m.squad_id = s.id
    ), '[]'::jsonb)
  ) where s.id = target_squad and s.archived_at is null;
  perform 1 from public.profiles p join public.squad_members m on m.user_id = p.id
    where m.squad_id = target_squad order by p.id for no key update of p;
  update public.profiles p set squad_id = public.next_active_squad(p.id, target_squad)
    where p.squad_id = target_squad;
end;
$$;

create or replace function public.archive_squad(target_squad uuid)
returns void language plpgsql security definer set search_path = '' as $$
begin
  perform public.lock_owned_squad(target_squad);
  if exists (select 1 from public.squad_members where squad_id = target_squad and user_id <> auth.uid()) then
    raise exception 'TRANSFER_REQUIRED';
  end if;
  perform public.freeze_squad(target_squad);
end;
$$;

-- Keep historical records when Supabase deletes a login. Active ownership goes to
-- the earliest current member; UUID provides a stable tie-break for legacy dates.
create or replace function public.on_squad_account_deleted()
returns trigger language plpgsql security definer set search_path = '' as $$
declare
  membership record;
  replacement uuid;
begin
  for membership in
    select s.id, s.owner_id, s.archived_at from public.squads s
    join public.squad_members m on m.squad_id = s.id
    where m.user_id = old.id order by s.id for no key update of s
  loop
    if membership.owner_id = old.id then
      select m.user_id into replacement from public.squad_members m
      join public.profiles p on p.id = m.user_id
      where m.squad_id = membership.id and m.user_id <> old.id and not p.is_bot
      order by m.joined_at, m.user_id limit 1;
      if replacement is null then perform public.freeze_squad(membership.id); end if;
      update public.squads set owner_id = replacement where id = membership.id;
    end if;
    perform public.remove_membership(membership.id, old.id);
  end loop;
  return old;
end;
$$;

drop trigger if exists rq_squad_account_deleted on auth.users;
create trigger rq_squad_account_deleted before delete on auth.users
  for each row execute function public.on_squad_account_deleted();

create table if not exists public.squad_catalog (
  template_key text primary key,
  title text not null,
  description text not null,
  stage int not null,
  evidence_type text not null,
  log_kind text,
  target_count int not null,
  difficulty int not null,
  is_recommendation boolean not null,
  xp int not null
);
alter table public.squad_catalog enable row level security;
revoke all on public.squad_catalog from public, anon, authenticated;

-- Catalog mirror for server-side validation, proof setup, and XP amounts.
insert into public.squad_catalog values
  ('S1_UPLOAD_RESUME', 'Upload your résumé', 'Share a link to your résumé so your squad and the app can see it.', 1, 'link', null, 1, 1, false, 30),
  ('S1_RESUME_FEEDBACK', 'Get résumé feedback from your squad', 'Ask a squadmate to review your résumé and confirm it''s ready.', 1, 'approval', null, 1, 2, false, 60),
  ('S1_UPDATE_LINKEDIN', 'Update your LinkedIn', 'Bring your LinkedIn profile up to date for your target role.', 1, 'link', null, 1, 1, false, 30),
  ('S2_COFFEE_CHATS_3', 'Log 3 coffee chats', 'Reach out to alumni or people at your target companies and log 3 conversations.', 2, 'log_count', 'coffee_chat', 3, 2, false, 80),
  ('S3_APPLICATIONS_10', 'Log 10 applications', 'Log 10 applications and add a short résumé tailoring note to at least 3 of them.', 3, 'log_count', 'application', 10, 2, false, 120),
  ('S4_MOCK_INTERVIEW', 'Do a mock interview with a squadmate', 'Practice a full interview with a squadmate and get their feedback.', 4, 'approval', null, 1, 2, false, 60),
  ('S4_REAL_INTERVIEW', 'Land your first real interview', 'Get invited to a real interview, confirmed by a squadmate who sees the invite.', 4, 'approval', null, 1, 3, false, 250),
  ('S5_LOG_OUTCOME', 'Get an offer or final decision', 'Reach an offer or final decision on an application, confirmed by a squadmate who sees it.', 5, 'approval', null, 1, 3, false, 500),
  ('REC_REWORK_RESUME', 'Rework your résumé', 'Revise your résumé and get a squadmate to approve it.', 1, 'approval', null, 1, 2, true, 60),
  ('REC_GET_REFERRALS', 'Get 2 referrals', 'Ask 2 different contacts for a referral and have a squadmate confirm their messages.', 2, 'approval', null, 1, 3, true, 250),
  ('REC_PRACTICE_BEHAVIORAL', 'Practice 3 behavioral questions with your squad', 'Run 3+ behavioral practice questions with a squadmate and get their feedback.', 4, 'approval', null, 1, 2, true, 60),
  ('REC_PRACTICE_CASE', 'Run a case/product-sense mock', 'Run a full case or product-sense question with a squadmate and get their feedback.', 4, 'approval', null, 1, 3, true, 60),
  ('REC_NETWORK_SPRINT', 'Networking sprint: 2 more coffee chats', 'Log 2 more coffee chats to keep building your network.', 2, 'log_count', 'coffee_chat', 2, 2, true, 60),
  ('REC_APPLICATION_PUSH', 'Application push: 5 more this week', 'Log 5 more applications this week to stay on pace.', 3, 'log_count', 'application', 5, 2, true, 80),
  ('REC_STRETCH_ROLES', 'Apply to 3 stretch roles', 'Apply to 3 roles one level above your target and log them.', 3, 'log_count', 'application', 3, 3, true, 100)
on conflict (template_key) do update set title = excluded.title, description = excluded.description,
  stage = excluded.stage, evidence_type = excluded.evidence_type, log_kind = excluded.log_kind,
  target_count = excluded.target_count, difficulty = excluded.difficulty,
  is_recommendation = excluded.is_recommendation, xp = excluded.xp;

create table if not exists public.squad_missions (
  squad_id uuid not null references public.squads(id),
  template_key text not null references public.squad_catalog(template_key),
  assigned_at timestamptz not null default clock_timestamp(),
  primary key (squad_id, template_key)
);
create table if not exists public.squad_mission_credits (
  squad_id uuid not null references public.squads(id),
  mission_id uuid not null,
  user_id uuid not null references public.profiles(id),
  template_key text not null references public.squad_catalog(template_key),
  completed_at timestamptz not null,
  primary key (squad_id, mission_id)
);
create index if not exists squad_mission_credits_user_idx on public.squad_mission_credits(user_id, completed_at);
alter table public.squad_missions enable row level security;
alter table public.squad_mission_credits enable row level security;
revoke all on public.squad_missions, public.squad_mission_credits from public, anon, authenticated;
grant select on public.squad_missions, public.squad_mission_credits to authenticated;
drop policy if exists squad_missions_select on public.squad_missions;
create policy squad_missions_select on public.squad_missions for select to authenticated
  using (public.can_read_squad(squad_id));
drop policy if exists squad_mission_credits_select on public.squad_mission_credits;
create policy squad_mission_credits_select on public.squad_mission_credits for select to authenticated
  using (user_id = auth.uid() or public.can_read_squad(squad_id));

create or replace function public.squad_mission_progress(target_squad uuid)
returns table(template_key text, credited boolean, completions bigint)
language sql stable security definer set search_path = '' as $$
  select a.template_key, coalesce(bool_or(c.user_id = auth.uid()), false), count(c.mission_id)
  from public.squad_missions a left join public.squad_mission_credits c
    on c.squad_id = a.squad_id and c.template_key = a.template_key
  where a.squad_id = target_squad and public.can_read_squad(target_squad)
  group by a.template_key, a.assigned_at order by a.assigned_at, a.template_key;
$$;

create or replace function public.set_squad_mission(target_squad uuid, mission_key text, assigned boolean)
returns void language plpgsql security definer set search_path = '' as $$
begin
  perform public.lock_owned_squad(target_squad);
  if not exists (select 1 from public.squad_catalog where template_key = mission_key) then
    raise exception 'UNKNOWN_MISSION';
  end if;
  if assigned then
    insert into public.squad_missions(squad_id, template_key) values (target_squad, mission_key) on conflict do nothing;
  else
    delete from public.squad_missions where squad_id = target_squad and template_key = mission_key;
  end if;
  -- Notify the squad even when only its catalog selection changed.
  update public.squads set owner_id = owner_id where id = target_squad;
end;
$$;

-- The recommendation engine and the squad assignment can both open the same template.
-- Keep at most one unfinished instance without blocking a later, repeatable recommendation.
create or replace function public.keep_one_open_mission()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  perform 1 from public.profiles where id = new.user_id for no key update;
  if exists (select 1 from public.user_missions m where m.user_id = new.user_id
      and m.template_key = new.template_key and (new.source = 'base' or m.status <> 'completed')) then
    return null;
  end if;
  return new;
end;
$$;
drop trigger if exists rq_keep_one_open_mission on public.user_missions;
create trigger rq_keep_one_open_mission before insert on public.user_missions
  for each row execute function public.keep_one_open_mission();

create or replace function public.open_squad_mission(target_squad uuid, mission_key text)
returns uuid language plpgsql security definer set search_path = '' as $$
declare
  actor uuid := auth.uid();
  mission uuid;
  current_stage int;
begin
  if not public.in_active_squad(target_squad) or not exists (
    select 1 from public.squad_missions where squad_id = target_squad and template_key = mission_key
  ) then raise insufficient_privilege using message = 'MISSION_NOT_ASSIGNED'; end if;
  select p.current_stage into current_stage from public.profiles p where p.id = actor for no key update;
  select m.id into mission from public.user_missions m join public.squad_catalog c using (template_key)
  where m.user_id = actor and m.template_key = mission_key and (
    not c.is_recommendation or m.status <> 'completed' or exists (
      select 1 from public.squad_mission_credits credit where credit.squad_id = target_squad
        and credit.mission_id = m.id
    )
  )
  order by (m.status <> 'completed') desc, m.created_at desc, m.id limit 1;
  if mission is not null then return mission; end if;
  insert into public.user_missions (user_id,template_key,title,description,stage,evidence_type,log_kind,
    target_count,difficulty,status,source,reason)
  select actor,template_key,title,description,stage,evidence_type,log_kind,target_count,difficulty,
    case when is_recommendation or stage <= current_stage then 'available' else 'locked' end,
    case when is_recommendation then 'recommended' else 'base' end,
    case when is_recommendation then 'Assigned by your squad.' end
  from public.squad_catalog where template_key = mission_key returning id into mission;
  return mission;
end;
$$;

alter table public.xp_events add column if not exists mission_receipt_claimed boolean not null default true;

-- Mission state, shared credit, and the mission ledger entry are one transaction.
-- The client later consumes the receipt to display the award once.
create or replace function public.capture_squad_mission_credit()
returns trigger language plpgsql security definer set search_path = '' as $$
declare
  template public.squad_catalog;
  qualifying_logs int;
  tailored_logs int;
  total int;
  completion_time timestamptz := clock_timestamp();
begin
  if old.template_key is distinct from new.template_key or old.user_id is distinct from new.user_id then
    raise exception 'MISSION_IDENTITY_CHANGED';
  end if;
  if current_setting('rq.loading_sample', true) = 'yes' then return new; end if;
  if old.status = 'completed' then
    new.status := old.status;
    new.completed_at := old.completed_at;
    return new;
  end if;
  if new.status <> 'completed' then return new; end if;
  select * into template from public.squad_catalog where template_key = new.template_key;
  if not found then return new; end if;
  if not exists (select 1 from public.evidence e where e.user_mission_id = new.id
      and e.user_id = new.user_id and e.type = template.evidence_type
      and (e.type <> 'link' or case new.template_key
        when 'S1_UPDATE_LINKEDIN' then e.url ~* '^https://([a-z0-9-]+\.)*linkedin\.com([/?#]|$)'
        when 'S1_UPLOAD_RESUME' then e.url ~* '^https://([a-z0-9-]+\.)*(drive\.google\.com|docs\.google\.com|onedrive\.live\.com|1drv\.ms|dropbox\.com)([/?#]|$)'
        else e.url ~ '^https://[^ /]+'
      end)) then
    raise exception 'MISSION_PROOF_REQUIRED';
  end if;
  if template.evidence_type = 'approval' then
    select min(coalesce(r.responded_at, r.created_at)) into completion_time
    from public.confirmation_requests r where r.user_mission_id = new.id
      and r.requester_id = new.user_id and r.status = 'approved';
    if completion_time is null then raise exception 'MISSION_PROOF_REQUIRED'; end if;
  end if;

  if template.evidence_type = 'log_count' then
    if template.log_kind = 'application' then
      select count(*), count(*) filter (where nullif(btrim(tailoring_note), '') is not null)
        into qualifying_logs, tailored_logs from public.applications
      where user_id = new.user_id and (not template.is_recommendation or created_at >= new.created_at);
    elsif template.log_kind = 'coffee_chat' then
      select count(*) into qualifying_logs from public.coffee_chats
      where user_id = new.user_id and (not template.is_recommendation or created_at >= new.created_at);
    elsif template.log_kind = 'interview' then
      select count(*) into qualifying_logs from public.interviews
      where user_id = new.user_id and (not template.is_recommendation or created_at >= new.created_at);
    elsif template.log_kind = 'offer' then
      select count(*) into qualifying_logs from public.applications where user_id = new.user_id and status = 'offer'
        and (not template.is_recommendation or created_at >= new.created_at);
    end if;
    if coalesce(qualifying_logs, 0) < template.target_count
      or (template.template_key = 'S3_APPLICATIONS_10' and tailored_logs < 3) then
      raise exception 'MISSION_PROOF_REQUIRED';
    end if;
  end if;

  new.completed_at := completion_time;
  new.xp_awarded := template.xp;
  insert into public.squad_mission_credits(squad_id, mission_id, user_id, template_key, completed_at)
  select a.squad_id, new.id, new.user_id, new.template_key, new.completed_at
  from public.squad_missions a join public.squad_members m on m.squad_id = a.squad_id
  join public.squads s on s.id = a.squad_id
  where a.template_key = new.template_key and m.user_id = new.user_id and s.archived_at is null
    and a.assigned_at <= completion_time and m.joined_at <= completion_time
  on conflict do nothing;

  if template.xp > 0 and not exists (
    select 1 from public.xp_events where user_id = new.user_id and user_mission_id = new.id
  ) then
    insert into public.xp_events(id, user_id, amount, reason, user_mission_id, mission_receipt_claimed)
    values (new.id, new.user_id, template.xp, 'Completed: ' || new.title, new.id, false);
    perform 1 from public.profiles where id = new.user_id for no key update;
    select coalesce(sum(amount), 0)::int into total from public.xp_events where user_id = new.user_id;
    update public.profiles set xp_total = total, level = public.level_for_xp(total) where id = new.user_id;
  end if;
  return new;
end;
$$;
drop trigger if exists rq_capture_squad_credit on public.user_missions;
create trigger rq_capture_squad_credit before update of status, completed_at, template_key, user_id on public.user_missions
  for each row execute function public.capture_squad_mission_credit();

create or replace function public.set_squad_review_timestamp()
returns trigger language plpgsql set search_path = '' as $$
begin
  if old.status = 'pending' and new.status <> 'pending' then
    new.responded_at := clock_timestamp();
  end if;
  return new;
end;
$$;
drop trigger if exists rq_set_squad_review_timestamp on public.confirmation_requests;
create trigger rq_set_squad_review_timestamp before update of status on public.confirmation_requests
  for each row execute function public.set_squad_review_timestamp();

create or replace function public.sync_reviewed_squad_mission()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if tg_op = 'INSERT' then
    if new.status <> 'pending' then return new; end if;
    update public.user_missions set status = 'pending_approval'
    where id = new.user_mission_id and user_id = new.requester_id
      and evidence_type = 'approval' and status = 'available';
    if not found then raise exception 'MISSION_REVIEW_UNAVAILABLE'; end if;
    return new;
  end if;
  if old.status <> 'pending' then return new; end if;
  if new.status = 'approved' then
    insert into public.evidence (id, user_mission_id, user_id, type, url, note)
      values (new.user_mission_id, new.user_mission_id, new.requester_id, 'approval', new.attachment_url, new.comment)
      on conflict (id) do nothing;
    update public.user_missions set status = 'completed', completed_at = new.responded_at
      where id = new.user_mission_id and user_id = new.requester_id
        and evidence_type = 'approval' and status in ('pending_approval', 'available');
  elsif new.status = 'rejected' and not exists (
    select 1 from public.confirmation_requests
    where user_mission_id = new.user_mission_id and status in ('pending', 'approved')
  ) then
    update public.user_missions set status = 'available'
      where id = new.user_mission_id and user_id = new.requester_id and status = 'pending_approval';
  end if;
  return new;
end;
$$;
drop trigger if exists rq_complete_reviewed_mission on public.confirmation_requests;
create trigger rq_complete_reviewed_mission after insert or update of status on public.confirmation_requests
  for each row execute function public.sync_reviewed_squad_mission();

-- Clear unresolved legacy rejections. New reviews transition the mission transactionally.
update public.user_missions m set status = 'available'
where m.status = 'pending_approval'
  and exists (select 1 from public.confirmation_requests r where r.user_mission_id = m.id and r.status = 'rejected')
  and not exists (select 1 from public.confirmation_requests r where r.user_mission_id = m.id
    and r.status in ('pending', 'approved'));

create or replace function public.award_mission_xp(mission uuid)
returns int language sql security definer set search_path = '' as $$
  with claimed as (
    update public.xp_events set mission_receipt_claimed = true
    where id = mission and user_mission_id = mission and user_id = auth.uid() and not mission_receipt_claimed
    returning amount
  )
  select coalesce((select amount from claimed), 0);
$$;
drop policy if exists xp_events_mission_rpc on public.xp_events;
create policy xp_events_mission_rpc on public.xp_events as restrictive for insert to authenticated
  with check (user_mission_id is null);

create or replace function public.my_week_missions(week_from timestamptz, week_until timestamptz)
returns table(mission_id uuid, title text, completed_at timestamptz, squads jsonb)
language sql stable security definer set search_path = '' as $$
  select m.id, m.title, m.completed_at, coalesce((
    select jsonb_agg(jsonb_build_object('id',s.id,'name',s.name) order by s.name,s.id)
    from public.squad_mission_credits c join public.squads s on s.id = c.squad_id
    where c.mission_id = m.id and c.user_id = auth.uid()
  ), '[]'::jsonb)
  from public.user_missions m where m.user_id = auth.uid() and m.status = 'completed'
    and m.completed_at >= week_from and m.completed_at < week_until
  order by m.completed_at desc, m.id;
$$;

create or replace function public.create_squad(squad_name text, weekly_goal int, squad_max_size int)
returns squads
language plpgsql
security definer
set search_path = public
as $$
declare
  new_squad squads;
  code text;
  code_alphabet text := 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'; -- no 0/O/1/I (docs/03 #5)
  attempt int := 0;
  max_attempts int := 5;
  actor_name text;
begin
  if nullif(btrim(squad_name), '') is null then
    raise exception 'INVALID_SQUAD_NAME';
  end if;
  if weekly_goal is null or weekly_goal < 1 then
    raise exception 'INVALID_WEEKLY_GOAL';
  end if;
  if squad_max_size < 2 then
    raise exception 'INVALID_MAX_SIZE';
  end if;

  perform 1 from profiles where id = auth.uid() for no key update;
  if not found then
    raise insufficient_privilege using message = 'PROFILE_REQUIRED';
  end if;
  loop
    attempt := attempt + 1;
    code := '';
    for i in 1..6 loop
      code := code || substr(code_alphabet, 1 + floor(random() * length(code_alphabet))::int, 1);
    end loop;

    begin
      insert into squads (name, invite_code, created_by, owner_id, weekly_raid_target, max_size)
      values (btrim(squad_name), code, auth.uid(), auth.uid(), weekly_goal, squad_max_size)
      returning * into new_squad;
      exit;
    exception when unique_violation then
      -- invite_code is UNIQUE; retry with a fresh code rather than failing outright
      -- (33^6 possible codes makes repeated collisions practically impossible).
      if attempt >= max_attempts then
        raise exception 'COULD_NOT_CREATE_CODE';
      end if;
    end;
  end loop;

  insert into squad_members(squad_id, user_id) values (new_squad.id, auth.uid());
  update profiles set squad_id = new_squad.id where id = auth.uid();

  select p.display_name into actor_name from profiles p where p.id = auth.uid();

  insert into activity_feed (squad_id, actor_id, type, message)
  values (
    new_squad.id,
    auth.uid(),
    'joined_squad',
    coalesce(actor_name, 'A new squadmate') || ' started the squad 🎉'
  );

  return new_squad;
end;
$$;

create or replace function public.join_squad(code text)
returns squads
language plpgsql
security definer
set search_path = public
as $$
declare
  target_squad squads;
  member_count int;
  actor_name text;
begin
  -- Serialize joins, capacity edits and raid claims on the squad row.
  select * into target_squad from squads where invite_code = upper(btrim(code)) for no key update;

  if target_squad.id is null or target_squad.archived_at is not null then
    raise exception 'CODE_NOT_FOUND';
  end if;

  perform 1 from profiles where id = auth.uid() for no key update;
  if not found then
    raise insufficient_privilege using message = 'PROFILE_REQUIRED';
  end if;

  if exists (select 1 from squad_members where squad_id = target_squad.id and user_id = auth.uid()) then
    update profiles set squad_id = target_squad.id where id = auth.uid();
    return target_squad;
  end if;

  if target_squad.max_size is not null then
    select count(*) into member_count from squad_members where squad_id = target_squad.id;
    if member_count >= target_squad.max_size then
      raise exception 'SQUAD_FULL';
    end if;
  end if;

  insert into squad_members(squad_id, user_id) values (target_squad.id, auth.uid());
  update profiles set squad_id = target_squad.id where id = auth.uid();
  select display_name into actor_name from profiles where id = auth.uid();
  insert into activity_feed(squad_id, actor_id, type, message)
  values (target_squad.id, auth.uid(), 'joined_squad',
    coalesce(nullif(btrim(actor_name), ''), 'A new squadmate') || ' joined the squad 🎉');

  return target_squad;
end;
$$;

create or replace function public.update_squad_settings(squad_id uuid, squad_max_size int, weekly_goal int)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  squad public.squads;
  member_count int;
  next_monday date;
begin
  select * into squad from public.squads s where s.id = $1 and s.archived_at is null for no key update;
  if squad.owner_id is distinct from auth.uid() or auth.uid() is null then
    raise insufficient_privilege using message = 'SQUAD_CREATOR_REQUIRED';
  end if;
  if squad_max_size < 2 then
    raise exception 'INVALID_MAX_SIZE';
  end if;
  if weekly_goal is not null and weekly_goal < 1 then
    raise exception 'INVALID_WEEKLY_GOAL';
  end if;

  if squad_max_size is not null then
    select count(*) into member_count from public.squad_members m where m.squad_id = squad.id;
    if squad_max_size < member_count then
      raise exception 'MAX_SIZE_BELOW_MEMBERS:%', member_count;
    end if;
  end if;

  if weekly_goal is not null then
    -- Match the shared raid cutoff. Use the clock after taking the lock so a save
    -- that waited across midnight cannot overwrite the newly active week.
    next_monday := date_trunc('week', clock_timestamp() at time zone 'America/Chicago')::date + 7;
    insert into public.squad_weekly_goals as goals (squad_id, week_start, target)
    values (squad.id, next_monday, weekly_goal)
    on conflict on constraint squad_weekly_goals_pkey do update set target = excluded.target;
  end if;

  -- Also publish a squad update when only the upcoming goal changed.
  update public.squads set max_size = squad_max_size where id = squad.id;
end;
$$;

create or replace function public.claim_weekly_raid(raid_squad_id uuid)
returns int language plpgsql security definer set search_path = '' as $$
declare
  actor uuid := auth.uid();
  -- The demo phones use Austin time. The database clock owns the shared cutoff.
  raid_monday date := date_trunc('week', statement_timestamp() at time zone 'America/Chicago')::date;
  raid_year int := extract(year from raid_monday);
  raid_reason text := 'RAID_' || raid_year || '-W' ||
    lpad(((raid_monday - make_date(raid_year, 1, 1)) / 7 + 1)::text, 2, '0');
  target int;
  member_ids uuid[];
  human_ids uuid[];
  paid_ids uuid[];
begin
  select weekly_raid_target into target from public.squads
  where id = raid_squad_id and archived_at is null for no key update;
  if not found or not public.in_active_squad(raid_squad_id) then
    raise insufficient_privilege using message = 'Squad membership is required';
  end if;
  target := public.squad_goal_for_week(raid_squad_id, raid_monday, target);

  if exists (
    select 1 from public.weekly_raid_payouts where squad_id = raid_squad_id and week_start = raid_monday
  ) then
    return 0;
  end if;

  -- Lock in a stable order and use one membership snapshot for counting and paying.
  select array_agg(id), array_agg(id) filter (where not is_bot)
  into member_ids, human_ids
  from (
    select p.id, p.is_bot from public.profiles p join public.squad_members m on m.user_id = p.id
    where m.squad_id = raid_squad_id order by p.id for no key update of p
  ) as members;

  if not coalesce(actor = any(human_ids), false) then
    raise exception 'Squad membership is required' using errcode = '42501';
  end if;

  if target is null or target <= 0 or (
    select count(*) from public.applications
    where user_id = any(human_ids) and applied_on >= raid_monday and applied_on < raid_monday + 7
  ) < target then
    return 0;
  end if;

  insert into public.weekly_raid_payouts (squad_id, week_start)
  values (raid_squad_id, raid_monday) on conflict do nothing;
  if not found then
    return 0;
  end if;

  -- Attribute matching legacy awards so they are credited to this squad only once.
  update public.xp_events as event
  set raid_squad_id = claim_weekly_raid.raid_squad_id
  where event.user_id = any(member_ids) and event.reason = raid_reason
    and event.amount = 100 and event.raid_squad_id is null;

  with paid as (
    insert into public.xp_events (user_id, amount, reason, raid_squad_id)
    select member_id, 100, raid_reason, claim_weekly_raid.raid_squad_id
    from unnest(member_ids) as members(member_id)
    where not exists (
      select 1 from public.xp_events
      where user_id = member_id and reason = raid_reason and amount = 100
        and xp_events.raid_squad_id = claim_weekly_raid.raid_squad_id
    )
    returning user_id
  )
  select array_agg(user_id) into paid_ids from paid;

  update public.profiles as p
  set xp_total = totals.total, level = public.level_for_xp(totals.total)
  from (
    select user_id, sum(amount)::int as total
    from public.xp_events where user_id = any(member_ids) group by user_id
  ) as totals
  where p.id = totals.user_id;

  insert into public.activity_feed (squad_id, actor_id, type, message)
  values (raid_squad_id, actor, 'raid_complete', '🏁 Raid complete!');

  return case when actor = any(paid_ids) then 100 else 0 end;
end;
$$;

create or replace function public.load_my_sample_history(
  account_id uuid, expected_event_count bigint, variant text, sample jsonb
)
returns boolean language plpgsql security definer set search_path = '' as $$
declare
  actor uuid := auth.uid();
  squad uuid;
  expected_variant text;
  completion record;
  streaks record;
  next_stage int;
  total_xp int;
  new_badges text[];
begin
  if actor is null or actor is distinct from account_id then
    raise exception 'A signed-in profile is required' using errcode = '42501';
  end if;

  -- Serialize loads and resets with each other and with XP total updates.
  select p.squad_id into squad from public.profiles p where p.id = actor for no key update;
  if not found or squad is null then
    raise exception 'Squad membership is required' using errcode = '42501';
  end if;
  if exists (select 1 from public.xp_events where user_id = actor and reason = 'SAMPLE_LOADED') then
    return false;
  end if;

  select case when created_by = actor then 'A' else 'B' end
    into expected_variant from public.squads where id = squad;
  if variant is distinct from expected_variant or expected_event_count is distinct from
    (select count(*) from public.xp_events where user_id = actor) then
    raise exception 'Progress changed during sample load' using errcode = '40001';
  end if;

  -- Associate sample interviews with the sample applications, even if a live log
  -- for the same company already exists.
  with added_applications as (
    insert into public.applications (user_id, company, role, job_url, tailoring_note, applied_on, status, created_at, updated_at)
    select actor, a.company, a.role, a.job_url, nullif(btrim(a.tailoring_note), ''), a.applied_on, a.status, a.created_at, a.created_at
    from jsonb_to_recordset(sample->'applications') as a(
      company text, role text, job_url text, tailoring_note text, applied_on date, status text, created_at timestamptz
    )
    returning id, company
  )
  insert into public.interviews (user_id, application_id, company, interview_date, round, outcome, created_at)
  select actor, a.id, i.company, i.interview_date, i.round, i.outcome, i.created_at
  from jsonb_to_recordset(sample->'interviews') as i(
    company text, interview_date date, round text, outcome text, created_at timestamptz
  )
  join added_applications a on a.company = i.company;

  insert into public.coffee_chats (user_id, person_name, company, chat_date, notes, created_at)
  select actor, c.person_name, c.company, c.chat_date, c.notes, c.created_at
  from jsonb_to_recordset(sample->'coffee_chats') as c(
    person_name text, company text, chat_date date, notes text, created_at timestamptz
  );

  perform set_config('rq.loading_sample', 'yes', true);
  for completion in
    select * from jsonb_to_recordset(sample->'completions') as c(
      mission_id uuid, template_key text, completed_at timestamptz, amount int, type text, url text, note text
    )
  loop
    update public.user_missions
    set status = 'completed', completed_at = completion.completed_at, xp_awarded = completion.amount
    where id = completion.mission_id and user_id = actor and source = 'base' and stage <= 3
      and template_key = completion.template_key and evidence_type = completion.type and status <> 'completed';
    if not found then
      raise exception 'Mission changed during sample load' using errcode = '40001';
    end if;

    insert into public.evidence (user_mission_id, user_id, type, url, note, created_at)
    values (completion.mission_id, actor, completion.type, completion.url, completion.note, completion.completed_at);

    -- Sample proof makes an outstanding request for this mission unnecessary.
    delete from public.confirmation_requests
    where requester_id = actor and user_mission_id = completion.mission_id and status = 'pending';
  end loop;

  -- Use real mission IDs as ledger IDs, as the normal mission award path does.
  insert into public.xp_events (id, user_id, amount, reason, user_mission_id, created_at)
  select coalesce(x.mission_id, gen_random_uuid()), actor, x.amount, x.reason, x.mission_id, x.created_at
  from jsonb_to_recordset(sample->'xp_events') as x(
    amount int, reason text, mission_id uuid, created_at timestamptz
  )
  where x.amount between 1 and 500 and left(x.reason, 5) <> 'RAID_' and x.reason <> 'SAMPLE_LOADED'
    and (x.mission_id is null or exists (
      select 1 from public.user_missions m where m.id = x.mission_id and m.user_id = actor
    ));

  insert into public.xp_events (user_id, amount, reason) values (actor, 0, 'SAMPLE_LOADED');

  select coalesce(min(stage), 5) into next_stage
    from public.user_missions where user_id = actor and source = 'base' and status <> 'completed';
  update public.user_missions set status = 'available'
    where user_id = actor and source = 'base' and stage <= next_stage and status = 'locked';

  select coalesce(sum(amount), 0) into total_xp from public.xp_events where user_id = actor;
  select * into streaks from jsonb_to_record(sample->'streaks') as s(
    daily_streak int, weekly_streak int, best_daily_streak int, best_weekly_streak int, last_active_date date
  );
  update public.profiles set
    current_stage = greatest(current_stage, next_stage),
    xp_total = total_xp, level = public.level_for_xp(total_xp),
    daily_streak = streaks.daily_streak, weekly_streak = streaks.weekly_streak,
    best_daily_streak = streaks.best_daily_streak, best_weekly_streak = streaks.best_weekly_streak,
    last_active_date = streaks.last_active_date
  where id = actor;

  with awarded as (
    insert into public.user_badges (user_id, badge_key)
    select actor, key from jsonb_array_elements_text(sample->'badges') as b(key)
    on conflict do nothing
    returning badge_key
  )
  select array(select badge_key from awarded) into new_badges;

  insert into public.activity_feed (squad_id, actor_id, type, message, created_at)
  select squad, actor, f.type, f.message, f.created_at
  from jsonb_to_recordset(sample->'feed') as f(type text, message text, created_at timestamptz)
  where f.type in ('mission_completed', 'level_up')
    or (f.type = 'badge_earned' and 'TEN_APPS_CLUB' = any(new_badges));

  perform set_config('rq.loading_sample', 'no', true);
  return true;
end;
$$;

revoke all on function public.keep_one_open_mission() from public, anon, authenticated;
revoke all on function public.set_squad_review_timestamp() from public, anon, authenticated;
revoke all on function public.sync_reviewed_squad_mission() from public, anon, authenticated;
revoke all on function public.squad_mission_progress(uuid) from public, anon, authenticated;
grant execute on function public.squad_mission_progress(uuid) to authenticated;
revoke all on function public.can_read_squad(uuid) from public, anon, authenticated;
grant execute on function public.can_read_squad(uuid) to authenticated;
revoke all on function public.in_active_squad(uuid) from public, anon, authenticated;
grant execute on function public.in_active_squad(uuid) to authenticated;
revoke all on function public.shares_active_squad(uuid) from public, anon, authenticated;
grant execute on function public.shares_active_squad(uuid) to authenticated;
revoke all on function public.select_active_squad(uuid) from public, anon, authenticated;
grant execute on function public.select_active_squad(uuid) to authenticated;
revoke all on function public.leave_squad(uuid) from public, anon, authenticated;
grant execute on function public.leave_squad(uuid) to authenticated;
revoke all on function public.archive_squad(uuid) from public, anon, authenticated;
grant execute on function public.archive_squad(uuid) to authenticated;
revoke all on function public.remove_squad_member(uuid, uuid) from public, anon, authenticated;
grant execute on function public.remove_squad_member(uuid, uuid) to authenticated;
revoke all on function public.transfer_squad_ownership(uuid, uuid) from public, anon, authenticated;
grant execute on function public.transfer_squad_ownership(uuid, uuid) to authenticated;
revoke all on function public.set_squad_mission(uuid, text, boolean) from public, anon, authenticated;
grant execute on function public.set_squad_mission(uuid, text, boolean) to authenticated;
revoke all on function public.open_squad_mission(uuid, text) from public, anon, authenticated;
grant execute on function public.open_squad_mission(uuid, text) to authenticated;
revoke all on function public.award_mission_xp(uuid) from public, anon, authenticated;
grant execute on function public.award_mission_xp(uuid) to authenticated;
revoke all on function public.my_week_missions(timestamptz, timestamptz) from public, anon, authenticated;
grant execute on function public.my_week_missions(timestamptz, timestamptz) to authenticated;
revoke all on function public.next_active_squad(uuid, uuid) from public, anon, authenticated;
revoke all on function public.lock_owned_squad(uuid) from public, anon, authenticated;
revoke all on function public.cancel_squad_member_reviews(uuid, uuid) from public, anon, authenticated;
revoke all on function public.remove_membership(uuid, uuid) from public, anon, authenticated;
revoke all on function public.freeze_squad(uuid) from public, anon, authenticated;
revoke all on function public.on_squad_account_deleted() from public, anon, authenticated;
revoke all on function public.capture_squad_mission_credit() from public, anon, authenticated;

do $$
declare
  table_name text;
begin
  foreach table_name in array array['squad_members', 'squad_mission_credits'] loop
    if not exists (select 1 from pg_publication_tables where pubname = 'supabase_realtime'
      and schemaname = 'public' and tablename = table_name) then
      execute format('alter publication supabase_realtime add table public.%I', table_name);
    end if;
  end loop;
end;
$$;

commit;
