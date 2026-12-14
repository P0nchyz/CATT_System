<script setup lang="ts">
import type { AvisoPage } from "@CATT_System/contracts";

definePageMeta({ types: ["personal_catt"] });

const PAGE = 20;
const api = useApi();
const limit = ref(PAGE);
const { data, refresh } = await useAsyncData(
  "avisos-manage",
  () => api<AvisoPage>("/avisos", { query: { limit: limit.value, manage: "true" } }),
  { watch: [limit] },
);
useLive(["avisos"], refresh);
</script>

<template>
  <PageSection :title="$t('avisos.manageTitle')">
    <p>
      <NuxtLink class="button" to="/admin/avisos/nuevo">{{ $t("avisos.new") }}</NuxtLink>
    </p>
    <UiEmptyState v-if="data && data.items.length === 0">{{ $t("avisos.none") }}</UiEmptyState>
    <div
      v-else-if="data"
      class="table-wrap"
      role="region"
      :aria-label="$t('table.avisos')"
      tabindex="0"
    >
      <table>
        <caption class="sr-only">
          {{
            $t("table.avisos")
          }}
        </caption>
        <thead>
          <tr>
            <th>{{ $t("avisos.fieldTitle") }}</th>
            <th>{{ $t("avisos.audience") }}</th>
            <th>{{ $t("avisos.state") }}</th>
            <th>{{ $t("avisos.fieldExpires") }}</th>
            <th>{{ $t("avisos.published") }}</th>
          </tr>
        </thead>
        <tbody>
          <tr v-for="a in data.items" :key="a.id">
            <td>
              <NuxtLink :to="`/admin/avisos/${a.id}`">{{ a.title }}</NuxtLink>
            </td>
            <td>
              {{
                a.audience.length
                  ? a.audience.map((r) => $t(`avisos.roles.${r}`)).join(", ")
                  : $t("avisos.everyone")
              }}
            </td>
            <td>
              <template v-if="a.expired">{{ $t("avisos.expired") }}</template>
              <template v-else-if="a.pinned">{{ $t("avisos.pinned") }}</template>
              <template v-else>{{ $t("avisos.active") }}</template>
            </td>
            <td>{{ a.expiresOn ? formatDate(a.expiresOn) : "—" }}</td>
            <td>{{ formatDateTime(a.createdAt) }}</td>
          </tr>
        </tbody>
      </table>
    </div>
    <button
      v-if="data && data.nextOffset !== null"
      type="button"
      data-variant="tertiary"
      @click="limit += PAGE"
    >
      {{ $t("avisos.more") }}
    </button>
  </PageSection>
</template>
