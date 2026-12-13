// Service worker for browser push. It only shows what the server sent and opens the page on click.
// The payload is { id, title, body, url } (see packages/contracts/src/push.ts).

self.addEventListener("push", (event) => {
  let data;
  try {
    data = event.data.json();
  } catch {
    return;
  }
  event.waitUntil(
    self.registration.showNotification(data.title, {
      body: data.body,
      // One entry per notification: an update (more messages) replaces the shown one.
      tag: data.id,
      data: { url: data.url },
    }),
  );
});

self.addEventListener("notificationclick", (event) => {
  event.notification.close();
  // Only paths of this site, whatever the payload says.
  let target = new URL("/", self.location.origin);
  try {
    const wanted = new URL(event.notification.data?.url ?? "/", self.location.origin);
    if (wanted.origin === self.location.origin) target = wanted;
  } catch {
    // keep the home page
  }
  event.waitUntil(
    (async () => {
      const open = await self.clients.matchAll({ type: "window", includeUncontrolled: true });
      const mine = open.find((c) => new URL(c.url).origin === self.location.origin);
      if (mine) {
        await mine.focus();
        if ("navigate" in mine) await mine.navigate(target.href);
        return;
      }
      await self.clients.openWindow(target.href);
    })(),
  );
});
