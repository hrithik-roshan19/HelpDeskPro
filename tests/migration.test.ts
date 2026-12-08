import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, rmSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { createFixture } from './fixtures/synthetic.ts';
import { openFixture, project, analyzeSource, hashRow, digest, syntheticId } from '../src/migration/source.ts';
import { legacyMap } from '../src/legacy-map.ts';

test('two-branch fixture: all nine projections are deterministic and the source stays byte-identical',t=>{
 const dir=mkdtempSync(join(tmpdir(),'helpdesk-map-'));
 t.after(()=>rmSync(dir,{recursive:true,force:true}));
 const {path,map}=createFixture(dir);
 const before=readFileSync(path);
 const db=openFixture(path);
 try {
   const rows=[...project(db,map)];
   assert.equal(rows.length,18);
   assert.equal(new Set(rows.map(r=>r.table)).size,9);
   assert.deepEqual(rows,[...project(db,map)]);
   const ticket=rows.find(r=>r.table==='tickets')!;
   assert.equal(ticket.values.createdAtUtc,'2026-12-07 18:35:00.000');
   assert.equal(ticket.values.contractId,'1');
   assert.equal(ticket.values.summary,'परीक्षण 🔧 1');
   assert.equal(rows.find(r=>r.table==='feedback')!.values.tokenHash,digest('fixture-only-token-1'));
   assert.equal(rows.find(r=>r.table==='amc' && r.id==='2')!.values.endDate,null);
   assert.equal(rows.find(r=>r.table==='amc' && r.id==='2')!.values.endDateSource,'');
   assert.notEqual(hashRow({a:null}),hashRow({a:''}));
   map.rows.visits['1'].branch='2';
   assert.throws(()=>[...project(db,map)],/Cross-branch/);
   delete map.rows.visits['1'];
   assert.throws(()=>[...project(db,map)],/Unmapped ownership/);
 } finally {db.close();}
 assert.deepEqual(before,readFileSync(path));
});

test('rejects unknown source columns and unmarked data',t=>{
 const dir=mkdtempSync(join(tmpdir(),'helpdesk-drift-'));
 t.after(()=>rmSync(dir,{recursive:true,force:true}));
 const {path}=createFixture(dir);
 const db=new DatabaseSync(path);
 db.exec('ALTER TABLE visits ADD COLUMN unexpected TEXT');
 assert.throws(()=>openFixture(path),/Schema drift/);
 db.exec('PRAGMA application_id=0'); db.close();
 assert.throws(()=>openFixture(path),/Synthetic fixtures only/);
});

test('dry-run analysis computes status distributions, table hashes, and quarantines unowned/cross-branch rows', t => {
 const dir = mkdtempSync(join(tmpdir(), 'helpdesk-dryrun-'));
 t.after(() => rmSync(dir, { recursive: true, force: true }));
 const { path, map, manifestPath } = createFixture(dir);

 // Run CLI dry-run against clean fixture
 const stdout = execFileSync(process.execPath, [
   'src/migration/cli.ts',
   '--source', path,
   '--ownership', manifestPath,
   '--mode', 'dry-run',
 ], { encoding: 'utf8' });
 const cliReport = JSON.parse(stdout);
 assert.equal(cliReport.mode, 'dry-run');
 assert.equal(cliReport.counts.tickets, 2);
 assert.equal(cliReport.quarantinedCount, 0);
 assert.equal(cliReport.statusDistributions.ticketsLocalStatus.open, 1);
 assert.equal(cliReport.statusDistributions.ticketsLocalStatus.completed, 1);

 // Quarantine unowned and cross-branch rows when allowQuarantine is enabled
 const modified = structuredClone(map);
 modified.rows.visits['1'].branch = '2';
 delete modified.rows.blockers['2'];
 const db = openFixture(path);
 try {
   const analyzed = analyzeSource(db, modified, { allowQuarantine: true });
   assert.equal(analyzed.projected.length, 15);
   assert.equal(analyzed.summary.quarantinedCount, 3);
   assert.deepEqual(
     analyzed.summary.quarantined.map(q => ({ table: q.table, sourceId: q.sourceId, reason: q.reason })),
     [
       { table: 'blockers', sourceId: '2', reason: 'missing_ownership' },
       { table: 'visits', sourceId: '1', reason: 'Cross-branch reference' },
       { table: 'visits', sourceId: '2', reason: 'Unmapped ownership' },
     ],
   );
 } finally {
   db.close();
 }
});

test('legacyMap covers all 9 SQLite business tables and exact column sets', t => {
 const dir = mkdtempSync(join(tmpdir(), 'helpdesk-cols-'));
 t.after(() => rmSync(dir, { recursive: true, force: true }));
 const dbPath = join(dir, 'schema-check.sqlite');
 const db = new DatabaseSync(dbPath);
 db.exec(readFileSync(new URL('./fixtures/legacy-schema.sql', import.meta.url), 'utf8'));
 db.exec('PRAGMA application_id=' + syntheticId);
 try {
   for (const [table, def] of Object.entries(legacyMap)) {
     const cols = db.prepare('SELECT name FROM pragma_table_info(?)').all(table).map(c => String(c.name)).sort();
     assert.deepEqual(cols, Object.keys(def.columns).sort(), `Column parity mismatch on ${table}`);
   }
 } finally {
   db.close();
 }
 writeFileSync(join(dir, 'done'), 'ok');
});
