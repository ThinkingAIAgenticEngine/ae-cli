/**
 * Shared error types for structured classification by the runner.
 *
 * Why: the runner used to classify errors by substring-matching the message ("token"/"auth"/"403"),
 * which mislabeled permission denials (403) as session-expiry and prompted a useless re-login (F-016/F-018).
 * Producers should throw a typed error so the runner can classify by `instanceof`, not by text.
 */

/**
 * Authenticated-but-forbidden (HTTP 403 / permission or scope denied). NOT an expired session —
 * re-login will not help. The runner surfaces this as `type: 'permission'` and does NOT suggest re-login.
 */
export class PermissionError extends Error {
  constructor(message: string, public readonly code?: string, public readonly hint?: string, public readonly details?: unknown,
    public readonly meta?: Record<string, unknown>) {
    super(message);
    this.name = 'PermissionError';
  }
}

/** A policy check must never fall back to trusting an unverified token. */
export function assertExternalIpAccess(code: unknown): void {
  if (code === 'EXTERNAL_ACCESS_IP_DENIED') {
    throw new PermissionError(
      'This IP address is not allowed for CLI or MCP access.', code,
      'Use an allowed network or ask your administrator to update the IP allowlist in External Access Management.',
    );
  }
  if (code === 'EXTERNAL_ACCESS_IP_UNAVAILABLE') {
    throw new PermissionError(
      'The server could not verify the CLI and MCP IP policy.', code,
      'Retry later. If this persists, ask your administrator to check the IP policy and proxy configuration.',
    );
  }
}

export type ApiErrorType = 'auth' | 'permission' | 'validation' | 'not_found' | 'api';
export type CliErrorType = ApiErrorType | 'config';

export function isApiErrorType(value: unknown): value is ApiErrorType {
  return value === 'auth' || value === 'permission' || value === 'validation'
    || value === 'not_found' || value === 'api';
}

/** Safe structural location for a CLI validation error; never include the rejected value. */
export interface CliValidationLocation {
  segment?: number;
  record?: number;
  field?: string;
}

export interface CliValidationErrorOptions {
  code?: string | number;
  hint?: string;
  location?: CliValidationLocation;
}

/**
 * A local input error that the runner renders with the validation envelope.
 *
 * Callers may identify the segment, record, and field, but must not include raw business values
 * in the message, hint, or location.
 */
export class CliValidationError extends Error {
  readonly code?: string | number;
  readonly hint?: string;
  readonly location?: CliValidationLocation;

  constructor(message: string, options: CliValidationErrorOptions = {}) {
    super(message);
    this.name = 'CliValidationError';
    this.code = options.code;
    this.hint = options.hint;

    if (options.location) {
      const location: CliValidationLocation = {};
      if (typeof options.location.segment === 'number' && Number.isFinite(options.location.segment)) {
        location.segment = options.location.segment;
      }
      if (typeof options.location.record === 'number' && Number.isFinite(options.location.record)) {
        location.record = options.location.record;
      }
      if (typeof options.location.field === 'string' && options.location.field.length > 0) {
        location.field = options.location.field;
      }
      if (Object.keys(location).length > 0) this.location = location;
    }
  }
}

export interface CliApiErrorOptions {
  code?: string | number;
  hint?: string;
  meta?: Record<string, unknown>;
}

/** A structured business failure returned by a non-capability CLI API. */
export class CliApiError extends Error {
  readonly code?: string | number;
  readonly hint?: string;
  readonly meta?: Record<string, unknown>;

  constructor(message: string, options: CliApiErrorOptions = {}) {
    super(message);
    this.name = 'CliApiError';
    this.code = options.code;
    this.hint = options.hint;
    this.meta = options.meta;
  }
}

export interface CommunityReportErrorOptions {
  code?: string | number;
  httpStatus?: number;
  hint?: string;
  meta?: Record<string, unknown>;
  cause?: unknown;
}

/** A transport or Iris business-envelope failure from the unauthenticated ingestion endpoint. */
export class CommunityReportError extends Error {
  readonly code?: string | number;
  readonly httpStatus?: number;
  readonly hint?: string;
  readonly meta?: Record<string, unknown>;

  constructor(message: string, options: CommunityReportErrorOptions = {}) {
    super(message, options.cause === undefined ? undefined : { cause: options.cause });
    this.name = 'CommunityReportError';
    this.code = options.code;
    this.httpStatus = options.httpStatus;
    this.hint = options.hint;
    this.meta = options.meta;
  }
}

export interface LocalDataUploadErrorOptions {
  code?: string | number;
  httpStatus?: number;
  hint?: string;
  meta?: Record<string, unknown>;
  cause?: unknown;
}

/** A body-safe failure from the unauthenticated /sync_json data-plane transport. */
export class LocalDataUploadError extends Error {
  readonly code?: string | number;
  readonly httpStatus?: number;
  readonly hint?: string;
  readonly meta?: Record<string, unknown>;

  constructor(message: string, options: LocalDataUploadErrorOptions = {}) {
    super(message, options.cause === undefined ? undefined : { cause: options.cause });
    this.name = 'LocalDataUploadError';
    this.code = options.code;
    this.httpStatus = options.httpStatus;
    this.hint = options.hint;
    this.meta = options.meta;
  }
}
