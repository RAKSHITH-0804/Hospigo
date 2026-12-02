# UI refactor, run 2: handoff

Branch `feature/ui-refactor` (not pushed). Done: step 0a, 0b, 0c (rename only), stages d, e, f. See `docs/CHANGELOG.md` and the screenshots in `before/`, `after-d/`, `after-e/`, `after-f/`.

## Waiting for a decision

- `users-tab-proposal.md`: the full Users list for an HQ hospital page needs a new SECURITY DEFINER function and a migration (HQ has no grant on users). Until approved the tab lists only the Super Admin.

## Not done

- Reception pages other than the OPD queue (patient list, profile, tests to bill, collections, refunds list, receipts, card, slip) were only restyled through the shared tokens and the Alert change; no layout work.
- OPD queue: no payment column (the queue data has no payment status) and no "refunds awaiting Admin" card (not in the queue data).
- Doctor: vitals, prescription and report pages and the read-only patient view only got the token restyle; the consult page got the real work.
- Stages g and h of `docs/plans/ui-refactor-plan.md` (Admin and Super Admin pages, everything else).
- The final end-of-phase Postman and manual round.
