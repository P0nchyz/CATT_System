<script setup lang="ts">
import type {
  GrupoDetail,
  GrupoList,
  PendingPlacement,
  ProfesorOptions,
} from "@CATT_System/contracts";

definePageMeta({ types: ["personal_catt"] });

const api = useApi();
const { ask } = useConfirm();
const { t } = useI18n();
const route = useRoute();
const { pending, message, fieldErrors, run } = useSubmit();

const group = ref<GrupoDetail | null>(null);
const { data: loaded, refresh } = await useAsyncData(`grupo-${route.params.id}`, () =>
  api<GrupoDetail>(`/admin/grupos/${route.params.id}`),
);
watchEffect(() => (group.value = loaded.value ?? null));
const { data: profesores } = await useAsyncData("grupo-profesores", () =>
  api<ProfesorOptions>("/admin/grupos/profesores"),
);
const { data: waiting, refresh: refreshWaiting } = await useAsyncData("grupo-pendientes", () =>
  api<PendingPlacement>("/admin/grupos/pendientes"),
);
const { data: others } = await useAsyncData("grupo-others", () => api<GrupoList>("/admin/grupos"));

/** Stage, period and titular are fixed once the group is published or has protocolos. */
const fixed = computed(() => group.value?.state === "published" || !!group.value?.protocolos);
const edit = reactive({ code: "", startsOn: "", endsOn: "", titularId: "" });
watchEffect(() => {
  const g = group.value;
  if (g)
    Object.assign(edit, {
      code: g.code,
      startsOn: g.startsOn,
      endsOn: g.endsOn,
      titularId: g.titular.userId,
    });
});
const place = reactive({ protocoloId: "", seguimientoId: "" });
/** Only protocolos that need this group's stage can be placed here. */
const candidates = computed(
  () => waiting.value?.items.filter((p) => p.nextStage === group.value?.stage) ?? [],
);
/** Groups of the same stage a placed protocolo can move to. */
const targets = computed(
  () =>
    others.value?.items.filter((g) => g.stage === group.value?.stage && g.id !== group.value?.id) ??
    [],
);

async function reload(res: GrupoDetail | undefined) {
  if (!res) return;
  group.value = res;
  await Promise.all([refresh(), refreshWaiting()]);
}
const save = () =>
  run(() =>
    api<GrupoDetail>(`/admin/grupos/${route.params.id}`, {
      method: "PATCH",
      body: fixed.value ? { code: edit.code, startsOn: edit.startsOn, endsOn: edit.endsOn } : edit,
    }),
  ).then(reload);
const publish = () =>
  run(() => api<GrupoDetail>(`/admin/grupos/${route.params.id}/publish`, { method: "POST" })).then(
    reload,
  );
async function remove() {
  const sure = await ask({
    title: t("dialog.grupoDelete"),
    body: t("grupos.confirmDelete"),
    confirmLabel: t("common.delete"),
    destructive: true,
  });
  if (!sure) return;
  const done = await run(() =>
    api(`/admin/grupos/${route.params.id}`, { method: "DELETE" }).then(() => true),
  );
  if (done) await navigateTo("/admin/grupos");
}
const placeIt = () =>
  run(() =>
    api<GrupoDetail>(`/admin/grupos/${route.params.id}/protocolos`, {
      method: "POST",
      body: place,
    }),
  ).then(async (res) => {
    if (res) Object.assign(place, { protocoloId: "", seguimientoId: "" });
    await reload(res);
  });
const patchEjecucion = (id: string, body: object) =>
  run(() => api<GrupoDetail>(`/admin/ejecuciones/${id}`, { method: "PATCH", body })).then(reload);
const unplace = (id: string) =>
  run(() => api<GrupoDetail>(`/admin/ejecuciones/${id}`, { method: "DELETE" })).then(reload);
const newTitular = ref("");
const replaceTitular = () =>
  run(() =>
    api<GrupoDetail>(`/admin/grupos/${route.params.id}/titular`, {
      method: "PUT",
      body: { titularId: newTitular.value },
    }),
  ).then(async (res) => {
    if (res) newTitular.value = "";
    await reload(res);
  });
useLive(["grupos"], () => Promise.all([refresh(), refreshWaiting()]));
</script>

