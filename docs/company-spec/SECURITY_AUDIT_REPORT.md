# HelpDesk Pro — Stage E.1 Security Audit Report

## 1. Application Security Controls (`test:stageE`, `test:secperf`, `test:auth`)
- JWT tampering/expiry, disabled/soft-deleted accounts, cross-branch IDOR (`403`/`404`), Q12 `Closed` immutability across all 6 roles + `trg_prevent_closed_ticket_reopen`, 25 MB attachment magic-byte/traversal checks, and CSV formula neutralization all **Passed**.

## 2. Dependency Security Audit (`npm.cmd audit --omit=dev`)
- **Finding**: 3 high-severity transitive advisories in `effect <=3.22.0` (`GHSA-7589-6fvf-x4pw` — ReDoS in `Schema.TemplateLiteral` compiled regex) via `@prisma/config >=6.13.0-dev.1 -> prisma >=6.13.0-dev.1`.
- **Exploitability**: **Not exploitable** in our Express/React runtime (`effect`'s `Schema.TemplateLiteral` is not invoked by application routes).
- **Remediation Decision**: `npm audit fix --force` was **not** executed because it downgrades `prisma` from `7.10.1` to `6.12.0` (breaking change). Tracked for upstream `@prisma/config` / `prisma` patch.
