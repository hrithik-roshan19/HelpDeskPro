# Create Call runtime verification | 16 December 2026

The checkout was clean at 5bf1799 on prototype/independent-fsm-postgresql. The previous developer had already added the route, environment validation for live-readonly, several searchable fields and a smoke check in b369c71. The subsequent pricing checkpoint added material mapping, rate guards and manual override handling.

## Observed runtime

Vite listened on localhost port 5173. Its original target was 127.0.0.1 port 3001. The Node API process ran src/server/index.ts via dev:server. The readiness endpoint and PostgreSQL client port both identified helpdesk_pro_pern. The old health label incorrectly said SERN. No SERN process or database was modified.

Direct and proxied GET catalog returned 401 without a session. The signed-in page initially showed 9 services and 521 parts. The historical route-level 404 was not reproduced. A pre-registration process or an older proxy target could explain it. No historical process log establishes which. The current entry point loads configuration, creates Prisma, then registers the Create Call router before the final 404 when a database is configured. The routes require authentication and branch grants. Production serves the built frontend, while development uses the Vite proxy.

Automatic review blocked stopping the old process. The updated local Node server listens on 127.0.0.1 port 3002. Vite and the development entry point honor HELPDESK_DEV_API_PORT in the ignored .env.development.local. The original .env and its credentials are unchanged. The duplicate ERPNext and Lystloc mode declarations in that file remain a configuration hazard. To return to the default after retiring the old listener, remove only this local port override and restart the two development commands. Health now identifies PERN.

## Results

| Authenticated route | Express | Vite |
|---|---:|---:|
| GET /api/create-call/catalog | 200 | 200 |
| GET /api/create-call/customer-context/:customerId | 200 | 200 |
| POST /api/create-call/preview-totals | 200 | 200 |
| POST /api/create-call with draft mode | 200 | 200 |
| GET /api/create-call/draft/:localId | 200 | 200 |
| Concurrent POST /api/create-call to finalize the same draft | 201 and 409 | 201 and 409 |

The HTTP matrix in tests/createCallRedesign.pg.test.ts starts index.ts and Vite on ephemeral loopback ports using only helpdesk_pro_pern_test. Each listener created one native ticket and rejected its concurrent duplicate. The application lifecycle also covered a linked service call. The browser exercised draft save and native submission. No development ticket was created.

## Catalog

Development branch 1 had 9 active SERVICE items, 0 active charge rates, 1 active price book and 8 active categories. The revised signed-in selectors displayed 9 services and 15 replacement items, including 8 toner/cartridge, 4 battery and 3 RAM records. These groups are a proposed classification pending business confirmation. Explicit Spare Parts, Spares, Parts and active Material code mappings are also eligible. Disabled, deleted and other-branch items are excluded. No data was inserted to inflate the counts. No read operation creates or reactivates price books. An unknown tax must be entered explicitly. Catalog availability does not imply a configured price.

A separate Vite 504 for an outdated Leaflet dependency interrupted Planner after a smoke run. Development and smoke servers now use separate cache directories. Planner and subsequent navigation succeeded after reload.
