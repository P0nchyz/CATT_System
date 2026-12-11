import { csrfTokenResponseSchema, CSRF_HEADER } from "@CATT_System/contracts";
import { ApiRequestError, toApiRequestError } from "./api-error";

export type ApiFetchOptions = Omit<NonNullable<Parameters<typeof $fetch>[1]>, "baseURL" | "retry">;
export type ApiFetch = <T = unknown>(url: string, options?: ApiFetchOptions) => Promise<T>;

export interface ApiClientDeps {
  /** A `$fetch` already pointing at the API base URL. */
  raw: typeof $fetch;
  getCsrf: () => string | null;
  setCsrf: (token: string | null) => void;
  /** Called on every 401, before the error is rethrown. */
  onUnauthorized?: (error: ApiRequestError) => void | Promise<void>;
}

const SAFE_METHODS = new Set(["GET", "HEAD", "OPTIONS"]);

/**
 * Framework-free core of `useApi()`: CSRF token lifecycle, error normalization and the 401
 * hook. Kept apart from Nuxt so it can be unit-tested with a fake `raw`.
 */
export function createApiClient(deps: ApiClientDeps): ApiFetch {
  let refreshing: Promise<string> | null = null;

  // One in-flight refresh shared by concurrent requests.
  const refreshCsrf = () =>
    (refreshing ??= deps
      .raw("/csrf", { method: "GET" })
      .then((body) => {
        const { token } = csrfTokenResponseSchema.parse(body);
        deps.setCsrf(token);
        return token;
      })
      .finally(() => {
        refreshing = null;
      }));

  async function request<T>(url: string, options: ApiFetchOptions, isRetry: boolean): Promise<T> {
    const unsafe = !SAFE_METHODS.has(String(options.method ?? "GET").toUpperCase());

    try {
      const headers = new Headers(options.headers as HeadersInit | undefined);
      if (unsafe) headers.set(CSRF_HEADER, deps.getCsrf() ?? (await refreshCsrf()));
      return (await deps.raw(url, { ...options, headers })) as T;
    } catch (e) {
      const error = toApiRequestError(e);
      // Token expired or its cookie is gone: get a fresh pair and replay once.
      if (unsafe && !isRetry && error.code === "csrf_invalid") {
        deps.setCsrf(null);
        return request<T>(url, options, true);
      }
      if (error.status === 401) await deps.onUnauthorized?.(error);
      throw error;
    }
  }

  return (url, options = {}) => request(url, options, false);
}
