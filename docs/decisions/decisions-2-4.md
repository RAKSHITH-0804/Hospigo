# Decisions: Phase 2.4 (HQ and reception fixes)

Branch: `feature/step-2-4-hq-fixes` (from `feature/step-2-3-feedback`).

## Root causes (items 1 and 2)

1. **HQ modules save:** Next `checkBranchGuard` fails closed on HQ sessions (JWT has no `branchId`, HQ shell sends no `x-hospigo-branch`), so `PUT /api/staff/indigo/hospitals/:id/modules` returned **409 BRANCH_CHANGED** and Nest never saw the request. UI showed the generic `modulesFailed` text.
2. **HQ onboard create:** Same guard blocked `POST /api/staff/indigo/hospitals` the same way; UI showed generic `createFailed`.

**Fix:** skip the stale-tab branch guard when the unverified access cookie `tokenType` is `HQ` or `CHANGE_PASSWORD_HQ`. Hospital writes still require a matching branch header. Field-level messages map `INDIGO_INVALID` / `INDIGO_CONFLICT` `field`+`reason` through `staffCopy.admin.console`.

## Item status

| Item | Status |
| --- | --- |
| 1 Modules save + per-branch UI for every branch | Done (guard + field errors + show branch switches even for one branch). OPD unlock = item 7. |
| 2 Onboard end to end + field errors | Done (same guard + field messages). |
| 3 Branches tab table | Done: `POST/PATCH /indigo/hospitals/:id/branches`, permission `hq.branches`, table UI, audit `INDIGO_BRANCH_CREATE` / `INDIGO_BRANCH_UPDATE`, last-active refuse, inactive cannot sign in (existing lookup). No migration. Starter stays hospital-wide via existing button. |
| 4 Logo/design on prints | Done: default FULL layouts include a LOGO image box + hospital name; tests bill page now loads `TESTS_RECEIPT` template + logo (fallback VisitReceipt). |
| 5 TESTS_RECEIPT | Done: enum + migration `20261202090000_tests_receipt_doc_type`, fields, 3 library samples, web types/copy. Existing templates untouched. |
| 6 Access code rule | Not started |
| 7 OPD optional | Not started |
| 8 DOB typing | Not started |
| 9 Patient bills tab | Not started |
| 10 HQ walk-through | Not started |

### Item 4 root causes (per document)

| Doc | Cause |
| --- | --- |
| Registration / Receipt / Rx / Report / Card | Active template + logo fetch existed; **built-in defaults had no LOGO box**, so HQ logo never drew unless the chosen design had an IMAGE/LOGO slot. |
| Tests bill receipt | Page always used hardcoded `VisitReceipt` — never `fetchTemplate` / `fetchLogoImageId`. |

## Security notes so far

- Guard skip is keyed only to unverified `tokenType` HQ; Nest still verifies HQ tokens and `hq.modules` / `hq.onboard`.
- Hospital sessions without a readable branch still get 409 (fail closed).
