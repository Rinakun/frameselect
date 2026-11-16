import { randomUUID } from "node:crypto";
import { NextResponse } from "next/server";
import { z, ZodError } from "zod";
import { AppError, describeError } from "@frameselect/core";
import { notFound } from "@frameselect/core/errors";

/**
 * Upper bound for any JSON body sent to `/api/v1`. The largest legitimate body is a
 * feedback batch: 100 items with 300-character comments is ~100 KB in UTF-8 worst case.
 */
export const MAX_BODY_BYTES = 128 * 1024;
const BODYLESS_METHODS = ["GET", "HEAD", "OPTIONS"];
const uuidSchema = z.uuid();

function payloadTooLarge() {
  return new AppError("PAYLOAD_TOO_LARGE", "Ukuran data yang dikirim terlalu besar.", 413, { maxBytes: MAX_BODY_BYTES });
}

/** Rejects oversized bodies without buffering them: Content-Length first, then a bounded stream read. */
async function boundedRequest(request: Request): Promise<Request> {
  const declared = request.headers.get("content-length");
  if (declared !== null && Number(declared) > MAX_BODY_BYTES) throw payloadTooLarge();
  if (!request.body) return request;
  const reader = request.body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    total += value.byteLength;
    if (total > MAX_BODY_BYTES) {
      await reader.cancel().catch(() => undefined);
      throw payloadTooLarge();
    }
    chunks.push(value);
  }
  const body = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) {
    body.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return new Request(request.url, { method: request.method, headers: request.headers, body, signal: request.signal });
}

/** Every `[id]` route segment is a UUID primary key: anything else is a 404, not a database error. */
async function assertUuidRouteId(context: unknown) {
  const params = (context as { params?: Promise<Record<string, unknown>> } | undefined)?.params;
  if (!params || typeof (params as Promise<unknown>).then !== "function") return;
  const { id } = await params;
  if (typeof id === "string" && !uuidSchema.safeParse(id).success) throw notFound();
}

export function ok<T>(data: T, status = 200, requestId: string = randomUUID()): NextResponse {
  return NextResponse.json({ data, request_id: requestId }, { status });
}

export function apiError(error: unknown, requestId: string = randomUUID()): NextResponse {
  if (error instanceof ZodError) {
    return NextResponse.json(
      {
        error: {
          code: "VALIDATION_ERROR",
          message: "Data yang dikirim tidak valid.",
          details: error.issues,
          request_id: requestId,
        },
      },
      { status: 422 },
    );
  }

  if (error instanceof AppError) {
    return NextResponse.json(
      {
        error: {
          code: error.code,
          message: error.message,
          details: error.details,
          request_id: requestId,
        },
      },
      { status: error.status },
    );
  }

  // Never String(error): a Drizzle query error message contains every bound parameter.
  console.error(JSON.stringify({ level: "error", request_id: requestId, error: describeError(error) }));
  return NextResponse.json(
    {
      error: {
        code: "INTERNAL_ERROR",
        message: "Terjadi gangguan pada server.",
        details: null,
        request_id: requestId,
      },
    },
    { status: 500 },
  );
}

export function withApi<T extends unknown[]>(
  handler: (requestId: string, ...args: T) => Promise<NextResponse>,
) {
  return async (...args: T): Promise<NextResponse> => {
    const requestId = randomUUID();
    try {
      const request = args[0] instanceof Request ? args[0] : undefined;
      if (request && !BODYLESS_METHODS.includes(request.method)) {
        const origin = request.headers.get("origin");
        const expected = new URL(process.env.APP_URL ?? "http://localhost:3000").origin;
        if (origin && origin !== expected) {
          throw new AppError("CSRF_REJECTED", "Origin request tidak diizinkan", 403);
        }
        (args as unknown[])[0] = await boundedRequest(request);
      }
      await assertUuidRouteId(args[1]);
      const response = await handler(requestId, ...args);
      response.headers.set("X-Request-ID", requestId);
      return response;
    } catch (error) {
      const response = apiError(error, requestId);
      response.headers.set("X-Request-ID", requestId);
      return response;
    }
  };
}
