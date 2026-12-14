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
const { ask } = useConfirm();
const { t } = useI18n();

const { data: conversation, refresh: refreshConversation } = await useAsyncData(
  `conversation-${id}`,
  () => api<ConversationDetail>(`/conversations/${id}`),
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
    // The list beside the conversation drops its unread count.
    await refreshNuxtData("conversations");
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
  const sure = await ask({
    title: t("messages.deleteTitle"),
    body: t("messages.confirmDelete"),
    confirmLabel: t("common.delete"),
    destructive: true,
  });
  if (!sure) return;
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
const photo = (userId: string) => {
  const avatarId = conversation.value?.participants.find((x) => x.userId === userId)?.avatarId;
  return avatarId ? `${apiBase}/archivos/${avatarId}` : null;
};

// "Visto" under my latest message once the other people have read up to it.
useLive([`conversation:${id}`], refreshConversation);
const lastMine = computed(() =>
  [...items.value].reverse().find((m) => m.authorId === user.value?.id && !m.deleted),
);
const seenBy = computed(() => {
  const m = lastMine.value;
  if (!m || !conversation.value) return 0;
  return conversation.value.reads.filter((r) => r.lastReadAt >= m.createdAt).length;
});
const seenLabel = computed(() => {
  const total = conversation.value?.reads.length ?? 0;
  if (seenBy.value === 0) return "";
  return total > 1 ? t("chat.seenBy", { n: seenBy.value }) : t("chat.seen");
});
const canWrite = computed(
  () => conversation.value?.isParticipant && conversation.value.state === "open",
);
</script>

<template>
  <div v-if="conversation">
    <UiAlert v-if="error" tone="danger">{{ error }}</UiAlert>
    <div class="chat">
      <header class="chat-head">
        <NuxtLink to="/mensajes" class="chat-back md:hidden" :aria-label="$t('chat.back')">
          <UiIcon name="caret-down" />
        </NuxtLink>
        <span class="chat-avatars" aria-hidden="true">
          <UiAvatar
            v-for="p in conversation.participants
              .filter((x) => x.userId !== user?.id || (conversation?.participants.length ?? 0) < 2)
              .slice(0, 2)"
            :key="p.userId"
            :name="`${p.name} ${p.lastName}`"
            :src="photo(p.userId)"
            :size="40"
          />
        </span>
        <div class="chat-title">
          <p class="chat-names">
            {{
              conversation.participants
                .filter((p) => p.userId !== user?.id || !conversation?.isParticipant)
                .map((p) => `${p.name} ${p.lastName}`)
                .join(", ")
            }}
          </p>
          <StateBadge vocab="conversacion" :state="conversation.state" />
        </div>
        <button
          v-if="canWrite"
          type="button"
          data-variant="tertiary"
          :disabled="pending"
          :aria-busy="pending || undefined"
          @click="close"
        >
          {{ $t("messages.close") }}
        </button>
      </header>
      <p class="chat-notice">
        <UiIcon name="eye" />
        <small>{{ conversation.staffNotice }}</small>
      </p>

      <UiChatLog>
        <div v-if="hasMore" class="chat-older">
          <button type="button" data-variant="tertiary" @click="older">
            {{ $t("messages.older") }}
          </button>
        </div>
        <template v-for="g in groupMessages(items)" :key="g.key">
          <p v-if="g.newDay" class="chat-day">
            <span>{{
              chatDayLabel(g.day).kind === "date"
                ? formatDate(g.day)
                : $t(`chat.${chatDayLabel(g.day).kind}`)
            }}</span>
          </p>
          <div class="msg-group" :data-mine="g.authorId === user?.id ? '' : undefined">
            <UiAvatar
              v-if="g.authorId !== user?.id"
              :name="nameOf(g.authorId)"
              :src="photo(g.authorId)"
              :size="32"
              class="msg-avatar"
            />
            <div class="msg-col">
              <p v-if="g.authorId !== user?.id" class="msg-author">{{ nameOf(g.authorId) }}</p>
              <div
                v-for="(m, mi) in g.messages"
                :key="m.id"
                class="msg"
                :data-msg="m.id"
                :data-deleted="m.deleted ? '' : undefined"
              >
                <div class="bubble">
                  <p v-if="m.deleted" class="bubble-deleted">{{ $t("messages.deleted") }}</p>
                  <template v-else>
                    <form v-if="editing === m.id" class="bubble-edit" @submit.prevent="saveEdit(m)">
                      <textarea
                        v-model="draft"
                        maxlength="2000"
                        rows="2"
                        :aria-label="$t('messages.text')"
                        required
                        @keydown.enter.exact.prevent="draft.trim() && saveEdit(m)"
                        @keydown.esc="editing = null"
                      />
                      <div class="bubble-edit-actions">
                        <button type="button" data-variant="tertiary" @click="editing = null">
                          {{ $t("common.cancel") }}
                        </button>
                        <button type="submit">{{ $t("common.save") }}</button>
                      </div>
                    </form>
                    <p v-else-if="m.body" class="bubble-text">{{ m.body }}</p>
                    <ul v-if="m.attachments.length" class="bubble-files">
                      <li v-for="a in m.attachments" :key="a.id">
                        <a
                          v-if="a.contentType.startsWith('image/')"
                          :href="`${apiBase}/archivos/${a.id}`"
                          class="bubble-image"
                        >
                          <img
                            :src="`${apiBase}/archivos/${a.id}`"
                            :alt="a.filename"
                            loading="lazy"
                          />
                        </a>
                        <a v-else :href="`${apiBase}/archivos/${a.id}`" class="bubble-file">
                          <UiIcon name="file-text" /><span>{{ a.filename }}</span>
                        </a>
                      </li>
                    </ul>
                  </template>
                </div>
                <div
                  v-if="canWrite && m.authorId === user?.id && !m.deleted && editing !== m.id"
                  class="msg-actions"
                  role="group"
                  :aria-label="$t('chat.messageActions')"
                >
                  <button
                    type="button"
                    data-variant="tertiary"
                    :aria-label="$t('messages.edit')"
                    :title="$t('messages.edit')"
                    @click="startEdit(m)"
                  >
                    <UiIcon name="pencil-simple" />
                  </button>
                  <button
                    type="button"
                    data-variant="danger-quiet"
                    :aria-label="$t('common.delete')"
                    :title="$t('common.delete')"
                    @click="remove(m)"
                  >
                    <UiIcon name="trash" />
                  </button>
                </div>
                <p v-if="mi === g.messages.length - 1" class="msg-meta">
                  <time :datetime="m.createdAt">{{ formatTime(m.createdAt) }}</time>
                  <template v-if="m.edited"> · {{ $t("messages.edited") }}</template>
                  <template v-if="m.id === lastMine?.id && seenLabel"> · {{ seenLabel }}</template>
                </p>
              </div>
            </div>
          </div>
        </template>
      </UiChatLog>

      <form v-if="canWrite" class="composer" @submit.prevent="send">
        <ul v-if="files.length" class="composer-files" :aria-label="$t('messages.attach')">
          <li v-for="(f, fi) in files" :key="f.id">
            <UiIcon name="file-text" /><span>{{ f.filename }}</span>
            <button
              type="button"
              data-variant="tertiary"
              :aria-label="`${$t('chat.removeFile')}: ${f.filename}`"
              @click="files.splice(fi, 1)"
            >
              <UiIcon name="x" />
            </button>
          </li>
        </ul>
        <div class="composer-row">
          <label v-if="files.length < 5" class="composer-attach" :title="$t('messages.attach')">
            <UiIcon name="plus" />
            <span class="sr-only">{{ $t("messages.attach") }}</span>
            <input
              type="file"
              class="sr-only"
              accept="application/pdf,image/png,image/jpeg,image/webp"
              @change="attach"
            />
          </label>
          <textarea
            v-model="body"
            class="composer-input"
            maxlength="2000"
            rows="1"
            :aria-label="$t('messages.text')"
            :aria-describedby="`${id}-hint`"
            @keydown.enter.exact.prevent="(body.trim() || files.length) && !pending && send()"
          />
          <button
            type="submit"
            class="composer-send"
            :disabled="pending || (!body.trim() && !files.length)"
            :aria-busy="pending || undefined"
          >
            {{ $t("messages.send") }}
          </button>
        </div>
        <small :id="`${id}-hint`" class="composer-hint">{{ $t("chat.hint") }}</small>
      </form>
      <p v-else class="composer-closed">
        <UiIcon name="lock-key" />
        {{ conversation.isParticipant ? $t("chat.closed") : $t("chat.readOnly") }}
      </p>
    </div>
  </div>
</template>
