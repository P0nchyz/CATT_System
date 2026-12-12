<script setup lang="ts">
definePageMeta({ access: "restricted" });

const api = useApi();
const { user, load } = useAuth();
const { pending, message, fieldErrors, run } = useSubmit();

const form = reactive({ name: "", lastName: "", secondLastName: "", email: "", phone: "" });

async function reapply() {
  // Only send what the applicant actually filled in.
  const body = Object.fromEntries(Object.entries(form).filter(([, v]) => v.trim() !== ""));
  await run(() => api("/registration/reapply", { method: "POST", body }));
  if (!message.value) await load(true);
}
</script>

<template>
  <PageSection :title="$t('status.title')">
    <p v-if="user?.status === 'pending_review'">{{ $t("status.pending") }}</p>
    <template v-else-if="user?.status === 'denied'">
      <p>{{ $t("status.denied") }}</p>
      <p v-if="user.denialReason">
        {{ $t("status.reason") }}: <em>{{ user.denialReason }}</em>
      </p>
      <h2>{{ $t("status.reapply") }}</h2>
      <p>{{ $t("status.reapplyHint") }}</p>
      <form @submit.prevent="reapply">
        <FormField v-slot="{ id }" :label="$t('person.name')" :errors="fieldErrors.name">
          <input :id="id" v-model="form.name" />
        </FormField>
        <FormField v-slot="{ id }" :label="$t('person.lastName')" :errors="fieldErrors.lastName">
          <input :id="id" v-model="form.lastName" />
        </FormField>
        <FormField
          v-slot="{ id }"
          :label="$t('person.secondLastName')"
          :errors="fieldErrors.secondLastName"
        >
          <input :id="id" v-model="form.secondLastName" />
        </FormField>
        <FormField v-slot="{ id }" :label="$t('person.email')" :errors="fieldErrors.email">
          <input :id="id" v-model="form.email" type="email" />
        </FormField>
        <FormField v-slot="{ id }" :label="$t('person.phone')" :errors="fieldErrors.phone">
          <input :id="id" v-model="form.phone" type="tel" />
        </FormField>
        <p v-if="message" role="alert">{{ message }}</p>
        <button type="submit" :disabled="pending">{{ $t("status.submit") }}</button>
      </form>
    </template>
  </PageSection>
</template>
