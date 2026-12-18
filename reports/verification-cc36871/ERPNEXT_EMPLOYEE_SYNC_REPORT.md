# Employee visibility and assignment identity

The single authorized HTTPS GET to ERPNext Employee requested only identifiers and a limit of 1,000, starting at zero. HTTP 200 returned one row in 397 ms. No record identifiers were retained in this report. The result is scoped to the configured account. It does not establish organizational headcount. No external write, employee import, live attendance or GPS request was made.

Branch 1 contains seven active, non-deleted local Engineer profiles. Three have canLead, three have distinct linked users, three have ERPNext employee identifiers, and zero have Lystloc identifiers. None of the three ERPNext-linked profiles has a user link. The seven are the pool for a single-person visit, before workload and slot checks. Two have IDs matching test fixtures. The pool cannot be represented as seven verified employees.

erpnextSyncService.ts now skips unlinked and deleted profiles, refreshes explicitly linked records, and does not activate an inactive engineer just because payroll lists them as Active. Skips are counted. Existing profile provenance still needs review. Names are never used as merge keys.
