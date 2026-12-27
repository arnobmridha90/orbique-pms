# Cut empty-room prices

Arnob, 2026-12-12: "an option in the rate planner to reduce the price of free rooms: a date picker, a room category or
all free rooms in the period, reduce by %, show the net price after the cut for every category, then my confirmation and
my fingerprint, then send it live to all platforms through Channex".

Where: Calendar → Rates & restrictions → **Cut empty-room prices** (and the same button on Pricing). Owner only.

- Plan: `api/_lib/shared/ratecut.cjs` (O.ratecut_core), tested in `tests/ratecut.test.mjs`. Page: `app/pages/ratecut.js`.
- Only nights on which the type still has a free unit. On those nights every rate plan of the type and of its units'
  own listings (Airbnb, Vrbo) is cut. A percentage follower keeps following its cut parent; plans with their own prices,
  amount rules or a parent outside the cut get their own cut price. A plan outside the cut that follows a cut plan (a
  no-AC type) is held at today's price. Unit prices (priceOverrides) are cut for the free units only.
- The last-minute deal is still applied on top at send time (api/_lib/channex-sync.js), as with the hand-made cuts.
- Saved: the days are written into channelRates (each with `rc {id, at}` and `sent`), the outbox triggers mark them and
  the channel manager sends them. The run, with every day as it was, goes into the blob `rateCuts` (30 kept).
- Undo (in the same window, "Earlier cuts"): puts back the days and unit prices still as the cut left them; the rest is
  kept and counted. It first saves the run as undone, then the old prices.
- Stale apps: `supabase/migrations/0034_rate_cut_guard.sql` keeps cut days and cut unit prices when an app that had not
  seen the cut saves an older copy (tests/sql/rate_cut.sql).
- Fingerprint: phone app = `android/.../BiometricPlugin.java` (BiometricPrompt, needs the app update); browser = a
  passkey on this device with user verification (Windows Hello, Touch ID, Android). No fingerprint possible: the
  password. This is a check on the device, not on the server: it stops a cut from an unlocked phone or laptop someone
  else picks up, not a person who already has the owner's sign-in and the browser's developer tools.
- Browser test: `tests/ratecut_e2e.mjs` (test copy, desktop and phone, Bahasa Malaysia).
- From the assistant (Arnob, 2026-12-27: "reduce the price of Deluxe and Premier by 20% for all open nights till 8 Jan"):
  the step `cut_open_nights` (api/_lib/shared/command.cjs) previews and writes the same cut through `O.ratecut.plan` and
  `O.ratecut.run`. It always waits for Confirm and the fingerprint. Undo works from the assistant and from "Earlier cuts".
