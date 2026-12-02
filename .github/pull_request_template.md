<!-- Title rule: type(scope): short summary — for example feat(web): add web shell with route groups -->

## What this PR does

<!-- Plain language, 2 to 5 lines -->

## Why

<!-- The problem or the decision it follows -->

## How it was tested

<!-- Commands and results -->

## Database changes

<!-- Migration names, RLS and grants affected, or "none" -->

## Screenshots

<!-- UI changes only -->

## Checklist: no hardcoded values; no stray root files; tenant isolation checked; screens have loading, empty, error and retry states (if UI); docs/reference/architecture.md and docs/CHANGELOG.md updated; no secrets in files or logs; CI is green

- [ ] No hardcoded values
- [ ] No stray root files
- [ ] Tenant isolation checked
- [ ] Screens have loading, empty, error and retry states (if UI)
- [ ] `docs/reference/architecture.md` and `docs/CHANGELOG.md` updated
- [ ] No secrets in files or logs
- [ ] CI is green

## Notes for reviewers and follow-ups

## Module PRs only (Pharmacy, Radiology and other new modules)

- [ ] Every new table has `tenant_id`, forced RLS, a policy and `GRANT` lines in its migration
- [ ] No import across `pharmacy-*` / `radiology-*` modules
- [ ] No edit to a shared file (see `.github/CODEOWNERS`) without the CODEOWNER
- [ ] Tests added (API, web, and a `hospigo-<module>-*` Postman collection if the API changed)
