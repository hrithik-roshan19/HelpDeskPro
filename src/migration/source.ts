import { createHash } from 'node:crypto';
import { DatabaseSync } from 'node:sqlite';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { z } from 'zod';
import { inspectSource } from '../audit-source.ts';
import { legacyMap, type LegacyTable } from '../legacy-map.ts';

const id = z.string().regex(/^[1-9]\d{0,18}$/).refine(s => BigInt(s) <= 9223372036854775807n);
export const ownership = z.object({
  source: z.string().regex(/^[a-zA-Z0-9_-]{1,64}$/),
  rows: z.record(z.string(), z.record(id, z.object({ branch: id, tenant: id }).strict())),
}).strict();
export type Ownership = z.infer<typeof ownership>;
export const tables = Object.keys(legacyMap) as LegacyTable[];
export type Row = Record<string, string | null>;
export type Projected = {
  table: LegacyTable; id: string; branch: string; tenant: string;
  values: Row; sourceHash: string; targetHash: string;
};
export type QuarantinedRow = {
  table: LegacyTable;
  sourceId: string;
  reason: string;
  recordHash: string;
  branchId: string | null;
};
export type DryRunSummary = {
  source: string;
  counts: Record<string, number>;
  quarantinedCount: number;
  quarantined: QuarantinedRow[];
  duplicates: { table: LegacyTable; field: string; value: string; count: number }[];
  statusDistributions: {
    ticketsLocalStatus: Record<string, number>;
    ticketsZohoStatus: Record<string, number>;
    visitsOutcome: Record<string, number>;
    blockersStatus: Record<string, number>;
    amcStatus: Record<string, number>;
  };
  tableHashes: Record<string, string>;
};
export const digest = (s: string) => createHash('sha256').update(s, 'utf8').digest('hex');
export const hashRow = (r: Row) => digest(JSON.stringify(Object.entries(r).sort(([a],[b]) => a < b ? -1 : a > b ? 1 : 0)));
export const syntheticId = 0x48445354;
const lengths: Record<string, number> = {
  'tickets.local_id':191, 'tickets.local_status':128, 'tickets.fsm_status':128,
  'tickets.company_id':191, 'tickets.zoho_status':64, 'tickets.zoho_record_id':191,
  'blockers.reason_code':128, 'blockers.status':128, 'visits.outcome':128,
  'amc.status':64, 'attachments.batch_id':191, 'fsm_feedback.report_id':191,
};

function calendar(value: string) {
  if (!/^\d{4}-\d\d-\d\d$/.test(value) || value < '1000-01-01') throw Error('Invalid calendar date');
  const date = new Date(value+'T00:00:00Z');
  if (!Number.isFinite(date.valueOf()) || date.toISOString().slice(0,10) !== value) throw Error('Invalid calendar date');
  return value;
}
function instant(value: string) {
  // Never guess a zone from the workstation or silently round fractional precision.
  const match = /^(\d{4}-\d\d-\d\d)T(?:[01]\d|2[0-3]):[0-5]\d:[0-5]\d(?:\.\d{1,3})?(?:Z|[+-](?:[01]\d|2[0-3]):[0-5]\d)$/.exec(value);
  if (!match) throw Error('Ambiguous timestamp');
  calendar(match[1]);
  const normalized = new Date(value).toISOString();
  calendar(normalized.slice(0,10));
  return normalized.slice(0,-1).replace('T',' ');
}

