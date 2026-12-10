/** Indian mobile & India geographic validation helpers. */

export const MOBILE_RE = /^[6-9]\d{9}$/;
export const PINCODE_RE = /^[1-9]\d{5}$/;
export const INDIA_LAT_RANGE = [6, 38] as const;
export const INDIA_LNG_RANGE = [68, 98] as const;
export const GEOFENCE_RANGE = [50, 2000] as const;
export const GEOFENCE_DEFAULT = 200;

/**
 * "+91 98765-43210", "098765 43210" or "919876543210" -> "9876543210".
 * Non-mobile strings are returned trimmed (max 20 chars) so callers can validate with isValidMobile().
 */
export function normalizePhone(value: unknown): string {
  if (value === null || value === undefined) return '';
  const text = String(value).trim();
  if (!text) return '';

  let digits = text.replace(/\D+/g, '');
  if (digits.length === 12 && digits.startsWith('91')) digits = digits.slice(2);
  else if (digits.length === 11 && digits.startsWith('0')) digits = digits.slice(1);

  return MOBILE_RE.test(digits) ? digits : text.slice(0, 20);
}

export function isValidMobile(value: string | null | undefined): boolean {
  return Boolean(value && MOBILE_RE.test(value));
}

export function isValidIndianPin(value: string | null | undefined): boolean {
  return Boolean(value && PINCODE_RE.test(value.replace(/\s+/g, '')));
}

export function isValidIndiaCoordinates(lat: number, lng: number): boolean {
  return (
    Number.isFinite(lat) &&
    Number.isFinite(lng) &&
    lat >= INDIA_LAT_RANGE[0] &&
    lat <= INDIA_LAT_RANGE[1] &&
    lng >= INDIA_LNG_RANGE[0] &&
    lng <= INDIA_LNG_RANGE[1]
  );
}

/** Parse pasted "30.3165, 78.0322" coordinates into { lat, lng }. */
export function parseGpsCoordinates(input: string): { lat: number; lng: number } | null {
  const m = /^\s*(-?\d+(?:\.\d+)?)\s*[,\s]\s*(-?\d+(?:\.\d+)?)\s*$/.exec(input);
  if (!m) return null;
  const lat = Number(m[1]);
  const lng = Number(m[2]);
  if (!Number.isFinite(lat) || !Number.isFinite(lng)) return null;
  return { lat, lng };
}
