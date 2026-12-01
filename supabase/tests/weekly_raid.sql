-- Exercises the deployed raid RPC using disposable fixtures. Run as the database owner.
begin;

create function pg_temp.reject_raid_feed() returns trigger language plpgsql as $$
begin
  raise exception 'test feed failure';
end;
$$;

create trigger test_reject_raid_feed before insert on public.activity_feed
for each row when (new.type = 'raid_complete' and new.message = '🏁 Raid complete!')
execute function pg_temp.reject_raid_feed();

do $$
declare
  caller uuid := gen_random_uuid();
  offline_member uuid := gen_random_uuid();
  legacy_member uuid := gen_random_uuid();
  outsider uuid := gen_random_uuid();
  bot uuid := gen_random_uuid();
  squad uuid := gen_random_uuid();
  second_squad uuid := gen_random_uuid();
  second_code text := upper(left(replace(second_squad::text, '-', ''), 6));
  week_start date := date_trunc('week', now() at time zone 'America/Chicago')::date;
  reason text;
begin
  insert into public.profiles (id, is_bot)
  values (caller, false), (offline_member, false), (legacy_member, false), (outsider, false), (bot, true);
  insert into public.squads (id, name, invite_code, created_by, owner_id, weekly_raid_target, max_size)
  values (squad, 'Raid test', upper(left(replace(squad::text, '-', ''), 6)), caller, caller, 2, 4);
  insert into public.squad_members (squad_id, user_id)
    select squad, member_id from unnest(array[caller, offline_member, legacy_member, bot]) as members(member_id);
  update public.profiles set squad_id = squad where id in (caller, offline_member, legacy_member, bot);

  -- Last week's claim and logs must neither block nor qualify this week's raid.
  insert into public.weekly_raid_payouts (squad_id, week_start)
  values (squad, week_start - 7);
  insert into public.applications (user_id, squad_ids, shared_squad_ids, company, role, applied_on)
  values
    (caller, array[squad], array[squad], 'Test', 'Test', week_start - 1),
    (caller, array[squad], array[squad], 'Test', 'Test', week_start),
    (offline_member, array[squad], array[squad], 'Test', 'Test', week_start + 7),
    (bot, array[squad], array[squad], 'Test', 'Test', week_start);

  set local role anon;
  begin
    perform public.claim_weekly_raid(squad);
    raise exception 'anonymous claim was accepted';
  exception when insufficient_privilege then null;
  end;
  reset role;

  set local role authenticated;
  perform set_config('request.jwt.claim.sub', outsider::text, true);
  begin
    perform public.claim_weekly_raid(squad);
    raise exception 'nonmember claim was accepted';
  exception when insufficient_privilege then null;
  end;
  begin
    update public.profiles set squad_id = squad where id = outsider;
    raise exception 'nonmember could assign their own squad';
  exception when insufficient_privilege then null;
  end;

  perform set_config('request.jwt.claim.sub', caller::text, true);
  begin
    insert into public.xp_events (user_id, amount, reason) values (caller, 100, 'RAID_forged');
    raise exception 'client could insert a raid award directly';
  exception when insufficient_privilege then null;
  end;
  begin
    insert into public.xp_events (user_id, amount, reason)
    values (caller, 2147483647, 'Invalid individual XP');
    raise exception 'client could insert an oversized award';
  exception when insufficient_privilege then null;
  end;
  begin
    insert into public.activity_feed (squad_id, actor_id, type, message)
    values (squad, caller, 'raid_complete', 'forged');
    raise exception 'client could insert a raid completion directly';
  exception when insufficient_privilege then null;
  end;
  if public.claim_weekly_raid(squad) is distinct from 0 then
    raise exception 'incomplete raid paid out';
  end if;
  perform public.update_squad_settings(squad, 4, 50);
  reset role;
  insert into public.applications (user_id, squad_ids, shared_squad_ids, company, role, applied_on)
  values (caller, array[squad], array[squad], 'Test', 'Test', week_start);
  set local role authenticated;

  begin
    perform public.claim_weekly_raid(squad);
    raise exception 'expected the feed failure';
  exception when raise_exception then
    if sqlerrm <> 'test feed failure' then raise; end if;
  end;

  reset role;
  if (select count(*) from public.weekly_raid_payouts p where p.squad_id = squad) <> 1
    or exists (select 1 from public.xp_events x where x.user_id in (caller, offline_member, legacy_member, bot))
    or exists (select 1 from public.membership_progress p where p.squad_id = squad and p.user_id in (caller, offline_member, legacy_member, bot) and p.xp_total <> 0)
  then
    raise exception 'failed claim left partial writes';
  end if;
  drop trigger test_reject_raid_feed on public.activity_feed;

  -- Preserve a pre-migration payout and fill in the rest of the squad.
  reason := 'RAID_' || extract(year from week_start)::int || '-W' ||
    lpad(((week_start - make_date(extract(year from week_start)::int, 1, 1)) / 7 + 1)::text, 2, '0');
  insert into public.xp_events (user_id, squad_id, raid_squad_id, amount, reason) values (legacy_member, squad, squad, 100, reason);
  insert into public.xp_events (user_id, squad_id, amount, reason) values (caller, squad, 155, 'Existing XP');

  set local role authenticated;
  if public.claim_weekly_raid(squad) is distinct from 100 then
    raise exception 'current week did not pay on retry';
  end if;
  if public.claim_weekly_raid(squad) is distinct from 0 then
    raise exception 'duplicate claim paid again';
  end if;
  perform set_config('request.jwt.claim.sub', offline_member::text, true);
  if public.claim_weekly_raid(squad) is distinct from 0 then
    raise exception 'duplicate claim from another member paid again';
  end if;
  reset role;

  if (select count(*) from public.weekly_raid_payouts p where p.squad_id = squad) <> 2
    or (select count(*) from public.activity_feed f
        where f.squad_id = squad and f.type = 'raid_complete' and f.message = '🏁 Raid complete!') <> 1
    or (select count(*) from public.xp_events x where x.user_id in (caller, offline_member, legacy_member, bot)
        and left(x.reason, 5) = 'RAID_' and x.amount = 100) <> 4
    or not exists (select 1 from public.membership_progress p where p.squad_id = squad and p.user_id = caller and p.xp_total = 255 and p.level = 3)
    or not exists (select 1 from public.membership_progress p where p.squad_id = squad and p.user_id = offline_member and p.xp_total = 100 and p.level = 2)
    or not exists (select 1 from public.membership_progress p where p.squad_id = squad and p.user_id = legacy_member and p.xp_total = 100 and p.level = 2)
    or not exists (select 1 from public.membership_progress p where p.squad_id = squad and p.user_id = bot and p.xp_total = 100 and p.level = 2)
  then
    raise exception 'raid did not preserve existing XP and pay each member exactly once';
  end if;

  insert into public.xp_events (user_id, squad_id, amount, reason) values (caller, squad, 200, 'Later XP');
  set local role authenticated;
  perform set_config('request.jwt.claim.sub', caller::text, true);
  if public.sync_my_xp(squad) is distinct from 455 then
    raise exception 'ordinary XP sync clobbered raid XP';
  end if;
  reset role;
  if not exists (select 1 from public.membership_progress p where p.squad_id = squad and p.user_id = caller and p.xp_total = 455 and p.level = 4) then
    raise exception 'ordinary XP sync did not persist total and level';
  end if;

  -- Joining another squad can also earn that squad’s own raid award.
  insert into public.squads (id, name, invite_code, created_by, owner_id, weekly_raid_target, max_size)
  values (second_squad, 'Second raid test', second_code, outsider, outsider, 2, 2);
  insert into public.squad_members (squad_id, user_id) values (second_squad, outsider);
  update public.profiles set squad_id = second_squad where id = outsider;
  set local role authenticated;
  perform public.join_squad(second_code);
  perform public.save_my_application(null, jsonb_build_object('company', 'Second squad 1', 'role', 'Test',
    'applied_on', week_start), false, 'UTC', second_squad, null);
  perform public.save_my_application(null, jsonb_build_object('company', 'Second squad 2', 'role', 'Test',
    'applied_on', week_start), false, 'UTC', second_squad, null);
  if public.claim_weekly_raid(second_squad) is distinct from 100 then
    raise exception 'one squad’s claim blocked a different squad';
  end if;
  reset role;
  if not exists (select 1 from public.membership_progress p where p.squad_id = squad and p.user_id = caller and p.xp_total = 455 and p.level = 4)
    or not exists (select 1 from public.membership_progress p where p.squad_id = second_squad and p.user_id = caller and p.xp_total = 110)
    or not exists (select 1 from public.membership_progress p where p.squad_id = second_squad and p.user_id = outsider and p.xp_total = 100 and p.level = 2)
  then
    raise exception 'second squad’s award did not reach both members';
  end if;
end;
$$;

rollback;
