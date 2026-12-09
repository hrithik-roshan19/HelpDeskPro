import { Prisma, type PrismaClient } from '../../generated/prisma/client.ts';

export type SequenceEntity = 'ticket' | 'site' | 'asset' | 'amc';

export type SequenceClient = PrismaClient | Prisma.TransactionClient;

const IST_FORMATTER = new Intl.DateTimeFormat('en-CA', {
  timeZone: 'Asia/Kolkata',
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
});

export function getIstYearMonth(now: Date = new Date()): { yyyy: string; yy: string; mm: string } {
  const parts = IST_FORMATTER.formatToParts(now);
  const yyyy = parts.find(p => p.type === 'year')?.value;
  const mm = parts.find(p => p.type === 'month')?.value;
  if (!yyyy || !mm) {
    throw new Error('Failed to resolve Asia/Kolkata calendar period');
  }
  return { yyyy, yy: yyyy.slice(-2), mm };
}

export function buildSequenceSpec(
  entity: SequenceEntity,
  now: Date = new Date(),
): { scopeKey: string; prefix: string; width: number } {
  const { yyyy, yy, mm } = getIstYearMonth(now);
  switch (entity) {
    case 'ticket':
      return { scopeKey: `TKT-${yy}${mm}`, prefix: `TKT-${yy}${mm}-`, width: 4 };
    case 'site':
      return { scopeKey: 'SITE', prefix: 'SITE-', width: 4 };
    case 'asset':
      return { scopeKey: 'AST', prefix: 'AST-', width: 5 };
    case 'amc':
      return { scopeKey: `AMC-${yyyy}`, prefix: `AMC-${yyyy}-`, width: 3 };
  }
}

export function formatSequenceCode(prefix: string, width: number, value: bigint, strictWidth = false): string {
  const maxForWidth = 10n ** BigInt(width) - 1n;
  if (strictWidth && value > maxForWidth) {
    throw new Error(`Sequence overflow for prefix '${prefix}': ${value.toString()} exceeds ${width} digits`);
  }
  const numStr = value.toString();
  const padded = numStr.length >= width ? numStr : numStr.padStart(width, '0');
  return `${prefix}${padded}`;
}

/**
 * Allocates the next branch-scoped identifier atomically inside PostgreSQL.
 * Uses INSERT ... ON CONFLICT DO UPDATE ... RETURNING so concurrent transactions
 * serialize on the (branch_id, scope_key) row lock and roll back cleanly on abort.
 */
export async function nextSequenceCode(
  tx: SequenceClient,
  branchId: bigint,
  entity: SequenceEntity,
  options?: { now?: Date; strictWidth?: boolean },
): Promise<{ code: string; scopeKey: string; value: bigint }> {
  const { scopeKey, prefix, width } = buildSequenceSpec(entity, options?.now);
  const rows = await tx.$queryRaw<Array<{ last_value: bigint }>>(
    Prisma.sql`
      INSERT INTO "number_sequences" ("branch_id", "scope_key", "last_value", "updated_at")
      VALUES (${branchId}, ${scopeKey}, 1, NOW())
      ON CONFLICT ("branch_id", "scope_key")
      DO UPDATE SET
        "last_value" = "number_sequences"."last_value" + 1,
        "updated_at" = NOW()
      RETURNING "last_value"
    `,
  );
  const value = rows[0]?.last_value;
  if (value === undefined) {
    throw new Error(`Failed to allocate sequence for ${scopeKey}`);
  }
  return {
    code: formatSequenceCode(prefix, width, value, options?.strictWidth ?? false),
    scopeKey,
    value,
  };
}

/**
 * Ensures the sequence counter is at least `minFloor` (e.g., when migrating existing identifiers).
 */
export async function syncSequenceFloor(
  tx: SequenceClient,
  branchId: bigint,
  scopeKey: string,
  minFloor: bigint,
): Promise<void> {
  if (minFloor < 0n) {
    throw new Error('Sequence floor must be non-negative');
  }
  await tx.$executeRaw(
    Prisma.sql`
      INSERT INTO "number_sequences" ("branch_id", "scope_key", "last_value", "updated_at")
      VALUES (${branchId}, ${scopeKey}, ${minFloor}, NOW())
      ON CONFLICT ("branch_id", "scope_key")
      DO UPDATE SET
        "last_value" = GREATEST("number_sequences"."last_value", EXCLUDED."last_value"),
        "updated_at" = NOW()
    `,
  );
}
