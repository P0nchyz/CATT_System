<script setup lang="ts">
import type { Aviso } from "@CATT_System/contracts";

definePageMeta({ types: ["personal_catt"] });

const api = useApi();
const { ask } = useConfirm();
const route = useRoute();
const { t } = useI18n();
const { pending, message, run } = useSubmit();
const { data, error } = await useAsyncData(`aviso-edit-${route.params.id}`, () =>
  api<Aviso>(`/avisos/${route.params.id}`),
);

async function remove() {
  if (!data.value) return;
  const sure = await ask({
    title: t("avisos.deleteTitle"),
    body: t("avisos.confirmDelete", { title: data.value.title }),
    confirmLabel: t("common.delete"),
    destructive: true,
  });
  if (!sure) return;
  const done = await run(() => api(`/avisos/${route.params.id}`, { method: "DELETE" }));
  if (done !== undefined) await navigateTo("/admin/avisos");
}
</script>

<template>
  <PageSection :title="$t('avisos.edit')">
    <UiAlert v-if="error" tone="danger">{{ $t("avisos.notFound") }}</UiAlert>
    <template v-else-if="data">
      <AvisoForm :aviso="data" @saved="navigateTo(`/avisos/${data.id}`)" />
      <h2>{{ $t("avisos.deleteTitle") }}</h2>
      <UiAlert v-if="message" tone="danger">{{ message }}</UiAlert>
      <button
        type="button"
        :disabled="pending"
        data-variant="danger"
        :aria-busy="pending || undefined"
        @click="remove"
      >
        {{ $t("common.delete") }}
      </button>
    </template>
  </PageSection>
</template>
