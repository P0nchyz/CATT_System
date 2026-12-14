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
    <div class="toolbar">
      <label v-if="isProfesor" class="check">
        <input v-model="mine" type="checkbox" /> <span>{{ $t("propuesta.onlyMine") }}</span>
      </label>
      <div class="toolbar-actions">
        <NuxtLink
          v-if="user?.type === 'alumno'"
          to="/propuestas/consultas"
          class="button"
          data-variant="secondary"
        >
          <UiIcon name="chat-circle-text" />{{ $t("propuesta.myConsultas") }}
        </NuxtLink>
        <NuxtLink v-if="isProfesor" to="/propuestas/nueva" class="button">
          <UiIcon name="plus" />{{ $t("propuesta.new") }}
        </NuxtLink>
      </div>
    </div>
    <UiEmptyState v-if="!data?.items.length" icon="file-text">{{
      $t("propuesta.none")
    }}</UiEmptyState>
    <ul v-else class="card-list">
      <li v-for="p in data.items" :key="p.id" class="list-card">
        <div class="list-card-head">
          <NuxtLink :to="`/propuestas/${p.id}`" class="list-card-title">{{ p.title }}</NuxtLink>
        </div>
        <p class="list-card-badges">
          <StateBadge vocab="propuesta" :state="p.state" />
          <UiStatusBadge
            v-if="p.pendingConsultas"
            tone="warning"
            :label="$t('propuesta.pending', { n: p.pendingConsultas })"
          />
        </p>
        <p class="list-card-people">
          <UiAvatar :name="fullName(p.profesor)" :size="28" />
          {{ fullName(p.profesor) }}
        </p>
      </li>
    </ul>
  </PageSection>
</template>
