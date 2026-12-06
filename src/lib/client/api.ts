export type FieldErrors = Record<string, string[] | undefined>;
export interface ApiError {
  code: string;
  message: string;
  fieldErrors?: FieldErrors;
}
export type ApiResult<T> = { ok: true; data: T } | { ok: false; error: ApiError; status: number };

/** JSON fetch helper for client components. Never throws; returns the server's real error. */
export async function api<T = unknown>(method: string, url: string, body?: unknown): Promise<ApiResult<T>> {
  try {
    const res = await fetch(url, {
      method,
      headers: body !== undefined ? { "Content-Type": "application/json" } : undefined,
      body: body !== undefined ? JSON.stringify(body) : undefined,
      credentials: "same-origin",
    });
    const json = await res.json().catch(() => null);
    if (!res.ok) {
      return {
        ok: false,
        status: res.status,
        error: json?.error ?? { code: "HTTP_" + res.status, message: `Request failed (${res.status}).` },
      };
    }
    return { ok: true, data: json as T };
  } catch {
    return { ok: false, status: 0, error: { code: "NETWORK", message: "Network error. Check your connection and try again." } };
  }
}
