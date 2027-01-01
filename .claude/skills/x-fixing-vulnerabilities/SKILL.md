---
name: x-fixing-vulnerabilities
description: Detect and fix npm audit vulnerabilities in root and frontend directories, matching CI audit level (--audit-level=high).
---

# Fix Vulnerability

Detect and fix npm audit vulnerabilities, matching the CI security check (`npm audit --audit-level=high`).

## Audit Scope

| Directory | Has Dependencies |
|-----------|-----------------|
| `/` (root) | devDependencies only |
| `/frontend` | dependencies + devDependencies |

`src/package.json` has no dependencies and is not audited.

## Execution

### Phase 1: Audit

1. Run `npm audit --audit-level=high` at root
2. Run `npm audit --audit-level=high --prefix frontend`
3. If no high/critical vulnerabilities found, report clean and stop

### Branch

4. Check working tree: `git status --porcelain`. If dirty, stop and report "Commit or stash changes before running this skill"
5. Check current branch (`git branch --show-current`) and act accordingly:

   | Current branch | Action |
   |---------------|--------|
   | `main` | Proceed to step 6 |
   | `fix/npm-audit-vulnerabilities` | Skip branch creation, proceed to step 7 |
   | Other | STOP — ask user to switch to main or abort |

6. Create and switch to development branch:
   a. Check if branch already exists: `git branch --list fix/npm-audit-vulnerabilities`
   b. If exists: STOP — report that the branch already exists and ask user to delete it (`git branch -d fix/npm-audit-vulnerabilities`) or switch to it
   c. If not exists: `git checkout -b fix/npm-audit-vulnerabilities`

### Phase 2: Fix

7. Run `npm audit fix` at root (never use `--force`)
8. Run `npm audit fix --prefix frontend` (never use `--force`)
9. Re-run `npm audit --audit-level=high` at both locations to check remaining issues
10. For vulnerabilities that `npm audit fix` cannot resolve, write the proposed `overrides` entries (package, version range, and target `package.json`) into the report under "Manual Intervention Required" for a human to apply. This skill never hand-edits `package.json` or adds `overrides` itself; only `npm audit fix` changes it

### Phase 3: Verify

11. Run `npm test` (backend tests)
12. Run `npm run --prefix frontend test -- --run` (frontend tests)
13. Run `npm run lint` (backend lint)
14. Run `npm run --prefix frontend lint` (frontend lint)
15. If tests fail after fixes, revert and report the incompatibility

### Phase 4: Report

16. Output a summary:

```
## Vulnerability Fix Report

### Branch
- Branch: `fix/npm-audit-vulnerabilities`

### Before
- Root: X vulnerabilities
- Frontend: X vulnerabilities

### Fixes Applied
| Package | From | To | Method | Directory |
|---------|------|----|--------|-----------|

### After
- Root: X vulnerabilities
- Frontend: X vulnerabilities

### Test Results
- Backend tests: PASS/FAIL
- Frontend tests: PASS/FAIL
- Backend lint: PASS/FAIL
- Frontend lint: PASS/FAIL

### Manual Intervention Required
[Any unresolved vulnerabilities]

Proposed `overrides` (for a human to add to the named `package.json`):
| Package | Version range | Target `package.json` |
|---------|---------------|-----------------------|
```

Write "None" under "Manual Intervention Required" and omit the proposed `overrides` table when `npm audit fix` resolved every high/critical vulnerability.

## Rules

- Match CI: `--audit-level=high`
- Never use `npm audit fix --force`
- Never skip test verification after fixes
- Commit every `package.json` and `package-lock.json` change that `npm audit fix` produced
- This skill runs outside sdlc: its changes reach `main` through an ordinary PR, not through an intent
