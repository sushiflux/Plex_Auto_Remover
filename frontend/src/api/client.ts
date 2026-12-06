import { fill } from '../lib/format';
import { getActiveLang, tr } from '../i18n';
import { readNotice, renderNotice, hasNoticeText } from '../lib/notices';
import type { Notice } from '../types';

/** Header every non-GET request must send; the server answers 403 csrf_header_missing without it. */
const CSRF_HEADER = 'X-Requested-With';
const CSRF_VALUE = 'PlexAutoRemover';

/**
 * Typed form of the server's error body `{ code, message, errorId?, details? }`.
 * `status` is 0 when the backend could not be reached at all.
 */
export class ApiError extends Error {
  readonly status: number;
  readonly code: string;
  readonly errorId?: string;
  readonly details?: string;
  readonly retryAfterSeconds?: number;
  /** Request field the error belongs to (camelCase, e.g. plexToken); the form shows the message there. */
  readonly field?: string;
  /** Concrete values of the error (min, max, names...); strings only. */
  readonly params: Record<string, string>;
  /** The failure behind this one (e.g. the Plex call that failed). */
  readonly cause?: Notice;

  constructor(init: {
    status: number;
    code: string;
    message: string;
    errorId?: string;
    details?: string;
    retryAfterSeconds?: number;
    field?: string;
    params?: Record<string, string>;
    cause?: Notice;
  }) {
    super(init.message);
    this.name = 'ApiError';
    this.status = init.status;
    this.code = init.code;
    this.errorId = init.errorId;
    this.details = init.details;
    this.retryAfterSeconds = init.retryAfterSeconds;
    this.field = init.field;
    this.params = init.params ?? {};
    this.cause = init.cause;
  }

  /** True for the 409 busy locks. */
  get isBusy(): boolean {
    return this.status === 409 && (this.code === 'scan_running' || this.code === 'deletion_running');
  }

  /**
   * Message in the UI language: the app's own text where it can say more than the server (busy locks, network), and
   * for English the translated text of known codes. The German UI shows the server's message as it is.
   */
  get displayMessage(): string {
    const t = tr();
    const override = (t.errors.codes as Record<string, string | undefined>)[this.code];
    if (override) return fill(override, { url: window.location.origin });
    if (getActiveLang() === 'en') {
      // Codes with params and cause are rendered from the notice catalog, so the English text keeps every value.
      const notice: Notice = { code: this.code, message: this.message, params: this.params, cause: this.cause };
      if (hasNoticeText(notice, t)) return renderNotice(notice, 'en', t);
      const en = t.errorsEn[this.code];
      if (en) return en;
    }
    return this.message;
  }
}

interface ErrorBody {
  code?: unknown;
  message?: unknown;
  errorId?: unknown;
  details?: unknown;
  field?: unknown;
  params?: unknown;
  cause?: unknown;
}

async function parseError(res: Response): Promise<ApiError> {
  let body: ErrorBody | null = null;
  let raw = '';
  try {
    raw = await res.text();
    body = JSON.parse(raw) as ErrorBody;
  } catch {
    body = null;
  }
  const retry = Number(res.headers.get('Retry-After'));
  const fallback = `${res.status} ${res.statusText}`.trim();
  const message = typeof body?.message === 'string' && body.message ? body.message : raw.trim().slice(0, 500) || fallback;
  return new ApiError({
    status: res.status,
    code: typeof body?.code === 'string' && body.code ? body.code : `http_${res.status}`,
    message,
    errorId: typeof body?.errorId === 'string' ? body.errorId : undefined,
    details: typeof body?.details === 'string' ? body.details : undefined,
    retryAfterSeconds: Number.isFinite(retry) && retry > 0 ? retry : undefined,
    field: typeof body?.field === 'string' && body.field ? body.field : undefined,
    params: readNotice({ message: '', params: body?.params })?.params,
    cause: readNotice(body?.cause),
  });
}

