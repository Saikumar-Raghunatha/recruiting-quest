-- Run with psql in a disposable database with schema.sql already applied.
-- The schema commits, so use a dedicated test database for these fixtures.
insert into public.profiles(id) values ('77a00000-0000-4000-8000-000000000001');
insert into public.squads(id, name, invite_code, weekly_raid_target, created_by, owner_id)
values ('77b00000-0000-4000-8000-000000000001', 'Legacy feed replay', 'REPLAY', 5,
  '77a00000-0000-4000-8000-000000000001', '77a00000-0000-4000-8000-000000000001');
alter table public.activity_feed drop constraint activity_feed_type_check;
insert into public.activity_feed(id, squad_id, actor_id, type, message)
values ('77c00000-0000-4000-8000-000000000001', '77b00000-0000-4000-8000-000000000001',
  '77a00000-0000-4000-8000-000000000001', 'legacy_feed_type', 'Keep this row');

\ir ../schema.sql

do $$
begin
  if not exists (select 1 from public.activity_feed where id = '77c00000-0000-4000-8000-000000000001'
    and type = 'legacy_feed_type' and message = 'Keep this row') then
    raise exception 'Schema replay changed the legacy feed row';
  end if;

  insert into public.activity_feed(squad_id, actor_id, type, message)
  values ('77b00000-0000-4000-8000-000000000001', '77a00000-0000-4000-8000-000000000001',
    'raid_complete', 'Current type');

  begin
    insert into public.activity_feed(squad_id, actor_id, type, message)
    values ('77b00000-0000-4000-8000-000000000001', '77a00000-0000-4000-8000-000000000001',
      'legacy_feed_type', 'Rejected new row');
    raise exception 'The feed constraint accepted an unsupported new type';
  exception when check_violation then null;
  end;
end;
$$;
