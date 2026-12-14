<script setup lang="ts">
definePageMeta({ access: "guest", layout: "auth", authWide: true });

const api = useApi();
const { pending, message, fieldErrors, run } = useSubmit();

const form = reactive({
  numeroBoleta: "",
  name: "",
  lastName: "",
  secondLastName: "",
  email: "",
  phone: "",
  password: "",
});
const captcha = ref<string | null>(null);
const altcha = useTemplateRef("altcha");
const done = ref(false);

async function submit() {
  const body = { ...form, secondLastName: form.secondLastName || undefined, altcha: captcha.value };
  const res = await run(() => api("/registration", { method: "POST", body }));
  if (res) done.value = true;
  else altcha.value?.reset();
}
</script>

<template>
  <PageSection :title="$t('register.title')">
    <div v-if="done">
      <p>{{ $t("register.done") }}</p>
      <NuxtLink to="/iniciar-sesion">{{ $t("register.toLogin") }}</NuxtLink>
    </div>
    <form v-else @submit.prevent="submit">
      <FormField
        v-slot="{ id, a11y }"
        :label="$t('register.boleta')"
        :hint="$t('register.boletaHint')"
        :errors="fieldErrors.numeroBoleta"
      >
        <input
          :id="id"
          v-bind="a11y"
          v-model="form.numeroBoleta"
          inputmode="numeric"
          maxlength="10"
          required
        />
      </FormField>
      <FormField v-slot="{ id, a11y }" :label="$t('person.name')" :errors="fieldErrors.name">
        <input :id="id" v-bind="a11y" v-model="form.name" autocomplete="given-name" required />
      </FormField>
      <FormField
        v-slot="{ id, a11y }"
        :label="$t('person.lastName')"
        :errors="fieldErrors.lastName"
      >
        <input :id="id" v-bind="a11y" v-model="form.lastName" autocomplete="family-name" required />
      </FormField>
      <FormField
        v-slot="{ id, a11y }"
        :label="$t('person.secondLastName')"
        :errors="fieldErrors.secondLastName"
      >
        <input :id="id" v-bind="a11y" v-model="form.secondLastName" />
      </FormField>
      <FormField v-slot="{ id, a11y }" :label="$t('person.email')" :errors="fieldErrors.email">
        <input
          :id="id"
          v-bind="a11y"
          v-model="form.email"
          type="email"
          autocomplete="email"
          required
        />
      </FormField>
      <FormField v-slot="{ id, a11y }" :label="$t('person.phone')" :errors="fieldErrors.phone">
        <input :id="id" v-bind="a11y" v-model="form.phone" type="tel" autocomplete="tel" required />
      </FormField>
      <FormField
        v-slot="{ id, a11y }"
        :label="$t('register.password')"
        :hint="$t('password.hint')"
        :errors="fieldErrors.password"
      >
        <input
          :id="id"
          v-bind="a11y"
          v-model="form.password"
          type="password"
          autocomplete="new-password"
          required
        />
      </FormField>
      <AltchaField ref="altcha" v-model="captcha" />
      <UiAlert v-if="message" tone="danger">{{ message }}</UiAlert>
      <button type="submit" :disabled="pending || !captcha">{{ $t("register.submit") }}</button>
    </form>
  </PageSection>
</template>
