import "server-only";
import { connection, type NextRequest } from "next/server";
import type { ApiErrorBody } from "@/lib/types";

/** Stable error codes → HTTP status and the message shown to the user. */
const CATALOG = {
  unauthorized: [401, "Sesi kamu sudah tidak berlaku. Silakan bergabung lagi."],
  admin_unauthorized: [401, "Sesi admin berakhir. Silakan masuk lagi."],
  forbidden: [403, "Akun ini tidak memiliki akses admin."],
  guest_not_found: [401, "Sesi kamu sudah tidak berlaku. Silakan bergabung lagi."],
  event_not_found: [404, "Acara tidak ditemukan."],
  uploads_closed: [403, "Unggahan sedang ditutup oleh panitia."],
  quota_exceeded: [409, "Jatah fotomu sudah habis."],
  file_too_large: [413, "Ukuran foto melebihi batas yang diizinkan."],
  invalid_type: [415, "Format foto tidak didukung. Gunakan JPEG."],
  object_missing: [409, "File foto belum diterima server. Coba kirim ulang."],
  photo_not_found: [404, "Foto tidak ditemukan."],
  gallery_closed: [403, "Galeri belum dibuka."],
  invalid_input: [400, "Data yang dikirim tidak valid."],
  storage_error: [502, "Penyimpanan foto sedang bermasalah. Coba lagi sebentar."],
  server_error: [500, "Terjadi kesalahan di server. Coba lagi sebentar."],
} as const satisfies Record<string, readonly [number, string]>;

export type ErrorCode = keyof typeof CATALOG;

export class ApiError extends Error {
  constructor(
    public readonly code: ErrorCode,
    message?: string,
  ) {
    super(message ?? CATALOG[code][1]);
  }
}

function isErrorCode(value: unknown): value is ErrorCode {
  return typeof value === "string" && Object.hasOwn(CATALOG, value);
}

/**
 * Turns a PostgREST error into an ApiError. Our SQL functions raise their
 * stable code as the exception message (e.g. `quota_exceeded`).
 */
export function dbError(error: { message?: string; code?: string } | null | undefined): ApiError {
  if (error && isErrorCode(error.message)) return new ApiError(error.message);
  if (error?.code === "23514" || error?.code === "22P02" || error?.code === "22007") return new ApiError("invalid_input");
  console.error("[db]", error);
  return new ApiError("server_error");
}

export function json<T>(data: T, status = 200): Response {
  return Response.json(data, { status, headers: { "Cache-Control": "no-store" } });
}

function errorResponse(e: unknown): Response {
  const err = e instanceof ApiError ? e : null;
  if (!err) console.error("[api]", e);
  const code: ErrorCode = err?.code ?? "server_error";
  const body: ApiErrorBody = { error: { code, message: err?.message ?? CATALOG.server_error[1] } };
  return json(body, CATALOG[code][0]);
}

/** Wraps a Route Handler so every failure becomes a JSON error with a stable code. */
export function route<C>(handler: (req: NextRequest, ctx: C) => Promise<Response>) {
  return async (req: NextRequest, ctx: C): Promise<Response> => {
    try {
      // Every API response depends on live data; never prerender one.
      await connection();
      return await handler(req, ctx);
    } catch (e) {
      return errorResponse(e);
    }
  };
}

export async function readJson(req: Request): Promise<Record<string, unknown>> {
  const length = Number(req.headers.get("content-length") ?? 0);
  if (length > 16 * 1024) throw new ApiError("invalid_input");
  try {
    const body: unknown = await req.json();
    if (body && typeof body === "object" && !Array.isArray(body)) return body as Record<string, unknown>;
  } catch {
    // fall through
  }
  throw new ApiError("invalid_input");
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function isUuid(value: unknown): value is string {
  return typeof value === "string" && UUID.test(value);
}

export function intInRange(value: unknown, min: number, max: number): number {
  if (typeof value !== "number" || !Number.isInteger(value) || value < min || value > max) {
    throw new ApiError("invalid_input");
  }
  return value;
}

export function bearerToken(req: Request): string | null {
  const header = req.headers.get("authorization") ?? "";
  const match = /^Bearer\s+(.+)$/i.exec(header);
  return match ? match[1].trim() : null;
}
