<script setup lang="ts">
import { ARCHIVO_FIELD } from "@CATT_System/contracts";
import type { Assignment, CanalItem } from "@CATT_System/contracts";

const props = defineProps<{ item: CanalItem; assignment: Assignment; base: string }>();
const emit = defineEmits<{ changed: [] }>();

const api = useApi();
const apiBase = useRuntimeConfig().public.apiBase;
const { pending, message, run } = useSubmit();
const url = computed(() => `${props.base}/items/${props.item.id}`);

// ---- the team's hand-in
const work = reactive({ text: props.assignment.submission?.text ?? "" });
const files = ref<{ id: string; filename: string }[]>([]);
async function attach(event: Event) {
  const input = event.target as HTMLInputElement;
  const file = input.files?.[0];
  if (!file) return;
  const data = new FormData();
  data.append(ARCHIVO_FIELD, file);
  const archivo = await run(() =>
    api<{ id: string }>("/archivos", { method: "POST", body: data, query: { kind: "document" } }),
  );
  input.value = "";
  if (archivo) files.value.push({ id: archivo.id, filename: file.name });
}
async function submit() {
  const body = { text: work.text, archivoIds: files.value.map((f) => f.id) };
  if (await run(() => api(`${url.value}/submission`, { method: "PUT", body }))) {
    files.value = [];
    emit("changed");
  }
}

// ---- grading (the author)
interface Row {
  alumnoId: string;
  points: number | null;
  scores: Record<string, number | null>;
  comment: string;
}
const rows = ref<Row[]>([]);
watchEffect(() => {
  rows.value = props.assignment.grades.map((g) => ({
    alumnoId: g.alumno.userId,
    points: g.points,
    scores: Object.fromEntries(g.scores.map((s) => [s.criterionId, s.points])),
    comment: g.comment,
  }));
});
async function grade() {
  const rubric = props.assignment.rubric.length > 0;
  const grades = rows.value
    .filter((r) => (rubric ? Object.values(r.scores).some((v) => v !== null) : r.points !== null))
    .map((r) => ({
      alumnoId: r.alumnoId,
      comment: r.comment,
      ...(rubric
        ? {
            scores: props.assignment.rubric.map((c) => ({
              criterionId: c.id,
              points: r.scores[c.id] ?? 0,
            })),
          }
        : { points: r.points ?? 0 }),
    }));
  if (grades.length === 0) return;
  if (await run(() => api(`${url.value}/grades`, { method: "PUT", body: { grades } }))) {
    emit("changed");
  }
}
</script>

<template>
  <section>
    <h4>{{ $t("canal.assignment") }}</h4>
    <p>
      <template v-if="assignment.dueOn">
        {{ $t("canal.dueOn") }}: {{ assignment.dueOn }} ·
      </template>
      {{ $t("canal.maxPoints") }}: {{ assignment.maxPoints }}
    </p>
    <ul v-if="assignment.rubric.length">
      <li v-for="c in assignment.rubric" :key="c.id">{{ c.title }} ({{ c.maxPoints }})</li>
    </ul>
    <UiAlert v-if="message" tone="danger">{{ message }}</UiAlert>

    <!-- what was handed in -->
    <template v-if="assignment.submission">
      <h5>{{ $t("canal.submission") }}</h5>
      <p>
        <PersonLink :person="assignment.submission.submittedBy" /> ·
        {{ assignment.submission.submittedOn }}
        <strong v-if="assignment.submission.late"> · {{ $t("canal.late") }}</strong>
      </p>
      <p style="white-space: pre-wrap">{{ assignment.submission.text }}</p>
      <ul>
        <li v-for="a in assignment.submission.attachments" :key="a.id">
          <a :href="`${apiBase}/archivos/${a.id}`">{{ a.filename }}</a>
        </li>
      </ul>
    </template>
    <p v-else-if="item.mine || assignment.canSubmit">{{ $t("canal.notSubmitted") }}</p>

    <!-- the team hands in or replaces -->
    <form v-if="assignment.canSubmit" @submit.prevent="submit">
      <label>
        {{ $t("canal.work") }}
        <textarea v-model="work.text" maxlength="4000" rows="3" />
      </label>
      <label>
        {{ $t("canal.attach") }}
        <input type="file" @change="attach" />
      </label>
      <ul>
        <li v-for="f in files" :key="f.id">{{ f.filename }}</li>
      </ul>
      <button type="submit" :disabled="pending" :aria-busy="pending || undefined">
        {{ assignment.submission ? $t("canal.replace") : $t("canal.submit") }}
      </button>
    </form>

    <!-- the author grades -->
    <form v-if="assignment.canGrade" @submit.prevent="grade">
      <h5>{{ $t("canal.grades") }}</h5>
      <fieldset v-for="r in rows" :key="r.alumnoId">
        <legend>
          <PersonLink
            :person="assignment.grades.find((g) => g.alumno.userId === r.alumnoId)!.alumno"
          />
        </legend>
        <template v-if="assignment.rubric.length">
          <label v-for="c in assignment.rubric" :key="c.id">
            {{ c.title }} (0–{{ c.maxPoints }})
            <input v-model.number="r.scores[c.id]" type="number" min="0" :max="c.maxPoints" />
          </label>
        </template>
        <label v-else>
          {{ $t("canal.points") }} (0–{{ assignment.maxPoints }})
          <input
            v-model.number="r.points"
            type="number"
            min="0"
            :max="assignment.maxPoints ?? undefined"
          />
        </label>
        <label>
          {{ $t("canal.gradeComment") }}
          <input v-model="r.comment" maxlength="1000" />
        </label>
      </fieldset>
      <button type="submit" :disabled="pending" :aria-busy="pending || undefined">
        {{ $t("canal.saveGrades") }}
      </button>
    </form>

    <!-- an alumno's own grade -->
    <template v-else-if="assignment.grades.length">
      <h5>{{ $t("canal.grade") }}</h5>
      <p v-for="g in assignment.grades" :key="g.alumno.userId">
        <template v-if="g.points !== null">
          {{ g.points }} / {{ assignment.maxPoints }}
          <template v-if="g.comment"> · {{ g.comment }}</template>
        </template>
        <template v-else>{{ $t("canal.notGraded") }}</template>
      </p>
    </template>
  </section>
</template>
