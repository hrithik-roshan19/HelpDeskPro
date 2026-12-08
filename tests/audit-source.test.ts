import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { inspectSource, sourceKeys } from '../src/audit-source.ts';

test('metadata-only preflight preserves bytes and rejects schema drift and active WAL', t => {
  const directory = mkdtempSync(join(tmpdir(), 'helpdesk-audit-'));
  t.after(() => rmSync(directory, { recursive: true, force: true }));
  const path = join(directory, 'fixture #1.db');
  const db = new DatabaseSync(path);
  for (const [name, key] of Object.entries(sourceKeys)) db.exec('CREATE TABLE ' + name + ' (' + key + ' TEXT PRIMARY KEY)');
  db.close();
  const before = readFileSync(path);
  assert.equal(inspectSource(path).length, 9);
  assert.deepEqual(before, readFileSync(path));
  writeFileSync(path + '-wal', 'fixture');
  assert.throws(() => inspectSource(path), /sidecar/);
  rmSync(path + '-wal');
  const changed = new DatabaseSync(path);
  changed.exec('DROP TABLE visits');
  changed.close();
  assert.throws(() => inspectSource(path), /inventory/);
});
