# API declaration and test evidence

[routes.csv](routes.csv) indexes literal single-line HTTP registrations. The initial scan found 228 upstream and 261 target declarations. Mount prefixes and computed paths can differ. Middleware names shown in the CSV come from the registration line only.

The strongest evidence concerns the branch-scoped customer search, create, ticket assign read and write, call unassignment, My Jobs, FSR eligibility and draft creation endpoints. [Assignment evidence](CREATE_CALL_TO_ASSIGNMENT_PARITY_REPORT.md) details the assertions. [Security checks](SECURITY_VERIFICATION_REPORT.md) cover selected rejection paths. The transport regression includes controlled 401, 403, 404, 429 and server failures. That does not imply all production-provider scenarios were verified. No one-to-one route coverage percentage is established.

[Observed route matches](observed-endpoints.csv) covers the final sequential run. The logger captured 195 requests and zero HTTP 5xx responses. Method and path patterns matched 80 target declarations. Dynamic segments can match overlapping paths. Many tests use silent loggers. An empty observation is inconclusive. This is a log sample, not a route coverage claim.
