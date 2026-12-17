---
status: Accepted
applyTo: .sdlc/config.json, .claude/settings.json, .claude/hooks/guard.ts, .github/workflows/ci.yml, package.json, docs/adr/**, docs/architecture.md, docs/intents/**, CLAUDE.md
---

<!-- applyTo is a local extension to MADR-Minimal (not a standard MADR field): it declares the blast radius this decision governs. -->

# 0010. Adopt sdlc and freeze the ADR log

## Status
Accepted

## Context
Until now this repository ran an issue-driven loop workflow: x-planning
wrote a plan, x-opening-issue turned it into issues, and x-orchestrating-loop
fixed them one at a time, tracked by seven `loop:*` labels (`loop:ready`,
`loop:skip`, `loop:tracking`, `loop:needs-human`, `loop:attempt-1`,
`loop:pr-open`, `loop:unmet-criteria`). Each fix also synced the ADR log
(`docs/adr/`, through x-recording-adr) and the spec doc
(`docs/architecture.md`, through x-syncing-specs), opted in by the
`adr-dir:` and `spec-doc:` marker lines in `CLAUDE.md`.

The owner is moving the repository to the AI-Native SDLC plugin (`sdlc`
0.2.10 from `mikanmarusan/ai-native-sdlc`), tracked in #166. In sdlc a human
takes part at two gates only: confirming an intent with `/sdlc:intent`, and
merging the final PR after reading the acceptance report of `/sdlc:run`. The
intent, its acceptance criteria, and its plan live under
`docs/intents/<id>-<slug>/`. The same plugin version already runs in the
owner's kanji-grade and ai-citruslab repositories.

The adoption surfaced these facts:

- Before #159, `ci.yml` triggered on `push` and `pull_request` with
  `branches: ['*']`. `*` does not match a branch name containing `/`, so an
  sdlc work PR got zero check runs, and `/sdlc:run` records "no CI" for such
  a PR and merges it anyway.
- Once `guard.ts` is registered, Claude's edit tools are denied on the
  protected paths (`.github/`, `.claude/settings*.json`, `.claude/hooks/`,
  `.claude/worktrees/`, `.sdlc/config.json`, `package*.json`) in every
  session. The plugin's merge-time diff gate imports the template's
  `guard.ts`, not the local copy.
- The plugin's `intent.ts` accepts an overturn line only when it references
  an intent on the default branch. No intent covers the tests that predate
  sdlc, so no intent could overturn them (#161).
- Under the guard, every non-GET `gh api` call is denied, and `-f` counts as
  POST even for a read-only GraphQL query, so x-pentesting's issue creation
  fails partway (#164).
- Removing the markers alone does not stop the ADR and spec skills:
  x-recording-adr also engages when `docs/adr/` exists, and x-syncing-specs
  also engages when `docs/architecture.md` exists.
- The `production` environment has no deployment branch policy, and the
  deploy role's trust policy pins assumption to that environment, not to a
  branch. A workflow on any branch that names `environment: production` is
  therefore not stopped by the environment from assuming the production
  OIDC role.

This is the last record in the log. #162 records the adoption decisions
together in this one closing ADR.

## Decision

- **D-1 — Replace the development flow with sdlc 0.2.10.** The marketplace is
  pinned by `ref` to commit `55e0ca9d1a847ad976b18e7b79f84d46075bd596` in
  `.claude/settings.json`, so the plugin's content cannot change under the
  repository without a reviewable diff. `guard.ts` is
  copied byte for byte from the plugin template, because the diff gate uses
  the template's rules and a modified copy would split the hook from the
  gate. A plugin update changes `ref` and re-copies `guard.ts` in one PR for
  the same reason.

- **D-2 — Freeze `docs/adr/` at 0010 and stop syncing the spec doc.** No ADR
  is added after this one, and ADRs 0001-0009 stay unchanged as historical
  records. `docs/architecture.md` is no longer synced automatically, and
  humans update it optionally. Decisions from now on live in
  `docs/intents/`.
  Because the ADR and spec skills engage on the existing files, `CLAUDE.md`
  states that they are not used here; the freeze rests on that statement,
  not on the removed markers.

- **D-3 — verify is `npm run check`, setup is `npm ci && npm ci --prefix
  frontend`.** The owner chose a verify equivalent to CI, including the live
  Jorudan e2e in `tests/e2e.test.mjs`. Setup installs the dependencies of
  both the root and the `frontend/` package, which verify lints, tests, and
  builds.

- **D-4 — CI follows kanji-grade and ai-citruslab.** `ci.yml` triggers on
  `push` to `main` and on an unfiltered `pull_request`, declares
  `permissions: contents: read`, and runs one `check` job that runs
  `npm run check`, the same command as verify, in place of the former
  `test-backend` and `test-frontend` jobs. `docker-build`, `security`,
  `validate-template`, and `validate-workflows` stay as they were. The
  Claude Code GitHub Actions are left to a later, separate PR and are not
  decided here.

- **D-5 — A baseline intent 0000 lists the pre-sdlc tests.**
  `docs/intents/0000-baseline/intent.md` carries one acceptance criterion per
  existing test file, plus one criterion for the whole frontend suite that
  covers `frontend/tests/setup.ts` and a manual criterion for the Playwright
  spec, so a later intent can overturn one of them. Separate criteria mean
  overturning one test leaves the criteria of the others standing.

- **D-6 — Retire the loop workflow's assets.** These are the `loop:*`
  labels, `docs/acceptance-patterns.md` (the sdlc intent skill reads its own
  acceptance patterns), the `adr-dir:` and `spec-doc:` markers in
  `CLAUDE.md`, the `CLAUDE.md` lessons tied to ADR authoring and spec sync,
  and x-pentesting's issue creation.

- **D-7 — Restrict the `production` environment to branch `main`.** A human
  makes this setting on GitHub as a precondition for running sdlc
  autonomously, that is, before the first `/sdlc:run`. Branch protection on
  `main` and rulesets for integration branches stay out of scope.

## Consequences
- Positive: humans take part at two gates per change instead of at each
  planned issue, and each intent keeps its decision, acceptance criteria,
  and acceptance report in one place.
- Positive: CI runs on every sdlc work PR, and CI and verify run the same
  command, defined once in `package.json`.
- Positive: the pinned `ref` and the unmodified `guard.ts` keep the hook, the
  diff gate, and the plugin's scripts at one version.
- Negative: `docs/architecture.md` will drift from the code as intents land,
  and nothing detects the drift. A reader must treat it as a snapshot of
  2026-12-04 plus whatever humans have updated since.
- Negative: the reasons for decisions made after this record are spread
  across intents rather than collected in one numbered log.
- Negative: Claude can no longer edit the protected paths, so dependency
  updates and `.github/` changes need a human editor and an ordinary PR.
- Negative: the guard, the deny rules, and the diff gate all run on the
  client, and branch protection on `main` is out of scope, so nothing on
  GitHub's side stops a change from reaching `main`.
- Negative: the pinned plugin treats a work PR as passing when zero or only
  some check runs are visible, so a missing CI run can still let it merge.
  The owner accepted this as a residual risk (#166).
- Negative: verify calls the live Jorudan site, so a change upstream can fail
  verify for a change that did not cause it.
- Negative: tests that predate sdlc can be overturned only through the
  criteria of baseline intent 0000.
- Negative: paths that matter to this repository alone (`template.yml`,
  `infra/`, `samconfig.toml`) are not protected paths, so the guard does not
  stop Claude from editing them.

### Rejected alternatives
- **`'**'` on both CI triggers** — rejected. It runs CI twice for each work
  branch.
- **A local guard with repository-specific rules** — rejected. The diff gate
  does not know its rules, so the rules would be split in two.
- **Freezing the log by removing the markers alone** — rejected. The ADR and
  spec skills still engage on the existing `docs/adr/` and
  `docs/architecture.md`.
