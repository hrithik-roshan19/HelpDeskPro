import type { PrismaClient } from '../../generated/prisma/client.ts';
import { BadRequestError, ConflictError, NotFoundError } from '../errors.ts';

export type OptionUsageSpec = {
  table: string;
  column: string;
  label: string;
};

export type EditableListDef = {
  label: string;
  module: string;
  help: string;
  maxLength: number;
  starting: readonly string[];
  locked: Record<string, string>;
  usage: OptionUsageSpec[];
};

export const EDITABLE_LISTS: Record<string, EditableListDef> = {
  ticketSources: {
    label: 'Ticket Source',
    module: 'Tickets',
    help: 'Where a call came from.',
    maxLength: 32,
    starting: ['Phone', 'Email', 'WhatsApp', 'Portal', 'Walk-in', 'Field'],
    locked: {},
    usage: [{ table: 'Ticket', column: 'source', label: 'tickets' }],
  },
  resolutionTypes: {
    label: 'Resolution Type',
    module: 'Tickets',
    help: 'How a ticket was resolved.',
    maxLength: 40,
    starting: ['Fixed on Call', 'Site Visit Completed', 'Part Replaced', 'Customer Cancelled', 'Duplicate', 'No Fault Found'],
    locked: {},
    usage: [{ table: 'Ticket', column: 'resolution_type', label: 'tickets' }],
  },
  callTypes: {
    label: 'Call Type',
    module: 'Call Planner',
    help: 'Kind of site visit.',
    maxLength: 32,
    starting: ['Complaint', 'AMC PM', 'Installation', 'Warranty', 'Inspection', 'Ad-hoc'],
    locked: {
      Complaint: 'A Complaint visit must come from a ticket.',
      Warranty: 'A Warranty visit is free under warranty.',
    },
    usage: [{ table: 'ServiceCall', column: 'call_type', label: 'service calls' }],
  },
  chargeLineTypes: {
    label: 'Charge Type',
    module: 'Call Planner',
    help: 'Lines on a call\'s charges and on the Rate Card.',
    maxLength: 32,
    starting: ['Visit charge', 'Labour', 'Spare', 'Travel', 'Discount', 'Other'],
    locked: {
      'Visit charge': 'Copied from the ticket\'s service charge.',
      Discount: 'Taken off the total, not added.',
    },
    usage: [
      { table: 'ServiceChargeLine', column: 'line_type', label: 'charge lines' },
      { table: 'ChargeRate', column: 'line_type', label: 'Rate Card rows' },
    ],
  },
  approvalMethods: {
    label: 'Approval Method',
    module: 'Call Planner',
    help: 'How the customer approved the charges.',
    maxLength: 32,
    starting: ['WhatsApp', 'Email', 'Phone', 'Signed Quote', 'PO'],
    locked: {},
    usage: [{ table: 'ServiceCall', column: 'approval_method', label: 'service calls' }],
  },
  rateUnits: {
    label: 'Rate Unit',
    module: 'Call Planner',
    help: 'Unit of a Rate Card rate.',
    maxLength: 32,
    starting: ['per visit', 'per hour', 'per km', 'per item', 'lump sum'],
    locked: {},
    usage: [{ table: 'ChargeRate', column: 'unit', label: 'Rate Card rows' }],
  },
  chargeTypes: {
    label: 'Charge Type',
    module: 'Call Planner',
    help: 'Charge mode for chargeable service calls.',
    maxLength: 40,
    starting: ['Visit charge', 'Quoted'],
    locked: { 'Visit charge': 'Default visit charge type.' },
    usage: [{ table: 'ServiceCall', column: 'charge_type', label: 'service calls' }],
  },
  assetCategories: {
    label: 'Asset Category',
    module: 'Assets',
    help: 'Used by assets and skills.',
    maxLength: 40,
    starting: ['CCTV', 'Fire Alarm', 'Network', 'Access Control', 'PA', 'AV', 'Server/IT', 'Other'],
    locked: {},
    usage: [
      { table: 'Asset', column: 'category', label: 'assets' },
      { table: 'skills', column: 'category', label: 'skills' },
    ],
  },
  assetStatuses: {
    label: 'Asset Status',
    module: 'Assets',
    help: 'Condition of an installed asset.',
    maxLength: 24,
    starting: ['Active', 'Inactive', 'Replaced', 'Scrapped'],
    locked: {
      Active: 'Default for new assets.',
      Replaced: 'Left out of AMC asset linking.',
      Scrapped: 'Left out of AMC asset linking.',
    },
    usage: [{ table: 'Asset', column: 'status', label: 'assets' }],
  },
  amcContractTypes: {
    label: 'AMC Contract Type',
    module: 'AMC',
    help: 'Kind of AMC contract.',
    maxLength: 40,
    starting: ['Comprehensive', 'Non-Comprehensive', 'Labour only'],
    locked: {
      'Labour only': 'A Labour only contract cannot cover parts.',
    },
    usage: [{ table: 'Contract', column: 'kind', label: 'AMC contracts' }],
  },
  engineerStatuses: {
    label: 'Engineer Status',
    module: 'Engineers',
    help: 'Availability of an engineer.',
    maxLength: 24,
    starting: ['Active', 'Inactive', 'On Leave', 'Left'],
    locked: {
      Active: 'Only Active engineers get jobs.',
      Left: 'Left engineers are hidden from dispatch.',
    },
    usage: [{ table: 'Engineer', column: 'status', label: 'engineers' }],
  },
  states: {
    label: 'State',
    module: 'Sites',
    help: 'State in a site address.',
    maxLength: 60,
    starting: [
      'Delhi', 'Haryana', 'Himachal Pradesh', 'Jammu and Kashmir', 'Maharashtra',
      'Punjab', 'Rajasthan', 'Uttar Pradesh', 'Uttarakhand', 'Other',
    ],
    locked: {},
    usage: [{ table: 'Site', column: 'state', label: 'sites' }],
  },
};

