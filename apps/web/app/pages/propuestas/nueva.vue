<script setup lang="ts">
import type { PropuestaDetail } from "@CATT_System/contracts";

definePageMeta({ types: ["profesor"] });

const api = useApi();
const { pending, message, fieldErrors, run } = useSubmit();
const form = reactive({ title: "", description: "" });

async function create() {
  const created = await run(() =>
    api<PropuestaDetail>("/propuestas", {
      method: "POST",
      body: { title: form.title, description: form.description || undefined },
    }),
  );
  if (created) await navigateTo(`/propuestas/${created.id}`);
}
</script>

<template>
  <PageSection :title="$t('propuesta.new')">
    <UiAlert v-if="message" tone="danger">{{ message }}</UiAlert>
    <form class="panel" @submit.prevent="create">
      <FormField
        v-slot="{ id, a11y }"
        :label="$t('propuesta.fieldTitle')"
        :errors="fieldErrors.title"
      >
        <input :id="id" v-bind="a11y" v-model="form.title" maxlength="200" required />
      </FormField>
      <FormField
        v-slot="{ id, a11y }"
        :label="$t('propuesta.description')"
        :errors="fieldErrors.description"
      >
        <textarea :id="id" v-bind="a11y" v-model="form.description" maxlength="4000" rows="6" />
      </FormField>
      <button type="submit" :disabled="pending" :aria-busy="pending || undefined">
        {{ $t("common.save") }}
      </button>
    </form>
  </PageSection>
</template>
