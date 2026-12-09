# Workstream 1 (Stage A) Test Report

**Execution Date**: 2026-12-09  
**Environment**: `C:\helpdesk-pro-pern` | PostgreSQL `18.6` (`helpdesk_pro_pern_test`) | Node.js `v26.1.0` | Prisma `7.10.1`  
**External Integrations**: Disabled / Simulated (`ZOHO_ENABLED=false`)

---

## 1. Suite Results Summary

| Command | Scope | Passed | Failed | Skipped | Notes |
| --- | --- | --- | --- | --- | --- |
| `npm.cmd run typecheck` | Server + Client TypeScript | Pass | 0 | 0 | `tsc --noEmit` |
| `npm.cmd run build` | Vite 8 Production Bundle | Pass | 0 | 0 | `77` modules, `248 ms` |
| `npx.cmd prisma validate` | PostgreSQL Schema | Pass | 0 | 0 | `47` models valid |
| `npm.cmd run test:audit` | Source Preflight Audit | 1 | 0 | 0 | `143 ms` |
| `npm.cmd run test:migration` | SQLite Projection & Dry-Run | 4 | 0 | 0 | `857 ms` |
| `npm.cmd run test:server` | Env, Logger, Auth, RBAC | 4 | 0 | 0 | `734 ms` |
| `npm.cmd run test:diagnostics` | EN/HI/Hinglish Diagnostics | 2 | 0 | 0 | `112 ms` |
| `npm.cmd run test:stageA` | Stage A Schema, Sequences, Rollback, FKs, Soft-Delete, Q12 | 1 | 0 | 0 | `1.95 s` (`20` concurrent seqs, IST rollover, overflow, cross-branch FK, `reopen_count` absent) |
| `npm.cmd run test:pg` | PostgreSQL 18 Integration (`47` tables, FKs, Unicode, CLI) | 1 | 0 | 0 | `36.30 s` |
| `npm.cmd run test:api` | 38 Express Routes + Workers | 1 | 0 | 0 | `1.66 s` |
| `npm.cmd run test:e2e` | Playwright Chromium E2E | 1 | 0 | 0 | `5.31 s` |
| `npm.cmd run test:secperf` | RBAC, Isolation, Upload, `/today.json` Latency | 1 | 0 | 0 | `p50=19.90 ms`, `p95=33.52 ms`, `zoho_calls=0` |
| **Total** | **9 Test Suites** | **16** | **0** | **0** | **100% Pass** |

---

## 2. Limitations & Non-Tested Scope
- **Simulated Integrations**: ERPNext, Lystloc, Telegram, and Zoho FSM calls were simulated/disabled; no live external APIs were contacted.
- **Browser Matrix**: Chromium E2E executed; Firefox and WebKit browser binaries were not executed in this Stage A pass.
- **Approval Status**: Prototype-only verification; formal company approval (`Q1–Q14`), staging readiness, and production readiness remain pending.
