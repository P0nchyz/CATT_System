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
    <div v-if="isStaff" class="toolbar">
      <FormField v-slot="{ id, a11y }" :label="$t('protocolo.state')">
        <select :id="id" v-bind="a11y" v-model="state">
          <option value="">{{ $t("protocoloUi.all") }}</option>
          <option v-for="s in PROTOCOLO_STATES" :key="s" :value="s">
            {{ $t(`protocolo.states.${s}`) }}
          </option>
        </select>
      </FormField>
      <p v-if="data?.items.length" class="toolbar-count">{{ data.items.length }}</p>
    </div>
    <UiEmptyState v-if="!data?.items.length" icon="file-text">{{
      $t("protocolo.noneDirected")
    }}</UiEmptyState>
    <ul v-else class="card-list">
      <li v-for="p in data.items" :key="p.id" class="list-card">
        <div class="list-card-head">
          <NuxtLink :to="`/protocolos/${p.id}`" class="list-card-title">{{ p.title }}</NuxtLink>
        </div>
        <p class="list-card-badges">
          <UiStatusBadge v-if="p.publicId" tone="neutral" :label="p.publicId" />
          <StateBadge vocab="protocolo" :state="p.state" />
          <UiStatusBadge
            v-if="p.track === 'recovery'"
            tone="warning"
            :label="$t('protocolo.recovery')"
          />
        </p>
        <span
          v-if="p.state !== 'canceled'"
          class="mini-progress"
          role="img"
          :aria-label="`${$t('protocoloUi.path')}: ${$t(`protocoloUi.phases.${PROTOCOLO_PHASES[protocoloPhaseIndex(p.state)]!.id}`)}`"
        >
          <span
            :style="{
              width: `${((protocoloPhaseIndex(p.state) + 1) / PROTOCOLO_PHASES.length) * 100}%`,
            }"
          />
        </span>
        <p class="list-card-people">
          <span class="avatar-stack" aria-hidden="true">
            <UiAvatar
              v-for="m in p.miembros.slice(0, 3)"
              :key="m.userId"
              :name="fullName(m)"
              :size="28"
            />
          </span>
          {{ p.miembros.map((m) => fullName(m)).join(", ") }}
        </p>
      </li>
    </ul>
  </PageSection>
</template>
