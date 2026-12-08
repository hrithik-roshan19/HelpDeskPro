import { PrismaMariaDb } from '@prisma/adapter-mariadb';
import { PrismaClient, Prisma } from '../generated/prisma/client.ts';
import { legacyMap } from '../legacy-map.ts';
import { hashRow, tables, type Ownership, type Projected, type QuarantinedRow, type Row } from './source.ts';

const ALLOWED_TARGET_DBS = new Set(['helpdesk_pro_test', 'helpdesk_pro_dev']);

export function connect(url: string, expectedDb = 'helpdesk_pro_test') {
  if (!ALLOWED_TARGET_DBS.has(expectedDb)) throw Error('Target database not approved');
  const u = new URL(url);
  if (u.protocol !== 'mysql:' || !['localhost','127.0.0.1'].includes(u.hostname)
      || u.pathname !== '/' + expectedDb || !u.password || !u.username || u.username === 'root'
      || u.search || u.hash) throw Error('Expected dedicated local approved connection');
  return new PrismaClient({adapter: new PrismaMariaDb({
    host:u.hostname, port:Number(u.port || 3306), user:decodeURIComponent(u.username),
    password:decodeURIComponent(u.password), database:expectedDb, connectionLimit:3,
    timezone:'+00:00', charset:'utf8mb4', allowPublicKeyRetrieval:true,
  }),log:[]});
}

type Tx = Prisma.TransactionClient;
// Identifiers come exclusively from the compiled projection, never source values or flags.
function identifier(s: string) {
  if (!/^[A-Za-z][A-Za-z0-9]*$/.test(s)) throw Error('Invalid internal identifier');
  return Prisma.raw('`'+s+'`');
}
function columnRead(name: string, table: Projected['table']) {
  const c = identifier(name);
  const rule = Object.values(legacyMap[table].columns).find(r=>r.field===name);
  if (rule?.kind==='digest') return Prisma.sql`LOWER(HEX(${c})) AS ${c}`;
  if (rule?.kind==='date') return Prisma.sql`DATE_FORMAT(${c}, '%Y-%m-%d') AS ${c}`;
  if (rule?.kind==='instant') return Prisma.sql`LEFT(DATE_FORMAT(${c}, '%Y-%m-%d %H:%i:%s.%f'),23) AS ${c}`;
  return Prisma.sql`CAST(${c} AS CHAR CHARACTER SET utf8mb4) AS ${c}`;
}
async function checkTarget(tx: Tx, row: Projected) {
  const model = identifier(legacyMap[row.table].model);
  const columns = Object.keys(row.values).map(name=>columnRead(name,row.table));
  const actual = await tx.$queryRaw<Row[]>(Prisma.sql`SELECT ${Prisma.join(columns)} FROM ${model} WHERE id=${row.id} AND branchId=${row.branch}`);
  if (actual.length !== 1 || hashRow(actual[0]) !== row.targetHash) throw Error('Destination mismatch');
}
async function persist(tx: Tx, map: Ownership, row: Projected, verifyOnly: boolean) {
  const identity = {source:map.source,tableName:row.table,sourceId:row.id};
  const ledger = await tx.importRecord.findUnique({where:{source_tableName_sourceId:identity}});
  if (ledger) {
    if (ledger.status !== 'imported' || ledger.branchId !== BigInt(row.branch)
      || Buffer.from(ledger.recordHash).toString('hex') !== row.sourceHash
      || Buffer.from(ledger.targetHash).toString('hex') !== row.targetHash) throw Error('Source or mapping changed');
    await checkTarget(tx,row);
    return false;
  }
  if (verifyOnly) throw Error('Missing ledger record');
  const keys = Object.keys(row.values);
  const values = keys.map(k=>k==='tokenHash' ? Prisma.sql`UNHEX(${row.values[k]})` : Prisma.sql`${row.values[k]}`);
  await tx.$executeRaw(Prisma.sql`INSERT INTO ${identifier(legacyMap[row.table].model)} (${Prisma.join(keys.map(identifier))}) VALUES (${Prisma.join(values)})`);
  await checkTarget(tx,row);
  await tx.importRecord.create({data:{...identity, branchId:BigInt(row.branch), status:'imported',
    recordHash:Buffer.from(row.sourceHash,'hex'),targetHash:Buffer.from(row.targetHash,'hex')}});
  return true;
}

export async function recordQuarantined(client: PrismaClient, source: string, rows: QuarantinedRow[]) {
  if (!rows.length) return 0;
  let recorded = 0;
  await client.$transaction(async tx => {
    for (const q of rows) {
      const identity = { source, tableName: q.table, sourceId: q.sourceId };
      const existing = await tx.importRecord.findUnique({ where: { source_tableName_sourceId: identity } });
      if (existing) {
        if (existing.status !== 'quarantined') throw Error('Quarantine conflict with imported record');
        continue;
      }
      await tx.importRecord.create({
        data: {
          ...identity,
          branchId: q.branchId ? BigInt(q.branchId) : null,
          status: 'quarantined',
          quarantineReason: q.reason.slice(0, 255),
          recordHash: Buffer.from(q.recordHash, 'hex'),
          targetHash: Buffer.alloc(32),
        },
      });
      recorded++;
    }
  });
  return recorded;
}

export async function reconcile(
  client: PrismaClient,
  map: Ownership,
  rows: Iterable<Projected>,
  batchSize: number,
  verifyOnly: boolean,
  options?: { expectedDb?: string; quarantined?: QuarantinedRow[] },
) {
  const expectedDb = options?.expectedDb ?? 'helpdesk_pro_test';
  const server = await client.$queryRaw<{db:string,version:string}[]>`SELECT DATABASE() AS db, VERSION() AS version`;
  if (server[0]?.db !== expectedDb || !server[0].version.startsWith('8.')) throw Error('Unexpected test target');
  const owners = new Map<string,string>();
  for (const table of Object.values(map.rows)) for (const {branch,tenant} of Object.values(table)) {
    if (owners.has(branch) && owners.get(branch)!==tenant) throw Error('Conflicting branch manifest');
    owners.set(branch,tenant);
  }
  for (const [branch,tenant] of owners) {
    if (!await client.branch.count({where:{id:BigInt(branch),tenantId:BigInt(tenant)}})) throw Error('Unprovisioned owner');
  }
  let inserted=0, verified=0;
  let batch: Projected[]=[];
  const flush=async()=>{
    await client.$transaction(async tx=>{
      for (const row of batch) {
        if (await persist(tx,map,row,verifyOnly)) inserted++;
        verified++;
      }
    },{timeout:60000});
    batch=[];
  };
  for (const row of rows) {
    batch.push(row);
    if (batch.length===batchSize) await flush();
  }
  if (batch.length) await flush();

  let quarantinedRecorded = 0;
  if (!verifyOnly && options?.quarantined?.length) {
    quarantinedRecorded = await recordQuarantined(client, map.source, options.quarantined);
  }

  for (const table of tables) {
    const expected=Object.keys(map.rows[table]??{}).length;
    if (await client.importRecord.count({where:{source:map.source,tableName:table,status:'imported'}})!==expected) throw Error('Ledger count mismatch');
    const result=await client.$queryRaw<{n:bigint}[]>(Prisma.sql`SELECT COUNT(*) AS n FROM ${identifier(legacyMap[table].model)}`);
    if (Number(result[0].n)!==expected) throw Error('Dedicated fixture database count mismatch');
  }
  return {inserted, verified, quarantinedRecorded};
}
