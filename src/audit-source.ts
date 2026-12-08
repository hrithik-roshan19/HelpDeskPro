import { DatabaseSync } from 'node:sqlite';
import { statSync } from 'node:fs';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

// Identifiers are fixed here; neither input data nor CLI arguments become SQL.
export const sourceKeys = {
  tickets: 'local_id', blockers: 'id', visits: 'id', deleted_tickets: 'id',
  attachments: 'id', feedback: 'id', fsm_feedback: 'report_id', planner: 'id', amc: 'id',
} as const;

export function inspectSource(path: string) {
  if (!statSync(path).isFile()) throw new Error('Source must be an existing SQLite file.');
  const uri = pathToFileURL(resolve(path));
  // Refuse a WAL-bearing database: immutable mode intentionally ignores the WAL.
  for (const suffix of ['-wal', '-journal']) {
    if (statSync(path + suffix, { throwIfNoEntry: false })?.size) {
      throw new Error('Use a consistent offline snapshot; a recovery sidecar is present.');
    }
  }
  uri.search = 'mode=ro&immutable=1';
  const db = new DatabaseSync(uri.href, { readOnly: true });
  try {
    db.exec('PRAGMA query_only=ON');
    const tables = db.prepare("SELECT name FROM sqlite_schema WHERE type='table' AND name NOT LIKE 'sqlite_%'").all();
    const names = tables.map(row => String(row.name));
    const missing = Object.keys(sourceKeys).filter(name => !names.includes(name));
    const unexpected = names.filter(name => !Object.hasOwn(sourceKeys, name));
    if (missing.length || unexpected.length) throw new Error('Source inventory differs from the approved nine business tables.');
    return Object.entries(sourceKeys).map(([table, key]) => {
      const columns = db.prepare('SELECT name FROM pragma_table_info(?)').all(table);
      if (!columns.some(column => column.name === key)) throw new Error('Missing source identity column: ' + table);
      return { table, identity: key, columns: columns.length };
    });
  } finally {
    db.close();
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  try {
    if (process.argv.length !== 3) throw new Error('Usage: npm run audit:source -- <offline-snapshot>');
    console.log(JSON.stringify(inspectSource(process.argv[2]), null, 2));
  } catch (error) {
    // Do not log paths, URIs, raw database errors or payloads.
    console.error('Source preflight failed. Check snapshot consistency, file access and the documented schema.');
    process.exitCode = 1;
  }
}