export type ListKey = keyof typeof EDITABLE_LISTS;

export const FIXED_LISTS: Record<string, { label: string; module: string; values: readonly string[]; reason: string }> = {
  priorities: { label: 'Priority', module: 'Tickets', values: ['P1', 'P2', 'P3', 'P4'], reason: 'SLA times are set per priority.' },
  ticketStatuses: {
    label: 'Ticket Status',
    module: 'Tickets',
    values: ['New', 'Acknowledged', 'In Progress', 'Visit Required', 'On Hold: Customer', 'On Hold: Material', 'Resolved', 'Closed', 'Cancelled'],
    reason: 'The ticket workflow (SLA, permanent closure Q12).',
  },
  coverages: { label: 'Coverage', module: 'Tickets', values: ['Warranty', 'AMC', 'Chargeable'], reason: 'Decides free or chargeable work.' },
  slaStatuses: { label: 'SLA Status', module: 'Tickets', values: ['On Track', 'At Risk', 'Breached', 'Paused', 'Met'], reason: 'Worked out by the Mon-Sat IST SLA clock.' },
  callStatuses: {
    label: 'Call Status',
    module: 'Call Planner',
    values: ['Planned', 'Assigned', 'In Progress', 'Awaiting Material', 'Completed', 'Cancelled'],
    reason: 'The call workflow (dispatch, approval, billing).',
  },
  approvalStatuses: { label: 'Approval Status', module: 'Call Planner', values: ['Pending', 'Approved', 'Rejected', 'Not Required'], reason: 'Work cannot start until Approved.' },
  invoiceStatuses: { label: 'Invoice Status', module: 'Call Planner', values: ['Unbilled', 'Billed', 'Paid', 'Waived'], reason: 'Billing rules.' },
  customerStatuses: { label: 'Customer Status', module: 'Customers', values: ['Active', 'Blocked'], reason: 'Comes from ERPNext (Disabled = Blocked).' },
};

