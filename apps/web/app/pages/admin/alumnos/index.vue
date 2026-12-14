<script setup lang="ts">
import { TRACKS } from "@CATT_System/contracts";
import type { AlumnoPage } from "@CATT_System/contracts";

definePageMeta({ types: ["personal_catt"] });

const api = useApi();
const { ask } = useConfirm();
const { run, message } = useSubmit();
const filters = reactive({ q: "", status: "", track: "" });
const extra = ref<AlumnoPage["items"]>([]);

const query = () => ({
  ...(filters.q.trim() && { q: filters.q.trim() }),
  ...(filters.status && { status: filters.status }),
  ...(filters.track && { track: filters.track }),
});
const { data, refresh } = await useAsyncData("admin-alumnos", () =>
  api<AlumnoPage>("/admin/alumnos", { query: query() }),
);
let typing: ReturnType<typeof setTimeout> | undefined;
watch(filters, () => {
  clearTimeout(typing);
  typing = setTimeout(() => void load(), 300);
});
onBeforeUnmount(() => clearTimeout(typing));
async function load() {
  extra.value = [];
  await refresh();
}
const items = computed(() => [...(data.value?.items ?? []), ...extra.value]);
const cursor = ref<string | null>(null);
watch(
  data,
  (d) => {
    cursor.value = d?.nextCursor ?? null;
  },
  { immediate: true },
);
async function more() {
  if (!cursor.value) return;
  const page = await api<AlumnoPage>("/admin/alumnos", {
    query: { ...query(), after: cursor.value },
  });
  extra.value.push(...page.items);
  cursor.value = page.nextCursor;
}

const { t } = useI18n();
async function setStatus(a: AlumnoPage["items"][number], status: "active" | "disabled") {
  if (status === "disabled") {
    const sure = await ask({
      title: t("dialog.disable"),
      body: t("alumnos.confirmDisable", { name: fullName(a) }),
      confirmLabel: t("dialog.disableLabel"),
      destructive: true,
    });
    if (!sure) return;
  }
  await run(() => api(`/admin/users/${a.userId}/status`, { method: "PUT", body: { status } }));
  await load();
}
useLive(["admin:users"], load);
</script>

<template>
  <PageSection :title="$t('alumnos.title')">
    <form @submit.prevent="load">
      <FormField v-slot="{ id, a11y }" :label="$t('alumnos.search')">
        <input :id="id" v-bind="a11y" v-model="filters.q" type="search" />
      </FormField>
      <FormField v-slot="{ id, a11y }" :label="$t('alumnos.state')">
        <select :id="id" v-bind="a11y" v-model="filters.status">
          <option value="">—</option>
          <option
            v-for="s in ['pending_review', 'active', 'disabled', 'denied']"
            :key="s"
            :value="s"
          >
            {{ $t(`alumnos.statuses.${s}`) }}
          </option>
        </select>
      </FormField>
      <FormField v-slot="{ id, a11y }" :label="$t('alumnos.track')">
        <select :id="id" v-bind="a11y" v-model="filters.track">
          <option value="">—</option>
          <option v-for="t2 in TRACKS" :key="t2" :value="t2">
            {{ $t(`alumnos.tracks.${t2}`) }}
          </option>
        </select>
      </FormField>
    </form>
    <UiAlert v-if="message" tone="danger">{{ message }}</UiAlert>

    <UiEmptyState v-if="!items.length">{{ $t("alumnos.none") }}</UiEmptyState>
    <div v-else class="table-wrap" role="region" :aria-label="$t('table.alumnos')" tabindex="0">
      <table>
        <caption class="sr-only">
          {{
            $t("table.alumnos")
          }}
        </caption>
        <thead>
          <tr>
            <th>{{ $t("alumnos.name") }}</th>
            <th>{{ $t("alumnos.boleta") }}</th>
            <th>{{ $t("alumnos.state") }}</th>
            <th>{{ $t("alumnos.track") }}</th>
            <th>{{ $t("alumnos.protocolo") }}</th>
            <th>{{ $t("alumnos.stage") }}</th>
            <th />
          </tr>
        </thead>
        <tbody>
          <tr v-for="a in items" :key="a.userId">
            <td>
              <PersonLink :person="a" />
            </td>
            <td>{{ a.numeroBoleta }}</td>
            <td>{{ $t(`alumnos.statuses.${a.status}`) }}</td>
            <td>{{ $t(`alumnos.tracks.${a.track}`) }}</td>
            <td>
              <NuxtLink v-if="a.protocolo" :to="`/protocolos/${a.protocolo.id}`">
                {{ a.protocolo.title }}
              </NuxtLink>
              <span v-else>—</span>
            </td>
            <td>{{ a.stage ? $t(`grupos.stages.${a.stage}`) : "—" }}</td>
            <td>
              <NuxtLink :to="`/admin/alumnos/${a.userId}`">{{ $t("alumnos.progress") }}</NuxtLink>
              <button
                v-if="a.status === 'active'"
                type="button"
                data-variant="danger"
                @click="setStatus(a, 'disabled')"
              >
                {{ $t("alumnos.disable") }}
              </button>
              <button
                v-else-if="a.status === 'disabled'"
                type="button"
                @click="setStatus(a, 'active')"
              >
                {{ $t("alumnos.enable") }}
              </button>
            </td>
          </tr>
        </tbody>
      </table>
    </div>
    <button v-if="cursor" type="button" data-variant="tertiary" @click="more">
      {{ $t("alumnos.more") }}
    </button>
  </PageSection>
</template>
