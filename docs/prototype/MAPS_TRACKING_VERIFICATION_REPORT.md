# Maps and tracking | 16 December 2026

Live Chromium verification (`reports/ui-repair/screenshots/final-audit/`) and automated browser suites (`test:maps`, `test:finalQa`) confirmed OpenStreetMap + Leaflet rendering on Live Map, Travel Allowance, Sites Quick Picker, and Public Tracking links with mandatory OpenStreetMap attribution and `Referrer-Policy: strict-origin-when-cross-origin`.

- `LiveMapView` (`src/client/views/MapsAndTravelViews.tsx`): verified Engineer Search input, Status Filter (`All Status`, `Live (<=5m)`, `Stale`, `Offline`), error retry banner, and Selected Engineer Details Panel (zone, GPS source, freshness age, assigned calls today with haversine distance and `Focus Site`), alongside dynamic `lystlocMode` reporting (`live-readonly` when authorized).
- `My Jobs` -> `My Performance` (`src/client/views/Phase2CallsViews.tsx` + `GET /api/my-jobs/performance` in `stageDAdminAndReports.ts`): verified strictly self-scoped (`Engineer.userId`) performance metrics (completed calls, first-fix rate, jobs per active day, 5-sample median assignment/response times, and separated travel claim totals).
- Privacy, Separation & Routing Safety:
  - `EngineerLocation` serializes per-engineer GPS updates via row locking, checks duplicate `(engineerId, source, lastSeenAt)` and monotonic timestamp progression, and keeps `'Simulated'` points strictly excluded from operational trails, public `/t/:token` tracking, and travel claims.
  - External road-routing (`MAPS_ROUTING_ENABLED=false`) remains disabled; all distances are clearly grouped by method (`estimatedKm` vs `routedKm` vs `manualKm`).
  - Automated `test:maps` (2/2) verified GPS lifecycle, geofence (`50–2000m`), customer tracking expiry/revocation, travel claim per-day uniqueness, `ingestLiveLystlocVisits`, `purgeExpiredLocations`, and `GET /api/my-jobs/performance`.
