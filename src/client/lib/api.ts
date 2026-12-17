export class ApiError extends Error {
  status: number;
  payload: Record<string, unknown> | null;

  constructor(status: number, message: string, payload: Record<string, unknown> | null = null) {
    super(message);
    this.status = status;
    this.payload = payload;
  }
}

export type RequestContext = {
  token: string | null;
  branchId: string | null;
  onUnauthorized?: () => void;
};

export async function apiFetch<T = Record<string, unknown>>(
  ctx: RequestContext,
  path: string,
  init: RequestInit = {},
  timeoutMs = 15_000,
): Promise<T> {
  const headers = new Headers(init.headers ?? {});
  if (ctx.token && !headers.has('Authorization')) {
    headers.set('Authorization', `Bearer ${ctx.token}`);
  }
  if (ctx.branchId && !headers.has('X-Branch-Id')) {
    headers.set('X-Branch-Id', ctx.branchId);
  }
  if (init.body && !(init.body instanceof FormData) && !headers.has('Content-Type')) {
    headers.set('Content-Type', 'application/json');
  }

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  let res: Response;
  try {
    res = await fetch(path, { ...init, headers, signal: init.signal ?? controller.signal });
  } catch (err) {
    const isAbort = err instanceof DOMException && err.name === 'AbortError';
    throw new ApiError(503, isAbort ? 'Request timed out. Please retry.' : 'Backend service unavailable. Please retry.');
  } finally {
    clearTimeout(timer);
  }
  const text = await res.text();
  let json: unknown = null;
  if (text) {
    try {
      json = JSON.parse(text);
    } catch {
      json = null;
    }
  }

  if (res.status === 401 && ctx.onUnauthorized) {
    ctx.onUnauthorized();
  }

  if (!res.ok) {
    const obj = json && typeof json === 'object' && !Array.isArray(json) ? (json as Record<string, unknown>) : null;
    const msg = (obj && typeof obj.error === 'string' && obj.error) || `HTTP ${res.status}`;
    throw new ApiError(res.status, msg, obj);
  }

  return (json ?? {}) as T;
}

export async function apiDownloadBlob(ctx: RequestContext, path: string, filename: string): Promise<void> {
  const headers = new Headers();
  if (ctx.token) headers.set('Authorization', `Bearer ${ctx.token}`);
  if (ctx.branchId) headers.set('X-Branch-Id', ctx.branchId);
  const res = await fetch(path, { headers });
  if (res.status === 401 && ctx.onUnauthorized) ctx.onUnauthorized();
  if (!res.ok) throw new ApiError(res.status, `Download failed (HTTP ${res.status})`);
  const blob = await res.blob();
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
}

export async function apiPreviewBlob(ctx: RequestContext, path: string): Promise<void> {
  const headers = new Headers();
  if (ctx.token) headers.set('Authorization', `Bearer ${ctx.token}`);
  if (ctx.branchId) headers.set('X-Branch-Id', ctx.branchId);
  const res = await fetch(path, { headers });
  if (res.status === 401 && ctx.onUnauthorized) ctx.onUnauthorized();
  if (!res.ok) throw new ApiError(res.status, `Preview failed (HTTP ${res.status})`);
  const blob = await res.blob();
  const url = URL.createObjectURL(blob);
  window.open(url, '_blank', 'noopener,noreferrer');
  setTimeout(() => URL.revokeObjectURL(url), 60_000);
}

export function todayIstDate(): string {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Kolkata',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(new Date());
}
