import type { SocketEvent, UnreadCount } from "@CATT_System/contracts";

/** The unread badge, shared by the layout and the notifications page. */
export function useNotifications() {
  const api = useApi();
  const unread = useState("notifications-unread", () => 0);

  async function refreshCount() {
    unread.value = (await api<UnreadCount>("/notifications/unread-count")).count;
  }

  /** Keeps the badge in step with what the server pushes. */
  function onEvent(e: SocketEvent) {
    if (e.type === "notification.created") {
      void refreshCount();
      // A toast while the person is looking at the app (the push covers the hidden tab), and not
      // on the inbox itself, where the new row appears.
      if (document.visibilityState === "visible" && useRoute().path !== "/notificaciones") {
        const { id, title, body, url } = e.notification;
        useToast().info(title, body, url, () => {
          void api(`/notifications/${id}/read`, { method: "POST" }).then(refreshCount);
        });
      }
    } else if (e.type === "notification.read") void refreshCount();
  }

  return { unread, refreshCount, onEvent };
}
