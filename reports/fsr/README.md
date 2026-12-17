# Digital Field Service Report verification · 17 December 2026

Local PostgreSQL test data only. [Desktop list](screenshots/01-service-reports-desktop.png) · [Review modal](screenshots/02-service-report-modal.png) · [Mobile list](screenshots/03-service-reports-mobile.png)

## Hang investigation

The isolated FSR run reached coordinator review/PDF and stopped advancing before the browser stage. The original PNG fixture's compressed stream failed independent inflation with Z_DATA_ERROR (incorrect data check). The PDF path accepted invalid image bytes, called end and then waited solely for an end event. The request could remain unresolved and prevent teardown. The stalled process was identified by PID and test command before termination. No development service was stopped. There was no evidence that the browser or a database lock caused this stall.

The test now encodes a real synthetic stroke, and the server decodes and validates bounded PNG signatures, rejecting blank or corrupt images. PDF listeners are attached before finalization, errors reject and a 15-second timeout destroys a stalled stream. Tests use bounded timeouts, close browsers, await HTTP shutdown, remove temporary attachments and disconnect Prisma and the backing pool. The separate auth test initially passed in 16.8 seconds; no independent auth hang was reproduced. Avoid concurrent suites sharing the destructive test database.

## Workflow and permission checks

- Assigned engineer: accept, travel, arrival validation, start work, create report, mandatory tasks, parts, photographic evidence, customer signature or exception, engineer acknowledgement and submission.
- A material draft change invalidates the previous signature. Submission requires a current acknowledgement. Submitted reports require review or a correction request before editing. Approved reports are locked.
- List and history filters use assigned call IDs for engineers; detail, evidence and PDF check the branch and assignment. Generic ticket write is not coordinator approval. Test assertions deny another engineer's detail, photo and PDF access and reject engineer review.
- Review and PDF generation, customer/asset history, duplicate submission prevention and cross-branch denial are exercised by [the focused test](../../tests/fieldServiceReport.pg.test.ts). Chromium, Firefox and WebKit each open the report list on mobile, tablet and desktop. The lifecycle is API-tested; these browser checks do not manually draw a signature or inspect every PDF glyph.
- Visit-day references must match both branch and call. The broader QA test covers separate travel claims for rescheduled days, not a complete second signed multi-day document.

No external FSM or delivery service is needed. See [regression results](../../docs/prototype/REGRESSION_TEST_REPORT.md).
