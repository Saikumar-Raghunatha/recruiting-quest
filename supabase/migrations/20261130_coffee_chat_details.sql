-- Adds coffee chat details and blocks new same-person, same-day duplicates.
begin;

alter table public.coffee_chats
  add column if not exists role_title text,
  add column if not exists how_we_met text check (how_we_met in ('alumni', 'referral', 'event', 'cold_outreach')),
  add column if not exists follow_up_date date,
  add column if not exists thank_you_sent boolean not null default false;

create or replace function public.prevent_duplicate_coffee_chat()
returns trigger
language plpgsql
set search_path = ''
as $$
declare
  normalized_name text := lower(btrim(regexp_replace(new.person_name, '[[:space:]]+', ' ', 'g')));
begin
  -- Older entries remain editable when their duplicate key stays the same.
  if tg_op = 'UPDATE' and new.user_id = old.user_id and new.chat_date = old.chat_date
    and normalized_name = lower(btrim(regexp_replace(old.person_name, '[[:space:]]+', ' ', 'g'))) then
    return new;
  end if;

  -- Serialize saves for the same account, person, and day before checking.
  perform pg_advisory_xact_lock(hashtextextended(new.user_id::text || ':' || new.chat_date::text || ':' || normalized_name, 0));
  if exists (
    select 1 from public.coffee_chats c
    where c.user_id = new.user_id and c.chat_date = new.chat_date
      and c.id <> new.id
      and lower(btrim(regexp_replace(c.person_name, '[[:space:]]+', ' ', 'g'))) = normalized_name
  ) then
    raise exception using errcode = '23505', message = 'COFFEE_CHAT_DUPLICATE';
  end if;
  return new;
end;
$$;

drop trigger if exists prevent_duplicate_coffee_chat on public.coffee_chats;
create trigger prevent_duplicate_coffee_chat
  before insert or update of user_id, person_name, chat_date on public.coffee_chats
  for each row execute function public.prevent_duplicate_coffee_chat();

commit;
