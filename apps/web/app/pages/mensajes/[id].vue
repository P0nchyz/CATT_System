<script setup lang="ts">
import { ARCHIVO_FIELD } from "@CATT_System/contracts";
import type { ConversationDetail, Message, MessagePage } from "@CATT_System/contracts";

definePageMeta({ types: ["alumno", "profesor", "personal_catt", "director_externo"] });

const api = useApi();
const route = useRoute();
const { user } = useAuth();
const apiBase = useRuntimeConfig().public.apiBase;
const id = String(route.params.id);
const { pending, message: error, run } = useSubmit();

const { data: conversation } = await useAsyncData(`conversation-${id}`, () =>
  api<ConversationDetail>(`/conversations/${id}`),
);
const { data: first } = await useAsyncData(`messages-${id}`, () =>
  api<MessagePage>(`/conversations/${id}/messages`),
);
// Oldest first on screen.
const items = ref<Message[]>([]);
const hasMore = ref(false);
watchEffect(() => {
  if (first.value && items.value.length === 0) {
    items.value = [...first.value.items].reverse();
    hasMore.value = first.value.hasMore;
  }
});

// Opening the conversation clears its unread count and notification (participants only).
async function markRead() {
  if (!conversation.value?.isParticipant) return;
  try {
    await api(`/conversations/${id}/read`, { method: "POST" });
  } catch {
    // Not important: the next visit marks it again.
  }
}
onMounted(markRead);

function upsert(m: Message) {
  const at = items.value.findIndex((x) => x.id === m.id);
  if (at >= 0) items.value[at] = m;
  else items.value.push(m);
}
useRealtime((e) => {
  if (
    (e.type === "message.created" || e.type === "message.updated") &&
    e.message.conversationId === id
  ) {
    upsert(e.message);
    // I am looking at the conversation: what arrives is read.
    if (e.type === "message.created" && e.message.authorId !== user.value?.id) void markRead();
  } else if (e.type === "conversation.closed" && e.conversationId === id && conversation.value) {
    conversation.value.state = "closed";
  }
});

async function older() {
  const before = items.value[0]?.id;
  if (!before) return;
  const page = await run(() =>
    api<MessagePage>(`/conversations/${id}/messages`, { query: { before } }),
  );
  if (!page) return;
  items.value = [...page.items.reverse(), ...items.value];
  hasMore.value = page.hasMore;
}

const body = ref("");
const files = ref<{ id: string; filename: string }[]>([]);
async function attach(event: Event) {
  const input = event.target as HTMLInputElement;
  const file = input.files?.[0];
  if (!file) return;
  const form = new FormData();
  form.append(ARCHIVO_FIELD, file);
  const kind = file.type.startsWith("image/") ? "image" : "pdf";
  const archivo = await run(() =>
    api<{ id: string }>("/archivos", { method: "POST", body: form, query: { kind } }),
  );
  input.value = "";
  if (archivo) files.value.push({ id: archivo.id, filename: file.name });
}
async function send() {
  const sent = await run(() =>
    api<Message>(`/conversations/${id}/messages`, {
      method: "POST",
      body: { body: body.value, archivoIds: files.value.map((f) => f.id) },
    }),
  );
  if (sent) {
    upsert(sent);
    body.value = "";
    files.value = [];
  }
}

const editing = ref<string | null>(null);
const draft = ref("");
function startEdit(m: Message) {
  editing.value = m.id;
  draft.value = m.body;
}
async function saveEdit(m: Message) {
  const updated = await run(() =>
    api<Message>(`/messages/${m.id}`, { method: "PATCH", body: { body: draft.value } }),
  );
  if (updated) {
    upsert(updated);
    editing.value = null;
  }
}
async function remove(m: Message) {
  const updated = await run(() => api<Message>(`/messages/${m.id}`, { method: "DELETE" }));
  if (updated) upsert(updated);
}
async function close() {
  const updated = await run(() =>
    api<ConversationDetail>(`/conversations/${id}/close`, { method: "POST" }),
  );
  if (updated) conversation.value = updated;
}

const nameOf = (userId: string) => {
  const p = conversation.value?.participants.find((x) => x.userId === userId);
  return p ? `${p.name} ${p.lastName}` : "";
};
const canWrite = computed(
  () => conversation.value?.isParticipant && conversation.value.state === "open",
);
</script>

<template>
  <PageSection v-if="conversation" :title="$t('messages.conversation')">
    <p v-if="error" role="alert">{{ error }}</p>
    <p>{{ conversation.participants.map((p) => `${p.name} ${p.lastName}`).join(", ") }}</p>
    <p>
      {{ $t(`messages.states.${conversation.state}`) }} · <em>{{ conversation.staffNotice }}</em>
    </p>
    <button v-if="canWrite" type="button" :disabled="pending" @click="close">
      {{ $t("messages.close") }}
    </button>

    <button v-if="hasMore" type="button" @click="older">{{ $t("messages.older") }}</button>
    <ul>
      <li v-for="m in items" :key="m.id">
        <strong>{{ nameOf(m.authorId) }}</strong>
        <time :datetime="m.createdAt"> {{ new Date(m.createdAt).toLocaleString("es-MX") }}</time>
        <em v-if="m.edited"> · {{ $t("messages.edited") }}</em>
        <p v-if="m.deleted">
          <em>{{ $t("messages.deleted") }}</em>
        </p>
        <template v-else>
          <form v-if="editing === m.id" @submit.prevent="saveEdit(m)">
            <input v-model="draft" maxlength="2000" :aria-label="$t('messages.text')" required />
            <button type="submit">{{ $t("common.save") }}</button>
            <button type="button" @click="editing = null">{{ $t("common.cancel") }}</button>
          </form>
          <p v-else-if="m.body" style="white-space: pre-wrap">{{ m.body }}</p>
          <ul v-if="m.attachments.length">
            <li v-for="a in m.attachments" :key="a.id">
              <img
                v-if="a.contentType.startsWith('image/')"
                :src="`${apiBase}/archivos/${a.id}`"
                :alt="a.filename"
                width="160"
              />
              <a v-else :href="`${apiBase}/archivos/${a.id}`">{{ a.filename }}</a>
            </li>
          </ul>
          <template v-if="canWrite && m.authorId === user?.id && editing !== m.id">
            <button type="button" @click="startEdit(m)">{{ $t("messages.edit") }}</button>
            <button type="button" @click="remove(m)">{{ $t("common.delete") }}</button>
          </template>
        </template>
      </li>
    </ul>

    <form v-if="canWrite" @submit.prevent="send">
      <FormField v-slot="{ id: fid }" :label="$t('messages.text')">
        <textarea :id="fid" v-model="body" maxlength="2000" rows="3" />
      </FormField>
      <ul>
        <li v-for="f in files" :key="f.id">{{ f.filename }}</li>
      </ul>
      <FormField v-if="files.length < 5" v-slot="{ id: fid }" :label="$t('messages.attach')">
        <input
          :id="fid"
          type="file"
          accept="application/pdf,image/png,image/jpeg,image/webp"
          @change="attach"
        />
      </FormField>
      <button type="submit" :disabled="pending || (!body.trim() && !files.length)">
        {{ $t("messages.send") }}
      </button>
    </form>
  </PageSection>
</template>
