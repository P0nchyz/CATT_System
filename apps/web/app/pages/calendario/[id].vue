<script setup lang="ts">
import type { CalendarEvent, PeriodoDetail } from "@CATT_System/contracts";

const route = useRoute();
const api = useApi();
const { ask } = useConfirm();
const { t } = useI18n();
const { user } = useAuth();
const { pending, message, fieldErrors, run } = useSubmit();

const id = String(route.params.id);
const {
  data: periodo,
  error,
  refresh,
} = await useAsyncData(`periodo-${id}`, () => api<PeriodoDetail>(`/periodos/${id}`));
if (error.value) throw createError({ statusCode: 404, fatal: true });

const isStaff = computed(() => user.value?.type === "personal_catt");

// Period dates
const edit = reactive({
  year: 0,
  term: 1 as 1 | 2,
  startsOn: "",
  endsOn: "",
  maxDirectoresPorProfesor: 0,
  maxSinodalesPorProfesor: 0,
});
const pick = (p: PeriodoDetail) => ({
  year: p.year,
  term: p.term as 1 | 2,
  startsOn: p.startsOn,
  endsOn: p.endsOn,
  maxDirectoresPorProfesor: p.maxDirectoresPorProfesor,
  maxSinodalesPorProfesor: p.maxSinodalesPorProfesor,
});
watchEffect(() => {
  if (periodo.value) Object.assign(edit, pick(periodo.value));
});

async function savePeriodo() {
  const res = await run(() => api(`/admin/periodos/${id}`, { method: "PUT", body: edit }));
  if (res) await refresh();
}

async function removePeriodo() {
  const count = periodo.value?.events.length ?? 0;
  const sure = await ask({
    title: t("dialog.periodoDelete"),
    body: t("calendar.confirmDelete", { label: periodo.value?.label, count }),
    confirmLabel: t("common.delete"),
    destructive: true,
  });
  if (!sure) return;
  await run(() => api(`/admin/periodos/${id}`, { method: "DELETE" }));
  await navigateTo("/calendario");
}

// Events
const blank = () => ({
  title: "",
  description: "",
  kind: "informational" as CalendarEvent["kind"],
  startsOn: "",
  endsOn: "",
});
const eventForm = reactive(blank());
const editing = ref<string | null>(null);

function startEdit(e: CalendarEvent) {
  editing.value = e.id;
  Object.assign(eventForm, {
    title: e.title,
    description: e.description ?? "",
    kind: e.kind,
    startsOn: e.startsOn,
    endsOn: e.endsOn,
  });
}

function resetEventForm() {
  editing.value = null;
  Object.assign(eventForm, blank());
}

async function saveEvent() {
  const body = { ...eventForm, description: eventForm.description || undefined };
  const res = await run(() =>
    editing.value
      ? api(`/admin/events/${editing.value}`, { method: "PUT", body })
      : api(`/admin/periodos/${id}/events`, { method: "POST", body }),
  );
  if (res === undefined && message.value) return;
  resetEventForm();
  await refresh();
}

async function removeEvent(eventId: string) {
  await run(() => api(`/admin/events/${eventId}`, { method: "DELETE" }));
  await refresh();
}
</script>

