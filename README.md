# HelpDesk Pro SERN migration

For reproducible setup and the executable TypeScript preflight, see [Foundation](docs/FOUNDATION.md). The draft [target ERD](docs/TARGET_ERD.md) covers the initial 31 models.

This directory is a migration workspace, not a replacement production service. The source PHP system is outside it. Start with [progress](docs/PROGRESS.md), [environment checks](reports/DEVELOPMENT_ENVIRONMENT_READINESS.md), [API mapping](docs/API_CONTRACTS.md), [feature mapping](docs/LEGACY_FEATURE_MAPPING.md) and [database inventory](docs/DATABASE_SCHEMA.md). Run legacy fixture tests from the original workspace only as documented in the checkpoint. No live migration or scheduler change has occurred.
