export type ToastTone = "success" | "info" | "warning" | "danger";
export type Toast = {
  id: number;
  tone: ToastTone;
  title: string;
  body?: string;
  /** Optional link; the toast becomes a link to it. */
  to?: string;
  /** Runs when the link is followed (the notification is marked read). */
  onOpen?: () => void;
};

const MAX = 3;
let next = 1;

/** Short-lived feedback. State is shared per request/tab; `UiToastRegion` renders it. */
export function useToast() {
  const toasts = useState<Toast[]>("toasts", () => []);

  function dismiss(id: number) {
    toasts.value = toasts.value.filter((t) => t.id !== id);
  }
  function push(toast: Omit<Toast, "id">) {
    const id = next++;
    toasts.value = [{ ...toast, id }, ...toasts.value].slice(0, MAX);
    return id;
  }
  return {
    toasts,
    push,
    dismiss,
    success: (title: string, body?: string) => push({ tone: "success", title, body }),
    info: (title: string, body?: string, to?: string, onOpen?: () => void) =>
      push({ tone: "info", title, body, to, onOpen }),
  };
}
