<script setup lang="ts">
import type { AvisoPage } from "@CATT_System/contracts";

definePageMeta({ types: ["alumno", "profesor", "personal_catt", "director_externo"] });

const PAGE = 10;
const api = useApi();
const limit = ref(PAGE);
const { data, refresh } = await useAsyncData(
  "avisos-feed",
  () => api<AvisoPage>("/avisos", { query: { limit: limit.value } }),
  { watch: [limit] },
);
useLive(["avisos"], refresh);
</script>

<template>
  <PageSection :title="$t('avisos.title')">
    <UiEmptyState v-if="data && data.items.length === 0">{{ $t("avisos.none") }}</UiEmptyState>
    <AvisoPost v-for="a in data?.items ?? []" :key="a.id" :aviso="a" link />
    <button
      v-if="data?.nextOffset !== null && data"
      type="button"
      data-variant="tertiary"
      @click="limit += PAGE"
    >
      {{ $t("avisos.more") }}
    </button>
  </PageSection>
</template>
