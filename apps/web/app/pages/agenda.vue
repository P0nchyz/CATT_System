<script setup lang="ts">
import type { Agenda } from "@CATT_System/contracts";

const api = useApi();
const { data } = await useAsyncData("agenda", () => api<Agenda>("/agenda"));
useLive(["agenda"], () => refreshNuxtData("agenda"));
</script>

<template>
  <PageSection :title="$t('agenda.title')">
    <p v-if="!data?.items.length">{{ $t("agenda.empty") }}</p>
    <ul v-else>
      <li v-for="m in data.items" :key="m.itemId">
        <strong>{{ m.heldOn }} {{ m.heldAt }}</strong> ·
        <NuxtLink :to="`/canal/${m.ejecucionId}`">{{ m.title }}</NuxtLink>
        <template v-if="m.place"> · {{ m.place }}</template>
        · {{ m.group }} · {{ m.protocolo.title }}
      </li>
    </ul>
  </PageSection>
</template>
