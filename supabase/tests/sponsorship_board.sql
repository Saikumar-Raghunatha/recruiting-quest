-- Validates sponsor board secrecy, idempotence, confirmation, and membership XP caps.
begin;
do $$
declare
  author uuid := gen_random_uuid();
  peer uuid := gen_random_uuid();
  outsider uuid := gen_random_uuid();
  team public.squads;
  another public.squads;
  report_id uuid;
  result jsonb;
  draft jsonb := '{"company":"Example Inc","sponsors":"yes","evidence_type":"public_data","visa_types":["opt"]}';
begin
  insert into public.profiles(id, display_name) values (author, 'Reporter'), (peer, 'Squadmate'), (outsider, 'Outsider');
  perform set_config('request.jwt.claim.sub', author::text, true);
  team := public.create_squad('Sponsor squad', 5, null);
  another := public.create_squad('Author second squad', 5, null);
  perform set_config('request.jwt.claim.sub', peer::text, true);
  perform public.join_squad(team.invite_code);
  execute 'set local role authenticated';

  perform set_config('request.jwt.claim.sub', author::text, true);
  begin
    perform public.save_sponsorship_report(team.id, draft, null);
    raise exception 'A missing time zone bypassed the award calendar';
  exception when invalid_parameter_value then null;
  end;
  result := public.save_sponsorship_report(team.id, draft, 'UTC');
  report_id := (result->>'id')::uuid;
  if result->>'xp' is distinct from '15' then raise exception 'Report did not award 15 XP'; end if;
  if public.save_sponsorship_report(team.id, draft, 'UTC')->>'xp' is distinct from '0' then
    raise exception 'A repeated save awarded XP';
  end if;
  begin
    perform public.confirm_sponsorship_report(team.id, report_id, 'UTC');
    raise exception 'Self-confirmation succeeded';
  exception when insufficient_privilege then null;
  end;
  begin
    perform public.save_sponsorship_report(team.id, draft || '{"company":"No note","evidence_type":"other"}', 'UTC');
    raise exception 'Other evidence without a note was accepted';
  exception when invalid_parameter_value then null;
  end;
  begin
    perform public.save_sponsorship_report(team.id, draft || '{"company":"Insecure","evidence_link":"http://example.com"}', 'UTC');
    raise exception 'HTTP evidence was accepted';
  exception when invalid_parameter_value then null;
  end;

  perform set_config('request.jwt.claim.sub', outsider::text, true);
  if exists(select 1 from public.list_sponsorship_reports(team.id, null)) then raise exception 'Board leaked outside squad'; end if;
  begin
    perform public.save_sponsorship_report(team.id, draft, 'UTC');
    raise exception 'Outsider could post to the board';
  exception when insufficient_privilege then null;
  end;

  perform set_config('request.jwt.claim.sub', peer::text, true);
  if not exists (select 1 from public.list_sponsorship_reports(team.id, '  EXAMPLE   INC  ')
      where id = report_id and reported_by is null and reporter_name is null and not is_mine) then
    raise exception 'Anonymous identity was returned or normalized lookup failed';
  end if;
  begin
    perform 1 from public.sponsorship_reports where id = report_id;
    raise exception 'Raw report table leaked to client';
  exception when insufficient_privilege then null;
  end;
  if public.confirm_sponsorship_report(team.id, report_id, 'UTC')->>'xp' is distinct from '5'
    or public.confirm_sponsorship_report(team.id, report_id, 'UTC')->>'xp' is distinct from '0'
    then raise exception 'Confirmation did not pay exactly once'; end if;

  if public.save_sponsorship_report(team.id, draft || '{"company":"Named","show_name":true}', 'UTC')->>'xp' is distinct from '15'
    or public.save_sponsorship_report(team.id, draft || '{"company":"Second"}', 'UTC')->>'xp' is distinct from '15'
    or public.save_sponsorship_report(team.id, draft || '{"company":"Over cap"}', 'UTC')->>'xp' is distinct from '0'
    then raise exception 'Combined award cap failed'; end if;

  perform set_config('request.jwt.claim.sub', author::text, true);
  if not exists (select 1 from public.list_sponsorship_reports(team.id, null) where company = 'Named'
    and reported_by = peer and reporter_name = 'Squadmate') then raise exception 'Named report did not display author'; end if;
  if not exists (select 1 from public.list_sponsorship_reports(team.id, null) where id = report_id
    and confirmation_count = 1 and not confirmed_by_me) then raise exception 'Confirmation count is wrong'; end if;
  if exists (select 1 from public.list_sponsorship_reports(another.id, null)) then raise exception 'Reports crossed squads'; end if;
  begin
    perform public.confirm_sponsorship_report(another.id, report_id, 'UTC');
    raise exception 'Cross-squad confirmation succeeded';
  exception when insufficient_privilege then null;
  end;
  execute 'reset role';

  if (select coalesce(sum(amount), 0) from public.xp_events where user_id = peer and squad_id = team.id) <> 35
    or exists (select 1 from public.xp_events where squad_id = team.id and reason like 'Sponsorship:%' and shared)
    then raise exception 'Board XP did not remain private and scoped'; end if;

  update public.sponsorship_reports set created_at = '2026-12-01T01:00:00Z'
    where squad_id = team.id and reported_by = peer and xp_awarded > 0;
  update public.sponsorship_confirmations set created_at = '2026-12-01T02:00:00Z'
    where sponsorship_confirmations.report_id = (select id from public.sponsorship_reports
      where company = 'Example Inc' and squad_id = team.id) and user_id = peer;
  perform set_config('request.jwt.claim.sub', peer::text, true);
  if not exists (select 1 from public.award_sponsorship_xp(team.id, 'Asia/Tokyo', 15, '2026-12-01T23:59:00Z')
      where awarded = 0 and calendar_zone = 'UTC') then
    raise exception 'Changing time zone reopened the current award day';
  end if;
end;
$$;
rollback;
