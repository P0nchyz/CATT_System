<script setup lang="ts">
import type { PropuestaList } from "@CATT_System/contracts";

definePageMeta({ types: ["alumno", "profesor", "personal_catt"] });

const api = useApi();
const { user } = useAuth();
const isProfesor = computed(() => user.value?.type === "profesor");
const mine = ref(false);
const { data } = await useAsyncData(
  "propuestas-list",
  () => api<PropuestaList>(mine.value ? "/propuestas/mine" : "/propuestas"),
  { watch: [mine] },
);
const fullName = (p: { name: string; lastName: string; secondLastName: string | null }) =>
  [p.name, p.lastName, p.secondLastName].filter(Boolean).join(" ");
</script>

<template>
  <PageSection :title="$t('propuesta.title')">
    <label v-if="isProfesor">
      <input v-model="mine" type="checkbox" /> <span>{{ $t("propuesta.onlyMine") }}</span>
    </label>
    <p v-if="isProfesor">
      <NuxtLink to="/propuestas/nueva">{{ $t("propuesta.new") }}</NuxtLink>
    </p>
    <p v-if="user?.type === 'alumno'">
      <NuxtLink to="/propuestas/consultas">{{ $t("propuesta.myConsultas") }}</NuxtLink>
    </p>
    <p v-if="!data?.items.length">{{ $t("propuesta.none") }}</p>
    <ul v-else>
      <li v-for="p in data.items" :key="p.id">
        <NuxtLink :to="`/propuestas/${p.id}`">{{ p.title }}</NuxtLink>
        — {{ $t(`propuesta.states.${p.state}`) }} · {{ fullName(p.profesor) }}
        <span v-if="p.pendingConsultas">
          · {{ $t("propuesta.pending", { n: p.pendingConsultas }) }}
        </span>
      </li>
    </ul>
  </PageSection>
</template>
