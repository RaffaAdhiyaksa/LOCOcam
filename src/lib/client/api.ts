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

export const NETWORK_MESSAGE = "Koneksi terputus atau terlalu lambat. Periksa jaringanmu lalu coba lagi.";

/**
 * fetch that gives up after `ms`. Crowded venue Wi-Fi often leaves a request hanging rather than
 * failing it, and nothing would ever retry. `read` runs inside the limit, so a stalled body counts too.
 */
export async function fetchWithin<T>(
  ms: number,
  input: RequestInfo | URL,
  init: RequestInit | undefined,
  read: (res: Response) => T | Promise<T>,
): Promise<T> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), ms);
  try {
    return await read(await fetch(input, { ...init, signal: controller.signal }));
  } finally {
    clearTimeout(timer);
  }
}

const TIMEOUT_MS = 20_000;

/** fetch wrapper for our Route Handlers: JSON in/out, bearer auth, and errors as ClientApiError. */
export async function api<T>(
  url: string,
  options: { method?: string; body?: unknown; token?: string | null; timeoutMs?: number } = {},
): Promise<T> {
  const headers: Record<string, string> = {};
  if (options.body !== undefined) headers["Content-Type"] = "application/json";
  if (options.token) headers.Authorization = `Bearer ${options.token}`;

  const init: RequestInit = {
    method: options.method ?? (options.body === undefined ? "GET" : "POST"),
    headers,
    body: options.body === undefined ? undefined : JSON.stringify(options.body),
    cache: "no-store",
  };
  const { ok, status, data } = await fetchWithin(options.timeoutMs ?? TIMEOUT_MS, url, init, async (res) => ({
    ok: res.ok,
    status: res.status,
    // An error page may not be JSON, but a successful answer that cannot be read was cut off on the way.
    data: (await (res.ok ? res.json() : res.json().catch(() => null))) as unknown,
  })).catch(() => {
    throw new ClientApiError("network", NETWORK_MESSAGE, 0);
  });

  if (!ok) {
    const err = (data as ApiErrorBody | null)?.error;
    throw new ClientApiError(err?.code ?? "server_error", err?.message ?? "Terjadi kesalahan. Coba lagi sebentar.", status);
  }
  return data as T;
}

export function errorMessage(e: unknown): string {
  return e instanceof ClientApiError ? e.message : "Terjadi kesalahan. Coba lagi sebentar.";
}
