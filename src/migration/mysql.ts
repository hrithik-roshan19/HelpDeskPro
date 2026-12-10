import { PrismaPg } from '@prisma/adapter-pg';
import pg from 'pg';
import { PrismaClient, Prisma } from '../generated/prisma/client.ts';
import { legacyMap } from '../legacy-map.ts';
import { hashRow, tables, type Ownership, type Projected, type QuarantinedRow, type Row } from './source.ts';

const ALLOWED_TARGET_DBS = new Set(['helpdesk_pro_pern_test', 'helpdesk_pro_pern']);

export function connect(url: string, expectedDb = 'helpdesk_pro_pern_test') {
  if (!ALLOWED_TARGET_DBS.has(expectedDb)) throw Error('Target database not approved');
  const u = new URL(url);
  if (
    (u.protocol !== 'postgresql:' && u.protocol !== 'postgres:')
    || !['localhost', '127.0.0.1'].includes(u.hostname)
    || u.pathname !== '/' + expectedDb
    || !u.password
    || !u.username
    || u.username === 'postgres'
    || u.hash
  ) {
    throw Error('Expected dedicated local approved PostgreSQL connection');
  }
  const pool = new pg.Pool({
    connectionString: url,
    max: 12,
    connectionTimeoutMillis: 10_000,
    idleTimeoutMillis: 30_000,
    options: '-c TimeZone=UTC',
  });
  pool.on('error', err => {
    console.error('Unexpected PostgreSQL migration pool error:', err);
  });
  const client = new PrismaClient({ adapter: new PrismaPg(pool), log: [] });
  const origDisconnect = client.$disconnect.bind(client);
  client.$disconnect = async () => {
    await origDisconnect();
    await pool.end();
  };
  return client;
}

type Tx = Prisma.TransactionClient;
// Identifiers come exclusively from the compiled projection, never source values or flags.
function identifier(s: string) {
  if (!/^[A-Za-z][A-Za-z0-9]*$/.test(s)) throw Error('Invalid internal identifier');
  return Prisma.raw('"' + s + '"');
}

function columnRead(name: string, table: Projected['table']) {
  const c = identifier(name);
  const rule = Object.values(legacyMap[table].columns).find(r => r.field === name);
  if (rule?.kind === 'digest') return Prisma.sql`LOWER(ENCODE(${c}, 'hex')) AS ${c}`;
  if (rule?.kind === 'date') return Prisma.sql`TO_CHAR(${c}, 'YYYY-MM-DD') AS ${c}`;
  if (rule?.kind === 'instant') return Prisma.sql`TO_CHAR(${c} AT TIME ZONE 'UTC', 'YYYY-MM-DD HH24:MI:SS.MS') AS ${c}`;
  return Prisma.sql`CAST(${c} AS TEXT) AS ${c}`;
}

async function checkTarget(tx: Tx, row: Projected) {
  const model = identifier(legacyMap[row.table].model);
  const columns = Object.keys(row.values).map(name => columnRead(name, row.table));
  const actual = await tx.$queryRaw<Row[]>(
    Prisma.sql`SELECT ${Prisma.join(columns)} FROM ${model} WHERE "id"=${BigInt(row.id)} AND "branchId"=${BigInt(row.branch)}`,
  );
  if (actual.length !== 1 || hashRow(actual[0]) !== row.targetHash) throw Error('Destination mismatch');
}

