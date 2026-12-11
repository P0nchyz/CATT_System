import type { ApiRequestError } from "~/utils/api-error";
import { createApiClient, type ApiFetch } from "~/utils/api-client";

declare module "#app" {
  interface RuntimeNuxtHooks {
    /** Any API call answered 401. Auth middleware subscribes to this to redirect to login. */
    "api:unauthorized": (error: ApiRequestError) => void | Promise<void>;
  }
}

/**
 * Typed client for the backend. Failures always throw `ApiRequestError`.
 *
 * Call it at the top of `setup`/a composable, not after an `await` (it reads the request
 * context). On the server it forwards the visitor's cookies to the API and relays the API's
 * `Set-Cookie` back to the browser. State-changing calls are meant to run in the browser:
 * the CSRF token is obtained lazily and replayed once if rejected.
 */
export function useApi(): ApiFetch {
  const config = useRuntimeConfig();
  const nuxtApp = useNuxtApp();
  const csrf = useState<string | null>("csrf-token", () => null);

  const event = import.meta.server ? useRequestEvent() : undefined;
  const cookie = import.meta.server ? useRequestHeaders(["cookie"]).cookie : undefined;

  const raw = $fetch.create({
    baseURL: import.meta.server ? `${config.apiInternalBase}/api` : config.public.apiBase,
    headers: cookie ? { cookie } : undefined,
    onResponse({ response }) {
      if (!event) return;
      for (const c of response.headers.getSetCookie()) appendResponseHeader(event, "set-cookie", c);
    },
  });

  return createApiClient({
    raw,
    getCsrf: () => csrf.value,
    setCsrf: (token) => {
      csrf.value = token;
    },
    onUnauthorized: (error) => nuxtApp.callHook("api:unauthorized", error),
  });
}
