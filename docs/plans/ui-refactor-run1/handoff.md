# UI refactor, run 1: handoff

Branch `feature/ui-refactor` (not pushed). Commits: step 0, stage b (shell and navigation), stage c (HQ pages), on top of stage a.

## Done

- Step 0 (44px touch controls, neutral tones, prettierignore), stage b, stage c: see `docs/CHANGELOG.md` (entry "UI refactor run 1") and the screenshots in `before/`, `after-b/`, `after-c/` (`e2e/ui-shots.spec.ts` takes the set; set `UI_SHOTS_DIR`).

## Not done (next runs)

- Stages d to h of `docs/plans/ui-refactor-plan.md`: sign-in and password pages, Reception, Doctor, Admin and Super Admin, the rest.
- Reading `Hospigo.html` is still needed before stage d (sign-in interaction).
- Masking the temporary password on the Super Admin reset and the HQ Staff screens (it needs the e2e helper and two specs updated).
- The OPD queue payment column (check the queue endpoint first; no API change in this phase).
- Dashboard restyle (the charts are blue now, the layout is unchanged).
- Remove the unused `IndigoHospitals` component and `hospitals-screen.tsx` (specs still import them).
- The final end-of-phase run of Postman and the full browser suite.
