-- Matches saved logs by normalized pairs and lets owners review duplicates without automatic deletion.
begin;

drop trigger if exists prevent_duplicate_coffee_chat on public.coffee_chats;
drop function if exists public.prevent_duplicate_coffee_chat();

create or replace function public.log_pair_key(first_value text, second_value text)
returns text language sql immutable strict set search_path = '' as $$
  select jsonb_build_array(
    lower(regexp_replace(first_value, '^[[:space:]]+|[[:space:]]+$', '', 'g')),
    lower(regexp_replace(second_value, '^[[:space:]]+|[[:space:]]+$', '', 'g'))
  )::text;
$$;

create or replace function public.application_pair_claim(company text, role text)
returns bytea language sql immutable strict set search_path = '' as $$
  select sha256(convert_to('pair:' || public.log_pair_key(company, role), 'UTF8'));
$$;

-- Keep status milestones already awarded for any still-saved application in this pair.
insert into public.application_milestone_claims(user_id, application_id, identity_key, status)
select distinct a.user_id, a.id, public.application_pair_claim(a.company, a.role), c.status
from public.applications a join public.application_milestone_claims c on c.user_id = a.user_id and (
  c.application_id = a.id or c.identity_key = public.application_identity(a.company, a.role, a.applied_on)
)
on conflict do nothing;

create or replace function public.save_my_coffee_chat(entry_id uuid, details jsonb, allow_duplicate boolean)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  actor uuid := auth.uid();
  draft public.coffee_chats := jsonb_populate_record(null::public.coffee_chats, details);
  previous public.coffee_chats;
  matched public.coffee_chats;
  saved public.coffee_chats;
  pair text := public.log_pair_key(draft.person_name, draft.company);
begin
  perform 1 from public.profiles where id = actor for no key update;
  if not found then raise exception 'A signed-in profile is required' using errcode = '42501'; end if;
  if nullif(btrim(draft.person_name), '') is null or nullif(btrim(draft.company), '') is null
    or draft.chat_date is null then
    raise exception 'Invalid coffee chat details' using errcode = '22023';
  end if;
  if entry_id is not null then
    select * into strict previous from public.coffee_chats where id = entry_id and user_id = actor for update;
  end if;

  select * into matched from public.coffee_chats c
    where c.user_id = actor and c.id is distinct from entry_id and public.log_pair_key(c.person_name, c.company) = pair
    order by c.chat_date, c.created_at, c.id limit 1;
  if matched.id is not null and not coalesce(allow_duplicate, false)
    and pair is distinct from public.log_pair_key(previous.person_name, previous.company) then
    return jsonb_build_object('duplicate', jsonb_build_object(
      'person_name', matched.person_name, 'company', matched.company, 'chat_date', matched.chat_date));
  end if;

  if entry_id is null then
    insert into public.coffee_chats(user_id, person_name, company, chat_date, role_title, how_we_met,
      follow_up_date, thank_you_sent, notes)
    values (actor, btrim(draft.person_name), btrim(draft.company), draft.chat_date, draft.role_title,
      draft.how_we_met, draft.follow_up_date, coalesce(draft.thank_you_sent, false), draft.notes) returning * into saved;
  else
    update public.coffee_chats set person_name = btrim(draft.person_name), company = btrim(draft.company),
      chat_date = draft.chat_date, role_title = draft.role_title, how_we_met = draft.how_we_met,
      follow_up_date = draft.follow_up_date, thank_you_sent = coalesce(draft.thank_you_sent, false), notes = draft.notes
    where id = entry_id and user_id = actor returning * into saved;
  end if;
  return jsonb_build_object('coffee_chat', to_jsonb(saved), 'counts_as_new', entry_id is null and matched.id is null);
end;
$$;
revoke all on function public.save_my_coffee_chat(uuid, jsonb, boolean) from public, anon, authenticated;
grant execute on function public.save_my_coffee_chat(uuid, jsonb, boolean) to authenticated;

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
  current_pair bytea;
  previous_pair bytea;
  has_duplicate boolean;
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
  current_pair := public.application_pair_claim(draft.company, draft.role);

  if entry_id is not null then
    select * into strict previous from public.applications
      where id = entry_id and user_id = actor for update;
    previous_identity := public.application_identity(previous.company, previous.role, previous.applied_on);
    previous_pair := public.application_pair_claim(previous.company, previous.role);
  end if;

  select exists (
    select 1 from public.applications a
    where a.user_id = actor and a.id is distinct from entry_id
      and public.application_pair_claim(a.company, a.role) = current_pair
  ) into has_duplicate;
  if has_duplicate and not coalesce(allow_duplicate, false) and current_pair is distinct from previous_pair then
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
    if current_pair is distinct from previous_pair then
      insert into public.application_milestone_claims (user_id, application_id, identity_key, status)
      select distinct actor, saved.id, current_pair, c.status from public.application_milestone_claims c
        where c.user_id = actor and (c.application_id = saved.id or c.identity_key in (previous_identity, previous_pair))
      on conflict do nothing;
    end if;

    if saved.status <> previous.status then
      milestone_xp := case saved.status when 'responded' then 10 when 'interviewing' then 40 when 'offer' then 100 else 0 end;
      if milestone_xp > 0 then
        insert into public.application_milestone_claims (user_id, application_id, identity_key, status)
        select actor, saved.id, current_pair, saved.status
        where not exists (
          select 1 from public.application_milestone_claims c
            where c.user_id = actor and (c.application_id = saved.id or c.identity_key in (current_identity, previous_identity)) and c.status = saved.status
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
    'status_changed', coalesce(previous.status <> saved.status, false),
    'counts_as_new', entry_id is null and not has_duplicate);
