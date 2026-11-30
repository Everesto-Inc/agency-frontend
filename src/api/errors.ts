import type { components } from './schema';

export type ErrorDetail = components['schemas']['ErrorDetail'];

/** Every backend error uses { error: { code, message, request_id, details } }. */
export class ApiError extends Error {
  constructor(public status: number, public code: string, message: string, public requestId?: string | null,
              public details?: Record<string, unknown> | null) {
    super(message);
  }

  static async from(res: Response): Promise<ApiError> {
    let body: unknown;
    try { body = await res.json(); } catch { /* not JSON */ }
    return ApiError.of(res, body);
  }

  /** From a response whose body was already read (openapi-fetch hands the parsed body back as `error`). */
  static of(res: Response, body: unknown): ApiError {
    const b = body as { error?: ErrorDetail & { details?: Record<string, unknown> }; detail?: unknown } | undefined;
    const e = b?.error;
    if (e?.message) return new ApiError(res.status, e.code, validationText(e.details) ?? e.message, e.request_id, e.details);
    // FastAPI validation errors (422) come as { detail: [...] }
    if (Array.isArray(b?.detail)) return new ApiError(res.status, 'VALIDATION', b.detail.map((d: { msg: string }) => d.msg).join(' · '));
    return new ApiError(res.status, 'HTTP_' + res.status, res.statusText || 'Request failed');
  }
}

export const messageOf = (e: unknown) =>
  e instanceof ApiError ? e.message : e instanceof Error ? e.message : 'Something went wrong';

/** "Invalid request" says nothing — say which field and why (e.g. "Email: must have an @-sign"). */
function validationText(details?: Record<string, unknown> | null): string | null {
  const errors = details?.errors;
  if (!Array.isArray(errors) || errors.length === 0) return null;
  return errors.map((x: { loc?: unknown[]; msg?: string }) => {
    const field = String(x.loc?.[x.loc.length - 1] ?? '').replace(/_/g, ' ');
    const msg = (x.msg ?? '').replace(/^value is not a valid email address: /, '').replace(/^Value error, /, '');
    return field ? `${field[0].toUpperCase()}${field.slice(1)}: ${msg}` : msg;
  }).join(' · ');
}
