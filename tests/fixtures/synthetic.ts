import { DatabaseSync } from 'node:sqlite';
import { readFileSync, writeFileSync, existsSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { tables, syntheticId, type Ownership } from '../../src/migration/source.ts';
import { legacyMap } from '../../src/legacy-map.ts';

export function createFixture(directory: string) {
  const path=join(directory,'synthetic.fixture.sqlite');
  const manifestPath=join(directory,'synthetic.ownership.json');
  if (existsSync(path) || existsSync(manifestPath)) throw Error('Use a fresh fixture directory');
  const map:Ownership={source:'synthetic-v1',rows:{}};
  const db=new DatabaseSync(path);
  try {
    db.exec(readFileSync(new URL('./legacy-schema.sql',import.meta.url),'utf8'));
    db.exec('PRAGMA application_id='+syntheticId);
    for (const table of tables) {
      map.rows[table]={};
      for (const i of [1,2]) {
        const branch=String(i), local=i===1?'Case-ID':'case-id';
        const fields:Record<string,string|number|null>={};
        for (const [c,r] of Object.entries(legacyMap[table].columns)) {
          if (c==='id' || c==='visit_no' || c==='blocker_id') fields[c]=i;
          else if (c==='local_id') fields[c]=local;
          else if (c==='amc_id') fields[c]=branch;
          else if (c==='report_id') fields[c]=local;
          else if (c==='token') fields[c]='fixture-only-token-'+branch;
          else if (c==='diagnostics') fields[c]=JSON.stringify([{n:1,q:'समस्या?',a:'Power नहीं'}]);
          else if (c==='engineers') fields[c]='["Fixture Engineer"]';
          else if (c==='time_from') fields[c]='09:15';
          else if (c==='time_to') fields[c]='11:45';
          else if (c==='local_status') fields[c]=i===1?'open':'completed';
          else if (c==='end_date' && i===2) fields[c]='';
          else if (r.kind==='date') fields[c]='2026-12-08';
          else if (r.kind==='instant') fields[c]='2026-12-08T00:05:00+05:30';
          else if (r.kind==='integer') fields[c]=i;
          else fields[c]=r.required || i===1 ? 'परीक्षण 🔧 '+branch : null;
        }
        const keys=Object.keys(fields);
        db.prepare('INSERT INTO '+table+' ('+keys.join(',')+') VALUES ('+keys.map(()=>'?').join(',')+')').run(...Object.values(fields));
        map.rows[table][branch]={branch,tenant:branch};
      }
    }
  } finally {db.close();}
  writeFileSync(manifestPath,JSON.stringify(map),'utf8');
  return {path,map,manifestPath};
}
if (process.argv[1] && import.meta.url===pathToFileURL(resolve(process.argv[1])).href) {
  if (!process.argv[2]) throw Error('Supply an existing empty fixture directory');
  createFixture(process.argv[2]);
}
