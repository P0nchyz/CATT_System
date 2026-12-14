<script setup lang="ts">
import { TT_STAGES } from "@CATT_System/contracts";
import type { GrupoDetail, GrupoList, PeriodoList, ProfesorOptions } from "@CATT_System/contracts";

definePageMeta({ types: ["personal_catt"] });

const api = useApi();
const { pending, message, fieldErrors, run } = useSubmit();

const periodoId = ref("");
const { data: periodos } = await useAsyncData("grupos-periodos", () =>
  api<PeriodoList>("/periodos"),
);
const { data: profesores } = await useAsyncData("grupos-profesores", () =>
  api<ProfesorOptions>("/admin/grupos/profesores"),
);
const { data, refresh } = await useAsyncData(
  "grupos-list",
  () =>
    api<GrupoList>("/admin/grupos", {
      query: periodoId.value ? { periodoId: periodoId.value } : {},
    }),
  { watch: [periodoId] },
);

const form = reactive({
  code: "",
  stage: "tt_i",
  periodoId: "",
  startsOn: "",
  endsOn: "",
  titularId: "",
});
/** The period's dates are the starting point of the group's own. */
watch(
  () => form.periodoId,
  (id) => {
    const p = periodos.value?.items.find((x) => x.id === id);
    if (p) Object.assign(form, { startsOn: p.startsOn, endsOn: p.endsOn });
  },
);

async function create() {
  const res = await run(() => api<GrupoDetail>("/admin/grupos", { method: "POST", body: form }));
  if (!res) return;
  await navigateTo(`/admin/grupos/${res.id}`);
}
useLive(["grupos"], refresh);
</script>

<template>
  <PageSection :title="$t('grupos.title')">
    <h2>{{ $t("grupos.create") }}</h2>
    <form @submit.prevent="create">
      <FormField v-slot="{ id, a11y }" :label="$t('grupos.code')" :errors="fieldErrors.code">
        <input :id="id" v-bind="a11y" v-model="form.code" required maxlength="20" />
      </FormField>
      <FormField v-slot="{ id, a11y }" :label="$t('grupos.stage')">
        <select :id="id" v-bind="a11y" v-model="form.stage">
          <option v-for="s in TT_STAGES" :key="s" :value="s">{{ $t(`grupos.stages.${s}`) }}</option>
        </select>
      </FormField>
      <FormField v-slot="{ id, a11y }" :label="$t('grupos.periodo')">
        <select :id="id" v-bind="a11y" v-model="form.periodoId" required>
          <option value="" disabled>—</option>
          <option v-for="p in periodos?.items" :key="p.id" :value="p.id">{{ p.label }}</option>
        </select>
      </FormField>
      <FormField
        v-slot="{ id, a11y }"
        :label="$t('grupos.startsOn')"
        :errors="fieldErrors.startsOn"
      >
        <input :id="id" v-bind="a11y" v-model="form.startsOn" type="date" required />
      </FormField>
      <FormField v-slot="{ id, a11y }" :label="$t('grupos.endsOn')" :errors="fieldErrors.endsOn">
        <input :id="id" v-bind="a11y" v-model="form.endsOn" type="date" required />
      </FormField>
      <FormField v-slot="{ id, a11y }" :label="$t('grupos.titular')">
        <select :id="id" v-bind="a11y" v-model="form.titularId" required>
          <option value="" disabled>—</option>
          <option v-for="p in profesores?.items" :key="p.userId" :value="p.userId">
            {{ fullName(p) }}
          </option>
        </select>
      </FormField>
      <button type="submit" :disabled="pending" :aria-busy="pending || undefined">
        {{ $t("grupos.createSubmit") }}
      </button>
    </form>
    <UiAlert v-if="message" tone="danger">{{ message }}</UiAlert>

    <h2>{{ $t("grupos.list") }}</h2>
    <FormField v-slot="{ id, a11y }" :label="$t('grupos.periodo')">
      <select :id="id" v-bind="a11y" v-model="periodoId" @change="refresh()">
        <option value="">—</option>
        <option v-for="p in periodos?.items" :key="p.id" :value="p.id">{{ p.label }}</option>
      </select>
    </FormField>
    <UiEmptyState v-if="!data?.items.length">{{ $t("grupos.empty") }}</UiEmptyState>
    <div v-else class="table-wrap" role="region" :aria-label="$t('table.grupos')" tabindex="0">
      <table>
        <caption class="sr-only">
          {{
            $t("table.grupos")
          }}
        </caption>
        <thead>
          <tr>
            <th>{{ $t("grupos.code") }}</th>
            <th>{{ $t("grupos.stage") }}</th>
            <th>{{ $t("grupos.periodo") }}</th>
            <th>{{ $t("grupos.titular") }}</th>
            <th>{{ $t("grupos.state") }}</th>
            <th>{{ $t("grupos.protocolos") }}</th>
          </tr>
        </thead>
        <tbody>
          <tr v-for="g in data.items" :key="g.id">
            <td>
              <NuxtLink :to="`/admin/grupos/${g.id}`">{{ g.code }}</NuxtLink>
            </td>
            <td>{{ $t(`grupos.stages.${g.stage}`) }}</td>
            <td>{{ g.periodo.label }}</td>
            <td><PersonLink :person="g.titular" /></td>
            <td><StateBadge vocab="grupo" :state="g.state" /></td>
            <td>{{ g.protocolos }}</td>
          </tr>
        </tbody>
      </table>
    </div>
  </PageSection>
</template>
