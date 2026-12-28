# Expenses: editing, and receipts as photos and PDFs (2026-12-29)

Arnob: "Expenses should be editable by the owner in the PMS" and "Also need to be able to add pdf and also paste photos
in the expenses sections". Files: `app/pages/expenses.js`, `app/pages/expense-files.js` (`O.expFiles`),
`supabase/migrations/0036_expense_files.sql`.

- **Edit**: account owners only (the same people who approve claims). Open an expense, Edit. Only the fields changed in the
  window are written, so a change someone else saved meanwhile stays. The expense keeps `editedAt` / `editedBy`, and the
  activity log (Staff Access) gets a line under Money. Changing the payment method to or from "Paid personally (claim)"
  starts or removes the claim.
- **Receipts**: up to 10 files an expense, PDF / JPEG / PNG / WebP / HEIC, 20 MB each; photos are made smaller (2000 px).
  Chosen, taken with the phone's camera, pasted with Ctrl+V, or with the Paste photo button where the browser lets a page
  read the clipboard. Files upload when the expense is saved; if one fails, nothing is saved and the form stays filled in.
- **Data**: `e.files = [{id, path, name, mime, size}]`; `e.receipt` stays the yes/no other pages read. Older expenses may
  hold one photo in `e.receiptImg`; it still shows and can be removed.
- **Security**: private bucket `expense-files` at `<org id>/<expense id>/<file>`; its policies call `expense_files_can()`,
  so another workspace or anon reaches nothing, and staff without "See everyone's expenses" reach only their own. Like the
  rest of the app, the expense records themselves are readable and writable by every member of the workspace at the
  database level; the edit rule above is in the app.
- **Tests**: `tests/sql/expense_files.sql` (in `tests/sql/run.sh`), `tests/expense_edit_e2e.mjs` (browser; Storage is a
  stand-in there).