export function openFixture(path: string) {
  inspectSource(path); // Existing offline file, no active journal; metadata only.
  const uri = pathToFileURL(resolve(path));
  uri.search = 'mode=ro&immutable=1';
  const db = new DatabaseSync(uri.href, {readOnly:true});
  try {
    db.exec('PRAGMA query_only=ON');
    if (db.prepare('PRAGMA application_id').get()?.application_id !== syntheticId) throw Error('Synthetic fixtures only');
    for (const table of tables) {
      const actual = db.prepare('SELECT name,type FROM pragma_table_info(?)').all(table);
      const expected = legacyMap[table].columns;
      if (actual.length !== Object.keys(expected).length || actual.some(c => {
        const f = Object.entries(expected).find(([key]) => key === c.name)?.[1];
        return !f || (f.kind === 'integer' ? !['INT','INTEGER'].includes(String(c.type).toUpperCase()) : c.type !== 'TEXT');
      })) throw Error('Schema drift: '+table);
    }
    return db;
  } catch (error) { db.close(); throw error; }
}

function owner(map: Ownership, table: LegacyTable, key: string) {
  const o = map.rows[table]?.[key];
  if (!o || !Object.hasOwn(map.rows[table],key)) throw Error('Unmapped ownership');
  return o;
}

export function* project(db: DatabaseSync, map: Ownership): Generator<Projected> {
  if (Object.keys(map.rows).some(t => !tables.includes(t as LegacyTable))) throw Error('Unknown manifest table');
  const lookup = db.prepare('SELECT CAST(id AS TEXT) AS id FROM tickets WHERE local_id=? COLLATE BINARY');
  const blocker = db.prepare('SELECT local_id FROM blockers WHERE id=?');
  const contract = db.prepare('SELECT id FROM amc WHERE id=?');
  contract.setReadBigInts(true);
  const seenTicketLocalIds = new Set<string>();
  const seenBranchWorkOrders = new Set<string>();
  const seenBranchReports = new Set<string>();

  for (const table of tables) {
    const stmt = db.prepare('SELECT * FROM '+table+' ORDER BY id');
    stmt.setReadBigInts(true);
    let count = 0;
    for (const input of stmt.iterate()) {
      const key = id.parse(String(input.id));
      const o = owner(map,table,key);
      const sameOwner = (parent: LegacyTable, ref: string) => {
        const p = owner(map,parent,ref);
        if (p.branch !== o.branch || p.tenant !== o.tenant) throw Error('Cross-branch reference');
      };
      const raw: Row = {}, values: Row = { branchId:o.branch };
      for (const [column, rule] of Object.entries(legacyMap[table].columns)) {
        const v = input[column];
        if ((v === null && rule.required) || (v !== null && typeof v !== (rule.kind === 'integer' ? 'bigint':'string'))) throw Error('Source type mismatch');
        let s = v === null ? null : String(v);
        raw[column] = s;
        const limit = lengths[table+'.'+column];
        if (limit && s !== null && [...s].length > limit) throw Error('Target field overflow');
        if (rule.kind === 'date' || rule.kind === 'instant') {
          values[rule.field+'Source'] = s;
          if (!s && rule.required && !(table === 'amc' && column === 'end_date')) throw Error('Missing required date');
          s = !s ? null : rule.kind === 'date' ? calendar(s) : instant(s);
        } else if (rule.kind === 'digest' && s !== null) {
          if (!s.length) throw Error('Empty feedback token');
          s = digest(s);
        }
        values[rule.field] = s;
      }
      if (table === 'tickets') {
        const lid = values.localId ?? '';
        if (seenTicketLocalIds.has(lid)) throw Error('Duplicate ticket local_id');
        seenTicketLocalIds.add(lid);
        if (values.zohoRecordId) {
          const woKey = o.branch + ':' + values.zohoRecordId;
          if (seenBranchWorkOrders.has(woKey)) throw Error('Duplicate zoho_record_id in branch');
          seenBranchWorkOrders.add(woKey);
        }
      }
      if (table === 'fsm_feedback' && values.reportId) {
        const repKey = o.branch + ':' + values.reportId;
        if (seenBranchReports.has(repKey)) throw Error('Duplicate fsm_feedback report_id in branch');
        seenBranchReports.add(repKey);
      }
      if (!['tickets','amc','deleted_tickets'].includes(table)) {
        values.ticketId = null;
        if (raw.local_id) {
          const parent = lookup.get(raw.local_id);
          if (!parent) throw Error('Unresolved ticket reference');
          sameOwner('tickets',String(parent.id));
          values.ticketId = String(parent.id);
        } else if (['visits','feedback','blockers'].includes(table)) throw Error('Missing ticket reference');
      }
      if (table === 'visits' && raw.blocker_id !== null) {
        if (blocker.get(raw.blocker_id)?.local_id !== raw.local_id) throw Error('Visit/blocker mismatch');
        sameOwner('blockers',raw.blocker_id);
      }
      if (table === 'amc') values.kind = 'AMC';
      if (table === 'tickets') {
        values.contractId = null;
        if (raw.amc_id) {
          const ref = id.parse(raw.amc_id);
          if (!contract.get(ref)) throw Error('Unresolved AMC');
          sameOwner('amc',ref);
          values.contractId = ref;
        }
      }
      count++;
      yield {table,id:key,tenant:o.tenant,branch:o.branch,values,sourceHash:hashRow(raw),targetHash:hashRow(values)};
    }
    if (count !== Object.keys(map.rows[table] ?? {}).length) throw Error('Manifest has absent rows');
  }
}

