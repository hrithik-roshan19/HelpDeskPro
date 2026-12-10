# HelpDesk Pro — Permanent Incremental Upstream Synchronization Policy

## Repositories
- **Target Repository**: `C:\helpdesk-pro-pern` (branch: `prototype/independent-fsm-postgresql`)
- **Upstream Repository**: `https://github.com/atulssng-07/Zoho-Desk-and-FSM-architecture.git`
- **Local Read-Only Upstream Clone**: `C:\helpdesk-reference-upstream`
- **Historical Local Snapshot**: `C:\Users\ritik\Downloads\Zoho-Desk-and-FSM-architecture-main` (mapped to `2b0eb5a`)

## Mandatory Incremental Workflow
1. Run `.\scripts\check-upstream.ps1` to fetch `origin` in `C:\helpdesk-reference-upstream`, dynamically detect the default branch, verify no history rewrite (`git merge-base --is-ancestor`), and list only **new** commits since `lastReviewedCommit`.
2. Inspect ONLY the changed files and new commits in the range `<lastReviewedCommit>..origin/<defaultBranch>`. Do NOT repeat full repository comparisons.
3. **Senior-Developer Functional Alignment Policy**:
   - The senior developer's repository is the primary reference for functional requirements and business logic, subject to confirmed company requirements and security restrictions.
   - Missing upstream Phase 1 features must be implemented; overlapping Phase 1 functionality must be aligned with upstream; target-only useful features (Global Search, Reports, Hindi/Hinglish diagnostics) must be preserved.
   - Translate Drizzle ORM code into Prisma + PostgreSQL (`C:\helpdesk-pro-pern`). Never introduce Drizzle ORM.
   - Preserve our `#0f6e56` React/Tailwind UI design system, 6-role RBAC, branch isolation, Q12 permanent ticket closure, and Mon–Sat IST SLA. Do not silently override explicit company rules; gate conflicting dynamic behavior behind disabled-by-default feature flags (`DYNAMIC_ROLES_ENABLED=false`) until approved.
   - Phase 2+ upstream commits (e.g. `a5079c7`) must be tracked in `UPSTREAM_FUNCTIONAL_PARITY_MATRIX.md` as `APPROVAL REQUIRED` rather than silently expanding Phase 1 scope.
4. Implement compatible improvements, add focused regression tests, and run `typecheck`, `prisma validate`, `build`, `npm audit --omit=dev`, and the full test suite.
5. Update `UPSTREAM_SYNC_STATE.json`, `UPSTREAM_FEATURE_TRACKER.md`, `UPSTREAM_CHANGE_HISTORY.md`, and `UPSTREAM_CONFLICTS.md`, then create a local Git checkpoint.
