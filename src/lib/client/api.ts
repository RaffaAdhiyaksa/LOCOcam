import type { ApiErrorBody } from "@/lib/types";

export class ClientApiError extends Error {
  constructor(
    public readonly code: string,
    message: string,
    public readonly status: number,
  ) {
    super(message);
  }
}

export const NETWORK_MESSAGE = "Koneksi internet terputus. Periksa jaringanmu lalu coba lagi.";

/** fetch wrapper for our Route Handlers: JSON in/out, bearer auth, and errors as ClientApiError. */
export async function api<T>(
  url: string,
  options: { method?: string; body?: unknown; token?: string | null; signal?: AbortSignal } = {},
): Promise<T> {
  const headers: Record<string, string> = {};
  if (options.body !== undefined) headers["Content-Type"] = "application/json";
  if (options.token) headers.Authorization = `Bearer ${options.token}`;

  let res: Response;
  try {
    res = await fetch(url, {
      method: options.method ?? (options.body === undefined ? "GET" : "POST"),
      headers,
      body: options.body === undefined ? undefined : JSON.stringify(options.body),
      cache: "no-store",
      signal: options.signal,
    });
  } catch (e) {
    if (e instanceof DOMException && e.name === "AbortError") throw e;
    throw new ClientApiError("network", NETWORK_MESSAGE, 0);
  }

  const data: unknown = await res.json().catch(() => null);
  if (!res.ok) {
    const err = (data as ApiErrorBody | null)?.error;
    throw new ClientApiError(
      err?.code ?? "server_error",
      err?.message ?? "Terjadi kesalahan. Coba lagi sebentar.",
      res.status,
    );
  }
  return data as T;
}

export function errorMessage(e: unknown): string {
  return e instanceof ClientApiError ? e.message : "Terjadi kesalahan. Coba lagi sebentar.";
}
