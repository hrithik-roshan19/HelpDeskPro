# Technology Stack Decision & Reuse Assessment

**Context**: Question #1 of [HelpDesk_Pro_Phase_Wise_Build_Spec.txt](file:///c:/Users/ritik/Downloads/New%20Compressed%20(zipped)%20Folder/ticketswebapp/helpdesk-pro-sern/docs/company-spec/HelpDesk_Pro_Phase_Wise_Build_Spec.txt) assumes a fresh build in `Laravel + MySQL` in Docker on the Dreamzcraft local server. However, `helpdesk-pro-sern` already implements the core application in the **SERN stack** (`React 19 + TypeScript + Vite 8 + Node.js 24 LTS + Express 5 + Prisma 7 + MySQL 8.0.46`) with passing automated tests up to commit `ac037ca` and in-progress Phase 7.1 refinements.

> [!NOTE]
> **Selected Direction vs. Formal Approval**: Per the company's updated PostgreSQL requirement, the isolated prototype in `C:\helpdesk-pro-pern` uses **PERN + PostgreSQL 18.6 + Docker** (`React 19 + TypeScript + Vite 8 + Node.js + Express 5 + Prisma 7 (@prisma/adapter-pg) + PostgreSQL 18.6`). Formal company sign-off on Question #1 and Q2–Q14 remains **Pending Formal Company Approval**.

---

## 1. Architecture Comparison: Existing SERN Stack vs. Proposed Laravel Rebuild

| Criterion | Existing SERN + Docker (`helpdesk-pro-sern`) | Fresh Laravel + MySQL Rebuild |
| --- | --- | --- |
| **Current Readiness** | Auth (scrypt + HMAC), 6-tier RBAC engine, 38 tested API routes, React SPA, Prisma MySQL 8.0.46 schema, SQLite migration CLI, Playwright + MySQL test suites already operational. | Zero lines written; would require re-implementing auth, RBAC, upload security, CSV export, React/Blade UI, and SQLite importer from scratch. |
| **Database & Migrations** | MySQL `8.0.46` (`utf8mb4_bin`) + Prisma Migrate (`0001`–`0004` deployed). Supports exact `snake_case` table/column mapping via `@@map` / `@map`. | Eloquent migrations on MySQL `8.0.46`. |
| **Background Workers & Scheduling** | Native MySQL-backed `BackgroundJob` queue (`src/server/workers/jobRunner.ts`, `src/server/worker.ts`) with lease locking, idempotency keys, exponential backoff, and dead-lettering. | Laravel Horizon / Queue + Cron (`artisan schedule:run`). |
| **Frontend & Phase 3–4 Mobile/PWA** | Single TypeScript codebase (`React 19 + Vite 8 + Tailwind v4 + TanStack Query v5`), easily supporting mobile/field PWA, offline caching, and QR scanning in Phases 2–4. | Requires separate JS/React SPA or Blade/Livewire + separate API layer later for mobile engineer app. |
| **Docker Deployment on Local Server** | `compose.yaml` already defines `mysql:8.0.46` (`utf8mb4_bin`, UTC). Adding `app` and `worker` Node 24 containers completes full local Docker stack. | Requires PHP-FPM, Nginx, Composer, Node build, Queue worker, and MySQL containers. |
| **Security & Verification Baseline** | Magic-byte upload validation, `nosniff`, CSV formula neutralization, secret redaction, branch isolation, and `<25 ms` p50 `/today.json` already verified. | All security controls would need re-implementation and re-testing. |

---

## 2. Verified Reusable Components in `helpdesk-pro-sern`

1. **Core Backend Platform (`src/server/`)**: `app.ts`, `auth.ts`, `authorize.ts`, `db.ts`, `env.ts`, `errors.ts`, `logger.ts`, `validate.ts`.
2. **Resilient Sync & Job Infrastructure**: `src/server/workers/jobRunner.ts`, `src/server/worker.ts`, `src/server/services/syncService.ts` (`CacheSnapshot` + `SyncState` failure preservation).
3. **Frontend Foundation (`src/client/`)**: `AppShell.tsx` (responsive sidebar/drawer), `authContext.tsx` (TanStack Query + session lifecycle), `api.ts`, `theme.css`, `diagnostics.ts` (Hindi/Hinglish/English support).
4. **Data Migration Engine (`src/migration/`)**: Read-only SQLite auditor/importer with dry-run hashing, quarantine (`ImportRecord`), and idempotent reruns.

---

## 3. Recommendation

Approve **Option A (Continue SERN + Prisma + MySQL 8.0.46 + Docker)** on Question #1:
- **Zero wasted work**: Preserve all Phase 1–6 checkpoints (`ac037ca`) and Phase 7.1 changes.
- **Full spec compliance**: Implement all Phase 1 tables (`snake_case` SQL names via Prisma `@@map`/`@map`), ERPNext/Lystloc/Telegram connectors, SLA engine, and FSM-inspired React UI inside the existing SERN repository.
- **Docker Target**: Extend `compose.yaml` with `server` (`node dist/server/index.js` or `node src/server/index.ts`), `worker` (`node src/server/worker.ts`), and persistent attachment volume alongside `mysql:8.0.46`.
