<script setup lang="ts">
const api = useApi();
const { user, load } = useAuth();
const { pending, message, fieldErrors, run } = useSubmit();

const form = reactive({ currentPassword: "", newPassword: "" });
const done = ref(false);

async function submit() {
  done.value = false;
  await run(() => api("/auth/change-password", { method: "POST", body: form }));
  if (message.value) return;
  done.value = true;
  form.currentPassword = form.newPassword = "";
  // Clears `mustChangePassword`, which lifts the redirect to this page.
  await load(true);
}
</script>

<template>
  <PageSection :title="$t('password.title')">
    <p v-if="user?.mustChangePassword">{{ $t("password.mustChange") }}</p>
    <form @submit.prevent="submit">
      <FormField
        v-slot="{ id, a11y }"
        :label="$t('password.current')"
        :errors="fieldErrors.currentPassword"
      >
        <input
          :id="id"
          v-bind="a11y"
          v-model="form.currentPassword"
          type="password"
          autocomplete="current-password"
          required
        />
      </FormField>
      <FormField
        v-slot="{ id, a11y }"
        :label="$t('password.new')"
        :hint="$t('password.hint')"
        :errors="fieldErrors.newPassword"
      >
        <input
          :id="id"
          v-bind="a11y"
          v-model="form.newPassword"
          type="password"
          autocomplete="new-password"
          required
        />
      </FormField>
      <UiAlert v-if="message" tone="danger">{{ message }}</UiAlert>
      <p v-if="done">{{ $t("password.done") }}</p>
      <button type="submit" :disabled="pending" :aria-busy="pending || undefined">
        {{ $t("common.save") }}
      </button>
    </form>
  </PageSection>
</template>
