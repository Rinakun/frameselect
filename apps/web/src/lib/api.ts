import { randomUUID } from "node:crypto";
import { NextResponse } from "next/server";
import { ZodError } from "zod";
import { AppError } from "@frameselect/core";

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

  console.error(JSON.stringify({ level: "error", request_id: requestId, error: String(error) }));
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
      if (request && !["GET", "HEAD", "OPTIONS"].includes(request.method)) {
        const origin = request.headers.get("origin");
        const expected = new URL(process.env.APP_URL ?? "http://localhost:3000").origin;
        if (origin && origin !== expected) {
          throw new AppError("CSRF_REJECTED", "Origin request tidak diizinkan", 403);
        }
      }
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
