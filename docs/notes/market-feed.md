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

## Finder: own listings, names, small radius (2026-12-17)
- **Own listings are left out** everywhere (finder and Pricing card): a listing whose name, or Airbnb host's name,
  contains the workspace brand name (Brand & Setup name, and the website domain's name) counts as the subscriber's,
  and so does every listing of the same Airbnb host (AirROI host_info). "Mine" / "Not mine" in the finder override
  this; marks are saved in `compSets.mine {ids, hosts, not}` (MK.ownOf).
- **Name search**: typing filters the found list for free. Find by name (or Enter) asks Google Hotels for that name
  near the building (DataForSEO `keyword`, 2 × US$0.004); a pasted Airbnb link or id fetches that one listing from
  AirROI `GET /listings` (US$0.10). AirROI has no search by listing name. Found-by-name listings are ticked and kept
  whatever their distance.
- **Radius** 0.2, 0.5, 1, 2, 3, 5 km (MK.RADII). AirROI's smallest radius is 1 mile, so small circles are kept by
  distance: radius plus 25% slack (at least 0.1 km, at most 0.5 km) for map pins sitting off (MK.withinKm).
  Shrinking the circle narrows the found list for free; Search again fetches.
- **Same building vs nearby** (Arnob, same day): every rival is 'b' (same building) or 'n' (nearby), MK.ringOf: the
  owner's choice in the finder (tag on each row, saved as listing.ring) wins; else a name containing the building's
  word (the unit's own building, e.g. "Vortex KLCC" -> "vortex", common words skipped) or within 50 m of it is in the
  building. Nothing is tied to one subscriber's building. Pricing's competitor card has All rivals / Same building / Nearby, each with its average vs ours;
  picking one makes the suggestions, band and KPIs follow that comparison (st.ring, this device only).

- DataForSEO keys: DATAFORSEO_LOGIN is the API login (account email), DATAFORSEO_PASSWORD the API password from API Access. If a subscriber pastes the dashboard's Base64 "login:password" string instead, the server decodes it. A refused key now shows the provider's HTTP status and reason.

## Long Airbnb ids and offline listings (2026-12-17)

- Airbnb's newer listing ids have 18-19 digits, more than a JavaScript number holds exactly (2^53). `JSON.parse`
  rounded them (the saved id ended in zeros), so AirROI answered 404 for the wrong id. `parseJson` in
  `api/_lib/market.js` now reads any `"..._id"` number of 16+ digits as text.
- Ids already saved rounded (`MARKET.looksRounded`) are never sent to AirROI. Each refresh puts them right with one
  comparables search per set (US$0.10, at most once a day, within the budget; `marketPrices.heal`), matching by
  `MARKET.idKey`, and saves compSets (the "Mine" marks too). The finder does the same, free, on any search.
- A rates call that answers 404 marks the listing in `marketPrices.gone` (refunded, its old prices dropped, left out of
  the averages, shown as Offline) and it is not asked for again for 7 days, even by Refresh prices.
- Google Hotels calendar: DataForSEO returns it at `result[0].prices.prices_by_dates` (each `{price, currency,
  check_in_date}`). The first reader looked at `result[0].prices_by_dates`, so every Google listing was stored with no
  prices. A fetch with no prices is now a failure (retried after 6 hours, never shared), and an entry stored empty is due again.
