-- Receipts: famous market calls, in the speaker's own words, with what happened next.
-- WRITTEN BY scripts/calls.mjs: change the calls there, not here. Safe to run more than once.

create table if not exists public.calls (
  id            text primary key,
  person        text not null,
  said_on       date not null,
  quote         text not null,      -- their exact words, a short excerpt
  context       text,               -- one plain line: where they said it
  verdict       text not null check (verdict in ('aged_badly', 'aged_well')),
  what_happened text not null,      -- the receipt: one or two sentences with a real number
  source_name   text not null,
  source_url    text not null,
  video_url     text,               -- only ever the original broadcaster's or publisher's own page
  sort          integer not null default 0
);

-- Anyone may read, nobody may write through the API.
alter table public.calls enable row level security;

drop policy if exists "Anyone can read calls" on public.calls;
create policy "Anyone can read calls"
  on public.calls
  for select
  to anon, authenticated
  using (true);

revoke all on public.calls from anon, authenticated;
grant select on public.calls to anon, authenticated;

insert into public.calls (id, person, said_on, quote, context, verdict, what_happened, source_name, source_url, video_url, sort) values
  ('cramer-bear-stearns-2008', 'Jim Cramer', '2008-03-11', 'Bear Stearns is fine! Do not take your money out.', 'On his CNBC show Mad Money, to a viewer asking whether to pull their money out of Bear Stearns.', 'aged_badly', 'Bear Stearns shares were at $62.97 at the time; within the week the bank was sold to JPMorgan in a rescue that ended up paying $10 a share. Cramer has said he meant money kept in an account at Bear, not the shares.', 'CBS News MoneyWatch', 'https://www.cbsnews.com/news/8-dumbest-things-we-heard-this-decade-bear-stearns-is-fine/', null, 1),
  ('buffett-buy-american-2008', 'Warren Buffett', '2008-10-17', 'Be fearful when others are greedy, and be greedy when others are fearful.', 'From "Buy American. I Am.", his New York Times article during the 2008 financial crisis, in which he said he was moving his own money into US shares.', 'aged_well', 'The S&P 500 fund SPY, with dividends counted, is worth about 11 times what it was at that day''s close (Yahoo Finance, 17 Oct 2008 to 9 Dec 2026).', 'NBC News (Associated Press report on the article)', 'https://www.nbcnews.com/id/wbna27235731', null, 2),
  ('musk-funding-secured-2018', 'Elon Musk', '2018-08-07', 'Am considering taking Tesla private at $420. Funding secured.', 'Posted on Twitter while he was chief executive and chairman of Tesla.', 'aged_badly', 'The SEC charged him with securities fraud, saying he had not discussed deal terms, including price, with any funding partner. He settled without admitting or denying it: a $20 million penalty each for him and Tesla, and he stepped down as chairman.', 'US Securities and Exchange Commission', 'https://www.sec.gov/newsroom/press-releases/2018-226', null, 3),
  ('buffett-index-bet-2008', 'Warren Buffett', '2008-01-01', 'Over a ten-year period commencing on January 1, 2008 … the S&P 500 will outperform a portfolio of funds of hedge funds, when performance is measured on a basis net of fees, costs and expenses.', 'His ten-year public wager against the hedge fund firm Protégé Partners, recorded at Long Bets.', 'aged_well', 'The Long Now Foundation, which runs Long Bets, ruled in February 2018 that he had won "by a significant margin". The winnings, $2.2 million, went to the charity he chose, Girls Inc. of Omaha.', 'The Long Now Foundation (Long Bets, bet 362)', 'https://longnow.org/ideas/warren-buffett-wins-million-dollar-long-bet/', null, 4),
  ('ballmer-iphone-2007', 'Steve Ballmer', '2007-04-30', 'There''s no chance that the iPhone is going to get any significant market share. No chance.', 'Then chief executive of Microsoft, in an interview with USA Today, reported on 30 April 2007.', 'aged_badly', 'A share of Apple bought that day is worth about 118 times as much now, with splits and dividends counted (Yahoo Finance, 30 Apr 2007 to 9 Dec 2026).', 'Engadget', 'https://www.engadget.com/2007-04-30-ballmer-on-iphone.html', null, 5),
  ('dimon-bitcoin-2017', 'Jamie Dimon', '2017-09-12', 'It''s worse than tulip bulbs. It won''t end well. Someone is going to get killed.', 'JPMorgan''s chief executive on bitcoin, which he also called a ''fraud'' that day, as reported by CNBC.', 'aged_badly', 'Bitcoin closed at about $4,131 that day and at about $50,420 on 9 Dec 2026, roughly 12 times higher (Yahoo Finance, BTC-USD).', 'CNBC', 'https://www.cnbc.com/2017/09/12/jpmorgan-ceo-jamie-dimon-raises-flag-on-trading-revenue-sees-20-percent-fall-for-the-third-quarter.html', null, 6)
on conflict (id) do update set
  person = excluded.person, said_on = excluded.said_on, quote = excluded.quote, context = excluded.context,
  verdict = excluded.verdict, what_happened = excluded.what_happened, source_name = excluded.source_name,
  source_url = excluded.source_url, video_url = excluded.video_url, sort = excluded.sort;

delete from public.calls where id not in ('cramer-bear-stearns-2008', 'buffett-buy-american-2008', 'musk-funding-secured-2018', 'buffett-index-bet-2008', 'ballmer-iphone-2007', 'dimon-bitcoin-2017');

notify pgrst, 'reload schema';
