-- Receipts: what the investors actually hold, from their SEC Form 13F filings.
-- Safe to run more than once. Run after schema.sql.
--
-- 'current' is the latest quarterly filing, 'past' the one before it.
-- A 13F lists US-listed long positions at the end of a quarter and is filed
-- with the SEC up to 45 days later, so it is a snapshot, not a live portfolio.

create table if not exists public.holdings (
  person_id  text    not null references public.people (id) on delete cascade,
  period     text    not null check (period in ('current', 'past')),
  as_of      date,                 -- the quarter end the filing reports on
  rank       integer not null,     -- 1 = biggest position by value
  name       text,                 -- the company held
  weight_pct numeric,              -- share of the filing's total value
  value_usd  numeric,
  source     text,
  source_url text,                 -- the filing's index page on sec.gov
  primary key (person_id, period, rank)
);

-- Anyone may read, nobody may write through the API.
alter table public.holdings enable row level security;

drop policy if exists "Anyone can read holdings" on public.holdings;
create policy "Anyone can read holdings"
  on public.holdings
  for select
  to anon, authenticated
  using (true);

revoke insert, update, delete, truncate on public.holdings from anon, authenticated;
grant select on public.holdings to anon, authenticated;

-- Realtime.
alter table public.holdings replica identity full;

do $$
begin
  if not exists (
    select 1
      from pg_publication_tables
     where pubname = 'supabase_realtime'
       and schemaname = 'public'
       and tablename = 'holdings'
  ) then
    alter publication supabase_realtime add table public.holdings;
  end if;
end
$$;