export function isValidListKey(k: string): k is ListKey {
  return Object.prototype.hasOwnProperty.call(EDITABLE_LISTS, k);
}

let seededOnce = false;

export async function ensureSelectOptionsSeeded(prisma: PrismaClient): Promise<void> {
  if (seededOnce) {
    const count = await prisma.selectOption.count();
    if (count > 0) return;
  }

  const rows: Array<{ listKey: string; value: string; sortOrder: number; isHidden: boolean; isLocked: boolean }> = [];
  for (const [listKey, def] of Object.entries(EDITABLE_LISTS)) {
    def.starting.forEach((value, idx) => {
      rows.push({
        listKey,
        value,
        sortOrder: idx + 1,
        isHidden: false,
        isLocked: Boolean(def.locked[value]),
      });
    });
  }

  await prisma.selectOption.createMany({
    data: rows,
    skipDuplicates: true,
  });
  seededOnce = true;
}

async function countOptionUsage(prisma: PrismaClient, def: EditableListDef, value: string): Promise<number> {
  let total = 0;
  for (const u of def.usage) {
    const sql = `SELECT COUNT(*)::int AS cnt FROM "${u.table}" WHERE "${u.column}" = $1`;
    const rows = await prisma.$queryRawUnsafe<Array<{ cnt: number }>>(sql, value);
    total += Number(rows[0]?.cnt ?? 0);
  }
  return total;
}

export async function getOptionsSnapshot(prisma: PrismaClient) {
  await ensureSelectOptionsSeeded(prisma);
  const allRows = await prisma.selectOption.findMany({
    orderBy: [{ listKey: 'asc' }, { sortOrder: 'asc' }, { id: 'asc' }],
  });

  const editable: Record<string, { visible: string[]; all: string[]; defaultValue: string }> = {};
  for (const [listKey, def] of Object.entries(EDITABLE_LISTS)) {
    const rows = allRows.filter(r => r.listKey === listKey);
    const visible = rows.filter(r => !r.isHidden).map(r => r.value);
    const all = rows.map(r => r.value);
    editable[listKey] = {
      visible,
      all,
      defaultValue: visible[0] ?? def.starting[0] ?? '',
    };
  }

  return { editable, fixed: FIXED_LISTS };
}

export async function listAdminOptions(prisma: PrismaClient) {
  await ensureSelectOptionsSeeded(prisma);
  const rows = await prisma.selectOption.findMany({
    orderBy: [{ listKey: 'asc' }, { sortOrder: 'asc' }, { id: 'asc' }],
  });

  const lists = await Promise.all(
    Object.entries(EDITABLE_LISTS).map(async ([listKey, def]) => {
      const listRows = rows.filter(r => r.listKey === listKey);
      const items = await Promise.all(
        listRows.map(async r => ({
          id: r.id,
          listKey: r.listKey,
          value: r.value,
          sortOrder: r.sortOrder,
          isHidden: r.isHidden,
          isLocked: r.isLocked,
          lockReason: def.locked[r.value] ?? null,
          usedCount: await countOptionUsage(prisma, def, r.value),
        })),
      );
      return {
        listKey,
        label: def.label,
        module: def.module,
        help: def.help,
        maxLength: def.maxLength,
        items,
      };
    }),
  );

  return {
    lists,
    fixed: Object.entries(FIXED_LISTS).map(([key, v]) => ({ key, ...v })),
  };
}

export async function addSelectOption(prisma: PrismaClient, listKey: string, rawValue: string) {
  if (!isValidListKey(listKey)) throw new BadRequestError(`Unknown option list '${listKey}'`);
  await ensureSelectOptionsSeeded(prisma);
  const def = EDITABLE_LISTS[listKey];
  const value = rawValue.trim();
  if (!value) throw new BadRequestError('Option value is required');
  if (value.length > def.maxLength) {
    throw new BadRequestError(`Value must be at most ${def.maxLength} characters`);
  }

  const existing = await prisma.selectOption.findFirst({
    where: { listKey, value: { equals: value, mode: 'insensitive' } },
  });
  if (existing) {
    throw new ConflictError(`'${value}' already exists in ${def.label}`);
  }

  const maxOrder = await prisma.selectOption.aggregate({
    where: { listKey },
    _max: { sortOrder: true },
  });

  return prisma.selectOption.create({
    data: {
      listKey,
      value,
      sortOrder: (maxOrder._max.sortOrder ?? 0) + 1,
      isHidden: false,
      isLocked: false,
    },
  });
}

