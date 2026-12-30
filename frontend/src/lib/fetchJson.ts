export class ApiError extends Error {
  status: number;
  constructor(message: string, status: number) {
    super(message);
    this.name = "ApiError";
    this.status = status;
  }
}

/** fetch + JSON with a timeout; throws ApiError on non-2xx, timeout or network failure. */
export async function fetchJson<T = unknown>(
  url: string,
  init: RequestInit & { timeoutMs?: number } = {},
): Promise<T> {
  const { timeoutMs = 15000, ...rest } = init;
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), timeoutMs);
  // Stops at the timeout, and also when the caller cancels (for example because the visitor left the page).
  const cancelled = () => rest.signal?.aborted ?? false;
  const onCancel = () => ctrl.abort();
  if (cancelled()) ctrl.abort();
  rest.signal?.addEventListener("abort", onCancel);
  try {
    const res = await fetch(url, { ...rest, signal: ctrl.signal });
    if (!res.ok) {
      let detail = res.statusText;
      try {
        const body = await res.json();
        if (typeof body?.detail === "string") detail = body.detail; // a list here is for programmers, not visitors
      } catch {}
      throw new ApiError(detail || `Request failed (${res.status})`, res.status);
    }
    return (await res.json()) as T;
  } catch (e) {
    if (e instanceof ApiError || cancelled()) throw e;
    if (e instanceof DOMException && e.name === "AbortError") throw new ApiError("Request timed out", 408);
    throw new ApiError("Cannot reach the server", 0);
  } finally {
    clearTimeout(timer);
    rest.signal?.removeEventListener("abort", onCancel);
  }
}