function incrementBucket(target: Record<string, number>, key: string | null) {
  const k = key === null || key === '' ? '(unset)' : key;
  target[k] = (target[k] ?? 0) + 1;
}

export function analyzeSource(
  db: DatabaseSync,
  map: Ownership,
  options?: { allowQuarantine?: boolean },
): { projected: Projected[]; summary: DryRunSummary } {
  if (Object.keys(map.rows).some(t => !tables.includes(t as LegacyTable))) throw Error('Unknown manifest table');
  const lookup = db.prepare('SELECT CAST(id AS TEXT) AS id FROM tickets WHERE local_id=? COLLATE BINARY');
  const blocker = db.prepare('SELECT local_id FROM blockers WHERE id=?');
  const contract = db.prepare('SELECT id FROM amc WHERE id=?');
  contract.setReadBigInts(true);

  const counts: Record<string, number> = {};
  const quarantined: QuarantinedRow[] = [];
  const projected: Projected[] = [];
  const tableHashesMap: Record<string, string[]> = {};
  const dupBuckets = new Map<string, { table: LegacyTable; field: string; value: string; count: number }>();

  const trackDuplicate = (table: LegacyTable, field: string, value: string | null) => {
    if (!value) return;
    const key = `${table}:${field}:${value}`;
    const existing = dupBuckets.get(key);
    if (existing) existing.count++;
    else dupBuckets.set(key, { table, field, value, count: 1 });
  };

  const statusDistributions = {
    ticketsLocalStatus: {} as Record<string, number>,
    ticketsZohoStatus: {} as Record<string, number>,
    visitsOutcome: {} as Record<string, number>,
    blockersStatus: {} as Record<string, number>,
    amcStatus: {} as Record<string, number>,
  };

  for (const table of tables) {
    counts[table] = 0;
    tableHashesMap[table] = [];
    const stmt = db.prepare('SELECT * FROM '+table+' ORDER BY id');
    stmt.setReadBigInts(true);
    for (const input of stmt.iterate()) {
      const key = id.parse(String(input.id));
      const raw: Row = {};
      for (const [column, rule] of Object.entries(legacyMap[table].columns)) {
        const v = input[column];
        if ((v === null && rule.required) || (v !== null && typeof v !== (rule.kind === 'integer' ? 'bigint':'string'))) {
          throw Error('Source type mismatch');
        }
        raw[column] = v === null ? null : String(v);
      }
      const sourceHash = hashRow(raw);
      const o = map.rows[table]?.[key];
      if (!o || !Object.hasOwn(map.rows[table], key)) {
        if (!options?.allowQuarantine) throw Error('Unmapped ownership');
        quarantined.push({ table, sourceId: key, reason: 'missing_ownership', recordHash: sourceHash, branchId: null });
        continue;
      }

      try {
        const sameOwner = (parent: LegacyTable, ref: string) => {
          const p = owner(map, parent, ref);
          if (p.branch !== o.branch || p.tenant !== o.tenant) throw Error('Cross-branch reference');
        };
        const values: Row = { branchId: o.branch };
        for (const [column, rule] of Object.entries(legacyMap[table].columns)) {
          let s = raw[column];
          const limit = lengths[table+'.'+column];
          if (limit && s !== null && [...s].length > limit) throw Error('Target field overflow');
          if (rule.kind === 'date' || rule.kind === 'instant') {
            values[rule.field+'Source'] = s;
            if (!s && rule.required && !(table === 'amc' && column === 'end_date')) throw Error('Missing required date');
            s = !s ? null : rule.kind === 'date' ? calendar(s) : instant(s);
          } else if (rule.kind === 'digest' && s !== null) {
            if (!s.length) throw Error('Empty feedback token');
            s = digest(s);
          }
          values[rule.field] = s;
        }
        if (!['tickets','amc','deleted_tickets'].includes(table)) {
          values.ticketId = null;
          if (raw.local_id) {
            const parent = lookup.get(raw.local_id);
            if (!parent) throw Error('Unresolved ticket reference');
            sameOwner('tickets', String(parent.id));
            values.ticketId = String(parent.id);
          } else if (['visits','feedback','blockers'].includes(table)) throw Error('Missing ticket reference');
        }
        if (table === 'visits' && raw.blocker_id !== null) {
          if (blocker.get(raw.blocker_id)?.local_id !== raw.local_id) throw Error('Visit/blocker mismatch');
          sameOwner('blockers', raw.blocker_id);
        }
        if (table === 'amc') values.kind = 'AMC';
        if (table === 'tickets') {
          values.contractId = null;
          if (raw.amc_id) {
            const ref = id.parse(raw.amc_id);
            if (!contract.get(ref)) throw Error('Unresolved AMC');
            sameOwner('amc', ref);
            values.contractId = ref;
          }
          trackDuplicate('tickets', 'local_id', values.localId);
          trackDuplicate('tickets', 'branch:zoho_record_id', values.zohoRecordId ? `${o.branch}:${values.zohoRecordId}` : null);
          incrementBucket(statusDistributions.ticketsLocalStatus, values.localStatus);
          incrementBucket(statusDistributions.ticketsZohoStatus, values.zohoStatus);
        } else if (table === 'visits') {
          incrementBucket(statusDistributions.visitsOutcome, values.outcome);
        } else if (table === 'blockers') {
          incrementBucket(statusDistributions.blockersStatus, values.status);
        } else if (table === 'amc') {
          incrementBucket(statusDistributions.amcStatus, values.status);
        } else if (table === 'fsm_feedback') {
          trackDuplicate('fsm_feedback', 'branch:report_id', values.reportId ? `${o.branch}:${values.reportId}` : null);
        }

        const targetHash = hashRow(values);
        counts[table]++;
        tableHashesMap[table].push(`${key}:${sourceHash}:${targetHash}`);
        projected.push({ table, id: key, tenant: o.tenant, branch: o.branch, values, sourceHash, targetHash });
      } catch (err) {
        if (!options?.allowQuarantine) throw err;
        const reason = err instanceof Error ? err.message : 'validation_failed';
        quarantined.push({ table, sourceId: key, reason, recordHash: sourceHash, branchId: o.branch });
      }
    }
  }

  const tableHashes: Record<string, string> = {};
  for (const table of tables) {
    tableHashes[table] = digest(tableHashesMap[table].join('\n'));
  }

  return {
    projected,
    summary: {
      source: map.source,
      counts,
      quarantinedCount: quarantined.length,
      quarantined,
      duplicates: [...dupBuckets.values()].filter(d => d.count > 1),
      statusDistributions,
      tableHashes,
    },
  };
}
