export class AppError extends Error {
  readonly code: string;
  readonly status: number;
  readonly details: unknown;

  constructor(code: string, message: string, status = 400, details: unknown = null) {
    super(message);
    this.name = "AppError";
    this.code = code;
    this.status = status;
    this.details = details;
  }
}

export const notFound = (message = "Data tidak ditemukan") =>
  new AppError("NOT_FOUND", message, 404);

export const forbidden = (message = "Anda tidak memiliki akses") =>
  new AppError("FORBIDDEN", message, 403);

export const unauthorized = (message = "Sesi tidak valid atau telah kedaluwarsa") =>
  new AppError("UNAUTHORIZED", message, 401);
