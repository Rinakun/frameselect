import { describe, expect, it } from "vitest";
import { describeError, GENERIC_DATABASE_ERROR_MESSAGE, isDatabaseError, studioSafeErrorMessage } from "./safe-error";
import { AppError } from "./errors";

// Same shape as drizzle-orm 0.45 DrizzleQueryError wrapping a node-postgres DatabaseError.
function drizzleQueryError() {
  const cause = Object.assign(new Error('invalid input syntax for type uuid: "not-a-uuid"'), { code: "22P02", severity: "ERROR" });
  const params = ["bride@example.com", "$argon2id$v=19$m=19456,t=2,p=1$c2FsdA$aGFzaA", "not-a-uuid"];
  const query = 'update "galleries" set "client_email" = $1, "pin_hash" = $2 where "galleries"."id" = $3';
  return Object.assign(new Error(`Failed query: ${query}\nparams: ${params}`), { query, params, cause });
}

describe("describeError", () => {
  it("never includes query text or bound parameters of a failed query", () => {
    const summary = describeError(drizzleQueryError());
    const serialized = JSON.stringify(summary);
    expect(summary).toEqual({ name: "DatabaseError", code: "22P02", message: 'invalid input syntax for type uuid: "not-a-uuid"' });
    expect(serialized).not.toContain("Failed query");
    expect(serialized).not.toContain("$argon2id$");
    expect(serialized).not.toContain("bride@example.com");
  });

  it("keeps ordinary error messages and handles non-errors", () => {
    expect(describeError(new Error("REDIS_URL belum dikonfigurasi"))).toEqual({ name: "Error", message: "REDIS_URL belum dikonfigurasi" });
    expect(describeError("secret string")).toEqual({ name: "string", message: "Non-error value thrown" });
  });
});

describe("studioSafeErrorMessage", () => {
  it("replaces database errors with a generic Indonesian message", () => {
    expect(isDatabaseError(drizzleQueryError())).toBe(true);
    expect(studioSafeErrorMessage(drizzleQueryError(), "Import gagal")).toBe(GENERIC_DATABASE_ERROR_MESSAGE);
    expect(studioSafeErrorMessage(drizzleQueryError().cause, "Import gagal")).toBe(GENERIC_DATABASE_ERROR_MESSAGE);
  });

  it("keeps app errors and falls back for non-errors", () => {
    expect(studioSafeErrorMessage(new AppError("DRIVE_NOT_SHARED", "Folder belum dibagikan", 422), "Import gagal")).toBe("Folder belum dibagikan");
    expect(studioSafeErrorMessage(undefined, "Import gagal")).toBe("Import gagal");
  });
});
