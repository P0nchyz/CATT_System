<script setup lang="ts">
import { ARCHIVO_FIELD, CANAL_ROLES, TT_ROLES } from "@CATT_System/contracts";
import type { Canal, CanalComment, CanalItem } from "@CATT_System/contracts";

const api = useApi();
const { ask } = useConfirm();
const route = useRoute();
const apiBase = useRuntimeConfig().public.apiBase;
const photo = (avatarId: string | null) => (avatarId ? `${apiBase}/archivos/${avatarId}` : null);
const { pending, message, fieldErrors, run } = useSubmit();

const base = `/canal/${route.params.id}`;
const { data: canal, refresh } = await useAsyncData(`canal-${route.params.id}`, () =>
  api<Canal>(base),
);

// ---- publishing
const form = reactive({
  kind: "announcement" as "announcement" | "assignment" | "meeting",
  title: "",
  body: "",
  dueOn: "",
  heldOn: "",
  heldAt: "",
  place: "",
  invitedRoles: [...CANAL_ROLES] as string[],
  useRubric: false,
  maxPoints: 10,
  rubric: [{ title: "", maxPoints: 5 }],
  visibleRoles: [...TT_ROLES] as (typeof TT_ROLES)[number][],
});
const files = ref<{ id: string; filename: string }[]>([]);
async function attach(event: Event) {
  const input = event.target as HTMLInputElement;
  const file = input.files?.[0];
  if (!file) return;
  const data = new FormData();
  data.append(ARCHIVO_FIELD, file);
  const archivo = await run(() =>
    api<{ id: string }>("/archivos", { method: "POST", body: data, query: { kind: "document" } }),
  );
  input.value = "";
  if (archivo) files.value.push({ id: archivo.id, filename: file.name });
}
async function publish() {
  const assignment = form.kind === "assignment";
  const body = {
    kind: form.kind,
    title: form.title,
    body: form.body,
    visibleRoles: form.visibleRoles,
    archivoIds: files.value.map((f) => f.id),
    ...(form.kind === "meeting" && {
      heldOn: form.heldOn,
      heldAt: form.heldAt,
      place: form.place,
      invitedRoles: form.invitedRoles,
    }),
    ...(assignment && {
      ...(form.dueOn && { dueOn: form.dueOn }),
      ...(form.useRubric ? { rubric: form.rubric } : { maxPoints: form.maxPoints }),
    }),
  };
  const item = await run(() => api<CanalItem>(`${base}/items`, { method: "POST", body }));
  if (!item) return;
  Object.assign(form, {
    title: "",
    body: "",
    dueOn: "",
    heldOn: "",
    heldAt: "",
    place: "",
    rubric: [{ title: "", maxPoints: 5 }],
    visibleRoles: [...TT_ROLES],
  });
  files.value = [];
  await refresh();
}

// ---- one publication
const editing = ref<string | null>(null);
const draft = reactive({ title: "", body: "" });
function startEdit(i: CanalItem) {
  editing.value = i.id;
  Object.assign(draft, { title: i.title, body: i.body });
}
async function saveEdit(i: CanalItem) {
  if (await run(() => api(`${base}/items/${i.id}`, { method: "PATCH", body: draft }))) {
    editing.value = null;
    await refresh();
  }
}
async function remove(i: CanalItem) {
  const { t } = useNuxtApp().$i18n;
  if (
    !(await ask({
      title: t("dialog.canalDelete"),
      body: t("canal.confirmDelete"),
      confirmLabel: t("common.delete"),
      destructive: true,
    }))
  )
    return;
  await run(() => api(`${base}/items/${i.id}`, { method: "DELETE" }));
  await refresh();
}
async function toggle(i: CanalItem, role: (typeof TT_ROLES)[number], on: boolean) {
  const roles = on ? [...i.visibleRoles, role] : i.visibleRoles.filter((r) => r !== role);
  await run(() => api(`${base}/items/${i.id}/visibility`, { method: "PUT", body: { roles } }));
  await refresh();
}

