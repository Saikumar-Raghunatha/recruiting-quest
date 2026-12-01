-- Shared job leads: a squad-wide board of job leads, "I'm interested" toggles, and
-- referrals a poster can mark for interested squadmates. A referral also counts toward the
-- receiver's REC_GET_REFERRALS mission (docs/04 §4), as an alternate to the existing
-- squadmate-approval proof path, not a replacement for it.
begin;

create table if not exists public.squad_leads (
  id uuid primary key default gen_random_uuid(),
  squad_id uuid not null references public.squads(id),
  poster_id uuid not null references public.profiles(id),
  company text not null check (char_length(btrim(company)) between 1 and 120),
  role text not null check (char_length(btrim(role)) between 1 and 120),
  job_url text check (job_url is null or job_url ~ '^https://[^ /]+'),
  note text check (note is null or char_length(btrim(note)) <= 200),
  can_refer boolean not null default false,
  created_at timestamptz not null default now(),
  deleted_at timestamptz
);
create index if not exists squad_leads_squad_idx on public.squad_leads(squad_id, created_at desc);

create table if not exists public.lead_interests (
  lead_id uuid not null references public.squad_leads(id),
  member_id uuid not null references public.profiles(id),
  created_at timestamptz not null default now(),
  primary key (lead_id, member_id)
);

create table if not exists public.lead_referrals (
  id uuid primary key default gen_random_uuid(),
  lead_id uuid not null references public.squad_leads(id),
  member_id uuid not null references public.profiles(id),
  poster_id uuid not null references public.profiles(id),
  created_at timestamptz not null default now(),
  unique (lead_id, member_id),
  check (member_id <> poster_id)
);
create index if not exists lead_referrals_member_idx on public.lead_referrals(member_id, created_at);

alter table public.squad_leads enable row level security;
alter table public.lead_interests enable row level security;
alter table public.lead_referrals enable row level security;
revoke all on public.squad_leads, public.lead_interests, public.lead_referrals from public, anon, authenticated;
grant select, insert, update on public.squad_leads to authenticated;
grant select, insert, delete on public.lead_interests to authenticated;
-- No insert/update/delete grant on lead_referrals: every row is written by mark_referral()
-- below, which does the cross-row checks (poster-only, can_refer, not-self, uniqueness)
-- that a plain RLS policy can't express cleanly — same reasoning as send_encouragement().
grant select on public.lead_referrals to authenticated;

drop policy if exists squad_leads_select on public.squad_leads;
create policy squad_leads_select on public.squad_leads for select to authenticated
  using (public.in_active_squad(squad_id));

drop policy if exists squad_leads_insert on public.squad_leads;
create policy squad_leads_insert on public.squad_leads for insert to authenticated
  with check (poster_id = auth.uid() and public.in_active_squad(squad_id));

drop policy if exists squad_leads_update on public.squad_leads;
create policy squad_leads_update on public.squad_leads for update to authenticated
  using (poster_id = auth.uid())
  with check (poster_id = auth.uid());

-- The update policy above only checks WHO may update a lead, not WHICH columns — this
-- trigger pins every column except deleted_at to its old value, so the poster's own
-- "delete my lead" update can never also rewrite the company/role/can_refer/etc. Same
-- pattern as squad_encouragements' read_at lock.
create or replace function public.lock_lead_fields()
returns trigger language plpgsql set search_path = '' as $$
begin
  new.squad_id := old.squad_id;
  new.poster_id := old.poster_id;
  new.company := old.company;
  new.role := old.role;
  new.job_url := old.job_url;
  new.note := old.note;
  new.can_refer := old.can_refer;
  new.created_at := old.created_at;
  return new;
end;
$$;
drop trigger if exists rq_lock_lead_fields on public.squad_leads;
create trigger rq_lock_lead_fields before update on public.squad_leads
  for each row execute function public.lock_lead_fields();

drop policy if exists lead_interests_select on public.lead_interests;
create policy lead_interests_select on public.lead_interests for select to authenticated
  using (exists (select 1 from public.squad_leads l where l.id = lead_id and public.in_active_squad(l.squad_id)));

drop policy if exists lead_interests_insert on public.lead_interests;
create policy lead_interests_insert on public.lead_interests for insert to authenticated
  with check (member_id = auth.uid() and exists (
    select 1 from public.squad_leads l where l.id = lead_id and l.deleted_at is null
      and public.in_active_squad(l.squad_id)
  ));

drop policy if exists lead_interests_delete on public.lead_interests;
create policy lead_interests_delete on public.lead_interests for delete to authenticated
  using (member_id = auth.uid());

drop policy if exists lead_referrals_select on public.lead_referrals;
create policy lead_referrals_select on public.lead_referrals for select to authenticated
  using (member_id = auth.uid() or poster_id = auth.uid()
    or exists (select 1 from public.squad_leads l where l.id = lead_id and public.in_active_squad(l.squad_id)));

-- Allow 'lead_shared' (posted directly by the client, like most feed items) and
-- 'referral_sent' (posted only by mark_referral(), like 'raid_complete' and 'cheer') into
-- the existing activity_feed type list (docs/02 §4.11).
alter table public.activity_feed drop constraint if exists activity_feed_type_check;
alter table public.activity_feed add constraint activity_feed_type_check check (type in (
  'mission_completed', 'badge_earned', 'level_up', 'approval_requested',
  'approved', 'rejected', 'joined_squad', 'application_logged', 'raid_complete', 'cheer',
  'lead_shared', 'referral_sent'
));

