<script setup lang="ts">
import type { Agenda, CurrentPeriodo, PeriodoDetail, PeriodoList } from "@CATT_System/contracts";
import type { CalendarItem } from "~/components/ui/UiCalendar.vue";

const api = useApi();
const { user } = useAuth();
const { pending, message, fieldErrors, run } = useSubmit();

const { data: current, refresh: refreshCurrent } = await useAsyncData("calendar-current", () =>
  api<CurrentPeriodo>("/periodos/current"),
);
const { data: list, refresh: refreshList } = await useAsyncData("calendar-list", () =>
  api<PeriodoList>("/periodos"),
);

// The events of the current and next period, and my meetings, on top of the period spans.
const { data: extra } = await useAsyncData("calendar-extra", async () => {
  const ids = [current.value?.current?.id, current.value?.next?.id].filter(
    (id): id is string => !!id,
  );
  const [periodos, agenda] = await Promise.all([
    Promise.all(ids.map((id) => api<PeriodoDetail>(`/periodos/${id}`))),
    api<Agenda>("/agenda"),
  ]);
  return { events: periodos.flatMap((p) => p.events), meetings: agenda.items };
});
const calendarItems = computed<CalendarItem[]>(() => [
  ...(list.value?.items ?? []).map((p) => ({
    id: p.id,
    startsOn: p.startsOn,
    endsOn: p.endsOn,
    title: p.label,
    kind: "period" as const,
    to: `/calendario/${p.id}`,
  })),
  ...(extra.value?.events ?? []).map((e) => ({
    id: e.id,
    startsOn: e.startsOn,
    endsOn: e.endsOn,
    title: e.title,
    kind: e.kind,
  })),
  ...(extra.value?.meetings ?? []).map((m) => ({
    id: m.itemId,
    startsOn: m.heldOn,
    title: m.title,
    kind: "meeting" as const,
    time: m.heldAt,
    to: `/canal/${m.ejecucionId}`,
  })),
]);

const isStaff = computed(() => user.value?.type === "personal_catt");
const form = reactive({
  year: new Date().getFullYear(),
  term: 1 as 1 | 2,
  startsOn: "",
  endsOn: "",
  maxDirectoresPorProfesor: undefined as number | undefined,
  maxSinodalesPorProfesor: undefined as number | undefined,
});

async function create() {
  const res = await run(() =>
    api<PeriodoDetail>("/admin/periodos", { method: "POST", body: form }),
  );
  if (!res) return;
  await Promise.all([refreshList(), refreshCurrent()]);
  await navigateTo(`/calendario/${res.id}`);
}
</script>

<template>
  <PageSection :title="$t('calendar.title')">
    <p v-if="current?.current">
      {{ $t("calendar.current") }}:
      <NuxtLink :to="`/calendario/${current.current.id}`">{{ current.current.label }}</NuxtLink>
      ({{ formatDate(current.current.startsOn) }} – {{ formatDate(current.current.endsOn) }})
    </p>
    <template v-else>
      <p>{{ $t("calendar.noCurrent") }}</p>
      <p v-if="current?.next">
        {{ $t("calendar.next") }}:
        <NuxtLink :to="`/calendario/${current.next.id}`">{{ current.next.label }}</NuxtLink>
        ({{ $t("calendar.startsOn", { date: formatDate(current.next.startsOn) }) }})
      </p>
    </template>

    <UiCalendar v-if="list?.items.length" :items="calendarItems" />

    <h2>{{ $t("calendar.periods") }}</h2>
    <UiEmptyState v-if="!list?.items.length">{{ $t("calendar.empty") }}</UiEmptyState>
    <div v-else class="table-wrap" role="region" :aria-label="$t('table.periodos')" tabindex="0">
      <table>
        <caption class="sr-only">
          {{
            $t("table.periodos")
          }}
        </caption>
        <thead>
          <tr>
            <th>{{ $t("calendar.period") }}</th>
            <th>{{ $t("calendar.start") }}</th>
            <th>{{ $t("calendar.end") }}</th>
            <th>{{ $t("calendar.state") }}</th>
          </tr>
        </thead>
        <tbody>
          <tr v-for="p in list.items" :key="p.id">
            <td>
              <NuxtLink :to="`/calendario/${p.id}`">{{ p.label }}</NuxtLink>
            </td>
            <td>{{ formatDate(p.startsOn) }}</td>
            <td>{{ formatDate(p.endsOn) }}</td>
            <td><StateBadge vocab="periodo" :state="p.state" /></td>
          </tr>
        </tbody>
      </table>
    </div>

    <template v-if="isStaff">
      <h2>{{ $t("calendar.create") }}</h2>
      <form @submit.prevent="create">
        <FormField v-slot="{ id, a11y }" :label="$t('calendar.year')" :errors="fieldErrors.year">
          <input :id="id" v-bind="a11y" v-model.number="form.year" type="number" required />
        </FormField>
        <FormField v-slot="{ id, a11y }" :label="$t('calendar.term')" :errors="fieldErrors.term">
          <select :id="id" v-bind="a11y" v-model.number="form.term">
            <option :value="1">1</option>
            <option :value="2">2</option>
          </select>
        </FormField>
        <FormField
          v-slot="{ id, a11y }"
          :label="$t('calendar.start')"
          :errors="fieldErrors.startsOn"
        >
          <input :id="id" v-bind="a11y" v-model="form.startsOn" type="date" required />
        </FormField>
        <FormField v-slot="{ id, a11y }" :label="$t('calendar.end')" :errors="fieldErrors.endsOn">
          <input :id="id" v-bind="a11y" v-model="form.endsOn" type="date" required />
        </FormField>
        <FormField
          v-slot="{ id, a11y }"
          :label="$t('calendar.maxDirectores')"
          :hint="$t('calendar.limitsHint')"
          :errors="fieldErrors.maxDirectoresPorProfesor"
        >
          <input
            :id="id"
            v-bind="a11y"
            v-model.number="form.maxDirectoresPorProfesor"
            type="number"
            min="0"
          />
        </FormField>
        <FormField
          v-slot="{ id, a11y }"
          :label="$t('calendar.maxSinodales')"
          :errors="fieldErrors.maxSinodalesPorProfesor"
        >
          <input
            :id="id"
            v-bind="a11y"
            v-model.number="form.maxSinodalesPorProfesor"
            type="number"
            min="0"
          />
        </FormField>
        <UiAlert v-if="message" tone="danger">{{ message }}</UiAlert>
        <button type="submit" :disabled="pending" :aria-busy="pending || undefined">
          {{ $t("calendar.createSubmit") }}
        </button>
      </form>
    </template>
  </PageSection>
</template>
