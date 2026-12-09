import { readFileSync } from 'node:fs';
import { parseArgs } from 'node:util';
import { loadLocalEnvFile, resolveTestDatabaseUrl } from '../server/env.ts';
import { analyzeSource, openFixture, ownership, project } from './source.ts';

async function main() {
  loadLocalEnvFile();
  const {values} = parseArgs({options:{
    source:{type:'string'}, ownership:{type:'string'}, mode:{type:'string',default:'dry-run'},
    'batch-size':{type:'string',default:'50'},
    'target-db':{type:'string',default:'helpdesk_pro_pern_test'},
    'quarantine-unowned':{type:'boolean',default:false},
  }});
  const size=Number(values['batch-size']);
  if (!values.source || !values.ownership || !['dry-run','apply','verify','resume'].includes(values.mode)
    || !Number.isInteger(size) || size<1 || size>500) throw Error('Invalid arguments');
  const manifest=ownership.parse(JSON.parse(readFileSync(values.ownership,'utf8')));
  const db=openFixture(values.source);
  try {
    const analysis = analyzeSource(db, manifest, { allowQuarantine: values['quarantine-unowned'] });
    if (values.mode==='dry-run') {
      console.log(JSON.stringify({
        mode: values.mode,
        source: analysis.summary.source,
        counts: analysis.summary.counts,
        quarantinedCount: analysis.summary.quarantinedCount,
        duplicates: analysis.summary.duplicates.map(d => ({ table: d.table, field: d.field, count: d.count })),
        statusDistributions: analysis.summary.statusDistributions,
        tableHashes: analysis.summary.tableHashes,
      }));
      return;
    }
    const targetDb = values['target-db'];
    if (process.env.HELPDESK_APPROVED_TEST_DB !== targetDb && process.env.HELPDESK_APPROVED_TARGET_DB !== targetDb) {
      throw Error('Missing explicit target database approval');
    }
    const {connect,reconcile}=await import('./mysql.ts');
    const url = targetDb === 'helpdesk_pro_pern_test'
      ? (resolveTestDatabaseUrl(process.env) ?? '')
      : (process.env.DATABASE_URL ?? '');
    const target=connect(url, targetDb);
    try {
      const rows = values['quarantine-unowned'] ? analysis.projected : project(db, manifest);
      const result=await reconcile(target, manifest, rows, size, values.mode==='verify', {
        expectedDb: targetDb,
        quarantined: analysis.summary.quarantined,
      });
      console.log(JSON.stringify({
        mode: values.mode,
        counts: analysis.summary.counts,
        statusDistributions: analysis.summary.statusDistributions,
        tableHashes: analysis.summary.tableHashes,
        ...result,
      }));
    } finally { await target.$disconnect(); }
  } finally {db.close();}
}
main().catch(()=>{ console.error('Migration stopped. Check fixture schema, ownership, constraints, target and ledger. No row values or connection details logged.'); process.exitCode=1; });
