# HelpDesk Pro — Security Verification Report

- `npm.cmd audit --omit=dev`: **`found 0 vulnerabilities`** (`effect@^3.22.6` override + `Dockerfile` `npm prune --omit=dev`).
- Q12 permanent closure (`trg_prevent_closed_ticket_reopen` + all 6 roles), branch isolation (`403`/`404`), JWT/session hygiene, 25 MB attachment validation, and CSV formula neutralization all passed in `test:stageE` & `test:secperf`.
- Reference repo's `X-Requested-With` header / basic session was not allowed to weaken our stronger Bearer JWT + 6-role RBAC + branch-grant security.
