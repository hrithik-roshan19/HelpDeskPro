# Target architecture (design; not deployed)

Vite React client → same-origin Express API → tenant-scoped services → Prisma/MySQL. Use TanStack Query keys including tenant and filters. Render cached Today/Planner data while refetching; never call Zoho from these reads. Use an external-ID table keyed by tenant, provider, module and external ID; distinguish work orders from appointments and service resources from owners. Realtime notifications, if added, invalidate scoped query keys rather than conveying cross-tenant records.

In one MySQL transaction, persist a business change, immutable audit event and retryable outbox job. Worker claims use a lease, expiry, bounded retries and unique idempotency key. Stage all pages under a new snapshot ID, validate pagination and membership, then atomically publish the pointer. Never overwrite the last valid snapshot on failure. Encrypt server-side OAuth state; serialize refresh per account. Use UTC instants and explicit Asia/Kolkata business dates. Public feedback tokens grant access to one limited form, not tenant login. Keep files outside the document root; authorize every download.

ERPNext, Lystloc, WhatsApp API and Tally remain disabled. Do not implement credential types or remote calls by guessing; obtain official contracts and sandbox approval first.