async function persist(tx: Tx, map: Ownership, row: Projected, verifyOnly: boolean) {
  const identity = { source: map.source, tableName: row.table, sourceId: row.id };
  const ledger = await tx.importRecord.findUnique({ where: { source_tableName_sourceId: identity } });
  if (ledger) {
    if (
      ledger.status !== 'imported'
      || ledger.branchId !== BigInt(row.branch)
      || Buffer.from(ledger.recordHash).toString('hex') !== row.sourceHash
      || Buffer.from(ledger.targetHash).toString('hex') !== row.targetHash
    ) {
      throw Error('Source or mapping changed');
    }
    await checkTarget(tx, row);
    return false;
  }
  if (verifyOnly) throw Error('Missing ledger record');
  const keys = Object.keys(row.values);
  const values = keys.map(k => {
    const val = row.values[k];
    if (k === 'tokenHash') return Prisma.sql`DECODE(${String(val)}, 'hex')`;
    const rule = Object.values(legacyMap[row.table].columns).find(r => r.field === k);
    if (val === null || val === undefined) return Prisma.sql`NULL`;
    if (rule?.kind === 'date') return Prisma.sql`CAST(${String(val)} AS DATE)`;
    if (rule?.kind === 'instant') return Prisma.sql`TO_TIMESTAMP(${String(val)}, 'YYYY-MM-DD HH24:MI:SS.MS') AT TIME ZONE 'UTC'`;
    if (rule?.kind === 'integer') return Prisma.sql`CAST(${String(val)} AS BIGINT)`;
    return Prisma.sql`${val}`;
  });
  await tx.$executeRaw(
    Prisma.sql`INSERT INTO ${identifier(legacyMap[row.table].model)} (${Prisma.join(keys.map(identifier))}) VALUES (${Prisma.join(values)})`,
  );
  await checkTarget(tx, row);
  await tx.importRecord.create({
    data: {
      ...identity,
      branchId: BigInt(row.branch),
      status: 'imported',
      recordHash: Buffer.from(row.sourceHash, 'hex'),
      targetHash: Buffer.from(row.targetHash, 'hex'),
    },
  });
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
  const expectedDb = options?.expectedDb ?? 'helpdesk_pro_pern_test';
  const server = await client.$queryRaw<{ db: string; version: string }[]>`
    SELECT current_database() AS db, version() AS version
  `;
  if (server[0]?.db !== expectedDb || !server[0].version.includes('PostgreSQL')) {
    throw Error('Unexpected PostgreSQL test target');
  }
  const owners = new Map<string, string>();
  for (const table of Object.values(map.rows)) {
    for (const { branch, tenant } of Object.values(table)) {
      if (owners.has(branch) && owners.get(branch) !== tenant) throw Error('Conflicting branch manifest');
      owners.set(branch, tenant);
    }
  }
  for (const [branch, tenant] of owners) {
    if (!await client.branch.count({ where: { id: BigInt(branch), tenantId: BigInt(tenant) } })) {
      throw Error('Unprovisioned owner');
    }
  }
  let inserted = 0;
  let verified = 0;
  let batch: Projected[] = [];
  const flush = async () => {
    await client.$transaction(async tx => {
      for (const row of batch) {
        if (await persist(tx, map, row, verifyOnly)) inserted++;
        verified++;
      }
    }, { timeout: 60000 });
    batch = [];
  };
  for (const row of rows) {
    batch.push(row);
    if (batch.length === batchSize) await flush();
  }
  if (batch.length) await flush();
  if (!verifyOnly) {
    for (const table of tables) {
      const m = identifier(legacyMap[table].model);
      const rowsMax = await client.$queryRaw<Array<{ m: bigint | null }>>(
        Prisma.sql`SELECT MAX("id") AS m FROM ${m}`,
      );
      const maxId = Number(rowsMax[0]?.m ?? 0n);
      if (maxId > 0) {
        const quotedTableName = `"${legacyMap[table].model}"`;
        await client.$executeRaw(
          Prisma.sql`SELECT setval(pg_get_serial_sequence(${quotedTableName}, 'id'), ${maxId}, true)`,
        );
      }
    }
  }
  const quarantinedRecorded = !verifyOnly && options?.quarantined?.length
    ? await recordQuarantined(client, map.source, options.quarantined)
    : 0;
  for (const table of tables) {
    const expected = Object.keys(map.rows[table] ?? {}).length;
    if (await client.importRecord.count({ where: { source: map.source, tableName: table, status: 'imported' } }) !== expected) {
      throw Error('Ledger count mismatch');
    }
    const result = await client.$queryRaw<{ n: bigint }[]>(
      Prisma.sql`SELECT COUNT(*) AS n FROM ${identifier(legacyMap[table].model)}`,
    );
    if (Number(result[0].n) !== expected) throw Error('Dedicated fixture database count mismatch');
  }
  return { inserted, verified, quarantinedRecorded };
}
