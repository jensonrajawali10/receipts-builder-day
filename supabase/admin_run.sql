-- Receipts: lets the project owner change the database during the event without pasting SQL each time.
-- Run after schema.sql and admin.sql. Safe to run more than once.
--
-- admin_run() executes one SQL statement, but only when called with the admin secret whose hash was stored by
-- admin.sql. The secret lives only in the owner's local .env file, never in this repo. Without it the function
-- refuses and changes nothing.

-- Groups for the board's tabs.
alter table public.people add column if not exists category text;   -- 'ceo', 'investor' or 'politician'
alter table public.people add column if not exists region   text;   -- 'sg' for Singapore and South-East Asia names
alter table public.people add column if not exists history  jsonb;  -- [["YYYY-MM", person, market], ...], growth of 100

create or replace function public.admin_run(secret text, statement text)
returns text
language plpgsql
volatile
security definer
set search_path = ''
as $$
begin
  if admin_run.secret is null or not exists (
    select 1
      from private.admin_secret s
     where s.hash = encode(sha256(convert_to(admin_run.secret, 'UTF8')), 'hex')
  ) then
    raise exception 'admin_run: wrong secret' using errcode = '42501';
  end if;

  execute admin_run.statement;
  return 'ok';
end;
$$;

revoke all on function public.admin_run(text, text) from public;
grant execute on function public.admin_run(text, text) to anon, authenticated;
