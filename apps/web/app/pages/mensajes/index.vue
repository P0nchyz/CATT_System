<script setup lang="ts">
import type { ConversationList, ConversationSummary } from "@CATT_System/contracts";

definePageMeta({ types: ["alumno", "profesor", "personal_catt", "director_externo"] });

const api = useApi();
const { user } = useAuth();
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
    e.type === "message.created"
  ) {
    void refresh();
  }
});
const names = (c: ConversationSummary) =>
  c.participants
    .filter((p) => all.value || p.userId !== user.value?.id)
    .map((p) => [p.name, p.lastName].join(" "))
    .join(", ");
</script>

<template>
  <PageSection :title="$t('messages.title')">
    <label v-if="user?.type === 'personal_catt'">
      <input v-model="all" type="checkbox" /> <span>{{ $t("messages.all") }}</span>
    </label>
    <p v-if="!data?.items.length">{{ $t("messages.none") }}</p>
    <ul v-else>
      <li v-for="c in data.items" :key="c.id">
        <NuxtLink :to="`/mensajes/${c.id}`">{{ names(c) }}</NuxtLink>
        — {{ $t(`messages.states.${c.state}`) }}
        <strong v-if="c.unreadCount > 0">{{ $t("messages.unread", { n: c.unreadCount }) }}</strong>
      </li>
    </ul>
  </PageSection>
</template>
