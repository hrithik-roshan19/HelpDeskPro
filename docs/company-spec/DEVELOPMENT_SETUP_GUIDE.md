# HelpDesk Pro — Development Setup Guide (PERN Prototype)

**Workspace**: `C:\helpdesk-pro-pern` | **Branch**: `prototype/independent-fsm-postgresql`

## 1. Prerequisites
- Node.js `26.1.0` (or `>=24.0.0`)
- PostgreSQL `18.6` with databases `helpdesk_pro_pern`, `helpdesk_pro_pern_test`, `helpdesk_pro_pern_shadow`

## 2. Environment & Dev Admin Password
```powershell
Set-Location C:\helpdesk-pro-pern
.\scripts\set-dev-admin-password.ps1   # Sets password for admin@helpdesk.local
```

## 3. Startup Commands
- **Backend API** (`http://127.0.0.1:3001`): `npm.cmd run dev:server`
- **Frontend Vite** (`http://localhost:5173`): `npm.cmd run dev:client`
- **Background Worker**: `npm.cmd run dev:worker`
- **Production Build & Start**:
  ```powershell
  npm.cmd run build
  $env:NODE_ENV="production"; node src/server/index.ts
  ```
