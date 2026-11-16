// Drizzle wraps driver errors in DrizzleQueryError whose message is
// "Failed query: <sql>\nparams: <every bound value>". Bound values include PIN hashes,
// e-mails, comments and Drive folder IDs, so that message must never reach a log line
// or a column the studio can read. These helpers keep only the driver's own message
// and SQLSTATE.

const SQLSTATE = /^[0-9A-Z]{5}$/;

export const GENERIC_DATABASE_ERROR_MESSAGE = "Terjadi gangguan saat menyimpan data. Silakan coba lagi.";

export type SafeErrorSummary = { name: string; code?: string; message: string };

function isQueryError(error: Error): boolean {
  return error.message.startsWith("Failed query:") || ("query" in error && "params" in error);
}

function sqlState(error: unknown): string | undefined {
  const code = (error as { code?: unknown } | null | undefined)?.code;
  return typeof code === "string" && SQLSTATE.test(code) ? code : undefined;
}

/** True for Drizzle query errors and raw PostgreSQL driver errors. */
export function isDatabaseError(error: unknown): boolean {
  if (!(error instanceof Error)) return false;
  if (isQueryError(error)) return true;
  return sqlState(error) !== undefined && "severity" in error;
}

/** A log-safe description of any thrown value; never includes query parameters. */
export function describeError(error: unknown): SafeErrorSummary {
  if (!(error instanceof Error)) return { name: typeof error, message: "Non-error value thrown" };
  if (isQueryError(error)) {
    const cause = error.cause;
    const code = sqlState(cause);
    const message = cause instanceof Error && !isQueryError(cause) ? cause.message : "Database query failed";
    return code ? { name: "DatabaseError", code, message } : { name: "DatabaseError", message };
  }
  const code = sqlState(error);
  return code ? { name: error.name, code, message: error.message } : { name: error.name, message: error.message };
}

/**
 * Message safe to store where the studio can read it (`last_import_error`,
 * `gallery_photos.error_message`): database errors become a generic Indonesian message.
 */
export function studioSafeErrorMessage(error: unknown, fallback: string): string {
  if (isDatabaseError(error)) return GENERIC_DATABASE_ERROR_MESSAGE;
  return error instanceof Error && error.message ? error.message : fallback;
}

/** True for a PostgreSQL unique violation (23505), optionally on one named constraint/index; follows Drizzle's `cause`. */
export function isUniqueViolation(error: unknown, constraint?: string): boolean {
  for (let current: unknown = error, depth = 0; current && depth < 5; current = (current as { cause?: unknown }).cause, depth += 1) {
    const candidate = current as { code?: unknown; constraint?: unknown };
    if (candidate.code === "23505") return constraint === undefined || candidate.constraint === constraint;
  }
  return false;
}
