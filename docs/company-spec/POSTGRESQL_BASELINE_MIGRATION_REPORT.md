# PostgreSQL Baseline Migration Report (`0001_postgresql_baseline`)

**Workspace**: `C:\helpdesk-pro-pern` (`prototype/independent-fsm-postgresql` @ `01dee6a`)  
**PostgreSQL**: `18.6` (`localhost:5432`, role `helpdesk_pern`) | **Prisma**: `7.10.1` (`@prisma/adapter-pg` + `pg`) | **Node.js**: `v26.1.0`

---

## 1. Conversion Summary (SERN → PERN)
1. **Schema (`prisma/schema.prisma`)**: Switched provider from `mysql` to `postgresql`; mapped `@db.LongText` → `@db.Text`, `@db.DateTime(3)` → `@db.Timestamptz(3)`, `@db.Binary(32)` → `@db.ByteA`, and `Json` → PostgreSQL `jsonb`.
2. **Database & Env (`src/server/db.ts`, `src/server/env.ts`)**: Replaced `@prisma/adapter-mariadb` with `@prisma/adapter-pg` (`pg.Pool` with `options: '-c TimeZone=UTC'`), enforced `postgresql://` scheme, and enforced `HELPDESK_ALLOWED_DBS` (`helpdesk_pro_pern`, `helpdesk_pro_pern_test`, `helpdesk_pro_pern_shadow`).
3. **Migration Utility (`src/migration/mysql.ts`, `src/migration/cli.ts`)**: Converted SQLite → target SQL to PostgreSQL (`"..."` identifiers, `ENCODE(..., 'hex')`, `DECODE(..., 'hex')`, `TO_TIMESTAMP(...) AT TIME ZONE 'UTC'`, `pg_get_serial_sequence('"Model"', 'id')` with double-quoted table name, and `SELECT current_database(), version()`).
4. **Fresh PostgreSQL Migration History**: Generated `202612090001_postgresql_baseline/migration.sql` (`37,186` bytes, UTF-8 no BOM) and applied cleanly to `helpdesk_pro_pern` and `helpdesk_pro_pern_test`.

---

## 2. Baseline Verification Results
- `typecheck`: **Pass**
- `build`: **Pass** (`205 ms`)
- `prisma validate`: **Pass**
- `test:audit` (1/1), `test:migration` (4/4), `test:server` (4/4), `test:diagnostics` (2/2): **11/11 Pass**
- `test:pg` (1/1), `test:api` (1/1), `test:e2e` (1/1), `test:secperf` (1/1, `p50_ms=16.83`, `p95_ms=32.48`, `zoho_calls=0`): **4/4 Pass**
- **Total Baseline**: **15/15 Pass, 0 Failed, 0 Skipped**.
