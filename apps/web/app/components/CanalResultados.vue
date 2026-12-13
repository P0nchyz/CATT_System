<script setup lang="ts">
import {
  PASSING_GRADE,
  PRESENTATION_GRADE_MAX,
  SEGUIMIENTO_GRADE_MAX,
} from "@CATT_System/contracts";
import type { Resultados } from "@CATT_System/contracts";

const props = defineProps<{ ejecucionId: string }>();

const api = useApi();
const { t } = useI18n();
const { pending, message, run } = useSubmit();
const base = computed(() => `/ejecuciones/${props.ejecucionId}`);
const { data, refresh } = await useAsyncData(`resultados-${props.ejecucionId}`, () =>
  api<Resultados>(`${base.value}/resultados`),
);

interface Row {
  alumnoId: string;
  seguimiento: number | null;
  presentation: number | null;
}
const rows = ref<Row[]>([]);
watchEffect(() => {
  rows.value = (data.value?.lines ?? []).map((l) => ({
    alumnoId: l.alumno.userId,
    seguimiento: l.seguimiento,
    presentation: l.presentation,
  }));
});

async function save() {
  const d = data.value;
  if (!d) return;
  const grades = rows.value.flatMap((r) => {
    const g = {
      alumnoId: r.alumnoId,
      ...(d.canGradeSeguimiento && r.seguimiento !== null && { seguimiento: r.seguimiento }),
      ...(d.canGradePresentation && r.presentation !== null && { presentation: r.presentation }),
    };
    return Object.keys(g).length > 1 ? [g] : [];
  });
  if (grades.length === 0) return;
  if (await run(() => api(`${base.value}/resultados`, { method: "PUT", body: { grades } }))) {
    await refresh();
  }
}
async function finalize() {
  if (!confirm(t("resultados.confirmFinalize"))) return;
  if (await run(() => api(`${base.value}/finalize`, { method: "POST" }))) {
    await refresh();
    await refreshNuxtData();
  }
}
useLive([`canal:${props.ejecucionId}`], refresh);
</script>

<template>
  <section v-if="data && (data.lines.length || data.isTitular)">
    <h2>{{ $t("resultados.title") }}</h2>
    <p>{{ $t("resultados.formula", { pass: PASSING_GRADE }) }}</p>
    <p v-if="message" role="alert">{{ message }}</p>
    <form @submit.prevent="save">
      <table>
        <thead>
          <tr>
            <th>{{ $t("resultados.alumno") }}</th>
            <th>{{ $t("resultados.seguimiento") }} (0–{{ SEGUIMIENTO_GRADE_MAX }})</th>
            <th>{{ $t("resultados.presentation") }} (0–{{ PRESENTATION_GRADE_MAX }})</th>
            <th>{{ $t("resultados.final") }}</th>
          </tr>
        </thead>
        <tbody>
          <tr v-for="(l, n) in data.lines" :key="l.alumno.userId">
            <td><PersonLink :person="l.alumno" /></td>
            <td>
              <input
                v-if="data.canGradeSeguimiento"
                v-model.number="rows[n]!.seguimiento"
                type="number"
                min="0"
                :max="SEGUIMIENTO_GRADE_MAX"
                step="1"
              />
              <template v-else>{{ l.seguimiento ?? "—" }}</template>
            </td>
            <td>
              <input
                v-if="data.canGradePresentation"
                v-model.number="rows[n]!.presentation"
                type="number"
                min="0"
                :max="PRESENTATION_GRADE_MAX"
                step="1"
              />
              <template v-else>{{ l.presentation ?? "—" }}</template>
            </td>
            <td>
              <template v-if="l.finalGrade !== null">
                {{ l.finalGrade }} ·
                {{ l.passed ? $t("resultados.passed") : $t("resultados.failed") }}
              </template>
              <template v-else>—</template>
            </td>
          </tr>
        </tbody>
      </table>
      <button
        v-if="data.canGradeSeguimiento || data.canGradePresentation"
        type="submit"
        :disabled="pending"
      >
        {{ $t("common.save") }}
      </button>
    </form>
    <p v-if="data.state === 'finalized'">{{ $t("resultados.finalized") }}</p>
    <p v-else-if="data.isTitular && data.state === 'in_progress'">
      <button type="button" :disabled="pending || !data.canFinalize" @click="finalize">
        {{ $t("resultados.finalize") }}
      </button>
      <template v-if="!data.canFinalize"> {{ $t("resultados.missing") }}</template>
    </p>
  </section>
</template>
