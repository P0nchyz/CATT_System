<script setup lang="ts">
import type { AcademiaDetail, AcademiaList, ProfesorDirectory } from "@CATT_System/contracts";

const api = useApi();
const { user } = useAuth();
const { pending, message, fieldErrors, run } = useSubmit();
const isStaff = computed(() => user.value?.type === "personal_catt");

const { data, refresh } = await useAsyncData("academias", () => api<AcademiaList>("/academias"));
const directory = isStaff.value ? (await api<ProfesorDirectory>("/profesores")).items : [];
/** A profesor already heading an academia cannot head another. */
const availableJefes = computed(() => {
  const taken = new Set(data.value?.items.map((a) => a.jefe?.userId));
  return directory.filter((p) => !taken.has(p.userId));
});

const form = reactive({ nombre: "", jefeId: "" });

async function create() {
  const body = { nombre: form.nombre, jefeId: form.jefeId || undefined };
  const created = await run(() =>
    api<AcademiaDetail>("/admin/academias", { method: "POST", body }),
  );
  if (!created) return;
  Object.assign(form, { nombre: "", jefeId: "" });
  await refresh();
}
</script>

<template>
  <PageSection :title="$t('academias.title')">
    <template v-if="isStaff">
      <h2>{{ $t("academias.create") }}</h2>
      <form @submit.prevent="create">
        <FormField v-slot="{ id }" :label="$t('academias.nombre')" :errors="fieldErrors.nombre">
          <input :id="id" v-model="form.nombre" required maxlength="150" />
        </FormField>
        <FormField v-slot="{ id }" :label="$t('academias.jefeOptional')">
          <select :id="id" v-model="form.jefeId">
            <option value="">{{ $t("academias.noJefe") }}</option>
            <option v-for="p in availableJefes" :key="p.userId" :value="p.userId">
              {{ fullName(p) }}
            </option>
          </select>
        </FormField>
        <button type="submit" :disabled="pending">{{ $t("academias.createSubmit") }}</button>
      </form>
      <p v-if="message" role="alert">{{ message }}</p>
    </template>

    <p v-if="!data?.items.length">{{ $t("academias.empty") }}</p>
    <table v-else>
      <thead>
        <tr>
          <th>{{ $t("academias.nombre") }}</th>
          <th>{{ $t("academias.jefe") }}</th>
          <th>{{ $t("academias.miembros") }}</th>
        </tr>
      </thead>
      <tbody>
        <tr v-for="a in data.items" :key="a.id">
          <td>
            <NuxtLink :to="`/academias/${a.id}`">{{ a.nombre }}</NuxtLink>
          </td>
          <td>
            <template v-if="a.jefe">
              <PersonLink :person="a.jefe" />
              <strong v-if="a.jefe.status === 'disabled'">
                ({{ $t("academias.jefeDisabledShort") }})
              </strong>
            </template>
            <template v-else>{{ $t("academias.noJefe") }}</template>
          </td>
          <td>{{ a.miembrosCount }}</td>
        </tr>
      </tbody>
    </table>
  </PageSection>
</template>
