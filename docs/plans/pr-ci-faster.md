**Title:** ci: run once per pull request, cache builds, skip heavy steps for docs-only changes

**Base:** `develop` (not stacked).

## What changes (only `.github/workflows/ci.yml`)

| Change                                                                                                                                                                                                                                               | Why                                                                                |
| ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------- |
| Runs on `pull_request` (develop, main), `push` to `develop` only, and manual dispatch. No run for a plain push to a feature branch.                                                                                                                  | A PR used to run CI twice (push and pull_request).                                 |
| Concurrency group per ref with cancel-in-progress (kept).                                                                                                                                                                                            | Older runs of the same branch stop.                                                |
| Step "Detect docs-only change": if every changed file is under `docs/` or is a root `*.md`, the heavy steps are skipped but the job `ci` still finishes green. Any error or any other file runs everything. Pushes to develop always run everything. | Docs PRs no longer cost 5 to 7 minutes and the required check never stays pending. |
| Cache for Prisma engines and `apps/web/.next/cache` (npm cache already on).                                                                                                                                                                          | Faster install and web build. No Playwright cache: CI runs no browser tests.       |
| One job, still named `ci`. `audit` stays report-only.                                                                                                                                                                                                | Parallel jobs would add setup minutes on the free tier.                            |

Target: under 4 minutes for a code PR. Real step times: open the first run and read the step durations in the Actions page (I could not read old runs, gh is not logged in).

## Ruleset steps (do BEFORE merging this PR)

1. GitHub, Settings, Rules, Rulesets (or Branches, Branch protection), open the rule for `develop` (and `main` if it has one).
2. In "Require status checks to pass", remove **ci (push)**. Keep the pull_request check (shown as `ci`). Save.
3. Merge this PR.
4. On the next PR confirm only one `ci` run appears.

If you merge first, this PR waits forever for `ci (push)`, which no longer runs on feature branches.

Stacked PRs must keep `develop` as their base, otherwise they get no CI run.

## Added after the independent review: no cancelled run on develop

`cancel-in-progress` is now `${{ github.event_name == 'pull_request' }}`: a newer push to a pull request still replaces its older run (saves minutes), but two quick merges into `develop` no longer cancel the first merge's run, so every merge gets a full run. Nothing else in the file changed.

## Tests and checklist

- No code or test change. `prettier --check` passes on the file.
- [ ] Format ok [ ] No secrets in the file [ ] No docs or tracker files touched (other branches edit them)

## How to try it

Open a PR that only changes a `.md` file: the `ci` job should finish in about 30 seconds with the heavy steps shown as skipped. Open a PR with a code change: one run, with cache restore lines in the log from the second run on.
