-- Adds squad-only sponsorship reports, confirmations, and capped membership XP.
begin;

create or replace function public.sponsorship_company_key(company text)
returns text language sql immutable strict set search_path = '' as $$
  select lower(btrim(regexp_replace(company, '[[:space:]]+', ' ', 'g')));
$$;

create table if not exists public.sponsorship_reports (
  id uuid primary key default gen_random_uuid(),
  squad_id uuid not null references public.squads(id),
  company text not null check (char_length(btrim(company)) between 1 and 120),
  company_key text generated always as (public.sponsorship_company_key(company)) stored,
  role_type text check (char_length(role_type) <= 120),
  reported_by uuid not null references public.profiles(id),
  sponsors text not null check (sponsors in ('yes', 'no', 'unsure')),
  visa_types text[] not null default '{}' check (visa_types <@ array['cpt', 'opt', 'stem_opt', 'h1b', 'other']::text[]
    and array_position(visa_types, null) is null),
  evidence_type text not null check (evidence_type in ('job_posting', 'recruiter', 'employee', 'past_hires', 'public_data', 'other')),
  evidence_note text not null default '' check (char_length(evidence_note) <= 280
    and (evidence_type <> 'other' or btrim(evidence_note) <> '')),
  evidence_link text check (evidence_link ~ '^https://(\[[0-9a-fA-F:.]+\]|[[:alnum:]][[:alnum:]._-]*)(:[0-9]+)?([/?#][^[:space:]]*)?$'
    and position(chr(92) in evidence_link) = 0),
  report_date date not null,
  show_name boolean not null default false,
  created_at timestamptz not null default clock_timestamp(),
  xp_awarded smallint not null default 0 check (xp_awarded in (0, 15)),
  award_zone text,
  check ((xp_awarded = 0) = (award_zone is null))
);

create table if not exists public.sponsorship_confirmations (
  report_id uuid not null references public.sponsorship_reports(id) on delete cascade,
  user_id uuid not null references public.profiles(id),
  created_at timestamptz not null default clock_timestamp(),
  xp_awarded smallint not null default 0 check (xp_awarded in (0, 5)),
  award_zone text,
  check ((xp_awarded = 0) = (award_zone is null)),
  primary key (report_id, user_id)
);

create index if not exists sponsorship_reports_squad_company_idx on public.sponsorship_reports(squad_id, company_key);
create index if not exists sponsorship_reports_awards_idx on public.sponsorship_reports(reported_by, squad_id) where xp_awarded > 0;
create index if not exists sponsorship_confirmations_awards_idx on public.sponsorship_confirmations(user_id) where xp_awarded > 0;

alter table public.sponsorship_reports enable row level security;
alter table public.sponsorship_confirmations enable row level security;
revoke all on public.sponsorship_reports, public.sponsorship_confirmations from public, anon, authenticated;

-- Project identities only when the reporter explicitly opted in (or is reading their own row).
create or replace function public.list_sponsorship_reports(target_squad uuid, target_company text default null)
returns table (
  id uuid, squad_id uuid, company text, role_type text, reported_by uuid, reporter_name text,
  sponsors text, visa_types text[], evidence_type text, evidence_note text, evidence_link text, report_date date,
  show_name boolean, created_at timestamptz, confirmation_count integer, confirmed_by_me boolean, is_mine boolean
)
language sql stable security definer set search_path = '' as $$
  select r.id, r.squad_id, r.company, r.role_type,
    case when r.show_name or r.reported_by = auth.uid() then r.reported_by end,
    case when r.show_name then nullif(btrim(p.display_name), '') end,
    r.sponsors, r.visa_types, r.evidence_type, r.evidence_note, r.evidence_link, r.report_date,
    r.show_name, r.created_at, c.total, c.mine, r.reported_by = auth.uid()
  from public.sponsorship_reports r
  join public.profiles p on p.id = r.reported_by
  cross join lateral (
    select count(*)::int as total, coalesce(bool_or(user_id = auth.uid()), false) as mine
    from public.sponsorship_confirmations where report_id = r.id
  ) c
  where r.squad_id = target_squad and public.in_active_squad(target_squad)
    and (target_company is null or r.company_key = public.sponsorship_company_key(target_company))
  order by r.report_date desc, r.created_at desc, r.id;
