-- Adds private reminders for pending squad requests and optional reviewer push delivery.
begin;

-- Realtime DELETE records can expose the primary key. Use independent opaque keys
-- so those records cannot identify a shared confirmation request.
create table if not exists public.request_nudge_state (
  id uuid primary key default gen_random_uuid(),
  request_id uuid not null unique references public.confirmation_requests(id) on delete cascade,
  squad_id uuid not null references public.squads(id),
  requester_id uuid not null references public.profiles(id),
  nudge_count smallint not null check (nudge_count between 1 and 3),
  last_at timestamptz not null
);

create table if not exists public.request_nudge_notices (
  id uuid primary key,
  request_id uuid not null unique references public.confirmation_requests(id) on delete cascade,
  squad_id uuid not null references public.squads(id),
  reviewer_id uuid not null references public.profiles(id),
  message text not null,
  sent_at timestamptz not null,
  seen_at timestamptz
);

create index if not exists request_nudge_state_requester_idx on public.request_nudge_state(requester_id, squad_id);
create index if not exists request_nudge_notices_reviewer_idx on public.request_nudge_notices(reviewer_id, squad_id, sent_at desc);

create table if not exists public.request_nudge_push_devices (
  token text primary key,
  user_id uuid not null references public.profiles(id) on delete cascade,
  session_id uuid not null
);

create index if not exists request_nudge_push_devices_user_idx on public.request_nudge_push_devices(user_id);

alter table public.request_nudge_state enable row level security;
alter table public.request_nudge_notices enable row level security;
alter table public.request_nudge_push_devices enable row level security;

revoke all on public.request_nudge_state, public.request_nudge_notices, public.request_nudge_push_devices from public, anon, authenticated;
grant select on public.request_nudge_state, public.request_nudge_notices to authenticated;

drop policy if exists read_my_request_nudge_state on public.request_nudge_state;
create policy read_my_request_nudge_state on public.request_nudge_state for select to authenticated
  using (requester_id = auth.uid() and public.in_active_squad(squad_id) and exists (
    select 1 from public.confirmation_requests r where r.id = request_nudge_state.request_id and r.status = 'pending'
  ));

drop policy if exists read_my_request_nudge_notice on public.request_nudge_notices;
create policy read_my_request_nudge_notice on public.request_nudge_notices for select to authenticated
  using (reviewer_id = auth.uid() and public.in_active_squad(squad_id) and exists (
    select 1 from public.confirmation_requests r where r.id = request_nudge_notices.request_id and r.status = 'pending'
  ));

do $$
declare
  relation text;
begin
  foreach relation in array array['request_nudge_state', 'request_nudge_notices'] loop
    if not exists (select 1 from pg_publication_tables where pubname = 'supabase_realtime'
      and schemaname = 'public' and tablename = relation) then
      execute format('alter publication supabase_realtime add table public.%I', relation);
    end if;
  end loop;
end;
$$;

create or replace function public.set_request_nudge_device(device_token text, enabled boolean)
returns void language plpgsql security definer set search_path = '' as $$
declare
  actor uuid := auth.uid();
  login_session uuid := (nullif(current_setting('request.jwt.claims', true), '')::jsonb->>'session_id')::uuid;
begin
  if actor is null then raise insufficient_privilege; end if;
  if enabled is not true then
    delete from public.request_nudge_push_devices where token = device_token and user_id = actor;
    return;
  end if;
  if device_token is null or device_token !~ '^(ExponentPushToken|ExpoPushToken)\[[a-zA-Z0-9_-]{1,200}\]$' or login_session is null then
    raise invalid_parameter_value using message = 'INVALID_NUDGE_DEVICE';
  end if;
  if not exists (select 1 from auth.sessions s where s.id = login_session and s.user_id = actor) then
    raise insufficient_privilege;
  end if;
  insert into public.request_nudge_push_devices(token, user_id, session_id) values (device_token, actor, login_session)
    on conflict (token) do update set user_id = excluded.user_id, session_id = excluded.session_id;
end;
$$;

-- Delivery is optional. A hosted project must enable pg_net, protect its queue and
-- response tables, and store a secured Expo access token in Vault before sending.
create or replace function public.queue_request_nudge_push(notice public.request_nudge_notices)
returns void language plpgsql security definer set search_path = '' as $$
declare
  expo_access_token text;
  payload jsonb;
