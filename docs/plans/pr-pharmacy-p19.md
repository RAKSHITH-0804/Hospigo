Title: Pharmacy P19: hardening

## What this is

A clear 429 for every Pharmacy action (body carries a code and the seconds to wait; the web says "Wait N seconds and try again" on every Pharmacy screen), the new money routes covered by the write limit, a browser smoke test of every Pharmacy tab, a Postman collection for the billing flow, and the documents for the whole run.

## What changes

- Web: one helper `rateLimitMessage` used by every Pharmacy error mapper.
- Playwright `e2e/pharmacy-tabs-smoke.spec.ts`; Postman `hospigo-pharmacy-billing.postman_collection.json`.
- Not built: a per-hospital override of the rate limits (they stay environment settings).

## Who may do it

No new permission.

## How it was tested

Rate-limit spec extended; web spec `rate-limit-message.spec.ts`.

## Rules kept

- Money is integer paise; posted money is never edited or deleted (a mistake is a reversal entry).
- Every new tenant table has forced row level security; nothing is deleted, only switched off.
- No hospital name, size or colour is hardcoded; the words live in settings.
- Built as a local branch, not pushed. Merge in order P8 to P19.
