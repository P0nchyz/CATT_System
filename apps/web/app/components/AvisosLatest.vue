<script setup lang="ts">
import type { AvisoPage } from "@CATT_System/contracts";

/** The latest announcements, on Inicio. The whole feed is at `/avisos`. */
const api = useApi();
const { user } = useAuth();
const { data, refresh } = await useAsyncData("home-avisos", () =>
  api<AvisoPage>("/avisos", { query: { limit: 3 } }),
);
useLive(["avisos"], refresh);
</script>

<template>
  <section aria-labelledby="home-avisos">
    <h2 id="home-avisos">{{ $t("avisos.title") }}</h2>
    <UiEmptyState v-if="data && data.items.length === 0">{{ $t("avisos.none") }}</UiEmptyState>
    <AvisoPost v-for="a in data?.items ?? []" :key="a.id" :aviso="a" link :level="3" />
    <p>
      <NuxtLink to="/avisos">{{ $t("avisos.all") }}</NuxtLink>
      <template v-if="user?.type === 'personal_catt'">
        ·
        <NuxtLink to="/admin/avisos">{{ $t("avisos.manage") }}</NuxtLink>
      </template>
    </p>
  </section>
</template>
