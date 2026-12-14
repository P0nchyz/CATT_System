<script setup lang="ts">
import type { Aviso } from "@CATT_System/contracts";

definePageMeta({ types: ["personal_catt"] });

const api = useApi();
const route = useRoute();
const { t } = useI18n();
const { pending, message, run } = useSubmit();
const { data, error } = await useAsyncData(`aviso-edit-${route.params.id}`, () =>
  api<Aviso>(`/avisos/${route.params.id}`),
);

async function remove() {
  if (!data.value || !confirm(t("avisos.confirmDelete", { title: data.value.title }))) return;
  const done = await run(() => api(`/avisos/${route.params.id}`, { method: "DELETE" }));
  if (done !== undefined) await navigateTo("/admin/avisos");
}
</script>

<template>
  <PageSection :title="$t('avisos.edit')">
    <p v-if="error" role="alert">{{ $t("avisos.notFound") }}</p>
    <template v-else-if="data">
      <AvisoForm :aviso="data" @saved="navigateTo(`/avisos/${data.id}`)" />
      <h2>{{ $t("avisos.deleteTitle") }}</h2>
      <p v-if="message" role="alert">{{ message }}</p>
      <button type="button" :disabled="pending" @click="remove">{{ $t("common.delete") }}</button>
    </template>
  </PageSection>
</template>
