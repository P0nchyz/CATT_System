<script setup lang="ts">
import type { Notification, NotificationPage, SocketEvent } from "@CATT_System/contracts";

definePageMeta({ types: ["alumno", "profesor", "personal_catt", "director_externo"] });

const api = useApi();
const { refreshCount } = useNotifications();
const { pending, run } = useSubmit();
const onlyUnread = ref(false);

const { data, refresh } = await useAsyncData(
  "notifications",
  () =>
    api<NotificationPage>("/notifications", { query: onlyUnread.value ? { unread: "true" } : {} }),
  { watch: [onlyUnread] },
);
const items = ref<Notification[]>([]);
const hasMore = ref(false);
watch(
  data,
  (page) => {
    items.value = page?.items ?? [];
    hasMore.value = page?.hasMore ?? false;
  },
  { immediate: true },
);

// New ones and reads in other tabs: reload the first page (the badge is kept by the layout).
useRealtime((e: SocketEvent) => {
  if (e.type === "notification.created" || e.type === "notification.read") void refresh();
});

async function more() {
  const before = items.value.at(-1)?.id;
  if (!before) return;
  const page = await run(() =>
    api<NotificationPage>("/notifications", {
      query: { before, ...(onlyUnread.value && { unread: "true" }) },
    }),
  );
  if (!page) return;
  items.value = [...items.value, ...page.items];
  hasMore.value = page.hasMore;
}

async function open(n: Notification) {
  if (!n.read) {
    await run(() => api(`/notifications/${n.id}/read`, { method: "POST" }));
    await refreshCount();
  }
  await navigateTo(n.url);
}

async function markAll() {
  await run(() => api("/notifications/read-all", { method: "POST" }));
  await refresh();
  await refreshCount();
}

const when = (iso: string) => formatDateTime(iso);
</script>

<template>
  <PageSection :title="$t('notifications.title')">
    <label>
      <input v-model="onlyUnread" type="checkbox" />
      <span>{{ $t("notifications.onlyUnread") }}</span>
    </label>
    <button type="button" :disabled="pending" :aria-busy="pending || undefined" @click="markAll">
      {{ $t("notifications.markAll") }}
    </button>
    <UiEmptyState v-if="!items.length">{{ $t("notifications.none") }}</UiEmptyState>
    <ul v-else class="notif-list">
      <li v-for="n in items" :key="n.id" :data-unread="n.read ? undefined : ''">
        <button type="button" class="notif-open" @click="open(n)">
          <strong v-if="!n.read">{{ $t("notifications.unread") }}: </strong>
          <span>{{ n.title }}</span>
          <span v-if="n.count > 1"> ({{ $t("notifications.count", { n: n.count }) }})</span>
        </button>
        <p>{{ n.body }}</p>
        <small>{{ when(n.createdAt) }}</small>
      </li>
    </ul>
    <button
      v-if="hasMore"
      type="button"
      :disabled="pending"
      data-variant="tertiary"
      :aria-busy="pending || undefined"
      @click="more"
    >
      {{ $t("notifications.more") }}
    </button>
    <PushToggle />
  </PageSection>
</template>
