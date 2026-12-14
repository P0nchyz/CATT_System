<script setup lang="ts">
import { PROTOCOLO_STATES } from "@CATT_System/contracts";
import type { ProtocoloSummaryList } from "@CATT_System/contracts";

definePageMeta({ types: ["profesor", "director_externo", "personal_catt"] });

const api = useApi();
const { user } = useAuth();
const isStaff = computed(() => user.value?.type === "personal_catt");
// The home page of personal links here with a state already chosen.
const state = ref(typeof useRoute().query.state === "string" ? String(useRoute().query.state) : "");
const { data, refresh } = await useAsyncData(
  "protocolos-list",
  () =>
    isStaff.value
      ? api<ProtocoloSummaryList>("/protocolos", {
          query: state.value ? { state: state.value } : {},
        })
      : api<ProtocoloSummaryList>("/protocolos/directed"),
  { watch: [state] },
);
useLive(["protocolos"], refresh);
</script>

<template>
  <PageSection :title="isStaff ? $t('protocolo.all') : $t('protocolo.directed')">
    <FormField v-if="isStaff" v-slot="{ id }" :label="$t('protocolo.state')">
      <select :id="id" v-model="state">
        <option value="">—</option>
        <option v-for="s in PROTOCOLO_STATES" :key="s" :value="s">
          {{ $t(`protocolo.states.${s}`) }}
        </option>
      </select>
    </FormField>
    <p v-if="!data?.items.length">{{ $t("protocolo.noneDirected") }}</p>
    <ul v-else>
      <li v-for="p in data.items" :key="p.id">
        <NuxtLink :to="`/protocolos/${p.id}`">{{ p.title }}</NuxtLink>
        — {{ $t(`protocolo.states.${p.state}`) }}
        <strong v-if="p.track === 'recovery'">· {{ $t("protocolo.recovery") }}</strong>
        <template v-if="p.publicId"> · {{ p.publicId }}</template>
      </li>
    </ul>
  </PageSection>
</template>
