# HelpDesk Pro — Real Data Audit Report

**Branch**: `prototype/independent-fsm-postgresql`  
**Database**: `helpdesk_pro_pern` (read-only audit, 2026-12-18)

## 1. Local PostgreSQL vs Live Authorized ERPNext (`ERPNEXT_MODE=live-readonly`, GET-only)
| Entity | Live ERPNext Accessible | Local `helpdesk_pro_pern` | Variance & Root Cause |
| --- | ---: | ---: | --- |
| Customer | 850 (5 pages) | 853 | +3 simulated/demo records from prior `stageBSeed` |
| Contact | 771 (4 pages) | 710 | Filtered/deduplicated contacts without email/mobile or valid link |
| Address | 544 (3 pages) | 544 | 100% parity |
| Item | 552 (3 pages) | 555 | +3 simulated items (`ITEM-CAM-4MP-DOME`, `ITEM-NVR-16CH`, `ITEM-FA-PANEL-4Z`) |
| Holiday List | 194 (1 page) | 198 | +4 simulated holidays from prior `stageBSeed` |
| Employee | 1 (1 page: `Atul Kumar Singh`) | 7 active `Engineer` profiles | ERPNext API user only has permission to 1 Employee; `Amit Rawat` (`EMP-001`) & `Suresh Negi` (`EMP-002`) are simulated; `Field Engineer` (`#14`) is from `stageBSeed`; `Hrithik` (`#13`, `#15`, `#16`) are user-created |

## 2. Automatic Demo Data Removal
- Updated `src/server/seed/stageBSeed.ts` (`includeDemoData` defaults to `process.env.NODE_ENV === 'test'`) and `src/server/seed/devSeed.ts` (`includeDemoData: false`).
- `devSeed` now seeds only required configuration (RBAC roles, permissions, zones, skills, categories, SLA policies, business hours, diagnostic questions, dropdown options, price book/charge types) and never inserts demo customers, sites, assets, AMCs, or simulated ERPNext records.
