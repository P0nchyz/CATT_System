<script setup lang="ts">
import type { MyCanales } from "@CATT_System/contracts";

const api = useApi();
const { data } = await useAsyncData("canales-mine", () => api<MyCanales>("/canal"));
// A single channel: go straight to it.
if (data.value?.items.length === 1) {
  await navigateTo(`/canal/${data.value.items[0]!.id}`, { replace: true });
}
useLive(["canales"], () => refreshNuxtData("canales-mine"));
</script>

<template>
  <PageSection :title="$t('canal.mine')">
    <UiEmptyState v-if="!data?.items.length">{{ $t("canal.none") }}</UiEmptyState>
    <ul v-else>
      <li v-for="c in data.items" :key="c.id">
        <NuxtLink :to="`/canal/${c.id}`">{{ c.grupo.code }} · {{ c.protocolo.title }}</NuxtLink>
        <small class="row-meta">
          <template v-if="c.protocolo.publicId">{{ c.protocolo.publicId }} · </template>
          {{ $t(`grupos.stages.${c.stage}`) }} · {{ $t(`grupos.ejecucionStates.${c.state}`) }} ·
          {{ c.roles.map((r) => $t(`canal.roles.${r}`)).join(", ") }}
        </small>
      </li>
    </ul>
  </PageSection>
</template>
