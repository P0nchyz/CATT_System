<script setup lang="ts">
definePageMeta({ types: ["profesor", "personal_catt", "director_externo"] });

const api = useApi();
const { user, load } = useAuth();
const { pending, message, fieldErrors, run } = useSubmit();

const form = reactive({ username: "", currentPassword: "" });
const done = ref(false);

async function submit() {
  done.value = false;
  await run(() => api("/auth/change-username", { method: "POST", body: form }));
  if (message.value) return;
  done.value = true;
  form.currentPassword = "";
  await load(true);
}
</script>

<template>
  <PageSection :title="$t('username.title')">
    <p>{{ $t("username.current", { username: user?.username }) }}</p>
    <form @submit.prevent="submit">
      <FormField
        v-slot="{ id }"
        :label="$t('username.new')"
        :hint="$t('invitation.usernameHint')"
        :errors="fieldErrors.username"
      >
        <input :id="id" v-model="form.username" autocomplete="username" required />
      </FormField>
      <FormField
        v-slot="{ id }"
        :label="$t('password.current')"
        :errors="fieldErrors.currentPassword"
      >
        <input
          :id="id"
          v-model="form.currentPassword"
          type="password"
          autocomplete="current-password"
          required
        />
      </FormField>
      <p v-if="message" role="alert">{{ message }}</p>
      <p v-if="done">{{ $t("username.done") }}</p>
      <button type="submit" :disabled="pending">{{ $t("common.save") }}</button>
    </form>
  </PageSection>
</template>
