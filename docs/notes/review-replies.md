# Suggested replies to guest reviews

The Reviews page suggests a public reply under every review that still needs one. The replies are a pool of 50 in
`api/_lib/shared/reviewreply.cjs` (`O.reviewreply` in the app), the same for every subscriber: {brand} and {city} are
filled from the workspace and the building. Numbers 1 to 20 are Arnob's own; 21 to 50 were written to match. All 50 were
approved by three reviewers (30 Dec 2026 request).

How one is picked (`order`):
- Only replies that are true for the review are offered: a view reply needs praise for the view, a family reply needs a family.
- 1 to 3 stars, or a complaint at any rating, never get a happy reply.
- Replies posted lately, or showing on another waiting review, go to the back, so the same closing does not repeat.
- A short review gets a short reply first.
- "Another suggestion" steps through the rest. The text can always be edited before posting.

Rules when changing the pool:
- Never say that something was fixed. The person posting adds that, and only if it was.
- `{name}` goes only at the end of a sentence, as `, {name}`, so it can drop out when the site gives no name.
- 50 entries, 50 different closing sentences. `tests/reviewreply.test.mjs` checks all of this.
- Airbnb's "Private feedback" part is never used for a public reply.
