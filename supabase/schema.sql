-- Receipts: who actually beat the market?
-- Database schema. Safe to run more than once in the Supabase SQL editor.

-- 1. The leaderboard table: one row per person, plus one benchmark row (id 'sp500').
create table if not exists public.people (
  id              text primary key,                       -- slug, e.g. 'buffett'; the benchmark is 'sp500'
  kind            text not null default 'person'
                  check (kind in ('person', 'benchmark')),
  name            text not null,
  role            text,                                   -- the listed company or fund they run
  symbol          text,                                   -- ticker the numbers come from
  photo_url       text,
  credit          text,                                   -- photo credit and licence
  since_label     text,                                   -- plain words for the window, e.g. 'since the IPO, Jan 1999'
  start_date      date,
  start_price     numeric,
  last_price      numeric,
  currency        text,
  week_pct        numeric,                                -- latest close against five trading days earlier
  cagr_pct        numeric,                                -- annualised growth, start to latest
  market_cagr_pct numeric,                                -- S&P 500 over that person's same window
  cheers          integer not null default 0,
  price_date      date,                                   -- the day last_price is from
  updated_at      timestamptz default now()
);

-- 2. Row level security: anyone may read, nobody may write through the API.
alter table public.people enable row level security;

drop policy if exists "Anyone can read people" on public.people;
create policy "Anyone can read people"
  on public.people
  for select
  to anon, authenticated
  using (true);

-- No insert, update or delete policies on purpose. Belt and braces: take the
-- write privileges away from the public API roles as well.
revoke insert, update, delete, truncate on public.people from anon, authenticated;
grant select on public.people to anon, authenticated;

-- 3. Cheering: the only way a visitor can change anything. Adds exactly one
--    cheer to one row and returns the new count. Runs with the owner's rights
--    (security definer) so it can update despite the read-only policy above.
create or replace function public.cheer(person_id text)
returns integer
language sql
volatile
security definer
set search_path = ''
as $$
  update public.people
     set cheers = cheers + 1
   where id = cheer.person_id
  returning cheers;
$$;

revoke all on function public.cheer(text) from public;
grant execute on function public.cheer(text) to anon, authenticated;

-- 4. Realtime: broadcast every change to the table, with the full row.
alter table public.people replica identity full;

do $$
begin
  if not exists (select 1 from pg_publication where pubname = 'supabase_realtime') then
    create publication supabase_realtime;
  end if;

  if not exists (
    select 1
      from pg_publication_tables
     where pubname = 'supabase_realtime'
       and schemaname = 'public'
       and tablename = 'people'
  ) then
    alter publication supabase_realtime add table public.people;
  end if;
end
$$;