drop policy if exists activity_feed_reserve_referral on public.activity_feed;
create policy activity_feed_reserve_referral on public.activity_feed as restrictive for insert
  with check (type <> 'referral_sent');

-- Shared job leads give REC_GET_REFERRALS a second, equally valid proof path: 2+ referrals
-- received at/after the mission's own creation (docs/04 §2's "recommended missions count
-- only entries created after the mission was created" rule), instead of the usual
-- evidence row + confirmation_requests approval. Everything else is unchanged — the usual
-- squadmate-approval flow still works for this mission too, this is an "or", not a
-- replacement.
create or replace function public.capture_squad_mission_credit()
returns trigger language plpgsql security definer set search_path = '' as $$
declare
  template public.squad_catalog;
  qualifying_logs int;
  tailored_logs int;
  total int;
  completion_time timestamptz := clock_timestamp();
  referral_proof_ok boolean := false;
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

  if new.template_key = 'REC_GET_REFERRALS' then
    referral_proof_ok := (select count(*) from public.lead_referrals r
      where r.member_id = new.user_id and r.created_at >= new.created_at) >= 2;
  end if;

  if referral_proof_ok then
    completion_time := clock_timestamp();
  else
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

-- Marks one referral on the caller's own lead for `member`. Enforces, server-side, every
-- rule the UI also checks: only the poster can mark a referral on their own lead, the lead
-- must still allow referrals, a member can't refer themselves, and both people must be in
-- that squad. Idempotent per (lead, member) — a retried call returns the existing row
-- instead of erroring or double-paying. Pays the poster's own +15 XP, capped at 3 per local
-- day (one xp_events row per referral, id = the referral's own id). `local_zone` is the
-- caller's IANA timezone, same pattern as send_encouragement()/my_streak_snapshot().
create or replace function public.mark_referral(target_lead uuid, member uuid, local_zone text)
returns public.lead_referrals
language plpgsql security definer set search_path = '' as $$
declare
  actor uuid := auth.uid();
  lead_row public.squad_leads;
  poster_name text;
  member_name text;
  today date;
  rewarded_today int;
  total int;
  result public.lead_referrals;
begin
  if actor is null then raise insufficient_privilege; end if;
  if local_zone is null or not exists (select 1 from pg_catalog.pg_timezone_names where name = local_zone) then
    raise exception 'INVALID_TIMEZONE';
  end if;
  select * into lead_row from public.squad_leads where id = target_lead for update;
  if not found or lead_row.deleted_at is not null then raise exception 'LEAD_NOT_FOUND'; end if;
  if lead_row.poster_id <> actor then raise exception 'NOT_LEAD_POSTER'; end if;
  if not lead_row.can_refer then raise exception 'LEAD_CANNOT_REFER'; end if;
  if member = actor then raise exception 'CANNOT_REFER_SELF'; end if;
  if not public.in_active_squad(lead_row.squad_id) then raise exception 'NOT_IN_SQUAD'; end if;
  if not exists (select 1 from public.squad_members where squad_id = lead_row.squad_id and user_id = member) then
    raise exception 'MEMBER_NOT_IN_SQUAD';
  end if;

  insert into public.lead_referrals(lead_id, member_id, poster_id)
  values (target_lead, member, actor)
  on conflict (lead_id, member_id) do nothing
  returning * into result;

  if result.id is null then
    -- Already marked earlier — idempotent no-op, no duplicate XP or feed post.
    select * into result from public.lead_referrals where lead_id = target_lead and member_id = member;
    return result;
  end if;

  today := (clock_timestamp() at time zone local_zone)::date;
  select count(*) into rewarded_today from public.xp_events
    where user_id = actor and reason = 'Marked a referral sent'
      and (created_at at time zone local_zone)::date = today;
  if rewarded_today < 3 then
    insert into public.xp_events(id, user_id, amount, reason) values (result.id, actor, 15, 'Marked a referral sent');
    perform 1 from public.profiles where id = actor for no key update;
    select coalesce(sum(amount), 0)::int into total from public.xp_events where user_id = actor;
    update public.profiles set xp_total = total, level = public.level_for_xp(total) where id = actor;
  end if;

  select display_name into poster_name from public.profiles where id = actor;
  select display_name into member_name from public.profiles where id = member;
  insert into public.activity_feed(squad_id, actor_id, type, message)
  values (lead_row.squad_id, actor, 'referral_sent', coalesce(nullif(btrim(poster_name), ''), 'A squadmate')
    || ' referred ' || coalesce(nullif(btrim(member_name), ''), 'a squadmate') || ' to ' || lead_row.company);

  return result;
end;
$$;

revoke all on function public.mark_referral(uuid, uuid, text) from public, anon, authenticated;
grant execute on function public.mark_referral(uuid, uuid, text) to authenticated;

do $$
begin
  if not exists (
    select 1 from pg_publication_tables
    where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'squad_leads'
  ) then
    alter publication supabase_realtime add table public.squad_leads;
  end if;
  if not exists (
    select 1 from pg_publication_tables
    where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'lead_interests'
  ) then
    alter publication supabase_realtime add table public.lead_interests;
  end if;
  if not exists (
    select 1 from pg_publication_tables
    where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'lead_referrals'
  ) then
    alter publication supabase_realtime add table public.lead_referrals;
  end if;
end $$;

commit;