$$;

create or replace function public.lock_sponsorship_membership(target_squad uuid, local_zone text)
returns void language plpgsql set search_path = '' as $$
begin
  if not public.in_active_squad(target_squad) then raise insufficient_privilege; end if;
  if not exists (select 1 from pg_timezone_names where name = local_zone) then
    raise invalid_parameter_value using message = 'INVALID_SPONSORSHIP_TIME_ZONE';
  end if;
  perform 1 from public.squads where id = target_squad and archived_at is null for no key update;
  if not found or not public.in_active_squad(target_squad) then raise insufficient_privilege; end if;
  perform 1 from public.membership_progress where squad_id = target_squad and user_id = auth.uid()
    and archived_at is null for no key update;
  if not found then raise insufficient_privilege; end if;
end;
$$;

-- Called with the member locked so report and confirmation awards share one atomic cap.
create or replace function public.award_sponsorship_xp(target_squad uuid, local_zone text, points int, at_time timestamptz)
returns table (awarded int, calendar_zone text) language plpgsql set search_path = '' as $$
declare
  actor uuid := auth.uid();
  awards int;
begin
  -- Keep the current award day in the zone that started it. A later day can use
  -- the new device zone, including when the member travels.
  with history as materialized (
    select r.created_at, r.award_zone from public.sponsorship_reports r
      where r.squad_id = target_squad and r.reported_by = actor and r.xp_awarded > 0
    union all
    select c.created_at, c.award_zone
    from public.sponsorship_confirmations c join public.sponsorship_reports r on r.id = c.report_id
      where r.squad_id = target_squad and c.user_id = actor and c.xp_awarded > 0
  ), latest as (
    select * from history order by created_at desc limit 1
  ), calendar as (
    select coalesce((select l.award_zone from latest l
      where (l.created_at at time zone l.award_zone)::date = (at_time at time zone l.award_zone)::date), local_zone) as zone
  )
  select cal.zone, count(h.created_at) into calendar_zone, awards
  from calendar cal left join history h
    on (h.created_at at time zone cal.zone)::date = (at_time at time zone cal.zone)::date
  group by cal.zone;

  awarded := 0;
  if awards < 3 then
    insert into public.xp_events(user_id, squad_id, amount, reason, shared, created_at)
      values (actor, target_squad, points, case points when 15 then 'Sponsorship: Shared a report'
        else 'Sponsorship: Confirmed a report' end, false, at_time);
    perform public.sync_my_xp(target_squad);
    awarded := points;
  end if;
  return next;
end;
$$;

create or replace function public.save_sponsorship_report(target_squad uuid, details jsonb, local_zone text)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  actor uuid := auth.uid();
  draft public.sponsorship_reports := jsonb_populate_record(null::public.sponsorship_reports, details);
  report_id uuid;
  at_time timestamptz;
  award int;
  used_zone text;
