<script setup lang="ts">
import type { CurrentPeriodo } from "@CATT_System/contracts";

definePageMeta({ types: ["personal_catt"] });

const api = useApi();
const { clock, refresh } = useClock();
const { pending, message, fieldErrors, run } = useSubmit();

const { data: current, refresh: refreshCurrent } = await useAsyncData("clock-current", () =>
  api<CurrentPeriodo>("/periodos/current"),
);
const date = ref(clock.value?.today ?? "");

async function update(action: () => Promise<unknown>) {
  await run(action);
  if (message.value) return;
  await Promise.all([refresh(), refreshCurrent()]);
  date.value = clock.value?.today ?? date.value;
}

const simulate = () =>
  update(() => api("/admin/clock", { method: "PUT", body: { date: date.value } }));
const reset = () => update(() => api("/admin/clock", { method: "DELETE" }));
</script>

<template>
  <PageSection :title="$t('clock.title')">
    <p v-if="!clock?.demoEnabled">{{ $t("clock.disabled") }}</p>
    <template v-else>
      <p>
        {{ $t("clock.today") }}: <strong>{{ clock.today }}</strong>
        <span v-if="clock.simulated"> ({{ $t("clock.simulated") }})</span>
      </p>
      <p v-if="current?.current">{{ $t("calendar.current") }}: {{ current.current.label }}</p>
      <p v-else>{{ $t("calendar.noCurrent") }}</p>
      <form @submit.prevent="simulate">
        <FormField v-slot="{ id, a11y }" :label="$t('clock.date')" :errors="fieldErrors.date">
          <input :id="id" v-bind="a11y" v-model="date" type="date" required />
        </FormField>
        <UiAlert v-if="message" tone="danger">{{ message }}</UiAlert>
        <button type="submit" :disabled="pending" :aria-busy="pending || undefined">
          {{ $t("clock.set") }}
        </button>
        <button type="button" :disabled="pending || !clock.simulated" @click="reset">
          {{ $t("clock.reset") }}
        </button>
      </form>
      <h2>{{ $t("clock.jump") }}</h2>
      <p>
        <button
          v-for="p in [current?.current, current?.next].filter(Boolean)"
          :key="p!.id"
          type="button"
          :disabled="pending"
          :aria-busy="pending || undefined"
          @click="
            date = p!.endsOn;
            simulate();
          "
        >
          {{ $t("clock.endOf", { label: p!.label }) }}
        </button>
        <button
          v-if="current?.next"
          type="button"
          :disabled="pending"
          :aria-busy="pending || undefined"
          @click="
            date = current!.next!.startsOn;
            simulate();
          "
        >
          {{ $t("clock.startOf", { label: current.next.label }) }}
        </button>
      </p>
    </template>
  </PageSection>
</template>
