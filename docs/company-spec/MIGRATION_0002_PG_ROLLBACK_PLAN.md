# PostgreSQL Stage A Rollback Plan (`0002_phase1_company_spec_alignment`)

**Database**: PostgreSQL `18.6` (`helpdesk_pro_pern`, `helpdesk_pro_pern_test`)  
**Migration**: `202612090002_phase1_company_spec_alignment`

---

## 1. Pre-Rollback Verification
Because `0002_phase1_company_spec_alignment` is strictly additive (creating 12 new tables and adding nullable/defaulted columns to existing tables), rolling back to `202612090001_postgresql_baseline` leaves all baseline `0001` rows intact.

## 2. Rollback Procedure (Development / Test Only)
1. **Preferred**: Restore the pre-`0002` `pg_dump` snapshot taken before deploying `0002`.
2. **In-Place Additive Rollback** (when no Stage A rows need retention):
   - Drop the 12 Stage A tables in reverse dependency order (`DROP TABLE IF EXISTS "sla_hold_logs", "ticket_assets", "diagnostic_questions", "erpnext_holidays", "business_hours", "amc_contract_categories", "amc_contract_sites", "engineer_skills", "number_sequences", "ticket_categories", "sla_policies", "skills" CASCADE;`).
   - Drop the additive columns added to `Ticket`, `Customer`, `Contact`, `Site`, `Asset`, `Contract`, `Engineer`, `Attachment`, and `User`.
   - Remove the `202612090002_phase1_company_spec_alignment` row from `"_prisma_migrations"` and check out the baseline schema (`01dee6a`) + run `npx prisma generate`.
