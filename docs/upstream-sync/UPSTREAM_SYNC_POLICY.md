# HelpDesk Pro — Permanent Incremental Upstream Synchronization Policy

## Repositories
- **Target Repository**: `C:\helpdesk-pro-pern` (branch: `prototype/independent-fsm-postgresql`)
- **Upstream Repository**: `https://github.com/atulssng-07/Zoho-Desk-and-FSM-architecture.git`
- **Local Read-Only Upstream Clone**: `C:\helpdesk-reference-upstream`
- **Historical Local Snapshot**: `C:\Users\ritik\Downloads\Zoho-Desk-and-FSM-architecture-main` (mapped to `2b0eb5a`)

## Mandatory Incremental Workflow
1. Run `.\scripts\check-upstream.ps1` to fetch `origin` in `C:\helpdesk-reference-upstream`, dynamically detect the default branch, verify no history rewrite (`git merge-base --is-ancestor`), and list only **new** commits since `lastReviewedCommit`.
2. Inspect ONLY the changed files and new commits in the range `<lastReviewedCommit>..origin/<defaultBranch>`. Do NOT repeat full repository comparisons.
3. Classify every new upstream feature as `KEEP`, `ADD`, `IMPROVE`, `MERGE`, `REJECT`, or `DEFER`:
   - Translate Drizzle ORM code into Prisma + PostgreSQL (`C:\helpdesk-pro-pern`). Never introduce Drizzle ORM.
   - Preserve our `#0f6e56` React/Tailwind UI design system, 6-role RBAC, branch isolation, Q12 permanent ticket closure, Mon–Sat IST SLA, and Hindi/Hinglish diagnostics.
   - Never blindly merge, cherry-pick, overwrite `.env`, or enable live ERPNext/Zoho calls.
4. Implement compatible improvements, add focused regression tests, and run `typecheck`, `prisma validate`, `build`, `npm audit --omit=dev`, and the full test suite.
5. Update `UPSTREAM_SYNC_STATE.json`, `UPSTREAM_FEATURE_TRACKER.md`, `UPSTREAM_CHANGE_HISTORY.md`, and `UPSTREAM_CONFLICTS.md`, then create a local Git checkpoint.