// ---- comments
const comments = reactive<Record<string, string>>({});
async function comment(i: CanalItem) {
  const body = comments[i.id]?.trim();
  if (!body) return;
  if (await run(() => api(`${base}/items/${i.id}/comments`, { method: "POST", body: { body } }))) {
    comments[i.id] = "";
    await refresh();
  }
}
const editingComment = ref<string | null>(null);
const commentDraft = ref("");
function startEditComment(c: CanalComment) {
  editingComment.value = c.id;
  commentDraft.value = c.body;
}
async function saveComment(c: CanalComment) {
  const body = { body: commentDraft.value };
  if (await run(() => api(`${base}/comments/${c.id}`, { method: "PATCH", body }))) {
    editingComment.value = null;
    await refresh();
  }
}
async function removeComment(c: CanalComment) {
  await run(() => api(`${base}/comments/${c.id}`, { method: "DELETE" }));
  await refresh();
}
useLive([`canal:${route.params.id}`], refresh);
</script>

<template>
  <PageSection v-if="canal" :title="`${$t('canal.title')} · ${canal.ejecucion.grupo.code}`">
    <header class="class-banner">
      <div class="class-banner-main">
        <p class="class-banner-title">
          <NuxtLink :to="`/protocolos/${canal.protocolo.id}`">{{ canal.protocolo.title }}</NuxtLink>
        </p>
        <p class="class-banner-sub">
          <template v-if="canal.protocolo.publicId">{{ canal.protocolo.publicId }} · </template>
          {{ $t(`grupos.stages.${canal.ejecucion.stage}`) }} ·
          {{
            $t("canal.dates", {
              from: formatDate(canal.ejecucion.grupo.startsOn),
              to: formatDate(canal.ejecucion.grupo.endsOn),
            })
          }}
        </p>
        <p class="class-banner-roles">
          <template v-if="canal.roles.length">
            {{ $t("canal.youAre") }}:
            {{ canal.roles.map((r) => $t(`canal.roles.${r}`)).join(", ") }}
          </template>
          <template v-else>{{ $t("canal.readOnlyStaff") }}</template>
        </p>
      </div>
      <div class="class-banner-actions">
        <UiStatusBadge
          :tone="
            canal.ejecucion.state === 'finalized'
              ? 'neutral'
              : canal.ejecucion.state === 'in_progress'
                ? 'success'
                : 'info'
          "
          :label="$t(`grupos.ejecucionStates.${canal.ejecucion.state}`)"
        />
        <NuxtLink v-if="canal.chatId" :to="`/mensajes/${canal.chatId}`" class="button">
          <UiIcon name="chat-circle-text" />{{ $t("canal.chat") }}
        </NuxtLink>
      </div>
    </header>
    <UiAlert v-if="!canal.open" tone="info" live>{{ $t("canal.closed") }}</UiAlert>
    <UiAlert v-if="message" tone="danger">{{ message }}</UiAlert>

    <UiTabs
      :label="$t('canal.tabs')"
      :tabs="[
        { id: 'tablon', label: $t('canal.tabStream') },
        { id: 'trabajo', label: $t('canal.tabWork') },
        { id: 'calificaciones', label: $t('canal.tabGrades') },
        { id: 'personas', label: $t('canal.tabPeople') },
      ]"
    >
      <!-- ============ Tablón ============ -->
      <template #tablon>
        <div class="class-stream">
          <div class="class-feed">
            <details v-if="canal.canPublish && canal.open" class="post-composer">
              <summary>
                <UiIcon name="pencil-simple" />
                <span>{{ $t("canal.composePrompt") }}</span>
              </summary>
              <form @submit.prevent="publish">
                <fieldset class="chip-group">
                  <legend>{{ $t("canal.kind") }}</legend>
                  <label class="chip">
                    <input v-model="form.kind" type="radio" value="announcement" />
                    <span>{{ $t("canal.announcement") }}</span>
                  </label>
                  <label class="chip">
                    <input v-model="form.kind" type="radio" value="meeting" />
                    <span>{{ $t("canal.meeting") }}</span>
                  </label>
                  <label v-if="canal.canAssign" class="chip">
                    <input v-model="form.kind" type="radio" value="assignment" />
                    <span>{{ $t("canal.assignment") }}</span>
                  </label>
                </fieldset>
                <FormField
                  v-slot="{ id, a11y }"
                  :label="$t('canal.itemTitle')"
                  :errors="fieldErrors.title"
                >
                  <input :id="id" v-bind="a11y" v-model="form.title" required maxlength="150" />
                </FormField>
                <FormField
                  v-slot="{ id, a11y }"
                  :label="$t('canal.itemBody')"
                  :errors="fieldErrors.body"
                >
                  <textarea
                    :id="id"
                    v-bind="a11y"
                    v-model="form.body"
                    required
                    maxlength="4000"
                    rows="4"
                  />
                </FormField>
                <div v-if="form.kind === 'meeting'" class="form-grid">
                  <FormField
                    v-slot="{ id, a11y }"
                    :label="$t('canal.heldOn')"
                    :errors="fieldErrors.heldOn"
                  >
                    <input :id="id" v-bind="a11y" v-model="form.heldOn" type="date" required />
                  </FormField>
                  <FormField
                    v-slot="{ id, a11y }"
                    :label="$t('canal.heldAt')"
                    :errors="fieldErrors.heldAt"
                  >
                    <input :id="id" v-bind="a11y" v-model="form.heldAt" type="time" required />
                  </FormField>
                  <FormField
                    v-slot="{ id, a11y }"
                    :label="$t('canal.place')"
                    :errors="fieldErrors.place"
                  >
                    <input :id="id" v-bind="a11y" v-model="form.place" maxlength="200" />
                  </FormField>
                </div>
                <fieldset v-if="form.kind === 'meeting'" class="check-group">
                  <legend>{{ $t("canal.invited") }}</legend>
                  <label v-for="r in CANAL_ROLES" :key="r" class="check">
                    <input v-model="form.invitedRoles" type="checkbox" :value="r" />
                    <span>{{ $t(`canal.roles.${r}`) }}</span>
                  </label>
                </fieldset>
                <template v-if="form.kind === 'assignment'">
                  <FormField
                    v-slot="{ id, a11y }"
                    :label="$t('canal.dueOn')"
                    :errors="fieldErrors.dueOn"
                  >
                    <input :id="id" v-bind="a11y" v-model="form.dueOn" type="date" />
                  </FormField>
                  <label class="check">
                    <input v-model="form.useRubric" type="checkbox" />
                    <span>{{ $t("canal.useRubric") }}</span>
                  </label>
                  <FormField
                    v-if="!form.useRubric"
                    v-slot="{ id, a11y }"
                    :label="$t('canal.maxPoints')"
                    :errors="fieldErrors.maxPoints"
                  >
                    <input
                      :id="id"
                      v-bind="a11y"
                      v-model.number="form.maxPoints"
                      type="number"
                      min="1"
                      max="1000"
                    />
                  </FormField>
                  <fieldset v-else class="rubric-editor">
                    <legend>{{ $t("canal.rubric") }}</legend>
                    <div v-for="(c, n) in form.rubric" :key="n" class="rubric-row">
                      <input
                        v-model="c.title"
                        required
                        maxlength="100"
                        :aria-label="`${$t('canal.criterion')} ${n + 1}`"
                      />
                      <input
                        v-model.number="c.maxPoints"
                        type="number"
                        min="1"
                        max="1000"
                        :aria-label="`${$t('canal.maxPoints')} ${n + 1}`"
                      />
                      <button
                        v-if="form.rubric.length > 1"
                        type="button"
                        data-variant="danger-quiet"
                        @click="form.rubric.splice(n, 1)"
                      >
                        {{ $t("common.delete") }}
                        <span class="sr-only">{{ $t("canal.criterion") }} {{ n + 1 }}</span>
                      </button>
                    </div>
                    <button type="button" @click="form.rubric.push({ title: '', maxPoints: 5 })">
                      {{ $t("canal.addCriterion") }}
                    </button>
                  </fieldset>
                </template>
                <fieldset v-if="form.kind !== 'meeting'" class="check-group">
                  <legend>{{ $t("canal.visibleTo") }}</legend>
                  <small>{{ $t("canal.alumnosAlways") }}</small>
                  <label v-for="r in TT_ROLES" :key="r" class="check">
                    <input v-model="form.visibleRoles" type="checkbox" :value="r" />
                    <span>{{ $t(`canal.roles.${r}`) }}</span>
                  </label>
                </fieldset>
                <FormField
                  v-slot="{ id, a11y }"
                  :label="$t('canal.attach')"
                  :hint="$t('canal.attachHint')"
                >
                  <input :id="id" v-bind="a11y" type="file" @change="attach" />
                </FormField>
                <ul v-if="files.length" class="file-chips">
                  <li v-for="f in files" :key="f.id">
                    <UiIcon name="file-text" />{{ f.filename }}
                  </li>
                </ul>
                <div class="form-actions">
                  <button type="submit" :disabled="pending" :aria-busy="pending || undefined">
                    {{ $t("canal.publishSubmit") }}
                  </button>
                </div>
              </form>
            </details>

            <UiEmptyState v-if="!canal.items.length" icon="chat-circle-text">{{
              $t("canal.empty")
            }}</UiEmptyState>

            <article
              v-for="i in canal.items"
              :id="`item-${i.id}`"
              :key="i.id"
              class="post"
              :data-kind="i.meeting ? 'meeting' : i.assignment ? 'assignment' : 'announcement'"
            >
              <header class="post-head">
                <UiAvatar :name="fullName(i.author)" :src="photo(i.author.avatarId)" :size="40" />
                <div class="post-who">
                  <p class="post-author">
                    <PersonLink :person="i.author" />
                    <UiStatusBadge tone="neutral" :label="$t(`canal.roles.${i.authorRole}`)" />
                  </p>
                  <small>
                    {{ formatDateTime(i.createdAt)
                    }}<template v-if="i.editedAt"> · {{ $t("canal.edited") }}</template>
                  </small>
                </div>
                <span
                  class="post-kind"
                  :data-kind="i.meeting ? 'meeting' : i.assignment ? 'assignment' : 'announcement'"
                >
                  <UiIcon
                    :name="
                      i.meeting
                        ? 'calendar-dots'
                        : i.assignment
                          ? 'clipboard-text'
                          : 'chat-circle-text'
                    "
                  />
                  {{
                    $t(
                      i.meeting
                        ? "canal.meeting"
                        : i.assignment
                          ? "canal.assignment"
                          : "canal.announcement",
                    )
                  }}
                </span>
              </header>

              <div class="post-body">
                <template v-if="editing === i.id">
                  <form @submit.prevent="saveEdit(i)">
                    <input
                      v-model="draft.title"
                      required
                      maxlength="150"
                      :aria-label="$t('canal.itemTitle')"
                    />
                    <textarea
                      v-model="draft.body"
                      required
                      maxlength="4000"
                      rows="4"
                      :aria-label="$t('canal.itemBody')"
                    />
                    <div class="form-actions">
                      <button type="submit" :disabled="pending" :aria-busy="pending || undefined">
                        {{ $t("common.save") }}
                      </button>
                      <button type="button" data-variant="tertiary" @click="editing = null">
                        {{ $t("common.cancel") }}
                      </button>
                    </div>
                  </form>
                </template>
                <template v-else>
                  <h3 class="post-title">{{ i.title }}</h3>
                  <p class="post-text">{{ i.body }}</p>
                  <ul v-if="i.attachments.length" class="file-chips">
                    <li v-for="a in i.attachments" :key="a.id">
                      <a :href="`${apiBase}/archivos/${a.id}`"
                        ><UiIcon name="file-text" /><span>{{ a.filename }}</span></a
                      >
                    </li>
                  </ul>
                  <CanalMeeting
                    v-if="i.meeting"
                    :item="i"
                    :meeting="i.meeting"
                    :base="base"
                    :open="canal.open"
                    @changed="refresh"
                  />
                  <CanalAssignment
                    v-if="i.assignment"
                    :item="i"
                    :assignment="i.assignment"
                    :base="base"
                    @changed="refresh"
                  />
                </template>
              </div>

              <footer class="post-foot">
                <div v-if="i.mine && canal.open && editing !== i.id" class="post-actions">
                  <button type="button" data-variant="tertiary" @click="startEdit(i)">
                    <UiIcon name="pencil-simple" />{{ $t("common.edit") }}
                  </button>
                  <button
                    type="button"
                    :disabled="pending"
                    data-variant="danger-quiet"
                    :aria-busy="pending || undefined"
                    @click="remove(i)"
                  >
                    <UiIcon name="trash" />{{ $t("common.delete") }}
                  </button>
                </div>

                <details v-if="!i.meeting" class="post-audience">
                  <summary>
                    <UiIcon name="eye" />
                    {{ $t("canal.audience") }}
                  </summary>
                  <fieldset v-if="i.mine" class="check-group">
                    <legend class="sr-only">{{ $t("canal.visibleTo") }}</legend>
                    <label v-for="r in TT_ROLES" :key="r" class="check">
                      <input
                        type="checkbox"
                        :checked="i.visibleRoles.includes(r)"
                        :disabled="pending"
                        @change="toggle(i, r, ($event.target as HTMLInputElement).checked)"
                      />
                      <span>{{ $t(`canal.roles.${r}`) }}</span>
                    </label>
                  </fieldset>
                  <p v-else>
                    {{ $t("canal.visibleTo") }}: {{ $t("canal.roles.alumno") }}
                    <template v-for="r in i.visibleRoles" :key="r"
                      >, {{ $t(`canal.roles.${r}`) }}</template
                    >
                  </p>
                </details>

                <section class="post-comments" :aria-label="$t('canal.comments')">
                  <h4>
                    {{ $t("canal.comments") }}
                    <span v-if="i.comments.length">({{ i.comments.length }})</span>
                  </h4>
                  <ul v-if="i.comments.length">
                    <li v-for="c in i.comments" :key="c.id" class="comment">
                      <UiAvatar
                        :name="fullName(c.author)"
                        :src="photo(c.author.avatarId)"
                        :size="32"
                      />
                      <div class="comment-main">
                        <template v-if="c.deleted">
                          <p class="comment-deleted">{{ $t("canal.commentDeleted") }}</p>
                        </template>
                        <template v-else-if="editingComment === c.id">
                          <form class="comment-edit" @submit.prevent="saveComment(c)">
                            <input
                              v-model="commentDraft"
                              required
                              maxlength="2000"
                              :aria-label="$t('canal.comment')"
                            />
                            <div class="form-actions">
                              <button
                                type="submit"
                                :disabled="pending"
                                :aria-busy="pending || undefined"
                              >
                                {{ $t("common.save") }}
                              </button>
                              <button
                                type="button"
                                data-variant="tertiary"
                                @click="editingComment = null"
                              >
                                {{ $t("common.cancel") }}
                              </button>
                            </div>
                          </form>
                        </template>
                        <template v-else>
                          <p class="comment-head">
                            <strong><PersonLink :person="c.author" /></strong>
                            <small>
                              {{ formatDateTime(c.createdAt)
                              }}<template v-if="c.edited"> · {{ $t("canal.edited") }}</template>
                            </small>
                          </p>
                          <p class="comment-text">{{ c.body }}</p>
                          <p v-if="c.mine && canal.open" class="comment-actions">
                            <button
                              type="button"
                              data-variant="tertiary"
                              @click="startEditComment(c)"
                            >
                              {{ $t("common.edit") }}
                            </button>
                            <button
                              type="button"
                              :disabled="pending"
                              data-variant="danger-quiet"
                              :aria-busy="pending || undefined"
                              @click="removeComment(c)"
                            >
                              {{ $t("common.delete") }}
                            </button>
                          </p>
                        </template>
                      </div>
                    </li>
                  </ul>
                  <form
                    v-if="canal.roles.length && canal.open"
                    class="comment-form"
                    @submit.prevent="comment(i)"
                  >
                    <input
                      v-model="comments[i.id]"
                      maxlength="2000"
                      :placeholder="$t('canal.commentPlaceholder')"
                      :aria-label="$t('canal.comment')"
                    />
                    <button type="submit" :disabled="pending" :aria-busy="pending || undefined">
                      {{ $t("canal.commentSubmit") }}
                    </button>
                  </form>
                </section>
              </footer>
            </article>
          </div>

          <aside class="class-side" :aria-label="$t('canal.upcoming')">
            <section class="side-card">
              <h2>{{ $t("canal.upcoming") }}</h2>
              <p v-if="!upcomingItems(canal.items).length" class="side-none">
                {{ $t("canal.nothingUpcoming") }}
              </p>
              <ul v-else>
                <li v-for="u in upcomingItems(canal.items)" :key="u.id">
                  <UiIcon :name="u.kind === 'meeting' ? 'calendar-dots' : 'clipboard-text'" />
                  <div>
                    <a
                      :href="`#item-${u.id}`"
                      @click="$router.replace({ query: { ...$route.query, tab: 'tablon' } })"
                      >{{ u.title }}</a
                    >
                    <small
                      >{{ u.kind === "assignment" ? `${$t("canal.due")}: ` : ""
                      }}{{ formatDate(u.day)
                      }}<template v-if="u.time"> · {{ u.time }}</template></small
                    >
                  </div>
                </li>
              </ul>
            </section>
          </aside>
        </div>
      </template>

      <!-- ============ Trabajo de clase (list only) ============ -->
      <template #trabajo>
        <UiEmptyState
          v-if="!canal.items.some((x) => x.assignment || x.meeting)"
          icon="clipboard-text"
        >
          {{ $t("canal.workEmpty") }}
        </UiEmptyState>
        <ul v-else class="work-list">
          <li
            v-for="i in canal.items.filter((x) => x.assignment || x.meeting)"
            :key="i.id"
            class="work-row"
          >
            <span class="work-icon" :data-kind="i.meeting ? 'meeting' : 'assignment'">
              <UiIcon :name="i.meeting ? 'calendar-dots' : 'clipboard-text'" />
            </span>
            <div class="work-main">
              <NuxtLink
                :to="{ query: { tab: 'tablon' }, hash: `#item-${i.id}` }"
                class="work-title"
                >{{ i.title }}</NuxtLink
              >
              <small>
                <template v-if="i.assignment">
                  {{
                    i.assignment.dueOn
                      ? `${$t("canal.due")}: ${formatDate(i.assignment.dueOn)}`
                      : $t("canal.assignment")
                  }}
                </template>
                <template v-else-if="i.meeting">
                  {{ formatDate(i.meeting.heldOn) }} · {{ i.meeting.heldAt
                  }}<template v-if="i.meeting.place"> · {{ i.meeting.place }}</template>
                </template>
              </small>
            </div>
            <template v-if="i.assignment">
              <UiStatusBadge
                v-if="i.assignment.submission?.late"
                tone="warning"
                :label="$t('canal.late')"
              />
              <UiStatusBadge
                v-else-if="i.assignment.submission"
                tone="success"
                :label="$t('canal.handedIn')"
              />
              <UiStatusBadge v-else tone="neutral" :label="$t('canal.pendingHandIn')" />
            </template>
          </li>
        </ul>
      </template>

      <!-- ============ Calificaciones ============ -->
      <template #calificaciones>
        <CanalResultados :ejecucion-id="String(route.params.id)" />
      </template>

      <!-- ============ Personas ============ -->
      <template #personas>
        <CanalPersonas :canal="canal" />
      </template>
    </UiTabs>
  </PageSection>
</template>
