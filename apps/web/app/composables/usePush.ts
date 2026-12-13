/**
 * Browser push for this browser: `off` (can be turned on), `on`, `denied` (blocked in the browser
 * settings), `unsupported` (no service worker / Push API, or an insecure page) or `disabled` (the
 * server has no push keys).
 */
export type PushState = "unknown" | "off" | "on" | "denied" | "unsupported" | "disabled";

const urlBase64ToBytes = (base64: string) => {
  const padded = base64 + "=".repeat((4 - (base64.length % 4)) % 4);
  const raw = atob(padded.replace(/-/g, "+").replace(/_/g, "/"));
  return Uint8Array.from(raw, (c) => c.charCodeAt(0));
};

export function usePush() {
  const api = useApi();
  const state = useState<PushState>("push-state", () => "unknown");

  const supported = () =>
    "serviceWorker" in navigator &&
    "PushManager" in window &&
    "Notification" in window &&
    window.isSecureContext;

  async function current() {
    const registration = await navigator.serviceWorker.getRegistration("/sw.js");
    return registration?.pushManager.getSubscription() ?? null;
  }

  /** Reads this browser's situation (browser only). */
  async function load() {
    if (!supported()) return (state.value = "unsupported");
    try {
      await api("/push/key");
    } catch {
      return (state.value = "disabled");
    }
    if (Notification.permission === "denied") return (state.value = "denied");
    const subscription = await current();
    if (!subscription) return (state.value = "off");
    const mine = await api<{ endpoints: string[] }>("/push/subscriptions");
    state.value = mine.endpoints.includes(subscription.endpoint) ? "on" : "off";
  }

  async function enable() {
    const { publicKey } = await api<{ publicKey: string }>("/push/key");
    if ((await Notification.requestPermission()) !== "granted") return (state.value = "denied");
    const registration = await navigator.serviceWorker.register("/sw.js");
    await navigator.serviceWorker.ready;
    const subscription =
      (await registration.pushManager.getSubscription()) ??
      (await registration.pushManager.subscribe({
        userVisibleOnly: true,
        applicationServerKey: urlBase64ToBytes(publicKey),
      }));
    await api("/push/subscriptions", { method: "POST", body: subscription.toJSON() });
    state.value = "on";
  }

  async function disable() {
    const subscription = await current();
    if (subscription) {
      await api("/push/subscriptions", {
        method: "DELETE",
        body: { endpoint: subscription.endpoint },
      });
      await subscription.unsubscribe();
    }
    state.value = "off";
  }

  return { state, load, enable, disable };
}
