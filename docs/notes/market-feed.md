# Competitor price feed (Pricing page)

Arnob chose this on 2026-12-17: **AirROI** for Airbnb listings plus **Google Hotels through DataForSEO** for the prices that booking sites show. It works for every subscriber.

## How it works
- **Who shares a competitor set.** Units in the same building with the same bedrooms and guest count share one set (`O.market.groupKey`, `api/_lib/shared/market.cjs`). A listing that several groups watch is fetched once.
- **Choosing competitors.** In Pricing → Competitor set, the account owner or an ops manager clicks **Find real competitors**. The page calls `/api/channex` `market-find`, which runs AirROI comparables plus two Google Hotels searches (hotels, then vacation rentals). The listings they pick are saved in blob `compSets` as `{every, capUsd, sets}`.
- **Fetching prices.** The worker tick checks every 30 minutes (`MARKET_EVERY_MIN`) and fetches each listing once per refresh period (1, 3 or 7 days). It stores 180 nights per listing in blob `marketPrices`, which only the server writes. It stops at the workspace's monthly budget in US$ (`capUsd`, default 30). A failed listing waits 6 hours before it is tried again.
- **Shared between subscribers.** Every fetch is also saved in the `market_cache` table (migration 0035, server only). A subscriber watching the same listing reuses it at no charge while it is still fresh for that subscriber's refresh period, and only the subscriber that fetched it pays. Airbnb prices are keyed by listing; Google prices by listing, currency and guests. Cache rows older than 30 days are deleted.
- **Refresh prices.** This button (`market-refresh`) fetches the listings now.
- **On the page.** A night a listing has no price for (sold out, not offered, or past the stored nights) counts at that listing's median price for that weekday. Until prices arrive, the page shows its sample figures and says so.

## Keys (Vercel)
Set `AIRROI_API_KEY`, `DATAFORSEO_LOGIN` and `DATAFORSEO_PASSWORD`. Without them nothing is fetched.

## Costs (live mode, read 2026-12-17)
| Call | Cost |
|---|---|
| AirROI live rates (12 months of nights per call) | US$0.10 |
| AirROI comparables | US$0.10 |
| DataForSEO Hotel Searches | US$0.004 |
| DataForSEO Hotel Info with a price calendar (`load_prices_by_dates` doubles the price) | US$0.008 |

Example: 15 Airbnb + 15 Google listings, refreshed every 3 days (10 fetches a month):
- Airbnb: 15 × 10 × 0.10 = US$15.00
- Google: 15 × 10 × 0.008 = US$1.20
- Total: US$16.20 a month

## AirROI terms
- Only aggregated figures may be shown. The page never shows one Airbnb listing's own prices: those listings count only in the average and the range. Showing them per listing would need AirROI's written permission.
- Data may be kept for 30 days at most. `KEEP_DAYS` prunes anything older.

## Tests
- `tests/market.test.mjs` (CI)
- `tests/market_e2e.mjs` (browser, run by hand)
