-- Exercises squad settings through authenticated RPCs and rolls back the fixtures.
begin;

do $$
declare
  creator uuid := gen_random_uuid();
  member uuid := gen_random_uuid();
  guest uuid := gen_random_uuid();
  squad public.squads;
  capped_squad public.squads;
  second_creator uuid := gen_random_uuid();
  fourth_member uuid := gen_random_uuid();
  fifth_member uuid := gen_random_uuid();
  week_start date := date_trunc('week', statement_timestamp() at time zone 'America/Chicago')::date;
  settings jsonb;
begin
  insert into public.profiles (id) values (creator), (member), (guest), (second_creator), (fourth_member), (fifth_member);

  set local role authenticated;
  perform set_config('request.jwt.claim.sub', creator::text, true);
  begin
    perform public.create_squad('Settings test', 0, 2);
    raise exception 'invalid goal accepted';
  exception when raise_exception then
    if sqlerrm <> 'INVALID_WEEKLY_GOAL' then raise; end if;
  end;
  begin
    perform public.create_squad('Settings test', 5, 1);
    raise exception 'invalid capacity accepted';
  exception when raise_exception then
    if sqlerrm <> 'INVALID_MAX_SIZE' then raise; end if;
  end;
  capped_squad := public.create_squad('Capped test', 5, 2);
  if capped_squad.max_size is distinct from 2 then
    raise exception 'creation did not store the chosen cap';
  end if;
  perform set_config('request.jwt.claim.sub', second_creator::text, true);
  squad := public.create_squad('Settings test', 5, null);
  if squad.weekly_raid_target is distinct from 5 or squad.max_size is not null then
    raise exception 'creation did not store the requested settings';
  end if;
  perform set_config('request.jwt.claim.sub', member::text, true);
  perform public.join_squad(squad.invite_code);

  begin
    perform public.update_squad_settings(squad.id, 8, 8);
    raise exception 'member could edit settings';
  exception when insufficient_privilege then
    if sqlerrm <> 'SQUAD_CREATOR_REQUIRED' then raise; end if;
  end;

  perform set_config('request.jwt.claim.sub', second_creator::text, true);
  perform public.update_squad_settings(squad.id, 2, null);
  perform set_config('request.jwt.claim.sub', guest::text, true);
  if public.get_squad_settings(squad.id, week_start) is not null then
    raise exception 'outsider could read squad settings';
  end if;
  begin
    perform public.join_squad(squad.invite_code);
    raise exception 'full squad allowed a join';
  exception when raise_exception then
    if sqlerrm <> 'SQUAD_FULL' then raise; end if;
  end;

  perform set_config('request.jwt.claim.sub', second_creator::text, true);
  perform public.update_squad_settings(squad.id, 7, 12);
  perform public.update_squad_settings(squad.id, 7, 15);
  perform public.update_squad_settings(squad.id, null, null);
  settings := public.get_squad_settings(squad.id, week_start);
  if settings->'max_size' is distinct from 'null'::jsonb
    or (settings->>'weekly_raid_target')::int is distinct from 5
    or (settings #>> '{next_weekly_goal,target}')::int is distinct from 15
    or (settings #>> '{next_weekly_goal,week_start}')::date is distinct from week_start + 7
    or (public.get_squad_settings(squad.id, week_start - 7)->>'weekly_raid_target')::int is distinct from 5
    or (public.get_squad_settings(squad.id, week_start + 7)->>'weekly_raid_target')::int is distinct from 15
    or (public.get_squad_settings(squad.id, week_start + 14)->>'weekly_raid_target')::int is distinct from 15
  then
    raise exception 'capacity or week-specific targets were incorrect: %', settings;
  end if;

  perform set_config('request.jwt.claim.sub', guest::text, true);
  perform public.join_squad(squad.invite_code);
  perform set_config('request.jwt.claim.sub', second_creator::text, true);
  begin
    perform public.update_squad_settings(squad.id, 2, 3);
    raise exception 'capacity could be lowered below the member count';
  exception when raise_exception then
    if sqlerrm <> 'MAX_SIZE_BELOW_MEMBERS:3' then raise; end if;
  end;
  perform public.update_squad_settings(squad.id, 3, null);
  update public.squads set weekly_raid_target = 1 where id = squad.id;
  if found then raise exception 'creator could bypass the settings RPC'; end if;

  perform public.update_squad_settings(squad.id, null, null);
  perform set_config('request.jwt.claim.sub', fourth_member::text, true);
  perform public.join_squad(squad.invite_code);
  perform set_config('request.jwt.claim.sub', fifth_member::text, true);
  perform public.join_squad(squad.invite_code);
  reset role;
  if (select count(*) from public.profiles p where p.squad_id = squad.id) <> 5 then
    raise exception 'unlimited squad did not grow past the old four-member preset';
  end if;
end;
$$;

rollback;