export async function updateSelectOption(
  prisma: PrismaClient,
  id: bigint,
  patch: { value?: string; isHidden?: boolean },
) {
  await ensureSelectOptionsSeeded(prisma);
  const existing = await prisma.selectOption.findUnique({ where: { id } });
  if (!existing) throw new NotFoundError('Dropdown option not found');
  if (!isValidListKey(existing.listKey)) throw new BadRequestError('Invalid option list');
  const def = EDITABLE_LISTS[existing.listKey];

  const nextValue = patch.value !== undefined ? patch.value.trim() : existing.value;
  if (patch.value !== undefined && nextValue !== existing.value) {
    if (existing.isLocked) {
      throw new ConflictError(`'${existing.value}' is locked by business rules and cannot be renamed`);
    }
    if (!nextValue) throw new BadRequestError('Option value cannot be empty');
    if (nextValue.length > def.maxLength) {
      throw new BadRequestError(`Value must be at most ${def.maxLength} characters`);
    }
    const dup = await prisma.selectOption.findFirst({
      where: {
        listKey: existing.listKey,
        id: { not: existing.id },
        value: { equals: nextValue, mode: 'insensitive' },
      },
    });
    if (dup) throw new ConflictError(`'${nextValue}' already exists in ${def.label}`);
  }

  if (patch.isHidden === true && existing.isLocked) {
    throw new ConflictError(`'${existing.value}' is locked by business rules and cannot be hidden`);
  }

  return prisma.$transaction(async tx => {
    const updated = await tx.selectOption.update({
      where: { id: existing.id },
      data: {
        ...(patch.value !== undefined ? { value: nextValue } : {}),
        ...(patch.isHidden !== undefined ? { isHidden: patch.isHidden } : {}),
      },
    });

    if (patch.value !== undefined && nextValue !== existing.value) {
      for (const u of def.usage) {
        const sql = `UPDATE "${u.table}" SET "${u.column}" = $1 WHERE "${u.column}" = $2`;
        await tx.$executeRawUnsafe(sql, nextValue, existing.value);
      }
    }

    return updated;
  });
}

export async function reorderSelectOptions(prisma: PrismaClient, listKey: string, orderedIds: bigint[]) {
  if (!isValidListKey(listKey)) throw new BadRequestError(`Unknown option list '${listKey}'`);
  await ensureSelectOptionsSeeded(prisma);
  await prisma.$transaction(
    orderedIds.map((id, idx) =>
      prisma.selectOption.updateMany({
        where: { id, listKey },
        data: { sortOrder: idx + 1 },
      }),
    ),
  );
  return prisma.selectOption.findMany({
    where: { listKey },
    orderBy: [{ sortOrder: 'asc' }, { id: 'asc' }],
  });
}

export async function deleteSelectOption(prisma: PrismaClient, id: bigint) {
  await ensureSelectOptionsSeeded(prisma);
  const existing = await prisma.selectOption.findUnique({ where: { id } });
  if (!existing) throw new NotFoundError('Dropdown option not found');
  if (existing.isLocked) {
    throw new ConflictError(`'${existing.value}' is locked by business rules and cannot be deleted`);
  }
  const def = EDITABLE_LISTS[existing.listKey];
  if (def) {
    const used = await countOptionUsage(prisma, def, existing.value);
    if (used > 0) {
      throw new ConflictError(`'${existing.value}' is used in ${used} record(s); hide it instead of deleting`);
    }
  }
  await prisma.selectOption.delete({ where: { id: existing.id } });
  return { deleted: true };
}
