# Security verification

The assignment test checks anonymous 401, engineer-role 403 even with a write permission in the fixture, missing ticket 404, invalid team and missing reschedule reason 400, and duplicate submission and closed assignment 409. It excludes a second-branch engineer and checks FSR access after team changes. The shared branch middleware and Q12 rule remain active.

The configured ERPNext read returned a count only. No GPS permission probe was performed. Environment files, secret values, runtime copies, generated dependencies and operational records are excluded from the checkpoint. Both target npm audits reported zero vulnerabilities. The isolated upstream install reported advisories. Its dependencies were left locked and excluded from the target. A clean target audit does not cover upstream dependencies or all application flaws.

Six active development users match the prototype email domain. The previous configuration seed could re-enable those users. Future fixture creation is gated by the current database name. Existing accounts require separate review before any wider access. No account was disabled or removed.
