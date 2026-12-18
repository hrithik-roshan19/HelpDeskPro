# Regression results · 18 December 2026

Code checkpoint 1fd754d. npm run typecheck, npx prisma validate, npx prisma generate and npm run build succeeded. Both npm audit and npm audit --omit=dev reported zero vulnerabilities. The isolated reference install reported 10 moderate and 2 high advisories. No reference dependency was copied into the target.

The final run used HELPDESK_APPROVED_TEST_DB=helpdesk_pro_pern_test and node --test --test-concurrency=1 --test-timeout=120000 tests/*.test.ts. All 52 tests across 33 files passed in 727.68 seconds. Failures, cancellations, skipped tests and todos were all zero. [Test names and timings](test-results.txt).

Earlier runs caught a login timeout during a concurrent rebuild, a Maps timeout, a stale refresh sequence after customer-first navigation, and a notification assertion that counted six rows instead of two. Stable builds resolved the initial timeouts on rerun. The E2E test now waits for the actual Engineers page and selects a customer before refresh. The assignment fixture explicitly clears AppNotification on the test database because its polymorphic references survive cascading resets. It checks the two actual recipients. Focused and full ordered runs passed after the fixture correction.

Remaining warnings include a Vite chunk larger than 500 kB and a pg concurrent-query deprecation through the Prisma adapter. The latter was traced through PgTransaction.performIO. The application call site was not isolated. Neither warning was suppressed.
