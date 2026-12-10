# Receipts

**Who actually beat the market?** A live leaderboard of famous investors and CEOs, ranked by what the shares of the company or fund they run really did, next to the S&P 500.

Live: https://jensonrajawali10.github.io/receipts-builder-day/

Built from scratch during the 90 minutes of Supabase Builder Day Singapore, 10 December 2026.

## What you can do

- See who is ahead, by the last week or by yearly growth since they took charge.
- See who is above "the market line" (the S&P 500 row) and who lost to an index fund.
- Switch groups: CEOs, investors, politicians and Singapore names.
- Cheer for your pick. Every open screen sees the count move, and "Room's pick" ranks by cheers.
- Tap a face for the receipt: the start price, the latest price, a chart of 100 growing against the market, and for the investors their current and past holdings.

- Open the Funds tab: ten well-known funds (Temasek, Bridgewater, Renaissance and others) with their top holdings, current and past. They have no listed share, so they show holdings only and are not ranked.
- Read [Famous last words](https://receipts-builder-day.vercel.app/calls.html): six famous market calls, each with its source and what happened next.

The two "politician" rows are funds that copy the share trades members of the US Congress disclose, one per party. They are not any one politician's returns.

## How it uses Supabase

- **Database.** One table, `public.people`, holds each person, their numbers and their cheers. The page reads it directly with the publishable key.
- **Realtime.** The page listens for changes to that table. When a number or a cheer changes, the rows re-sort on every open screen.
- **A database function.** `cheer(person_id)` is the only thing a visitor can change. Row level security lets everyone read and nobody write.
- **More tables.** `public.holdings` keeps each investor's and fund's top ten positions for the latest and the previous quarter, and `public.calls` keeps the Famous last words cards.

The setup is in [`supabase/schema.sql`](supabase/schema.sql) and [`supabase/holdings.sql`](supabase/holdings.sql). [`supabase/admin.sql`](supabase/admin.sql) and [`supabase/admin_run.sql`](supabase/admin_run.sql) add two owner-only functions used to load data during the event; they refuse to run without a secret that is not in this repo.

## Where the numbers come from

Each person is matched to the listed company or fund they run. [`scripts/seed.mjs`](scripts/seed.mjs) fetches adjusted closing prices from Yahoo Finance and works out:

- **1 week:** the latest close against the close five trading days earlier.
- **All-time CAGR:** yearly growth from the start date to the latest close. The start date is when they became CEO, when the fund launched, or the IPO; each row says which.
- **The market over the same years:** the same sum for the S&P 500 fund (SPY) between the same two dates.

It also stores a monthly "growth of 100" series for the chart. Prices are to 9 December 2026.

Holdings come from SEC Form 13F filings, read by [`scripts/holdings.mjs`](scripts/holdings.mjs): the top ten positions by value for the quarter ending 30 September 2026 and the one before. A 13F lists US-listed long positions at quarter end and is filed up to 45 days later, so it is a snapshot, not a live portfolio.

This is the price growth of a company or fund, not anybody's personal returns, and not financial advice.

## Credits

Photos are from Wikimedia Commons under free licences; each credit is stored with the person and shown on the page. Prices: Yahoo Finance.

## Run it yourself

It is plain HTML, CSS and JavaScript with no build step. Serve the folder with any static server, or open the live link. To use your own Supabase project, run `supabase/schema.sql` then `supabase/seed.sql` in its SQL editor and put its URL and publishable key in `config.js`.
