-- Receipts seed data. Written by scripts/seed.mjs, do not edit by hand.
-- Prices: Yahoo Finance daily adjusted closes, as of 2026-12-09.
-- Safe to run again: it refreshes the numbers and never touches cheers.

insert into public.people
  (id, kind, name, role, symbol, photo_url, credit, since_label, start_date, start_price, last_price, currency, week_pct, cagr_pct, market_cagr_pct, price_date)
values
  ('buffett', 'person', 'Warren Buffett', 'Berkshire Hathaway', 'BRK-A', 'https://thumb.wikimedia.org/wikipedia/commons/thumb/d/d4/Warren_Buffett_at_the_2015_SelectUSA_Investment_Summit_%28cropped%29.jpg/330px-Warren_Buffett_at_the_2015_SelectUSA_Investment_Summit_%28cropped%29.jpg', 'USA International Trade Administration, public domain', 'since Jan 1993, where shared price data starts (he has run it since 1965)', '1993-01-29', 12100, 858317, 'USD', -0.83, 13.41, 10.58, '2026-12-09'),
  ('wood', 'person', 'Cathie Wood', 'ARK Innovation ETF', 'ARKK', 'https://thumb.wikimedia.org/wikipedia/commons/thumb/4/44/Cathie_Wood_ARK_Invest_Photo.jpg/330px-Cathie_Wood_ARK_Invest_Photo.jpg', 'Caroline Wood, CC BY-SA 4.0', 'since the fund launched, Oct 2014', '2014-10-31', 18.3915, 72.06, 'USD', -3.65, 11.94, 12.99, '2026-12-09'),
  ('dimon', 'person', 'Jamie Dimon', 'JPMorgan Chase', 'JPM', 'https://thumb.wikimedia.org/wikipedia/commons/thumb/0/00/Chancellor_Rachel_Reeves_meets_Jamie_Dimon_%2854838700663%29_%28cropped%29_%28cropped%29.jpg/330px-Chancellor_Rachel_Reeves_meets_Jamie_Dimon_%2854838700663%29_%28cropped%29_%28cropped%29.jpg', 'Lauren Hurley / No 10 Downing Street, OGL 3', 'since he became CEO, Dec 2005', '2006-01-03', 23.4109, 312.69, 'USD', -3.82, 13.18, 10.67, '2026-12-09'),
  ('ackman', 'person', 'Bill Ackman', 'Pershing Square Holdings', 'PSHZF', 'https://upload.wikimedia.org/wikipedia/commons/0/07/Valeant_Pharmaceuticals%27_Business_Model_%28headshot%29.jpg', 'Senate Democrats, CC BY 2.0', 'since US dollar price data starts, June 2015', '2015-06-09', 24.7827, 52.343, 'USD', 0.22, 6.72, 13.29, '2026-12-09'),
  ('huang', 'person', 'Jensen Huang', 'Nvidia', 'NVDA', 'https://thumb.wikimedia.org/wikipedia/commons/thumb/c/c8/Jensen_Huang_Stanford_2026-04-30_010_%28cropped%29.jpg/330px-Jensen_Huang_Stanford_2026-04-30_010_%28cropped%29.jpg', 'Anderseidesvik, CC BY-SA 4.0', 'since the IPO, Jan 1999', '1999-01-22', 0.0374572, 132.82, 'USD', -12.46, 34.07, 8.44, '2026-12-09'),
  ('musk', 'person', 'Elon Musk', 'Tesla', 'TSLA', 'https://thumb.wikimedia.org/wikipedia/commons/thumb/6/69/Elon_Musk_-_54820081119_%283x4_cropped%2C_Rule_of_thirds%29.jpg/330px-Elon_Musk_-_54820081119_%283x4_cropped%2C_Rule_of_thirds%29.jpg', 'Gage Skidmore, CC BY-SA 4.0', 'since the IPO, June 2010', '2010-06-29', 1.5927, 349.02, 'USD', -17.8, 38.78, 14.49, '2026-12-09'),
  ('zuckerberg', 'person', 'Mark Zuckerberg', 'Meta', 'META', 'https://thumb.wikimedia.org/wikipedia/commons/thumb/1/12/P20260929DT-1655_%2855561811540%29_%28cropped_2%29.jpg/330px-P20260929DT-1655_%2855561811540%29_%28cropped_2%29.jpg', 'The White House, public domain', 'since the IPO, May 2012', '2012-05-18', 37.8673, 651.17, 'USD', 0.75, 21.58, 14.49, '2026-12-09'),
  ('cook', 'person', 'Tim Cook', 'Apple', 'AAPL', 'https://thumb.wikimedia.org/wikipedia/commons/thumb/1/10/Tim_Cook_in_New_York_City_-_2026_%28cropped%29.jpg/330px-Tim_Cook_in_New_York_City_-_2026_%28cropped%29.jpg', 'Dati Bendo / European Union, CC BY 4.0', 'since he became CEO, Aug 2011', '2011-08-24', 11.2429, 352.27, 'USD', 0.38, 25.26, 14.58, '2026-12-09'),
  ('nadella', 'person', 'Satya Nadella', 'Microsoft', 'MSFT', 'https://thumb.wikimedia.org/wikipedia/commons/thumb/7/78/MS-Exec-Nadella-Satya-2017-08-31-22_%28cropped%29.jpg/330px-MS-Exec-Nadella-Satya-2017-08-31-22_%28cropped%29.jpg', 'Brian Smale and Microsoft, CC BY-SA 4.0', 'since he became CEO, Feb 2014', '2014-02-04', 29.9112, 457.89, 'USD', -3.91, 23.67, 13.55, '2026-12-09'),
  ('su', 'person', 'Lisa Su', 'AMD', 'AMD', 'https://thumb.wikimedia.org/wikipedia/commons/thumb/d/de/SXSW-2024-alih-OB7A0861-Lisa_Su_%28cropped_2%29.jpg/330px-SXSW-2024-alih-OB7A0861-Lisa_Su_%28cropped_2%29.jpg', 'Fuzheado, CC BY 4.0', 'since she became CEO, Oct 2014', '2014-10-08', 3.28, 437.85, 'USD', -4.35, 49.5, 13.15, '2026-12-09'),
  ('sp500', 'benchmark', 'S&P 500', 'The market', 'SPY', null, null, 'since the S&P 500 fund (SPY) started trading, Jan 1993', '1993-01-29', 24.0535, 724.75, 'USD', -1.91, 10.58, 10.58, '2026-12-09')
on conflict (id) do update set
  kind = excluded.kind,
  name = excluded.name,
  role = excluded.role,
  symbol = excluded.symbol,
  photo_url = excluded.photo_url,
  credit = excluded.credit,
  since_label = excluded.since_label,
  start_date = excluded.start_date,
  start_price = excluded.start_price,
  last_price = excluded.last_price,
  currency = excluded.currency,
  week_pct = excluded.week_pct,
  cagr_pct = excluded.cagr_pct,
  market_cagr_pct = excluded.market_cagr_pct,
  price_date = excluded.price_date,
  updated_at = now();
