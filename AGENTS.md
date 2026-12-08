# Working on HelpDesk Pro

Work only in this directory. Treat the enclosing PHP app, its tasks and live SQLite data as read-only. Do not serve this workspace from the PHP document root in production. Use isolated databases and synthetic fixtures. Keep OAuth secrets, cache payloads, uploads and business records out of Git and out of external tools.

Target React/Vite + Express/TypeScript + Prisma/MySQL (utf8mb4); never substitute SQLite as the target. Preserve public contracts, stable ticket IDs and the Asia/Kolkata business calendar. Ordinary reads must not trigger Zoho sync. No tenant or role grants inferred from agent or customer names. Record executed tests separately from blocked ones. Deployment, live imports, credential changes and external writes require explicit approval.
