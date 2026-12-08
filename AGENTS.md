# Working on HelpDesk Pro

<!-- context7 -->
Use Context7 MCP to fetch current documentation whenever the user asks about a library, framework, SDK, API, CLI tool, or cloud service — even well-known ones like React, Next.js, Prisma, Express, Tailwind, Django, or Spring Boot. This includes API syntax, configuration, version migration, porting code between libraries, platforms, or SQL dialects, library-specific debugging, setup instructions, and CLI tool usage. Use even when you think you know the answer — your training data may not reflect recent changes. Prefer this over web search for library docs.

Do not use for: refactoring, debugging, or reviewing code that does not depend on a library or platform API, or general programming concepts.

## Steps

1. Always start with `resolve-library-id` using the library name and what to look up in the library's documentation, unless the user provides an exact library ID in `/org/project` format
2. Pick the best match (ID format: `/org/project`) by: exact name match, description relevance, code snippet count, source reputation (High/Medium preferred), and benchmark score (higher is better). If results don't look right, try alternate names or queries (e.g., "next.js" not "nextjs", or rephrase the question). Use version-specific IDs when the user mentions a version
3. `query-docs` with the selected library ID and what to look up in the library's documentation (not single words), scoped to a single concept. If the question spans multiple distinct concepts (e.g. routing and auth and caching), make a separate `query-docs` call per concept with the same library ID, unless the question is about how the concepts interact — combined queries dilute ranking and return shallow results for each topic
4. Answer using the fetched docs
<!-- context7 -->

Work only in this directory. Treat the enclosing PHP app, its tasks and live SQLite data as read-only. Do not serve this workspace from the PHP document root in production. Use isolated databases and synthetic fixtures. Keep OAuth secrets, cache payloads, uploads and business records out of Git and out of external tools.

Target React/Vite + Express/TypeScript + Prisma/MySQL (utf8mb4); never substitute SQLite as the target. Preserve public contracts, stable ticket IDs and the Asia/Kolkata business calendar. Ordinary reads must not trigger Zoho sync. No tenant or role grants inferred from agent or customer names. Record executed tests separately from blocked ones. Deployment, live imports, credential changes and external writes require explicit approval.
