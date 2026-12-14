import type { AuthUser, LoginRequest, LoginResponse, LogoutResponse } from "@CATT_System/contracts";

declare module "#app" {
  interface PageMeta {
    /**
     * Who may open the page. Default `user` (logged in and fully active).
     * `guest`: only anonymous. `public`: anyone. `restricted`: logged in but not yet active
     * (pending review / denied).
     */
    access?: "public" | "guest" | "user" | "restricted";
    /** With `user`: allowed account types (lowercase, as in contracts). */
    types?: AuthUser["type"][];
    /** `layouts/auth.vue`: a wider card for longer forms. */
    authWide?: boolean;
  }
}

/** Where a logged-in account has to be, if it can't use the app normally yet. */
export function restrictedPath(user: AuthUser): string | null {
  if (user.status === "pending_review" || user.status === "denied") return "/estado";
  if (user.mustChangePassword) return "/cuenta/contrasena";
  return null;
}

/** Session state and actions. Call at the top of `setup` (it uses `useApi`). */
export function useAuth() {
  const api = useApi();
  const user = useState<AuthUser | null>("auth-user", () => null);
  const loaded = useState("auth-loaded", () => false);
  const csrf = useState<string | null>("csrf-token", () => null);

  /** Reads the session once per page load; later calls are no-ops unless `force`. */
  async function load(force = false) {
    if (loaded.value && !force) return;
    try {
      user.value = await api<AuthUser>("/auth/me");
    } catch (e) {
      if (!isApiRequestError(e) || e.status !== 401) throw e;
      user.value = null;
    }
    loaded.value = true;
  }

  async function login(input: LoginRequest) {
    const res = await api<LoginResponse>("/auth/login", { method: "POST", body: input });
    csrf.value = res.csrfToken;
    user.value = res.user;
    loaded.value = true;
    return res.user;
  }

  async function logout() {
    try {
      const res = await api<LogoutResponse>("/auth/logout", { method: "POST" });
      csrf.value = res.csrfToken;
    } finally {
      user.value = null;
    }
    await navigateTo("/iniciar-sesion");
  }

  return { user, load, login, logout };
}
