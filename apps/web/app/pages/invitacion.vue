<script setup lang="ts">
import type { InvitationInfo } from "@CATT_System/contracts";

definePageMeta({ access: "public", layout: "auth" });

const api = useApi();
const { pending, message, fieldErrors, run } = useSubmit();

type Stage = "loading" | "invalid" | "form" | "done";
const stage = ref<Stage>("loading");
const info = ref<InvitationInfo | null>(null);
const token = ref("");
const form = reactive({ username: "", password: "" });

// The token lives in the URL fragment, which never reaches a server. Read it, then drop it
// from the address bar and history.
onMounted(async () => {
  token.value = decodeURIComponent(location.hash.slice(1));
  history.replaceState(null, "", location.pathname);
  if (!token.value) {
    stage.value = "invalid";
    return;
  }
  info.value =
    (await run(() =>
      api<InvitationInfo>("/invitations/inspect", {
        method: "POST",
        body: { token: token.value },
      }),
    )) ?? null;
  stage.value = info.value ? "form" : "invalid";
});

async function submit() {
  const isInvite = info.value?.purpose === "invite";
  const body = {
    token: token.value,
    password: form.password,
    ...(isInvite ? { username: form.username } : {}),
  };
  await run(() => api("/invitations/accept", { method: "POST", body }));
  if (!message.value) stage.value = "done";
}
</script>

<template>
  <PageSection :title="$t('invitation.title')">
    <p v-if="stage === 'loading'">{{ $t("common.loading") }}</p>
    <p v-else-if="stage === 'invalid'">{{ $t("invitation.invalid") }}</p>
    <div v-else-if="stage === 'done'">
      <p>{{ $t("invitation.done") }}</p>
      <NuxtLink to="/iniciar-sesion">{{ $t("register.toLogin") }}</NuxtLink>
    </div>
    <form v-else-if="info" @submit.prevent="submit">
      <p>
        {{
          $t(info.purpose === "invite" ? "invitation.welcome" : "invitation.reset", {
            name: `${info.name} ${info.lastName}`,
          })
        }}
      </p>
      <FormField
        v-if="info.purpose === 'invite'"
        v-slot="{ id, a11y }"
        :label="$t('invitation.username')"
        :hint="$t('invitation.usernameHint')"
        :errors="fieldErrors.username"
      >
        <input :id="id" v-bind="a11y" v-model="form.username" autocomplete="username" required />
      </FormField>
      <p v-else>{{ $t("invitation.resetFor", { username: info.username }) }}</p>
      <FormField
        v-slot="{ id, a11y }"
        :label="$t('invitation.password')"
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
      <UiAlert v-if="message" tone="danger">{{ message }}</UiAlert>
      <button type="submit" :disabled="pending" :aria-busy="pending || undefined">
        {{ $t("invitation.submit") }}
      </button>
    </form>
  </PageSection>
</template>
