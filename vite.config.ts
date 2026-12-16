import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';
import { parseEnv } from 'node:util';
import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';

if (existsSync('.env') && typeof process.loadEnvFile === 'function') { process.loadEnvFile('.env'); }
// Keep an alternate local listener separate from shared credentials and ephemeral test servers.
const localPort = !process.env.NODE_TEST_CONTEXT && existsSync('.env.development.local')
  ? parseEnv(readFileSync('.env.development.local', 'utf8')).HELPDESK_DEV_API_PORT : undefined;
const apiPort = Number(localPort ?? process.env.PORT ?? '3001');
if (!Number.isInteger(apiPort) || apiPort < 1 || apiPort > 65535) throw new Error('Invalid local API port');
const apiTarget = `http://127.0.0.1:${apiPort}`;

export default defineConfig({
  // The smoke server must never invalidate lazy chunks in an open development tab.
  cacheDir: process.env.NODE_TEST_CONTEXT ? 'node_modules/.vite-smoke' : 'node_modules/.vite-pern',
  plugins: [react(), tailwindcss()],
  build: {
    outDir: resolve(import.meta.dirname, 'dist/client'),
    emptyOutDir: true,
    sourcemap: false,
  },
  server: {
    port: 5173,
    proxy: {
      '/api': apiTarget,
      '/tickets.json': apiTarget,
      '/ticket-detail.json': apiTarget,
      '/submit_ticket.php': apiTarget,
      '/ticket-status': apiTarget,
      '/ticket-delete': apiTarget,
      '/duplicate-check.json': apiTarget,
      '/create-in-fsm': apiTarget,
      '/today.json': apiTarget,
      '/fsm-data.json': apiTarget,
      '/sync-status.json': apiTarget,
      '/sync-status-state.json': apiTarget,
      '/export.csv': apiTarget,
      '/planner.json': apiTarget,
      '/plan-to-call': apiTarget,
      '/pending-calls.json': apiTarget,
      '/assign-engineer': apiTarget,
      '/engineer-schedule.json': apiTarget,
      '/agents.json': apiTarget,
      '/agent-ignore': apiTarget,
      '/import-agents.json': apiTarget,
      '/import-fsm.json': apiTarget,
      '/visits.json': apiTarget,
      '/visit-outcome': apiTarget,
      '/blockers.json': apiTarget,
      '/blocker-resolve': apiTarget,
      '/feedback.json': apiTarget,
      '/feedback-data.json': apiTarget,
      '/feedback-submit': apiTarget,
      '/feedback-record': apiTarget,
      '/fsm-feedback.json': apiTarget,
      '/amc.json': apiTarget,
      '/charges.json': apiTarget,
      '/upload': apiTarget,
      '/attachment': apiTarget,
      '/attachment-delete': apiTarget,
      '/healthz': apiTarget,
      '/readyz': apiTarget,
    },
  },
});
