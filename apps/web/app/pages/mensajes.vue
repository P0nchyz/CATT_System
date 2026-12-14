<script setup lang="ts">
import type { ConversationList, ConversationSummary } from "@CATT_System/contracts";

definePageMeta({ types: ["alumno", "profesor", "personal_catt", "director_externo"] });

const api = useApi();
const route = useRoute();
const { user } = useAuth();
const apiBase = useRuntimeConfig().public.apiBase;
const { t } = useI18n();
/** The open conversation (the child route), if any. */
const activeId = computed(() => (route.params.id ? String(route.params.id) : null));
const all = ref(false);
const { data, refresh } = await useAsyncData(
  "conversations",
  () => api<ConversationList>(all.value ? "/conversations/all" : "/conversations"),
  { watch: [all] },
);
useRealtime((e) => {
  if (
    e.type === "conversation.opened" ||
    e.type === "conversation.closed" ||
    e.type === "message.created" ||
    e.type === "message.updated"
  ) {
    void refresh();
  }
});
/** Who the row is about: the other people (everybody for personal's list of all). */
const others = (c: ConversationSummary) =>
  c.participants.filter((p) => all.value || p.userId !== user.value?.id);
const photo = (c: ConversationSummary) => {
  const id = others(c)[0]?.avatarId;
  return id ? `${apiBase}/archivos/${id}` : null;
};
/** The last message as one line: "Tú: text", "Archivo adjunto", "Mensaje eliminado". */
function preview(c: ConversationSummary) {
  const m = c.lastMessage;
  if (!m) return "";
  const text = m.deleted
    ? t("messages.deleted")
    : m.preview || (m.attachments ? t("chat.attachment") : "");
  return m.authorId === user.value?.id ? t("chat.you", { text }) : text;
}
const names = (c: ConversationSummary) =>
  c.participants
    .filter((p) => all.value || p.userId !== user.value?.id)
    .map((p) => [p.name, p.lastName].join(" "))
    .join(", ");
</script>

<template>
  <PageSection :title="$t('messages.title')">
    <div class="messages-layout md:grid md:grid-cols-[20rem_minmax(0,1fr)] md:items-start md:gap-6">
      <section :class="{ 'hidden md:block': activeId }" :aria-label="$t('messages.list')">
        <label v-if="user?.type === 'personal_catt'" class="check">
          <input v-model="all" type="checkbox" /> <span>{{ $t("messages.all") }}</span>
        </label>
        <UiEmptyState v-if="!data?.items.length" icon="chat-circle-text">{{
          $t("messages.none")
        }}</UiEmptyState>
        <ul v-else class="inbox">
          <li v-for="c in data.items" :key="c.id" :data-unread="c.unreadCount > 0 ? '' : undefined">
            <NuxtLink :to="`/mensajes/${c.id}`" class="inbox-row">
              <UiAvatar
                :name="names(c) || $t('messages.conversation')"
                :src="photo(c)"
                :size="48"
              />
              <span class="inbox-main">
                <span class="inbox-name">{{ names(c) }}</span>
                <span v-if="preview(c)" class="inbox-preview block truncate">{{ preview(c) }}</span>
                <span class="inbox-sub">
                  <StateBadge vocab="conversacion" :state="c.state" dot />
                  <time v-if="c.lastMessageAt" :datetime="c.lastMessageAt">{{
                    formatDateTime(c.lastMessageAt)
                  }}</time>
                </span>
              </span>
              <span v-if="c.unreadCount > 0" class="inbox-unread">
                <span aria-hidden="true">{{ c.unreadCount }}</span>
                <span class="sr-only">{{ $t("messages.unread", { n: c.unreadCount }) }}</span>
              </span>
            </NuxtLink>
          </li>
        </ul>
      </section>
      <div :class="{ 'hidden md:block': !activeId }">
        <NuxtPage :page-key="activeId ?? 'none'" />
      </div>
    </div>
  </PageSection>
</template>
