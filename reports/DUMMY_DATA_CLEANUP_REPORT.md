# HelpDesk Pro — Dummy Data Cleanup Inventory (Awaiting Admin Approval)

**Policy**: Existing records in `helpdesk_pro_pern` were preserved intact (no automatic deletion or truncation). Administrator approval is requested before archiving/soft-deleting confirmed demo records.

## Confirmed Demo / Simulated Records in `helpdesk_pro_pern`
1. **Simulated ERPNext Customers (`3` records)**: `ERP-CUST-001`, `ERP-CUST-002`, `ERP-CUST-003` (seeded by earlier `SimulatedErpNextTransport` runs in `stageBSeed`).
2. **Simulated ERPNext Items (`3` records)**: `ITEM-CAM-4MP-DOME`, `ITEM-NVR-16CH`, `ITEM-FA-PANEL-4Z`.
3. **Simulated ERPNext Holidays (`4` records)**: Seeded by `SimulatedErpNextTransport` before `ERPNEXT_MODE=live-readonly`.
4. **Simulated Demo Engineers (`2` records)**: `Amit Rawat` (`#1`, `erpId: EMP-001`, `userId: null`) and `Suresh Negi` (`#2`, `erpId: EMP-002`, `userId: null`).
5. **Demo Site, Assets & AMC Contract**: `Rajpur Road HQ` (`1` site), `16-Ch 4K NVR Main Rack` & `Main Gate Dome Camera` (`2` assets), `Annual CCTV & Access Control AMC` (`1` contract, `₹48,000.00`).

## Preserved Records (Do Not Delete)
- All `850` real ERPNext customers, `710` contacts, `544` addresses, `383` real address-derived sites, `552` real ERPNext items, `194` real ERPNext holidays.
- Real ERPNext Employee `Atul Kumar Singh` (`#11`).
- User-created accounts and Engineer profiles (`Hrithik` `#13`, `#15`, `#16`, `Field Engineer` `#14`, `Proto Admin`, `Development Administrator`, etc.).
