<script setup lang="ts">
definePageMeta({ access: "guest", layout: "auth" });

const auth = useAuth();
const { pending, message, run } = useSubmit();

const form = reactive({ username: "", password: "", remember: false });
const captcha = ref<string | null>(null);
const altcha = useTemplateRef("altcha");
// The API asks for a captcha after any failure; show the widget from then on.
const needsCaptcha = ref(false);

async function submit() {
  const user = await run(() => auth.login({ ...form, altcha: captcha.value ?? undefined }));
  if (user) return navigateTo("/");
  needsCaptcha.value = true;
  altcha.value?.reset();
}
</script>

<template>
  <PageSection :title="$t('login.title')">
    <form @submit.prevent="submit">
      <FormField
        v-slot="{ id, a11y }"
        :label="$t('login.username')"
        :hint="$t('login.usernameHint')"
      >
        <input :id="id" v-bind="a11y" v-model="form.username" autocomplete="username" required />
      </FormField>
      <FormField v-slot="{ id, a11y }" :label="$t('login.password')">
        <input
          :id="id"
          v-bind="a11y"
          v-model="form.password"
          type="password"
          autocomplete="current-password"
          required
        />
      </FormField>
      <label><input v-model="form.remember" type="checkbox" /> {{ $t("login.remember") }}</label>
      <AltchaField v-if="needsCaptcha" ref="altcha" v-model="captcha" />
      <UiAlert v-if="message" tone="danger">{{ message }}</UiAlert>
      <button type="submit" :disabled="pending || (needsCaptcha && !captcha)">
        {{ $t("login.submit") }}
      </button>
    </form>
    <p>
      <NuxtLink to="/registro">{{ $t("login.toRegister") }}</NuxtLink>
    </p>
  </PageSection>
</template>
