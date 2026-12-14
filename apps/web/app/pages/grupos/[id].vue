<script setup lang="ts">
import type { GrupoDetail } from "@CATT_System/contracts";

definePageMeta({ types: ["profesor"] });

const api = useApi();
const route = useRoute();
const { data: group } = await useAsyncData(`mi-grupo-${route.params.id}`, () =>
  api<GrupoDetail>(`/grupos/${route.params.id}`),
);
useLive(["grupos"], () => refreshNuxtData(`mi-grupo-${route.params.id}`));
</script>

<template>
  <PageSection v-if="group" :title="`${$t('grupos.group')} ${group.code}`">
    <p>
      {{ $t(`grupos.stages.${group.stage}`) }} · {{ group.periodo.label }} ·
      {{ formatDate(group.startsOn) }} — {{ formatDate(group.endsOn) }} ·
      <StateBadge vocab="grupo" :state="group.state" />
    </p>
    <h2>{{ $t("grupos.protocolos") }}</h2>
    <p v-if="!group.ejecuciones.length">{{ $t("grupos.noProtocolos") }}</p>
    <ul v-else>
      <li v-for="e in group.ejecuciones" :key="e.id">
        <NuxtLink :to="`/canal/${e.id}`">{{ e.protocolo.title }}</NuxtLink>
        <template v-if="e.protocolo.publicId"> · {{ e.protocolo.publicId }}</template>
        <strong v-if="e.protocolo.track === 'recovery'"> · {{ $t("protocolo.recovery") }}</strong>
        · {{ $t(`grupos.ejecucionStates.${e.state}`) }} · {{ $t("grupos.seguimiento") }}:
        <PersonLink :person="e.seguimiento" />
      </li>
    </ul>
  </PageSection>
</template>
