<script setup lang="ts">
import type { AlumnoProgress } from "@CATT_System/contracts";

definePageMeta({ types: ["personal_catt"] });

const route = useRoute();
const api = useApi();
const { ask } = useConfirm();
const { run, message } = useSubmit();
const { t } = useI18n();

const { data, refresh } = await useAsyncData(`admin-alumno-${route.params.id}`, () =>
  api<AlumnoProgress>(`/admin/alumnos/${route.params.id}`),
);
useLive(["admin:users", "grupos"], refresh);

async function setStatus(status: "active" | "disabled") {
  if (!data.value) return;
  if (
    status === "disabled" &&
    !(await ask({
      title: t("dialog.disable"),
      body: t("alumnos.confirmDisable", { name: fullName(data.value) }),
      confirmLabel: t("dialog.disableLabel"),
      destructive: true,
    }))
  )
    return;
  await run(() =>
    api(`/admin/users/${data.value!.userId}/status`, { method: "PUT", body: { status } }),
  );
  await refresh();
}
const result = (passed: boolean | null) =>
  passed === null ? t("alumnos.pending") : passed ? t("alumnos.passed") : t("alumnos.failed");
</script>

<template>
  <PageSection v-if="data" :title="fullName(data)">
    <NuxtLink to="/admin/alumnos">{{ $t("alumnos.back") }}</NuxtLink>
    <p>
      <NuxtLink :to="`/users/${data.userId}`">{{ $t("alumnos.profile") }}</NuxtLink>
    </p>
    <dl>
      <dt>{{ $t("alumnos.boleta") }}</dt>
      <dd>{{ data.numeroBoleta }}</dd>
      <dt>{{ $t("alumnos.state") }}</dt>
      <dd>
        {{ $t(`alumnos.statuses.${data.status}`) }}
        <button
          v-if="data.status === 'active'"
          type="button"
          data-variant="danger"
          @click="setStatus('disabled')"
        >
          {{ $t("alumnos.disable") }}
        </button>
        <button v-else-if="data.status === 'disabled'" type="button" @click="setStatus('active')">
          {{ $t("alumnos.enable") }}
        </button>
      </dd>
      <dt>{{ $t("alumnos.track") }}</dt>
      <dd>{{ $t(`alumnos.tracks.${data.track}`) }}</dd>
      <dt>{{ $t("alumnos.protocolo") }}</dt>
      <dd>
        <NuxtLink v-if="data.protocolo" :to="`/protocolos/${data.protocolo.id}`">
          {{ data.protocolo.title }}
        </NuxtLink>
        <span v-else>—</span>
      </dd>
      <dt>{{ $t("alumnos.stage") }}</dt>
      <dd>{{ data.stage ? $t(`grupos.stages.${data.stage}`) : "—" }}</dd>
    </dl>
    <UiAlert v-if="message" tone="danger">{{ message }}</UiAlert>

    <h2>{{ $t("alumnos.attempts") }}</h2>
    <p v-if="!data.attempts.length">{{ $t("alumnos.noAttempts") }}</p>
    <div
      v-else
      class="table-wrap"
      role="region"
      :aria-label="$t('table.alumnoEtapas')"
      tabindex="0"
    >
      <table>
        <caption class="sr-only">
          {{
            $t("table.alumnoEtapas")
          }}
        </caption>
        <thead>
          <tr>
            <th>{{ $t("alumnos.stage") }}</th>
            <th>{{ $t("alumnos.protocolo") }}</th>
            <th>{{ $t("alumnos.grupo") }}</th>
            <th>{{ $t("alumnos.periodo") }}</th>
            <th>{{ $t("alumnos.seguimiento") }}</th>
            <th>{{ $t("alumnos.presentation") }}</th>
            <th>{{ $t("alumnos.finalGrade") }}</th>
            <th>{{ $t("alumnos.result") }}</th>
          </tr>
        </thead>
        <tbody>
          <tr v-for="x in data.attempts" :key="x.ejecucionId">
            <td>{{ $t(`grupos.stages.${x.stage}`) }}</td>
            <td>
              <NuxtLink :to="`/protocolos/${x.protocolo.id}`">{{ x.protocolo.title }}</NuxtLink>
            </td>
            <td>
              <NuxtLink :to="`/canal/${x.ejecucionId}`">{{ x.grupo }}</NuxtLink>
            </td>
            <td>{{ x.periodo }}</td>
            <td>{{ x.seguimiento ?? "—" }}</td>
            <td>{{ x.presentation ?? "—" }}</td>
            <td>{{ x.finalGrade ?? "—" }}</td>
            <td>{{ result(x.passed) }}</td>
          </tr>
        </tbody>
      </table>
    </div>
  </PageSection>
</template>
