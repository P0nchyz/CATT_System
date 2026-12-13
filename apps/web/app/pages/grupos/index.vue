<script setup lang="ts">
import type { MyGrupos } from "@CATT_System/contracts";

definePageMeta({ types: ["profesor"] });

const api = useApi();
const { data } = await useAsyncData("my-grupos", () => api<MyGrupos>("/grupos/mine"));
useLive(["grupos"], () => refreshNuxtData("my-grupos"));
</script>

<template>
  <PageSection :title="$t('grupos.mine')">
    <h2>{{ $t("grupos.headed") }}</h2>
    <p v-if="!data?.titular.length">{{ $t("grupos.noneHeaded") }}</p>
    <ul v-else>
      <li v-for="g in data.titular" :key="g.id">
        <NuxtLink :to="`/grupos/${g.id}`">{{ g.code }}</NuxtLink> ·
        {{ $t(`grupos.stages.${g.stage}`) }} · {{ g.periodo.label }} · {{ g.startsOn }} —
        {{ g.endsOn }} · {{ $t(`grupos.states.${g.state}`) }} ·
        {{ $t("grupos.protocolosCount", { n: g.protocolos }) }}
      </li>
    </ul>

    <h2>{{ $t("grupos.followed") }}</h2>
    <p v-if="!data?.seguimiento.length">{{ $t("grupos.noneFollowed") }}</p>
    <ul v-else>
      <li v-for="e in data.seguimiento" :key="e.id">
        <NuxtLink :to="`/protocolos/${e.protocolo.id}`">{{ e.protocolo.title }}</NuxtLink>
        <template v-if="e.protocolo.publicId"> · {{ e.protocolo.publicId }}</template>
        · <NuxtLink :to="`/canal/${e.id}`">{{ e.grupo.code }}</NuxtLink> ·
        {{ $t(`grupos.stages.${e.stage}`) }} ·
        {{ $t(`grupos.ejecucionStates.${e.state}`) }}
      </li>
    </ul>
  </PageSection>
</template>
