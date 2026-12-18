# ADR Index

Lifecycle (historical): Proposed → Accepted (on PR merge) → {Deprecated | Superseded | Rejected}

Frozen at 0010 (ADR 0010): no ADR is added after it, and decisions live in `docs/intents/`. This table is no longer regenerated; the 0010 row was added by hand.

| ID | Title | Status | applyTo | File |
| --- | --- | --- | --- | --- |
| 0001 | Jorudan cookie-flow scraper on AWS Lambda | Accepted | src/index.mjs | 0001-jorudan-cookie-flow-scraper.md |
| 0002 | Adopt Vite 8 (Rolldown/Oxc) for the frontend build | Accepted | frontend/** | 0002-adopt-vite-8-rolldown-frontend-build.md |
| 0003 | DESIGN.md frontmatter as the design-token source of truth | Accepted | frontend/** | 0003-design-md-token-source-of-truth.md |
| 0004 | Outdoor-legibility contrast tier | Accepted | frontend/** | 0004-outdoor-legibility-contrast-tier.md |
| 0005 | Node.js 24 as the runtime and toolchain baseline | Accepted | template.yml, Dockerfile, frontend/Dockerfile, .github/workflows/ci.yml, .github/workflows/deploy-production.yml, package.json, src/package.json, frontend/package.json | 0005-nodejs-24-runtime-and-toolchain.md |
| 0006 | Server-side catchable search and structured transit API | Accepted | src/index.mjs, frontend/src/App.tsx, frontend/src/hooks/useTransit.ts, frontend/src/types/transit.ts, frontend/src/components/** | 0006-server-side-catchable-search-structured-api.md |
| 0007 | Japanese UI microcopy and expanded UI states | Accepted | frontend/index.html, frontend/DESIGN.md, frontend/src/App.tsx, frontend/src/hooks/useTransit.ts, frontend/src/components/** | 0007-japanese-microcopy-and-expanded-ui-states.md |
| 0008 | Line identity badges and new design tokens | Accepted | src/index.mjs, frontend/DESIGN.md, frontend/src/index.css, frontend/src/design-tokens.css, frontend/src/types/transit.ts, frontend/src/components/**, frontend/tests/design-tokens.test.ts | 0008-line-identity-badges-and-new-design-tokens.md |
| 0009 | Deploy IAM identity in a separate bootstrap stack | Accepted | infra/deploy-iam.yml, template.yml, .github/workflows/deploy-production.yml | 0009-deploy-iam-bootstrap-stack.md |
| 0010 | Adopt sdlc and freeze the ADR log | Accepted | .sdlc/config.json, .claude/settings.json, .claude/hooks/guard.ts, .github/workflows/ci.yml, package.json, docs/adr/**, docs/architecture.md, docs/intents/**, CLAUDE.md | 0010-adopt-sdlc-and-freeze-adr-log.md |