<template>
  <PageSection v-if="group" :title="`${$t('grupos.group')} ${group.code}`">
    <p>
      {{ $t(`grupos.stages.${group.stage}`) }} · {{ group.periodo.label }} ·
      <StateBadge vocab="grupo" :state="group.state" />
    </p>
    <p role="note">{{ $t("grupos.lockedHint") }}</p>

    <form @submit.prevent="save">
      <FormField v-slot="{ id, a11y }" :label="$t('grupos.code')" :errors="fieldErrors.code">
        <input :id="id" v-bind="a11y" v-model="edit.code" required maxlength="20" />
      </FormField>
      <FormField
        v-slot="{ id, a11y }"
        :label="$t('grupos.startsOn')"
        :errors="fieldErrors.startsOn"
      >
        <input :id="id" v-bind="a11y" v-model="edit.startsOn" type="date" required />
      </FormField>
      <FormField v-slot="{ id, a11y }" :label="$t('grupos.endsOn')" :errors="fieldErrors.endsOn">
        <input :id="id" v-bind="a11y" v-model="edit.endsOn" type="date" required />
      </FormField>
      <FormField v-slot="{ id, a11y }" :label="$t('grupos.titular')">
        <select :id="id" v-bind="a11y" v-model="edit.titularId" :disabled="fixed">
          <option v-for="p in profesores?.items" :key="p.userId" :value="p.userId">
            {{ fullName(p) }}
          </option>
        </select>
      </FormField>
      <button type="submit" :disabled="pending" :aria-busy="pending || undefined">
        {{ $t("common.save") }}
      </button>
    </form>

    <form v-if="fixed" @submit.prevent="replaceTitular">
      <h2>{{ $t("grupos.replaceTitular") }}</h2>
      <p role="note">{{ $t("grupos.replaceTitularHint") }}</p>
      <FormField v-slot="{ id, a11y }" :label="$t('grupos.newTitular')">
        <select :id="id" v-bind="a11y" v-model="newTitular" required>
          <option value="" disabled>—</option>
          <option
            v-for="p in profesores?.items.filter((x) => x.userId !== group?.titular.userId)"
            :key="p.userId"
            :value="p.userId"
          >
            {{ fullName(p) }}
          </option>
        </select>
      </FormField>
      <button type="submit" :disabled="pending" :aria-busy="pending || undefined">
        {{ $t("grupos.replace") }}
      </button>
    </form>

    <p v-if="group.state === 'draft'">
      <button type="button" :disabled="pending" :aria-busy="pending || undefined" @click="publish">
        {{ $t("grupos.publish") }}
      </button>
      <button
        type="button"
        :disabled="pending || group.protocolos > 0"
        data-variant="danger"
        @click="remove"
      >
        {{ $t("common.delete") }}
      </button>
    </p>
    <UiAlert v-if="message" tone="danger">{{ message }}</UiAlert>

    <h2>{{ $t("grupos.protocolos") }}</h2>
    <p v-if="!group.ejecuciones.length">{{ $t("grupos.noProtocolos") }}</p>
    <ul v-else>
      <li v-for="e in group.ejecuciones" :key="e.id">
        <NuxtLink :to="`/protocolos/${e.protocolo.id}`">{{ e.protocolo.title }}</NuxtLink>
        · <NuxtLink :to="`/canal/${e.id}`">{{ $t("canal.title") }}</NuxtLink>
        <template v-if="e.protocolo.publicId"> · {{ e.protocolo.publicId }}</template>
        <strong v-if="e.protocolo.track === 'recovery'"> · {{ $t("protocolo.recovery") }}</strong>
        · {{ $t(`grupos.ejecucionStates.${e.state}`) }}
        <br />
        {{ e.protocolo.miembros.map(fullName).join(", ") }}
        <br />
        <label>
          {{ $t("grupos.seguimiento") }}:
          <select
            :value="e.seguimiento.userId"
            :disabled="pending || e.state === 'finalized'"
            @change="
              patchEjecucion(e.id, { seguimientoId: ($event.target as HTMLSelectElement).value })
            "
          >
            <option v-for="p in profesores?.items" :key="p.userId" :value="p.userId">
              {{ fullName(p) }}
            </option>
          </select>
        </label>
        <label v-if="e.state !== 'finalized' && targets.length">
          {{ $t("grupos.moveTo") }}:
          <select
            :disabled="pending"
            @change="patchEjecucion(e.id, { grupoId: ($event.target as HTMLSelectElement).value })"
          >
            <option value="">—</option>
            <option v-for="target in targets" :key="target.id" :value="target.id">
              {{ target.code }} ({{ $t(`grupos.states.${target.state}`) }})
            </option>
          </select>
        </label>
        <button
          v-if="e.state === 'assigned'"
          type="button"
          :disabled="pending"
          data-variant="danger"
          :aria-busy="pending || undefined"
          @click="unplace(e.id)"
        >
          {{ $t("grupos.unplace") }}
        </button>
      </li>
    </ul>

    <h2>{{ $t("grupos.place") }}</h2>
    <p v-if="!candidates.length">
      {{ $t("grupos.noCandidates", { stage: $t(`grupos.stages.${group.stage}`) }) }}
    </p>
    <form v-else @submit.prevent="placeIt">
      <FormField v-slot="{ id, a11y }" :label="$t('grupos.protocolo')">
        <select :id="id" v-bind="a11y" v-model="place.protocoloId" required>
          <option value="" disabled>—</option>
          <option v-for="p in candidates" :key="p.id" :value="p.id">
            {{ p.publicId ?? p.title }} — {{ p.title }}
            <template v-if="p.track === 'recovery'">({{ $t("protocolo.recovery") }})</template>
          </option>
        </select>
      </FormField>
      <FormField v-slot="{ id, a11y }" :label="$t('grupos.seguimiento')">
        <select :id="id" v-bind="a11y" v-model="place.seguimientoId" required>
          <option value="" disabled>—</option>
          <option v-for="p in profesores?.items" :key="p.userId" :value="p.userId">
            {{ fullName(p) }}
          </option>
        </select>
      </FormField>
      <button type="submit" :disabled="pending" :aria-busy="pending || undefined">
        {{ $t("grupos.placeSubmit") }}
      </button>
    </form>
  </PageSection>
</template>
