<script setup lang="ts">
import type {
  ApplicationPage,
  GrupoDetail,
  GrupoList,
  ProtocoloSummaryList,
} from "@CATT_System/contracts";

/**
 * What waits for personal_CATT, from the existing endpoints: applications to review, protocolos
 * waiting for personal (format check, academias, a group), and stages past their group's end date
 * that nobody has finalized.
 */
const api = useApi();
const { clock } = useClock();

const WAITING = ["format_check", "academy_approved", "awaiting_start"] as const;

const { data, refresh } = await useAsyncData("home-pending", async () => {
  const [applications, ...byState] = await Promise.all([
    api<ApplicationPage>("/admin/registrations", { query: { limit: 100 } }),
    ...WAITING.map((state) => api<ProtocoloSummaryList>("/protocolos", { query: { state } })),
  ]);
  const grupos = await api<GrupoList>("/admin/grupos");
  const today = clock.value?.today ?? "";
  const ended = grupos.items.filter((g) => g.state === "published" && g.endsOn < today);
  const details = await Promise.all(ended.map((g) => api<GrupoDetail>(`/admin/grupos/${g.id}`)));
  const overdue = details
    .map((g) => ({
      id: g.id,
      code: g.code,
      endsOn: g.endsOn,
      open: g.ejecuciones.filter((e) => e.state !== "finalized").length,
    }))
    .filter((g) => g.open > 0);
  return {
    applications: applications.items.length,
    moreApplications: applications.nextCursor !== null,
    protocolos: WAITING.map((state, i) => ({ state, count: byState[i]!.items.length })),
    overdue,
  };
});
useLive(["admin:users", "protocolos", "grupos"], refresh);

const nothing = computed(
  () =>
    !!data.value &&
    data.value.applications === 0 &&
    data.value.protocolos.every((p) => p.count === 0) &&
    data.value.overdue.length === 0,
);
</script>

<template>
  <section aria-labelledby="home-pending">
    <h2 id="home-pending">{{ $t("home.pending.title") }}</h2>
    <UiEmptyState v-if="nothing">{{ $t("home.pending.none") }}</UiEmptyState>
    <ul v-else-if="data">
      <li v-if="data.applications > 0">
        <NuxtLink to="/admin/solicitudes">
          {{
            $t("home.pending.applications", {
              n: `${data.applications}${data.moreApplications ? "+" : ""}`,
            })
          }}
        </NuxtLink>
      </li>
      <template v-for="p in data.protocolos" :key="p.state">
        <li v-if="p.count > 0">
          <NuxtLink :to="{ path: '/protocolos', query: { state: p.state } }">
            {{ $t(`home.pending.${p.state}`, { n: p.count }) }}
          </NuxtLink>
        </li>
      </template>
      <li v-for="g in data.overdue" :key="g.id">
        <NuxtLink :to="`/admin/grupos/${g.id}`">
          {{ $t("home.pending.overdue", { code: g.code, date: formatDate(g.endsOn), n: g.open }) }}
        </NuxtLink>
      </li>
    </ul>
  </section>
</template>
