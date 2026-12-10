# HelpDesk Pro — Reference Integration Backlog

| Priority | Stage | Item | Target Files |
|---|---|---|---|
| **P0** | Stage B | Indian mobile normalization (`normalizePhone`, `isValidMobile`), duplicate mobile guard, atomic `Make primary`, primary-removal guard | `src/server/utils/phone.ts`, `src/server/routes/masters.ts` |
| **P0** | Stage B | Customer search across contact mobile + customer-centric detail workspace tabs (`Details & Contacts`, `Sites`, `Assets`, `AMC`, `Tickets`) | `src/server/routes/masters.ts`, `src/client/views/MastersViews.tsx` |
| **P0** | Stage C | Site GPS paste (`"lat, lng"`), India bounds, PIN `^[1-9]\d{5}$`, geofence `50..2000m`, case-insensitive site name uniqueness, delete dependency guard | `src/server/routes/masters.ts`, `src/client/views/MastersViews.tsx` |
| **P0** | Stage C | Zone case-insensitive uniqueness + referenced-zone delete block; Asset IPv4/IPv6, `(brand, serialNo)` uniqueness, future install date, child protection | `src/server/routes/configMasters.ts`, `src/server/routes/masters.ts` |
| **P0** | Stage D | Additive migration `202612100001_reference_integration_enhancements` (`Contract.isDraft`, `renewedFromId`, `renewedById`) + 6-state AMC lifecycle, overlap check, transactional renewal + asset transfer, bulk link | `prisma/schema.prisma`, `src/server/services/amcLifecycleService.ts`, `src/server/routes/masters.ts`, `src/client/views/AmcFeedbackViews.tsx` |
| **P1** | Stage E | Engineer statuses (`Active`/`On Leave`/`Left`), active-requires-skill, unique Employee/Lystloc/Mobile/User; Category 2-level hierarchy, quarter-hour duration, cascade deactivation | `src/server/routes/configMasters.ts`, `src/client/views/ConfigAndWorkforceViews.tsx` |
| **P1** | Stage G | Enhanced `ErpnextClient` (pagination, exponential backoff, 401/403/429/5xx, timeout, `cleanAddress`) + incremental overlap watermark + concurrency lock (strictly `ERPNEXT_MODE=simulated` unless authorized) | `src/server/integrations/erpnextClient.ts`, `src/server/services/erpnextSyncService.ts` |
| **P1** | Stage H | PG pool `connectionTimeoutMillis`/`idleTimeoutMillis`/`pool.on('error')` + frontend `AbortController` timeout & backend-unavailable recovery | `src/server/db.ts`, `src/migration/mysql.ts`, `src/client/lib/api.ts` |
