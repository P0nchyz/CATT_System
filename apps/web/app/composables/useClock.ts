import type { Clock } from "@CATT_System/contracts";

/** The system's "today" (possibly simulated for a demo). Only fetched for logged-in users. */
export function useClock() {
  const api = useApi();
  const { user } = useAuth();
  const clock = useState<Clock | null>("clock", () => null);

  async function refresh() {
    clock.value = user.value ? await api<Clock>("/clock") : null;
  }

  return { clock, refresh };
}