begin
  perform public.lock_sponsorship_membership(target_squad, local_zone);
  at_time := clock_timestamp();
  draft.company := btrim(regexp_replace(draft.company, '[[:space:]]+', ' ', 'g'));
  draft.role_type := nullif(btrim(draft.role_type), '');
  draft.evidence_note := coalesce(btrim(regexp_replace(draft.evidence_note, '^[[:space:]]+|[[:space:]]+$', '', 'g')), '');
  draft.evidence_link := nullif(btrim(draft.evidence_link), '');
  draft.show_name := coalesce(draft.show_name, false);
  draft.report_date := coalesce(draft.report_date, (at_time at time zone local_zone)::date);
  if nullif(draft.company, '') is null or draft.sponsors is null or draft.evidence_type is null
    or (draft.evidence_type = 'other' and draft.evidence_note = '')
    or draft.report_date > (at_time at time zone local_zone)::date
    or array_position(draft.visa_types, null) is not null
    or (draft.evidence_link is not null and (
      draft.evidence_link !~ '^https://(\[[0-9a-fA-F:.]+\]|[[:alnum:]][[:alnum:]._-]*)(:[0-9]+)?([/?#][^[:space:]]*)?$'
      or position(chr(92) in draft.evidence_link) > 0
    )) then
    raise invalid_parameter_value using message = 'INVALID_SPONSORSHIP_REPORT';
  end if;
  select coalesce(array_agg(distinct visa order by visa), '{}') into draft.visa_types from unnest(draft.visa_types) as types(visa);

  select r.id into report_id from public.sponsorship_reports r
    where r.squad_id = target_squad and r.reported_by = actor and r.company_key = public.sponsorship_company_key(draft.company)
      and r.role_type is not distinct from draft.role_type and r.sponsors = draft.sponsors and r.visa_types = draft.visa_types
      and r.evidence_type = draft.evidence_type and r.evidence_note = draft.evidence_note
      and r.evidence_link is not distinct from draft.evidence_link and r.report_date = draft.report_date
      and r.show_name = draft.show_name limit 1;
  if found then return jsonb_build_object('id', report_id, 'xp', 0, 'alreadySaved', true); end if;

  insert into public.sponsorship_reports(squad_id, company, role_type, reported_by, sponsors, visa_types,
    evidence_type, evidence_note, evidence_link, report_date, show_name, created_at)
  values (target_squad, draft.company, draft.role_type, actor, draft.sponsors, draft.visa_types,
    draft.evidence_type, draft.evidence_note, draft.evidence_link, draft.report_date, draft.show_name, at_time)
  returning id into report_id;

  select rewarded.awarded, rewarded.calendar_zone into award, used_zone
    from public.award_sponsorship_xp(target_squad, local_zone, 15, at_time) rewarded;
  if award > 0 then update public.sponsorship_reports set xp_awarded = award, award_zone = used_zone where id = report_id; end if;
  return jsonb_build_object('id', report_id, 'xp', award, 'alreadySaved', false);
end;
$$;

create or replace function public.confirm_sponsorship_report(target_squad uuid, target_report uuid, local_zone text)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  actor uuid := auth.uid();
  at_time timestamptz;
  award int;
  used_zone text;
begin
  perform public.lock_sponsorship_membership(target_squad, local_zone);
  if not exists (select 1 from public.sponsorship_reports where id = target_report and squad_id = target_squad
    and reported_by <> actor) then raise insufficient_privilege; end if;

  at_time := clock_timestamp();
  insert into public.sponsorship_confirmations(report_id, user_id, created_at)
    values (target_report, actor, at_time) on conflict do nothing;
  if not found then return jsonb_build_object('xp', 0, 'alreadySaved', true); end if;

  select rewarded.awarded, rewarded.calendar_zone into award, used_zone
    from public.award_sponsorship_xp(target_squad, local_zone, 5, at_time) rewarded;
  if award > 0 then update public.sponsorship_confirmations set xp_awarded = award, award_zone = used_zone
    where report_id = target_report and user_id = actor; end if;
  return jsonb_build_object('xp', award, 'alreadySaved', false);
end;
$$;

revoke all on function public.lock_sponsorship_membership(uuid, text), public.award_sponsorship_xp(uuid, text, int, timestamptz),
  public.list_sponsorship_reports(uuid, text), public.save_sponsorship_report(uuid, jsonb, text),
  public.confirm_sponsorship_report(uuid, uuid, text) from public, anon, authenticated;
grant execute on function public.list_sponsorship_reports(uuid, text), public.save_sponsorship_report(uuid, jsonb, text),
  public.confirm_sponsorship_report(uuid, uuid, text) to authenticated;

commit;
