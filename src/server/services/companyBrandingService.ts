import { createHash } from 'node:crypto';
import { z } from 'zod';
import type { PrismaClient } from '../../generated/prisma/client.ts';
import { recordAuditEvent } from '../authorize.ts';
import { BadRequestError } from '../errors.ts';

export type CompanyBranding = {
  companyName: string;
  appName: string;
  shortName: string;
  primaryColor: string;
  address: string;
  phone: string;
  email: string;
  website: string;
  gstin: string;
  cin: string;
  description: string;
};

const DEFAULTS: CompanyBranding = {
  companyName: 'Dreamzcraft Infomatics Pvt. Ltd.',
  appName: 'HelpDesk Pro',
  shortName: 'Dreamzcraft',
  primaryColor: '#0f6e56',
  address: '',
  phone: '',
  email: '',
  website: '',
  gstin: '',
  cin: '',
  description: '',
};

const KEY = (k: keyof CompanyBranding) => `company_${k}`;
const LOGO_KEYS = { light: 'company_logo', dark: 'company_logo_dark' } as const;
export type LogoKind = keyof typeof LOGO_KEYS;

const HEX = /^#[0-9a-fA-F]{6}$/;
const companySchema = z.object({
  companyName: z.string().trim().min(2).max(160),
  appName: z.string().trim().min(2).max(60),
  shortName: z.string().trim().max(40).default(''),
  primaryColor: z.string().trim().regex(HEX, 'Use a hex colour like #0f6e56.'),
  address: z.string().trim().max(500).default(''),
  phone: z.string().trim().max(40).default(''),
  email: z.string().trim().max(160).default(''),
  website: z.string().trim().max(200).default(''),
  gstin: z.string().trim().max(15).default(''),
  cin: z.string().trim().max(21).default(''),
  description: z.string().trim().max(1000).default(''),
});

const LOGO_TYPES: Record<string, string> = {
  'image/png': 'png',
  'image/jpeg': 'jpg',
  'image/webp': 'webp',
  'image/svg+xml': 'svg',
};
const MAX_LOGO_BYTES = 400 * 1024;

async function readSettingsMap(prisma: PrismaClient, keys: string[]): Promise<Map<string, string>> {
  const rows = await prisma.appSetting.findMany({ where: { key: { in: keys } } });
  return new Map(rows.map(r => [r.key, r.value]));
}

export async function getCompanySettings(
  prisma: PrismaClient,
): Promise<CompanyBranding & { logoVersion: string; logoDarkVersion: string }> {
  const keys = (Object.keys(DEFAULTS) as (keyof CompanyBranding)[]).map(KEY);
  const m = await readSettingsMap(prisma, [...keys, LOGO_KEYS.light, LOGO_KEYS.dark]);
  const c: CompanyBranding = { ...DEFAULTS };
  for (const k of Object.keys(DEFAULTS) as (keyof CompanyBranding)[]) {
    const v = m.get(KEY(k));
    if (v !== undefined) c[k] = v;
  }
  if (!HEX.test(c.primaryColor)) c.primaryColor = DEFAULTS.primaryColor;
  const ver = (v?: string) => (v ? createHash('sha1').update(v).digest('hex').slice(0, 10) : '');
  return {
    ...c,
    logoVersion: ver(m.get(LOGO_KEYS.light)),
    logoDarkVersion: ver(m.get(LOGO_KEYS.dark)),
  };
}

export async function getPublicBranding(prisma: PrismaClient) {
  const c = await getCompanySettings(prisma);
  const url = (kind: LogoKind, v: string) => (v ? `/api/public/branding/logo/${kind}?v=${v}` : null);
  return {
    email: c.email,
    appName: c.appName,
    companyName: c.companyName,
    shortName: c.shortName,
    primaryColor: c.primaryColor,
    logo: url('light', c.logoVersion),
    logoDark: url('dark', c.logoDarkVersion) ?? url('light', c.logoVersion),
  };
}