<template>
  <PageSection v-if="periodo" :title="`${$t('calendar.period')} ${periodo.label}`">
    <p>
      {{ formatDate(periodo.startsOn) }} – {{ formatDate(periodo.endsOn) }} ·
      <StateBadge vocab="periodo" :state="periodo.state" />
    </p>
    <p>
      {{ $t("calendar.maxDirectores") }}: {{ periodo.maxDirectoresPorProfesor }} ·
      {{ $t("calendar.maxSinodales") }}: {{ periodo.maxSinodalesPorProfesor }}
    </p>
    <p>
      <NuxtLink to="/calendario">{{ $t("calendar.back") }}</NuxtLink>
    </p>
    <UiAlert v-if="message" tone="danger">{{ message }}</UiAlert>

    <UiCalendar
      :initial="periodo.startsOn"
      :items="[
        {
          id: periodo.id,
          startsOn: periodo.startsOn,
          endsOn: periodo.endsOn,
          title: periodo.label,
          kind: 'period' as const,
        },
        ...periodo.events.map((e) => ({
          id: e.id,
          startsOn: e.startsOn,
          endsOn: e.endsOn,
          title: e.title,
          kind: e.kind,
        })),
      ]"
    />

    <h2>{{ $t("calendar.events") }}</h2>
    <p v-if="!periodo.events.length">{{ $t("calendar.noEvents") }}</p>
    <div v-else class="table-wrap" role="region" :aria-label="$t('table.eventos')" tabindex="0">
      <table>
        <caption class="sr-only">
          {{
            $t("table.eventos")
          }}
        </caption>
        <thead>
          <tr>
            <th>{{ $t("calendar.eventTitle") }}</th>
            <th>{{ $t("calendar.kind") }}</th>
            <th>{{ $t("calendar.start") }}</th>
            <th>{{ $t("calendar.end") }}</th>
            <th v-if="isStaff" />
          </tr>
        </thead>
        <tbody>
          <tr v-for="e in periodo.events" :key="e.id">
            <td>
              {{ e.title }}
              <small v-if="e.description">{{ e.description }}</small>
            </td>
            <td>{{ $t(`calendar.kinds.${e.kind}`) }}</td>
            <td>{{ formatDate(e.startsOn) }}</td>
            <td>{{ formatDate(e.endsOn) }}</td>
            <td v-if="isStaff">
              <button type="button" @click="startEdit(e)">{{ $t("common.edit") }}</button>
              <button type="button" data-variant="danger" @click="removeEvent(e.id)">
                {{ $t("common.delete") }}
              </button>
            </td>
          </tr>
        </tbody>
      </table>
    </div>

    <template v-if="isStaff">
      <h2>{{ editing ? $t("calendar.editEvent") : $t("calendar.addEvent") }}</h2>
      <form @submit.prevent="saveEvent">
        <FormField
          v-slot="{ id: fid, a11y: fa }"
          :label="$t('calendar.eventTitle')"
          :errors="fieldErrors.title"
        >
          <input :id="fid" v-bind="fa" v-model="eventForm.title" maxlength="150" required />
        </FormField>
        <FormField
          v-slot="{ id: fid, a11y: fa }"
          :label="$t('calendar.description')"
          :errors="fieldErrors.description"
        >
          <textarea :id="fid" v-bind="fa" v-model="eventForm.description" maxlength="1000" />
        </FormField>
        <FormField
          v-slot="{ id: fid, a11y: fa }"
          :label="$t('calendar.kind')"
          :errors="fieldErrors.kind"
        >
          <select :id="fid" v-bind="fa" v-model="eventForm.kind">
            <option v-for="k in ['informational', 'registration', 'holiday']" :key="k" :value="k">
              {{ $t(`calendar.kinds.${k}`) }}
            </option>
          </select>
        </FormField>
        <FormField
          v-slot="{ id: fid, a11y: fa }"
          :label="$t('calendar.start')"
          :errors="fieldErrors.startsOn"
        >
          <input :id="fid" v-bind="fa" v-model="eventForm.startsOn" type="date" required />
        </FormField>
        <FormField
          v-slot="{ id: fid, a11y: fa }"
          :label="$t('calendar.end')"
          :errors="fieldErrors.endsOn"
        >
          <input :id="fid" v-bind="fa" v-model="eventForm.endsOn" type="date" required />
        </FormField>
        <button type="submit" :disabled="pending" :aria-busy="pending || undefined">
          {{ $t("common.save") }}
        </button>
        <button v-if="editing" type="button" data-variant="tertiary" @click="resetEventForm">
          {{ $t("common.cancel") }}
        </button>
      </form>

      <h2>{{ $t("calendar.editPeriod") }}</h2>
      <form @submit.prevent="savePeriodo">
        <FormField
          v-slot="{ id: fid, a11y: fa }"
          :label="$t('calendar.year')"
          :errors="fieldErrors.year"
        >
          <input :id="fid" v-bind="fa" v-model.number="edit.year" type="number" required />
        </FormField>
        <FormField
          v-slot="{ id: fid, a11y: fa }"
          :label="$t('calendar.term')"
          :errors="fieldErrors.term"
        >
          <select :id="fid" v-bind="fa" v-model.number="edit.term">
            <option :value="1">1</option>
            <option :value="2">2</option>
          </select>
        </FormField>
        <FormField
          v-slot="{ id: fid, a11y: fa }"
          :label="$t('calendar.start')"
          :errors="fieldErrors.startsOn"
        >
          <input :id="fid" v-bind="fa" v-model="edit.startsOn" type="date" required />
        </FormField>
        <FormField
          v-slot="{ id: fid, a11y: fa }"
          :label="$t('calendar.end')"
          :errors="fieldErrors.endsOn"
        >
          <input :id="fid" v-bind="fa" v-model="edit.endsOn" type="date" required />
        </FormField>
        <FormField
          v-slot="{ id: fid, a11y: fa }"
          :label="$t('calendar.maxDirectores')"
          :errors="fieldErrors.maxDirectoresPorProfesor"
        >
          <input
            :id="fid"
            v-bind="fa"
            v-model.number="edit.maxDirectoresPorProfesor"
            type="number"
            min="0"
          />
        </FormField>
        <FormField
          v-slot="{ id: fid, a11y: fa }"
          :label="$t('calendar.maxSinodales')"
          :errors="fieldErrors.maxSinodalesPorProfesor"
        >
          <input
            :id="fid"
            v-bind="fa"
            v-model.number="edit.maxSinodalesPorProfesor"
            type="number"
            min="0"
          />
        </FormField>
        <button type="submit" :disabled="pending" :aria-busy="pending || undefined">
          {{ $t("common.save") }}
        </button>
        <button
          type="button"
          :disabled="pending"
          data-variant="danger"
          :aria-busy="pending || undefined"
          @click="removePeriodo"
        >
          {{ $t("common.delete") }}
        </button>
      </form>
    </template>
  </PageSection>
</template>
