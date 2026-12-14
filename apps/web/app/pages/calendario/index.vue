<script setup lang="ts">
import type { CurrentPeriodo, PeriodoDetail, PeriodoList } from "@CATT_System/contracts";

const api = useApi();
const { user } = useAuth();
const { pending, message, fieldErrors, run } = useSubmit();

const { data: current, refresh: refreshCurrent } = await useAsyncData("calendar-current", () =>
  api<CurrentPeriodo>("/periodos/current"),
);
const { data: list, refresh: refreshList } = await useAsyncData("calendar-list", () =>
  api<PeriodoList>("/periodos"),
);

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
      ({{ current.current.startsOn }} – {{ current.current.endsOn }})
    </p>
    <template v-else>
      <p>{{ $t("calendar.noCurrent") }}</p>
      <p v-if="current?.next">
        {{ $t("calendar.next") }}:
        <NuxtLink :to="`/calendario/${current.next.id}`">{{ current.next.label }}</NuxtLink>
        ({{ $t("calendar.startsOn", { date: current.next.startsOn }) }})
      </p>
    </template>

    <h2>{{ $t("calendar.periods") }}</h2>
    <p v-if="!list?.items.length">{{ $t("calendar.empty") }}</p>
    <table v-else>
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
          <td>{{ p.startsOn }}</td>
          <td>{{ p.endsOn }}</td>
          <td>{{ $t(`calendar.states.${p.state}`) }}</td>
        </tr>
      </tbody>
    </table>

    <template v-if="isStaff">
      <h2>{{ $t("calendar.create") }}</h2>
      <form @submit.prevent="create">
        <FormField v-slot="{ id }" :label="$t('calendar.year')" :errors="fieldErrors.year">
          <input :id="id" v-model.number="form.year" type="number" required />
        </FormField>
        <FormField v-slot="{ id }" :label="$t('calendar.term')" :errors="fieldErrors.term">
          <select :id="id" v-model.number="form.term">
            <option :value="1">1</option>
            <option :value="2">2</option>
          </select>
        </FormField>
        <FormField v-slot="{ id }" :label="$t('calendar.start')" :errors="fieldErrors.startsOn">
          <input :id="id" v-model="form.startsOn" type="date" required />
        </FormField>
        <FormField v-slot="{ id }" :label="$t('calendar.end')" :errors="fieldErrors.endsOn">
          <input :id="id" v-model="form.endsOn" type="date" required />
        </FormField>
        <FormField
          v-slot="{ id }"
          :label="$t('calendar.maxDirectores')"
          :hint="$t('calendar.limitsHint')"
          :errors="fieldErrors.maxDirectoresPorProfesor"
        >
          <input :id="id" v-model.number="form.maxDirectoresPorProfesor" type="number" min="0" />
        </FormField>
        <FormField
          v-slot="{ id }"
          :label="$t('calendar.maxSinodales')"
          :errors="fieldErrors.maxSinodalesPorProfesor"
        >
          <input :id="id" v-model.number="form.maxSinodalesPorProfesor" type="number" min="0" />
        </FormField>
        <p v-if="message" role="alert">{{ message }}</p>
        <button type="submit" :disabled="pending">{{ $t("calendar.createSubmit") }}</button>
      </form>
    </template>
  </PageSection>
</template>
