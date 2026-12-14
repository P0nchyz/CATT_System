<script setup lang="ts">
import type { Agenda } from "@CATT_System/contracts";

const api = useApi();
const { data } = await useAsyncData("agenda", () => api<Agenda>("/agenda"));
useLive(["agenda"], () => refreshNuxtData("agenda"));
</script>

<template>
  <PageSection :title="$t('agenda.title')">
    <UiEmptyState v-if="!data?.items.length">{{ $t("agenda.empty") }}</UiEmptyState>
    <template v-else>
      <UiCalendar
        :items="
          data.items.map((m) => ({
            id: m.itemId,
            startsOn: m.heldOn,
            title: m.title,
            kind: 'meeting' as const,
            time: m.heldAt,
            to: `/canal/${m.ejecucionId}`,
          }))
        "
        :initial="data.items[0]?.heldOn"
      />
      <ul class="agenda-list">
        <li v-for="m in data.items" :key="m.itemId">
          <strong>{{ m.heldOn }} {{ m.heldAt }}</strong> ·
          <NuxtLink :to="`/canal/${m.ejecucionId}`">{{ m.title }}</NuxtLink>
          <template v-if="m.place"> · {{ m.place }}</template>
          · {{ m.group }} · {{ m.protocolo.title }}
        </li>
      </ul>
    </template>
  </PageSection>
</template>
