-- Run with psql against a disposable database at 20261201_log_duplicates.
-- The migration commits. Keep this test off production and demo projects.
insert into public.profiles(id, display_name, xp_total, level, current_stage, daily_streak, best_daily_streak, last_active_date)
values ('f1000000-0000-4000-8000-000000000001', 'Multi', 150, 2, 3, 2, 2, current_date),
       ('f1000000-0000-4000-8000-000000000002', 'Single', 40, 1, 2, 1, 1, current_date),
       ('f1000000-0000-4000-8000-000000000003', 'Peer', 0, 1, 1, 0, 0, null);
insert into public.squads(id, name, invite_code, weekly_raid_target, created_by, owner_id)
values ('f2000000-0000-4000-8000-000000000001', 'First', 'UPGRD1', 5,
        'f1000000-0000-4000-8000-000000000001', 'f1000000-0000-4000-8000-000000000001'),
       ('f2000000-0000-4000-8000-000000000002', 'Selected', 'UPGRD2', 5,
        'f1000000-0000-4000-8000-000000000003', 'f1000000-0000-4000-8000-000000000003');
insert into public.squad_members(user_id, squad_id) values
  ('f1000000-0000-4000-8000-000000000001', 'f2000000-0000-4000-8000-000000000001'),
  ('f1000000-0000-4000-8000-000000000001', 'f2000000-0000-4000-8000-000000000002'),
  ('f1000000-0000-4000-8000-000000000002', 'f2000000-0000-4000-8000-000000000002'),
  ('f1000000-0000-4000-8000-000000000003', 'f2000000-0000-4000-8000-000000000002');
update public.profiles set squad_id = 'f2000000-0000-4000-8000-000000000002' where display_name in ('Multi', 'Peer');
insert into public.applications(user_id, company, role, applied_on, tailoring_note) values
  ('f1000000-0000-4000-8000-000000000001', 'Legacy multi', 'Analyst', current_date, 'Keep this note'),
  ('f1000000-0000-4000-8000-000000000002', 'Legacy single', 'Analyst', current_date, null);
insert into public.xp_events(user_id, amount, reason) values
  ('f1000000-0000-4000-8000-000000000001', 100, 'Existing XP');

\ir ../migrations/20261201_membership_progress.sql
\ir ../migrations/20261201_membership_progress.sql

do $$
declare
  multi uuid := 'f1000000-0000-4000-8000-000000000001';
  single_member uuid := 'f1000000-0000-4000-8000-000000000002';
  peer uuid := 'f1000000-0000-4000-8000-000000000003';
  first_squad uuid := 'f2000000-0000-4000-8000-000000000001';
  selected_squad uuid := 'f2000000-0000-4000-8000-000000000002';
begin
  if not exists (select 1 from public.membership_progress where user_id = multi and squad_id = selected_squad
    and xp_total = 150 and level = 2 and current_stage = 3 and daily_streak = 2)
    or not exists (select 1 from public.membership_progress where user_id = multi and squad_id = first_squad
    and xp_total = 0 and level = 1 and current_stage = 1 and daily_streak = 0)
    or not exists (select 1 from public.membership_progress where user_id = single_member and squad_id = selected_squad
    and xp_total = 40 and current_stage = 2 and daily_streak = 1) then
    raise exception 'Legacy membership backfill changed or duplicated progress';
  end if;
  set local role authenticated;
  perform set_config('request.jwt.claim.sub', multi::text, true);
  if not exists (select 1 from public.my_applications where company = 'Legacy multi'
    and tailoring_note = 'Keep this note' and squad_ids = array[selected_squad] and shared_squad_ids = '{}')
    or public.sync_my_xp(selected_squad) <> 150 then
    raise exception 'Owner lost their private historical log or XP upon sync';
  end if;
  perform set_config('request.jwt.claim.sub', peer::text, true);
  if exists (select 1 from public.applications where company like 'Legacy %')
    or exists (select 1 from public.list_membership_week_applications(selected_squad, current_date - 7, current_date + 1))
    or exists (select 1 from public.list_membership_roster(selected_squad, 'UTC') r
      where r.id in (multi, single_member) and (r.level <> 1 or cardinality(r.active_days) <> 0)) then
    raise exception 'Private legacy logs or their progress leaked to a squadmate';
  end if;
  reset role;
end;
$$;
