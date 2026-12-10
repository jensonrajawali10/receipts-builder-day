-- Receipts: admin door for refreshing the leaderboard without pasting SQL.
-- Safe to run more than once. Run after schema.sql.
--
-- How it works: scripts/seed.mjs --push calls public.admin_apply() with a
-- secret that lives only in the local .env file. This file holds only the
-- SHA-256 hash of that secret, so it is safe in a public repo.

-- 1. A schema the API does not expose, holding the hash of the admin secret.
create schema if not exists private;
revoke all on schema private from public, anon, authenticated;

create table if not exists private.admin_secret (
  id   boolean primary key default true check (id),   -- one row only
  hash text not null                                   -- sha256 of the secret, hex
);
alter table private.admin_secret enable row level security;
revoke all on private.admin_secret from public, anon, authenticated;

insert into private.admin_secret (id, hash)
values (true, 'fed0613c730974001da27d089a5370b8619f83bc9985d4f8665dc1b088eb6d49')
on conflict (id) do update set hash = excluded.hash;

-- 2. The one admin function. The secret is the gate: without it nothing is
--    written. Upserts every element of `rows` into public.people (never
--    touching cheers), optionally zeroes all cheers, returns rows written.
--    Needs the category, region and history columns from admin_run.sql.
alter table public.people add column if not exists category text;
alter table public.people add column if not exists region   text;
alter table public.people add column if not exists history  jsonb;

create or replace function public.admin_apply(
  secret       text,
  rows         jsonb,
  reset_cheers boolean default false
)
returns integer
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  written integer := 0;
begin
  if admin_apply.secret is null or not exists (
    select 1
      from private.admin_secret s
     where s.hash = encode(sha256(convert_to(admin_apply.secret, 'UTF8')), 'hex')
  ) then
    raise exception 'admin_apply: wrong secret' using errcode = '42501';
  end if;

  insert into public.people as p (
    id, kind, name, role, symbol, photo_url, credit, since_label,
    start_date, start_price, last_price, currency,
    week_pct, cagr_pct, market_cagr_pct, price_date,
    category, region, history, updated_at
  )
  select
    r.id, coalesce(r.kind, 'person'), r.name, r.role, r.symbol, r.photo_url, r.credit, r.since_label,
    r.start_date, r.start_price, r.last_price, r.currency,
    r.week_pct, r.cagr_pct, r.market_cagr_pct, r.price_date,
    r.category, r.region, r.history, now()
  from jsonb_to_recordset(coalesce(admin_apply.rows, '[]'::jsonb)) as r (
    id text, kind text, name text, role text, symbol text, photo_url text, credit text, since_label text,
    start_date date, start_price numeric, last_price numeric, currency text,
    week_pct numeric, cagr_pct numeric, market_cagr_pct numeric, price_date date,
    category text, region text, history jsonb
  )
  where r.id is not null
  on conflict (id) do update set
    kind            = excluded.kind,
    name            = excluded.name,
    role            = excluded.role,
    symbol          = excluded.symbol,
    photo_url       = excluded.photo_url,
    credit          = excluded.credit,
    since_label     = excluded.since_label,
    start_date      = excluded.start_date,
    start_price     = excluded.start_price,
    last_price      = excluded.last_price,
    currency        = excluded.currency,
    week_pct        = excluded.week_pct,
    cagr_pct        = excluded.cagr_pct,
    market_cagr_pct = excluded.market_cagr_pct,
    price_date      = excluded.price_date,
    category        = excluded.category,
    region          = excluded.region,
    history         = excluded.history,
    updated_at      = now();

  get diagnostics written = row_count;

  if admin_apply.reset_cheers then
    update public.people set cheers = 0 where cheers <> 0;
  end if;

  return written;
end;
$$;

revoke all on function public.admin_apply(text, jsonb, boolean) from public;
grant execute on function public.admin_apply(text, jsonb, boolean) to anon, authenticated;