/**
 * Slot for phase 2: called once when a request answers 401 not_authenticated. It should try POST /api/auth/refresh
 * (single-flight) and return true when a new session exists; the request is then repeated once. When it returns
 * false (or no handler is set) the ApiError is thrown and the app shows the login.
 */
let unauthorizedHandler: (() => Promise<boolean>) | null = null;

export function setUnauthorizedHandler(handler: (() => Promise<boolean>) | null): void {
  unauthorizedHandler = handler;
}

/**
 * Called when a request is refused with 403 password_change_required or two_factor_setup_required: an obligation was
 * put on the running session (e.g. an admin enforced 2FA). The app then reloads the status and shows the forced screen.
 */
let obligationHandler: (() => void) | null = null;

export function setObligationHandler(handler: (() => void) | null): void {
  obligationHandler = handler;
}

function networkError(err: unknown): ApiError {
  return new ApiError({
    status: 0,
    code: 'network_error',
    message: tr().errors.codes.network_error,
    details: err instanceof Error ? `${err.name}: ${err.message}` : String(err),
  });
}

/** File name from a Content-Disposition header (`filename*=UTF-8''x.pdf` or `filename="x.pdf"`), or null. */
function fileNameOf(header: string | null): string | null {
  if (!header) return null;
  const star = /filename\*=UTF-8''([^;]+)/i.exec(header);
  if (star) {
    try {
      return decodeURIComponent(star[1].trim());
    } catch {
      // fall through to the plain form
    }
  }
  const plain = /filename="?([^";]+)"?/i.exec(header);
  return plain ? plain[1].trim() : null;
}

/**
 * GET a file through the same session handling as apiFetch (silent refresh and one repeat on 401), so a download
 * never lands on a raw JSON error page when the access ticket ran out a moment ago.
 */
export async function apiBlob(url: string, retried = false): Promise<{ blob: Blob; fileName: string | null }> {
  let res: Response;
  try {
    res = await fetch(url);
  } catch (err) {
    throw networkError(err);
  }
  if (!res.ok) {
    const error = await parseError(res);
    if (!retried && error.status === 401 && error.code === 'not_authenticated' && unauthorizedHandler && (await unauthorizedHandler())) {
      return apiBlob(url, true);
    }
    throw error;
  }
  return { blob: await res.blob(), fileName: fileNameOf(res.headers.get('Content-Disposition')) };
}

export async function apiFetch<T>(url: string, init: RequestInit = {}, retried = false): Promise<T> {
  const method = (init.method ?? 'GET').toUpperCase();
  const headers = new Headers(init.headers);
  if (method !== 'GET' && method !== 'HEAD') headers.set(CSRF_HEADER, CSRF_VALUE);
  if (init.body !== undefined && !headers.has('Content-Type')) headers.set('Content-Type', 'application/json');

  let res: Response;
  try {
    res = await fetch(url, { ...init, method, headers });
  } catch (err) {
    throw networkError(err);
  }
  if (!res.ok) {
    const error = await parseError(res);
    if (!retried && error.status === 401 && error.code === 'not_authenticated' && unauthorizedHandler && (await unauthorizedHandler())) {
      return apiFetch<T>(url, init, true);
    }
    if (error.status === 403 && (error.code === 'password_change_required' || error.code === 'two_factor_setup_required')) obligationHandler?.();
    throw error;
  }
  if (res.status === 204) return undefined as T;
  return (await res.json()) as T;
}

export function postJson<T>(url: string, body: unknown): Promise<T> {
  return apiFetch<T>(url, { method: 'POST', body: JSON.stringify(body) });
}

export function putJson<T>(url: string, body: unknown): Promise<T> {
  return apiFetch<T>(url, { method: 'PUT', body: JSON.stringify(body) });
}

export function deleteReq<T>(url: string): Promise<T> {
  return apiFetch<T>(url, { method: 'DELETE' });
}
