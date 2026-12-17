-- 0035: competitor prices shared between subscribers (Arnob, 2026-12-17: rivals watched by two subscribers in the same
-- building are fetched once). api/_lib/market.js reads a listing's prices here before it pays AirROI or DataForSEO,
-- and saves every fetch here. Each workspace still copies the prices it uses into its own blob marketPrices, and its
-- monthly budget is charged only for the fetches it made itself.
--
--   key   'ab:<Airbnb id>' (AirROI answers in the listing's own currency) or 'gh:<Google id>|<currency>|<adults>'
--         (Google Hotels prices depend on the currency and the number of guests asked for)
--   at    when it was fetched; rows older than 30 days are removed (AirROI: data kept at most 30 days)
--
-- Only the server (service role) reads and writes it: row level security on, no policy. Re-runnable.
create table if not exists public.market_cache (
  key text primary key,
  src text not null,
  cur text,
  from_day date not null,
  p jsonb not null,
  at timestamptz not null default now()
);
alter table public.market_cache enable row level security;
create index if not exists market_cache_at_idx on public.market_cache (at);
revoke all on public.market_cache from anon, authenticated;
