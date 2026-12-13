import { SOCKET_PATH, type SocketEvent } from "@CATT_System/contracts";

type Listener = (event: SocketEvent) => void;

// One websocket per tab, shared by every component that listens. It is open while at least one
// listener is registered and reconnects after a drop, waiting a little longer each time.
const listeners = new Set<Listener>();
let socket: WebSocket | null = null;
let delay = 1000;
let timer: ReturnType<typeof setTimeout> | undefined;

/** Tells the server whether this tab is visible and focused: push goes out when none is. */
function reportPresence() {
  if (socket?.readyState !== WebSocket.OPEN) return;
  const active = document.visibilityState === "visible" && document.hasFocus();
  socket.send(JSON.stringify({ type: "presence", active }));
}

function connect() {
  const scheme = location.protocol === "https:" ? "wss" : "ws";
  // The Nuxt dev server does not forward websocket upgrades, so in development the page talks to
  // the API directly (same host, port 3000). In production one proxy serves both.
  const host = import.meta.dev ? `${location.hostname}:3000` : location.host;
  const current = new WebSocket(`${scheme}://${host}${SOCKET_PATH}`);
  socket = current;
  current.onopen = () => {
    delay = 1000;
    reportPresence();
  };
  current.onmessage = (e) => {
    try {
      const event = JSON.parse(String(e.data)) as SocketEvent;
      for (const listener of [...listeners]) listener(event);
    } catch {
      // Not something we understand: ignore.
    }
  };
  current.onclose = (e) => {
    if (socket !== current) return;
    socket = null;
    // 4401: the session ended; the next API call sends the user to login.
    if (listeners.size === 0 || e.code === 4401) return;
    timer = setTimeout(connect, delay);
    delay = Math.min(delay * 2, 30_000);
  };
}

const PRESENCE_EVENTS = ["visibilitychange", "focus", "blur"] as const;

function add(listener: Listener) {
  listeners.add(listener);
  if (!socket && listeners.size === 1) {
    connect();
    for (const name of PRESENCE_EVENTS) window.addEventListener(name, reportPresence);
    document.addEventListener("visibilitychange", reportPresence);
  }
}

function remove(listener: Listener) {
  listeners.delete(listener);
  if (listeners.size > 0) return;
  clearTimeout(timer);
  for (const name of PRESENCE_EVENTS) window.removeEventListener(name, reportPresence);
  document.removeEventListener("visibilitychange", reportPresence);
  const closing = socket;
  socket = null;
  closing?.close();
}

/**
 * Listens to the server's pushes while the component is mounted (browser only), and only while
 * `active` is true (e.g. the person is logged in).
 */
export function useRealtime(onEvent: Listener, active: MaybeRefOrGetter<boolean> = true) {
  if (import.meta.server) return;
  let on = false;
  const sync = () => {
    const want = toValue(active);
    if (want && !on) add(onEvent);
    if (!want && on) remove(onEvent);
    on = want;
  };
  onMounted(() => {
    sync();
    watch(() => toValue(active), sync);
  });
  onBeforeUnmount(() => {
    if (on) remove(onEvent);
    on = false;
  });
}
