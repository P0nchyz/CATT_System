<script setup lang="ts">
import type { AcademiaDetail, ProfesorDirectory } from "@CATT_System/contracts";

const api = useApi();
const { ask } = useConfirm();
const { t } = useI18n();
const { user } = useAuth();
const id = useRoute().params.id as string;
const { pending, message, fieldErrors, run } = useSubmit();
const isStaff = computed(() => user.value?.type === "personal_catt");

const { data: academia, refresh } = await useAsyncData(`academia-${id}`, () =>
  api<AcademiaDetail>(`/academias/${id}`),
);

// The pickers are only needed by whoever can change something.
const directory =
  isStaff.value || academia.value?.canManageMembers
    ? (await api<ProfesorDirectory>("/profesores")).items
    : [];
const nonMembers = computed(() => {
  const members = new Set(academia.value?.miembros.map((m) => m.userId));
  return directory.filter((p) => !members.has(p.userId));
});
/** Profesores free to become jefe: not heading another academia. Needs the academias list. */
const { data: all } = isStaff.value
  ? await useAsyncData("academias", () =>
      api<{ items: { id: string; jefe: { userId: string } | null }[] }>("/academias"),
    )
  : { data: ref(null) };
const jefeCandidates = computed(() => {
  const taken = new Set(all.value?.items.filter((a) => a.id !== id).map((a) => a.jefe?.userId));
  return directory.filter((p) => !taken.has(p.userId) && p.userId !== academia.value?.jefe?.userId);
});

const nombre = ref(academia.value?.nombre ?? "");
const newJefeId = ref("");
const newMemberId = ref("");

async function act(fn: () => Promise<unknown>) {
  const ok = await run(async () => {
    await fn();
    return true;
  });
  if (ok) await refresh();
  return ok;
}

const rename = () =>
  act(() => api(`/admin/academias/${id}`, { method: "PATCH", body: { nombre: nombre.value } }));
const setJefe = async () => {
  if (
    await act(() =>
      api(`/admin/academias/${id}/jefe`, { method: "PUT", body: { profesorId: newJefeId.value } }),
    )
  ) {
    newJefeId.value = "";
  }
};
const clearJefe = () => act(() => api(`/admin/academias/${id}/jefe`, { method: "DELETE" }));
const addMember = async () => {
  if (
    await act(() =>
      api(`/academias/${id}/miembros`, { method: "POST", body: { profesorId: newMemberId.value } }),
    )
  ) {
    newMemberId.value = "";
  }
};
const removeMember = (profesorId: string) =>
  act(() => api(`/academias/${id}/miembros/${profesorId}`, { method: "DELETE" }));

async function remove() {
  const count = academia.value?.miembrosCount ?? 0;
  const sure = await ask({
    title: t("dialog.academiaDelete"),
    body: t("academias.confirmDelete", { nombre: academia.value?.nombre, count }),
    confirmLabel: t("common.delete"),
    destructive: true,
  });
  if (!sure) return;
  const ok = await run(async () => {
    await api(`/admin/academias/${id}`, { method: "DELETE" });
    return true;
  });
  if (ok) await navigateTo("/academias");
}
</script>

<template>
  <PageSection v-if="academia" :title="academia.nombre">
    <p>
      <NuxtLink to="/academias">{{ $t("academias.back") }}</NuxtLink>
    </p>
    <UiAlert v-if="message" tone="danger">{{ message }}</UiAlert>

    <h2>{{ $t("academias.jefe") }}</h2>
    <p v-if="academia.jefe">
      <PersonLink :person="academia.jefe" />
      <template v-if="academia.jefe.status !== 'active'">
        ({{ $t(`profesores.statuses.${academia.jefe.status}`) }})
      </template>
    </p>
    <p v-else>{{ $t("academias.noJefe") }}</p>
    <p v-if="academia.jefe?.status === 'disabled'" role="alert">
      {{ $t("academias.jefeDisabled") }}
    </p>

    <template v-if="isStaff">
      <form @submit.prevent="setJefe">
        <FormField v-slot="{ id: fieldId }" :label="$t('academias.assignJefe')">
          <select :id="fieldId" v-model="newJefeId" required>
            <option value="" disabled>{{ $t("academias.choose") }}</option>
            <option v-for="p in jefeCandidates" :key="p.userId" :value="p.userId">
              {{ fullName(p) }}
            </option>
          </select>
        </FormField>
        <button type="submit" :disabled="pending || !newJefeId">
          {{ $t("academias.assign") }}
        </button>
        <button
          v-if="academia.jefe"
          type="button"
          :disabled="pending"
          data-variant="danger"
          :aria-busy="pending || undefined"
          @click="clearJefe"
        >
          {{ $t("academias.clearJefe") }}
        </button>
      </form>

      <h2>{{ $t("academias.edit") }}</h2>
      <form @submit.prevent="rename">
        <FormField
          v-slot="{ id: fieldId }"
          :label="$t('academias.nombre')"
          :errors="fieldErrors.nombre"
        >
          <input :id="fieldId" v-model="nombre" required maxlength="150" />
        </FormField>
        <button type="submit" :disabled="pending" :aria-busy="pending || undefined">
          {{ $t("common.save") }}
        </button>
        <button
          type="button"
          :disabled="pending"
          data-variant="danger"
          :aria-busy="pending || undefined"
          @click="remove"
        >
          {{ $t("academias.delete") }}
        </button>
      </form>
    </template>

    <h2>{{ $t("academias.miembros") }} ({{ academia.miembrosCount }})</h2>
    <form v-if="academia.canManageMembers" @submit.prevent="addMember">
      <FormField v-slot="{ id: fieldId }" :label="$t('academias.addMember')">
        <select :id="fieldId" v-model="newMemberId" required>
          <option value="" disabled>{{ $t("academias.choose") }}</option>
          <option v-for="p in nonMembers" :key="p.userId" :value="p.userId">
            {{ fullName(p) }}
          </option>
        </select>
      </FormField>
      <button type="submit" :disabled="pending || !newMemberId">{{ $t("academias.add") }}</button>
    </form>
    <p v-if="!academia.miembros.length">{{ $t("academias.noMembers") }}</p>
    <ul v-else>
      <li v-for="m in academia.miembros" :key="m.userId">
        <PersonLink :person="m" />
        <strong v-if="m.userId === academia.jefe?.userId">({{ $t("academias.jefe") }})</strong>
        <button
          v-if="academia.canManageMembers && m.userId !== academia.jefe?.userId"
          type="button"
          :disabled="pending"
          data-variant="danger"
          :aria-busy="pending || undefined"
          @click="removeMember(m.userId)"
        >
          {{ $t("academias.remove") }}
        </button>
      </li>
    </ul>
  </PageSection>
  <PageSection v-else :title="$t('academias.title')">
    <p>{{ $t("errors.not_found") }}</p>
  </PageSection>
</template>
