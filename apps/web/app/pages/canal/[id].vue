<script setup lang="ts">
import { ARCHIVO_FIELD, CANAL_ROLES, TT_ROLES } from "@CATT_System/contracts";
import type { Canal, CanalComment, CanalItem } from "@CATT_System/contracts";

const api = useApi();
const route = useRoute();
const apiBase = useRuntimeConfig().public.apiBase;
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
  if (!confirm(useNuxtApp().$i18n.t("canal.confirmDelete"))) return;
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
    <p>
      <NuxtLink :to="`/protocolos/${canal.protocolo.id}`">{{ canal.protocolo.title }}</NuxtLink>
      <template v-if="canal.protocolo.publicId"> · {{ canal.protocolo.publicId }}</template>
      · {{ $t(`grupos.stages.${canal.ejecucion.stage}`) }} · {{ canal.ejecucion.grupo.startsOn }} —
      {{ canal.ejecucion.grupo.endsOn }}
    </p>
    <p v-if="canal.roles.length">
      {{ $t("canal.youAre") }}: {{ canal.roles.map((r) => $t(`canal.roles.${r}`)).join(", ") }}
    </p>
    <p v-else>{{ $t("canal.readOnlyStaff") }}</p>
    <p v-if="!canal.open" role="status">{{ $t("canal.closed") }}</p>
    <p v-if="canal.chatId">
      <NuxtLink :to="`/mensajes/${canal.chatId}`">{{ $t("canal.chat") }}</NuxtLink>
    </p>
    <p v-if="message" role="alert">{{ message }}</p>

    <template v-if="canal.canPublish && canal.open">
      <h2>{{ $t("canal.publish") }}</h2>
      <form @submit.prevent="publish">
        <fieldset>
          <legend>{{ $t("canal.kind") }}</legend>
          <label>
            <input v-model="form.kind" type="radio" value="announcement" />
            {{ $t("canal.announcement") }}
          </label>
          <label>
            <input v-model="form.kind" type="radio" value="meeting" />
            {{ $t("canal.meeting") }}
          </label>
          <label v-if="canal.canAssign">
            <input v-model="form.kind" type="radio" value="assignment" />
            {{ $t("canal.assignment") }}
          </label>
        </fieldset>
        <FormField v-slot="{ id }" :label="$t('canal.itemTitle')" :errors="fieldErrors.title">
          <input :id="id" v-model="form.title" required maxlength="150" />
        </FormField>
        <FormField v-slot="{ id }" :label="$t('canal.itemBody')" :errors="fieldErrors.body">
          <textarea :id="id" v-model="form.body" required maxlength="4000" rows="4" />
        </FormField>
        <template v-if="form.kind === 'meeting'">
          <FormField v-slot="{ id }" :label="$t('canal.heldOn')" :errors="fieldErrors.heldOn">
            <input :id="id" v-model="form.heldOn" type="date" required />
          </FormField>
          <FormField v-slot="{ id }" :label="$t('canal.heldAt')" :errors="fieldErrors.heldAt">
            <input :id="id" v-model="form.heldAt" type="time" required />
          </FormField>
          <FormField v-slot="{ id }" :label="$t('canal.place')" :errors="fieldErrors.place">
            <input :id="id" v-model="form.place" maxlength="200" />
          </FormField>
          <fieldset>
            <legend>{{ $t("canal.invited") }}</legend>
            <label v-for="r in CANAL_ROLES" :key="r">
              <input v-model="form.invitedRoles" type="checkbox" :value="r" />
              {{ $t(`canal.roles.${r}`) }}
            </label>
          </fieldset>
        </template>
        <template v-if="form.kind === 'assignment'">
          <FormField v-slot="{ id }" :label="$t('canal.dueOn')" :errors="fieldErrors.dueOn">
            <input :id="id" v-model="form.dueOn" type="date" />
          </FormField>
          <label>
            <input v-model="form.useRubric" type="checkbox" />
            {{ $t("canal.useRubric") }}
          </label>
          <FormField
            v-if="!form.useRubric"
            v-slot="{ id }"
            :label="$t('canal.maxPoints')"
            :errors="fieldErrors.maxPoints"
          >
            <input :id="id" v-model.number="form.maxPoints" type="number" min="1" max="1000" />
          </FormField>
          <fieldset v-else>
            <legend>{{ $t("canal.rubric") }}</legend>
            <div v-for="(c, n) in form.rubric" :key="n">
              <input
                v-model="c.title"
                required
                maxlength="100"
                :aria-label="$t('canal.criterion')"
              />
              <input
                v-model.number="c.maxPoints"
                type="number"
                min="1"
                max="1000"
                :aria-label="$t('canal.maxPoints')"
              />
              <button v-if="form.rubric.length > 1" type="button" @click="form.rubric.splice(n, 1)">
                {{ $t("common.delete") }}
              </button>
            </div>
            <button type="button" @click="form.rubric.push({ title: '', maxPoints: 5 })">
              {{ $t("canal.addCriterion") }}
            </button>
          </fieldset>
        </template>
        <fieldset v-if="form.kind !== 'meeting'">
          <legend>{{ $t("canal.visibleTo") }}</legend>
          <p>{{ $t("canal.alumnosAlways") }}</p>
          <label v-for="r in TT_ROLES" :key="r">
            <input v-model="form.visibleRoles" type="checkbox" :value="r" />
            {{ $t(`canal.roles.${r}`) }}
          </label>
        </fieldset>
        <FormField v-slot="{ id }" :label="$t('canal.attach')" :hint="$t('canal.attachHint')">
          <input :id="id" type="file" @change="attach" />
        </FormField>
        <ul>
          <li v-for="f in files" :key="f.id">{{ f.filename }}</li>
        </ul>
        <button type="submit" :disabled="pending">{{ $t("canal.publishSubmit") }}</button>
      </form>
    </template>

    <CanalResultados :ejecucion-id="String(route.params.id)" />

    <h2>{{ $t("canal.items") }}</h2>
    <p v-if="!canal.items.length">{{ $t("canal.empty") }}</p>
    <article v-for="i in canal.items" :key="i.id">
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
          <button type="submit" :disabled="pending">{{ $t("common.save") }}</button>
          <button type="button" @click="editing = null">{{ $t("common.cancel") }}</button>
        </form>
      </template>
      <template v-else>
        <h3>{{ i.title }}</h3>
        <p>
          <PersonLink :person="i.author" /> ({{ $t(`canal.roles.${i.authorRole}`) }}) ·
          {{ new Date(i.createdAt).toLocaleString() }}
          <template v-if="i.editedAt"> · {{ $t("canal.edited") }}</template>
        </p>
        <p style="white-space: pre-wrap">{{ i.body }}</p>
        <ul v-if="i.attachments.length">
          <li v-for="a in i.attachments" :key="a.id">
            <a :href="`${apiBase}/archivos/${a.id}`">{{ a.filename }}</a>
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
        <p v-if="i.mine">
          <button v-if="canal.open" type="button" @click="startEdit(i)">
            {{ $t("common.edit") }}
          </button>
          <button v-if="canal.open" type="button" :disabled="pending" @click="remove(i)">
            {{ $t("common.delete") }}
          </button>
        </p>
      </template>
      <fieldset v-if="i.mine && !i.meeting">
        <legend>{{ $t("canal.visibleTo") }}</legend>
        <label v-for="r in TT_ROLES" :key="r">
          <input
            type="checkbox"
            :checked="i.visibleRoles.includes(r)"
            :disabled="pending"
            @change="toggle(i, r, ($event.target as HTMLInputElement).checked)"
          />
          {{ $t(`canal.roles.${r}`) }}
        </label>
      </fieldset>
      <p v-else-if="!i.meeting">
        {{ $t("canal.visibleTo") }}: {{ $t("canal.roles.alumno") }}
        <template v-for="r in i.visibleRoles" :key="r">, {{ $t(`canal.roles.${r}`) }}</template>
      </p>

      <h4>{{ $t("canal.comments") }}</h4>
      <ul>
        <li v-for="c in i.comments" :key="c.id">
          <template v-if="c.deleted">
            <em>{{ $t("canal.commentDeleted") }}</em>
          </template>
          <template v-else-if="editingComment === c.id">
            <form @submit.prevent="saveComment(c)">
              <input
                v-model="commentDraft"
                required
                maxlength="2000"
                :aria-label="$t('canal.comment')"
              />
              <button type="submit" :disabled="pending">{{ $t("common.save") }}</button>
              <button type="button" @click="editingComment = null">
                {{ $t("common.cancel") }}
              </button>
            </form>
          </template>
          <template v-else>
            <strong><PersonLink :person="c.author" />:</strong>
            {{ c.body }}
            <small>
              {{ new Date(c.createdAt).toLocaleString() }}
              <template v-if="c.edited"> · {{ $t("canal.edited") }}</template>
            </small>
            <template v-if="c.mine && canal.open">
              <button type="button" @click="startEditComment(c)">{{ $t("common.edit") }}</button>
              <button type="button" :disabled="pending" @click="removeComment(c)">
                {{ $t("common.delete") }}
              </button>
            </template>
          </template>
        </li>
      </ul>
      <form v-if="canal.roles.length && canal.open" @submit.prevent="comment(i)">
        <input v-model="comments[i.id]" maxlength="2000" :aria-label="$t('canal.comment')" />
        <button type="submit" :disabled="pending">{{ $t("canal.commentSubmit") }}</button>
      </form>
    </article>
  </PageSection>
</template>
