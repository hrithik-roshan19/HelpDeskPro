# HelpDesk Pro — Business Logic Improvement Report

- **AMC Lifecycle & Concurrency**: Upgraded from static status strings to derived 6-state status (`computeAmcStatus` in IST), non-overlapping site+category+date enforcement (`assertNoOverlappingAmc`), Draft-only soft-deletion, and transactional renewal + asset transfer (`renewAmcContract`, `activateAmcContract`), verified under concurrent renewal (`[201, 409]`).
- **Contact & Customer Integrity**: Enforced Indian 10-digit mobile normalization (`+91`/`0`/digits -> `9876543210`), duplicate mobile rejection within a customer, primary-contact deletion protection, and PostgreSQL partial unique index `Contact_branch_customer_single_primary_idx`.
- **Site, Asset & Category Integrity**: Added India GPS bounding box, PIN `^[1-9]\d{5}$`, IPv4/IPv6 check, case-insensitive `(brand, serialNumber)` uniqueness, 2-level category hierarchy, quarter-hour duration, and cascade deactivation.
- **Preserved Company Decisions**: Q12 permanent closure (`trg_prevent_closed_ticket_reopen`, zero reopen controls) and Mon–Sat 09:30–18:00 IST calendar remain intact.