begin
  if to_regclass('vault.decrypted_secrets') is null or to_regclass('auth.sessions') is null
    or to_regclass('net.http_request_queue') is null or to_regclass('net._http_response') is null then return; end if;
  if has_table_privilege('authenticated', 'net.http_request_queue', 'SELECT')
    or has_table_privilege('anon', 'net.http_request_queue', 'SELECT')
    or has_table_privilege('authenticated', 'net._http_response', 'SELECT')
    or has_table_privilege('anon', 'net._http_response', 'SELECT')
    or has_table_privilege('authenticated', 'vault.decrypted_secrets', 'SELECT')
    or has_table_privilege('anon', 'vault.decrypted_secrets', 'SELECT') then return; end if;

  execute 'select decrypted_secret from vault.decrypted_secrets where name = $1 limit 1'
    into expo_access_token using 'request_nudge_expo_access_token';
  if nullif(expo_access_token, '') is null then return; end if;

  select jsonb_agg(jsonb_build_object(
    'to', d.token,
    'title', 'Recruiting Quest',
    'body', 'A squadmate sent you a gentle reminder about a pending request.',
    'channelId', 'coffee-chat-follow-ups',
    'collapseId', notice.request_id,
    'tag', notice.request_id,
    'ttl', 3600,
    'data', jsonb_build_object('kind', 'request-nudge', 'userId', notice.reviewer_id,
      'requestId', notice.request_id, 'noticeId', notice.id)
  )) into payload
  from public.request_nudge_push_devices d join auth.sessions s on s.id = d.session_id and s.user_id = d.user_id
  where d.user_id = notice.reviewer_id and (s.not_after is null or s.not_after > clock_timestamp());

  if payload is null then return; end if;

  execute 'select net.http_post(url := $1, body := $2, headers := $3)'
    using 'https://exp.host/--/api/v2/push/send', payload,
      jsonb_build_object('Content-Type', 'application/json', 'Authorization', 'Bearer ' || expo_access_token);
exception when others then
  -- A push scheduling problem leaves the in-app notification and cooldown intact.
  raise log 'Request nudge push could not be queued (SQLSTATE %)', sqlstate;
end;
$$;

create or replace function public.send_request_nudge(target_request uuid, target_squad uuid)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  actor uuid := auth.uid();
  request_row public.confirmation_requests;
  prior public.request_nudge_state;
  notice public.request_nudge_notices;
  actor_name text;
  mission_kind text;
  review_label text;
  nudged_at timestamptz;
  count_after integer;
begin
  -- Follow the existing squad lock order so member removal cannot race this send.
  perform 1 from public.squads s
    join public.confirmation_requests r on r.squad_id = s.id
    where s.id = target_squad and s.archived_at is null and r.id = target_request and r.requester_id = actor
    for no key update of s;
  if not found or not public.in_active_squad(target_squad) then
    raise insufficient_privilege using message = 'REQUEST_NUDGE_UNAVAILABLE';
  end if;

  select r.* into request_row from public.confirmation_requests r
    where r.id = target_request and r.squad_id = target_squad and r.requester_id = actor and r.status = 'pending'
    for update of r;
  if not found or not exists (select 1 from public.squad_members
    where squad_id = target_squad and user_id = request_row.reviewer_id) then
    raise insufficient_privilege using message = 'REQUEST_NUDGE_UNAVAILABLE';
  end if;

  nudged_at := clock_timestamp();
  select * into prior from public.request_nudge_state where request_id = target_request;
  if prior.nudge_count >= 3 or prior.last_at + interval '24 hours' > nudged_at then
    return jsonb_build_object('count', prior.nudge_count, 'lastAt', prior.last_at);
  end if;

  count_after := coalesce(prior.nudge_count, 0) + 1;
  select coalesce(nullif(btrim(display_name), ''), 'A squadmate') into actor_name from public.profiles where id = actor;
  select template_key into mission_kind from public.user_missions where id = request_row.user_mission_id;
  review_label := case mission_kind
    when 'S1_RESUME_FEEDBACK' then 'résumé review'
    when 'S4_MOCK_INTERVIEW' then 'mock interview feedback'
    else 'review'
  end;

  insert into public.request_nudge_state(request_id, squad_id, requester_id, nudge_count, last_at)
    values(target_request, target_squad, actor, count_after, nudged_at)
    on conflict (request_id) do update set nudge_count = excluded.nudge_count, last_at = excluded.last_at;

  insert into public.request_nudge_notices(request_id, id, squad_id, reviewer_id, message, sent_at)
    values(target_request, gen_random_uuid(), target_squad, request_row.reviewer_id,
      format('Gentle nudge: %s is still waiting on your %s. When you have a moment.', actor_name, review_label), nudged_at)
    on conflict (request_id) do update set id = excluded.id, message = excluded.message,
      reviewer_id = excluded.reviewer_id, sent_at = excluded.sent_at, seen_at = null
    returning * into notice;

  perform public.queue_request_nudge_push(notice);
  return jsonb_build_object('count', count_after, 'lastAt', nudged_at);
end;
$$;

create or replace function public.see_request_nudge(notice_id uuid)
returns void language sql security definer set search_path = '' as $$
  update public.request_nudge_notices n set seen_at = clock_timestamp()
  where n.id = notice_id and n.reviewer_id = auth.uid() and n.seen_at is null and public.in_active_squad(n.squad_id);
$$;

revoke all on function public.queue_request_nudge_push(public.request_nudge_notices),
  public.send_request_nudge(uuid, uuid), public.see_request_nudge(uuid),
  public.set_request_nudge_device(text, boolean) from public, anon, authenticated;
grant execute on function public.send_request_nudge(uuid, uuid), public.see_request_nudge(uuid),
  public.set_request_nudge_device(text, boolean) to authenticated;

commit;
