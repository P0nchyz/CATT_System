/**
 * Reloads a page's data when the server says something it shows changed (a `data.changed` event
 * naming one of `topics`) or when a new notification arrives, over the tab's websocket.
 * Bursts are merged into one reload, and a reload waits while the person is typing in a field, so
 * nothing they are writing is overwritten.
 */
export function useLive(topics: MaybeRefOrGetter<string[]>, reload: () => unknown) {
  if (import.meta.server) return;
  let timer: ReturnType<typeof setTimeout> | undefined;
  const { user } = useAuth();
  useRealtime(
    (e) => {
      const mine = toValue(topics);
      const relevant =
        e.type === "notification.created" ||
        (e.type === "data.changed" && e.topics.some((t) => mine.includes(t)));
      if (!relevant) return;
      clearTimeout(timer);
      const later = (ms: number) => {
        timer = setTimeout(() => {
          const typing = document.activeElement?.matches("input, textarea, select");
          if (typing) return later(2000);
          void reload();
        }, ms);
      };
      later(300);
    },
    () => !!user.value,
  );
  onBeforeUnmount(() => clearTimeout(timer));
}