end;
$$;
revoke all on function public.save_my_application(uuid, jsonb, boolean, text) from public, anon, authenticated;
grant execute on function public.save_my_application(uuid, jsonb, boolean, text) to authenticated;

create or replace function public.merge_my_log_entries(entry_kind text, keep_id uuid, remove_ids uuid[], keep_chat_reminder boolean)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  actor uuid := auth.uid();
  removed uuid;
  chat public.coffee_chats;
  other_chat public.coffee_chats;
  application public.applications;
  other_application public.applications;
begin
  perform 1 from public.profiles where id = actor for no key update;
  if not found then raise exception 'A signed-in profile is required' using errcode = '42501'; end if;
  if coalesce(cardinality(remove_ids), 0) = 0 or keep_id = any(remove_ids) then
    raise exception 'Invalid merge' using errcode = '22023';
  end if;

  if entry_kind = 'coffee_chat' then
    select * into strict chat from public.coffee_chats where id = keep_id and user_id = actor for update;
    foreach removed in array remove_ids loop
      select * into strict other_chat from public.coffee_chats where id = removed and user_id = actor for update;
      if public.log_pair_key(chat.person_name, chat.company) is distinct from public.log_pair_key(other_chat.person_name, other_chat.company) then
        raise exception 'Entries do not match' using errcode = '22023';
      end if;
      update public.coffee_chats set
        role_title = coalesce(nullif(btrim(chat.role_title), ''), other_chat.role_title),
        notes = coalesce(nullif(btrim(chat.notes), ''), other_chat.notes),
        how_we_met = coalesce(chat.how_we_met, other_chat.how_we_met),
        follow_up_date = coalesce(
          least(case when not chat.thank_you_sent then chat.follow_up_date end,
                case when not other_chat.thank_you_sent then other_chat.follow_up_date end),
          chat.follow_up_date, other_chat.follow_up_date),
        thank_you_sent = (chat.thank_you_sent or other_chat.thank_you_sent)
          and not coalesce(keep_chat_reminder, false)
          and not (not chat.thank_you_sent and chat.follow_up_date is not null)
          and not (not other_chat.thank_you_sent and other_chat.follow_up_date is not null)
      where id = keep_id and user_id = actor returning * into chat;
      delete from public.coffee_chats where id = removed and user_id = actor;
    end loop;
    return to_jsonb(chat);
  elsif entry_kind = 'application' then
    select * into strict application from public.applications where id = keep_id and user_id = actor for update;
    foreach removed in array remove_ids loop
      select * into strict other_application from public.applications where id = removed and user_id = actor for update;
      if public.log_pair_key(application.company, application.role) is distinct from public.log_pair_key(other_application.company, other_application.role) then
        raise exception 'Entries do not match' using errcode = '22023';
      end if;
      update public.applications set
        job_url = coalesce(nullif(btrim(application.job_url), ''), other_application.job_url),
        tailoring_note = coalesce(nullif(btrim(application.tailoring_note), ''), other_application.tailoring_note),
        source = coalesce(application.source, other_application.source),
        contact = coalesce(nullif(btrim(application.contact), ''), other_application.contact),
        deadline = coalesce(application.deadline, other_application.deadline),
        follow_up_at = coalesce(
          least(case when not application.follow_up_done then application.follow_up_at end,
                case when not other_application.follow_up_done then other_application.follow_up_at end),
          application.follow_up_at, other_application.follow_up_at),
        follow_up_done = (application.follow_up_done or other_application.follow_up_done)
          and not (not application.follow_up_done and application.follow_up_at is not null)
          and not (not other_application.follow_up_done and other_application.follow_up_at is not null)
      where id = keep_id and user_id = actor returning * into application;
      update public.interviews set application_id = keep_id where application_id = removed and user_id = actor;
      delete from public.applications where id = removed and user_id = actor;
    end loop;
    return to_jsonb(application);
  end if;
  raise exception 'Invalid entry kind' using errcode = '22023';
end;
$$;
revoke all on function public.merge_my_log_entries(text, uuid, uuid[], boolean) from public, anon, authenticated;
grant execute on function public.merge_my_log_entries(text, uuid, uuid[], boolean) to authenticated;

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
      select count(distinct public.log_pair_key(company, role)),
        count(distinct public.log_pair_key(company, role)) filter (where tailoring_note ~ '[^[:space:]]')
        into qualifying_logs, tailored_logs from public.applications
      where user_id = new.user_id and (not template.is_recommendation or created_at >= new.created_at);
    elsif template.log_kind = 'coffee_chat' then
      select count(distinct public.log_pair_key(person_name, company)) into qualifying_logs from public.coffee_chats
      where user_id = new.user_id and (not template.is_recommendation or created_at >= new.created_at);
    elsif template.log_kind = 'interview' then
      select count(*) into qualifying_logs from public.interviews
      where user_id = new.user_id and (not template.is_recommendation or created_at >= new.created_at);
    elsif template.log_kind = 'offer' then
      select count(distinct public.log_pair_key(company, role)) into qualifying_logs from public.applications where user_id = new.user_id and status = 'offer'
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

commit;
