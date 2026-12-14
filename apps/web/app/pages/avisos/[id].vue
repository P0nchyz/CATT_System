<script setup lang="ts">
import type { Aviso } from "@CATT_System/contracts";

definePageMeta({ types: ["alumno", "profesor", "personal_catt", "director_externo"] });

const api = useApi();
const route = useRoute();
const { user } = useAuth();
const { data, refresh, error } = await useAsyncData(`aviso-${route.params.id}`, () =>
  api<Aviso>(`/avisos/${route.params.id}`),
);
useLive(["avisos"], refresh);
</script>

<template>
  <PageSection :title="$t('avisos.post')">
    <UiAlert v-if="error" tone="danger">{{ $t("avisos.notFound") }}</UiAlert>
    <template v-else-if="data">
      <AvisoPost :aviso="data" :staff="user?.type === 'personal_catt'" />
      <p v-if="user?.type === 'personal_catt'">
        <NuxtLink :to="`/admin/avisos/${data.id}`">{{ $t("common.edit") }}</NuxtLink>
      </p>
    </template>
  </PageSection>
</template>