export async function saveCompanySettings(
  prisma: PrismaClient,
  raw: unknown,
  actorRef: string,
  branchId: bigint,
) {
  const parsed = companySchema.safeParse(raw ?? {});
  if (!parsed.success) {
    throw new BadRequestError(parsed.error.issues[0]?.message ?? 'Invalid company settings');
  }
  const v = parsed.data;
  if (v.gstin && !/^[0-9]{2}[A-Z0-9]{10}[0-9A-Z]{3}$/i.test(v.gstin)) {
    throw new BadRequestError('GSTIN must be 15 characters (e.g. 05AAACD1234E1Z5).');
  }
  if (v.email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v.email)) {
    throw new BadRequestError('Invalid company email address.');
  }
  if (v.website && !/^(https?:\/\/)?[^\s/]+\.[^\s]+$/i.test(v.website)) {
    throw new BadRequestError('Invalid website URL.');
  }

  await prisma.$transaction(async tx => {
    for (const k of Object.keys(DEFAULTS) as (keyof CompanyBranding)[]) {
      const value = k === 'gstin' ? v.gstin.toUpperCase() : String(v[k]);
      await tx.appSetting.upsert({
        where: { key: KEY(k) },
        create: { key: KEY(k), value },
        update: { value },
      });
    }
    await recordAuditEvent(tx as unknown as PrismaClient, {
      branchId,
      actorRef,
      action: 'settings.company_updated',
      subjectRef: 'app_setting:company',
      outcome: 'succeeded',
      metadata: { companyName: v.companyName, appName: v.appName, primaryColor: v.primaryColor },
    });
  });

  return getCompanySettings(prisma);
}

export async function saveCompanyLogo(
  prisma: PrismaClient,
  kind: string,
  raw: unknown,
  actorRef: string,
  branchId: bigint,
) {
  if (kind !== 'light' && kind !== 'dark') {
    throw new BadRequestError('Logo kind must be light or dark.');
  }
  const dataUrl = (raw as { dataUrl?: unknown } | null)?.dataUrl;
  const key = LOGO_KEYS[kind];

  if (dataUrl === null) {
    await prisma.appSetting.deleteMany({ where: { key } });
    await recordAuditEvent(prisma, {
      branchId,
      actorRef,
      action: 'settings.company_logo_removed',
      subjectRef: `app_setting:${key}`,
      outcome: 'succeeded',
    });
    return getPublicBranding(prisma);
  }

  const m = typeof dataUrl === 'string'
    ? dataUrl.match(/^data:([a-z+/]+);base64,([A-Za-z0-9+/=]+)$/)
    : null;
  if (!m || !LOGO_TYPES[m[1]!]) {
    throw new BadRequestError('Choose a PNG, JPG, WebP or SVG image.');
  }
  const bytes = Buffer.from(m[2]!, 'base64');
  if (bytes.length > MAX_LOGO_BYTES) {
    throw new BadRequestError('The logo must be under 400 KB.');
  }
  if (m[1] === 'image/svg+xml' && /<script|on\w+\s*=|javascript:|<foreignObject/i.test(bytes.toString('utf8'))) {
    throw new BadRequestError('This SVG contains disallowed script content. Use a PNG or a clean SVG.');
  }

  await prisma.appSetting.upsert({
    where: { key },
    create: { key, value: dataUrl as string },
    update: { value: dataUrl as string },
  });
  await recordAuditEvent(prisma, {
    branchId,
    actorRef,
    action: 'settings.company_logo_updated',
    subjectRef: `app_setting:${key}`,
    outcome: 'succeeded',
    metadata: { mimeType: m[1], sizeBytes: bytes.length },
  });
  return getPublicBranding(prisma);
}

export async function getCompanyLogoImage(prisma: PrismaClient, kind: string) {
  if (kind !== 'light' && kind !== 'dark') return null;
  const row = await prisma.appSetting.findUnique({ where: { key: LOGO_KEYS[kind] } });
  const parts = row?.value?.match(/^data:([a-z+/]+);base64,(.+)$/);
  return parts ? { type: parts[1]!, bytes: Buffer.from(parts[2]!, 'base64') } : null;
}
