<script setup lang="ts">
import type { InvitationIssued, ProfesorPage, Responsibilities } from "@CATT_System/contracts";

definePageMeta({ types: ["personal_catt"] });

const api = useApi();
const { ask } = useConfirm();
const { pending, message, fieldErrors, run } = useSubmit();

const { data, refresh } = await useAsyncData("profesores", () =>
  api<ProfesorPage>("/admin/profesores"),
);
useLive(["admin:users"], refresh);

const form = reactive({ name: "", lastName: "", secondLastName: "" });
/** The link is only returned once; it is shown here until the page is left. */
const issued = ref<{ who: string; url: string; expiresAt: string } | null>(null);

function show(who: string, res: InvitationIssued | undefined) {
  if (res) issued.value = { who, url: `${location.origin}${res.link}`, expiresAt: res.expiresAt };
}

async function create() {
  const body = { ...form, secondLastName: form.secondLastName || undefined };
  const res = await run(() => api<InvitationIssued>("/admin/profesores", { method: "POST", body }));
  if (!res) return;
  show(`${form.name} ${form.lastName}`, res);
  Object.assign(form, { name: "", lastName: "", secondLastName: "" });
  await refresh();
}

async function issue(userId: string, who: string, path: "invitation" | "password-reset") {
  show(
    who,
    await run(() => api<InvitationIssued>(`/admin/users/${userId}/${path}`, { method: "POST" })),
  );
}

const { t } = useI18n();
/** Shows what the profesor is still responsible for before the account is switched off. */
async function setStatus(p: ProfesorPage["items"][number], status: "active" | "disabled") {
  if (status === "disabled") {
    const duties = await run(() =>
      api<Responsibilities>(`/admin/users/${p.userId}/responsibilities`),
    );
    if (!duties) return;
    const lines = duties.items.map(
      (d) =>
        `${t(`profesores.duty.${d.kind}`)}: ${d.protocolo.title}${d.grupo ? ` (${d.grupo})` : ""}`,
    );
    const sure = await ask({
      title: t("dialog.disable"),
      body: lines.length
        ? t("profesores.confirmDisableDuties", { name: fullName(p) })
        : t("profesores.confirmDisable", { name: fullName(p) }),
      consequences: lines,
      confirmLabel: t("dialog.disableLabel"),
      destructive: true,
    });
    if (!sure) return;
  }
  await run(() => api(`/admin/users/${p.userId}/status`, { method: "PUT", body: { status } }));
  await refresh();
}

async function revoke(userId: string) {
  await run(() => api(`/admin/users/${userId}/invitations`, { method: "DELETE" }));
}
</script>

<template>
  <PageSection :title="$t('profesores.title')">
    <h2>{{ $t("profesores.create") }}</h2>
    <form @submit.prevent="create">
      <FormField v-slot="{ id, a11y }" :label="$t('person.name')" :errors="fieldErrors.name">
        <input :id="id" v-bind="a11y" v-model="form.name" required />
      </FormField>
      <FormField
        v-slot="{ id, a11y }"
        :label="$t('person.lastName')"
        :errors="fieldErrors.lastName"
      >
        <input :id="id" v-bind="a11y" v-model="form.lastName" required />
      </FormField>
      <FormField
        v-slot="{ id, a11y }"
        :label="$t('person.secondLastName')"
        :errors="fieldErrors.secondLastName"
      >
        <input :id="id" v-bind="a11y" v-model="form.secondLastName" />
      </FormField>
      <!-- Academias: no listing endpoint yet. -->
      <button type="submit" :disabled="pending" :aria-busy="pending || undefined">
        {{ $t("profesores.createSubmit") }}
      </button>
    </form>

    <UiAlert v-if="message" tone="danger">{{ message }}</UiAlert>
    <div v-if="issued">
      <h2>{{ $t("profesores.link", { who: issued.who }) }}</h2>
      <p>{{ $t("profesores.linkWarning") }}</p>
      <input :value="issued.url" readonly @focus="($event.target as HTMLInputElement).select()" />
      <small>{{ $t("profesores.expires", { date: formatDateTime(issued.expiresAt) }) }}</small>
    </div>

    <h2>{{ $t("profesores.list") }}</h2>
    <div class="table-wrap" role="region" :aria-label="$t('table.profesores')" tabindex="0">
      <table>
        <caption class="sr-only">
          {{
            $t("table.profesores")
          }}
        </caption>
        <thead>
          <tr>
            <th>{{ $t("profesores.name") }}</th>
            <th>{{ $t("login.username") }}</th>
            <th>{{ $t("profesores.status") }}</th>
            <th />
          </tr>
        </thead>
        <tbody>
          <tr v-for="p in data?.items" :key="p.userId">
            <td>
              <PersonLink :person="p" />
            </td>
            <td>{{ p.username ?? "—" }}</td>
            <td>{{ $t(`profesores.statuses.${p.status}`) }}</td>
            <td>
              <button
                v-if="p.status === 'invited'"
                type="button"
                @click="issue(p.userId, p.name, 'invitation')"
              >
                {{ $t("profesores.newInvite") }}
              </button>
              <button v-else type="button" @click="issue(p.userId, p.name, 'password-reset')">
                {{ $t("profesores.reset") }}
              </button>
              <button
                v-if="p.status === 'active'"
                type="button"
                data-variant="danger"
                @click="setStatus(p, 'disabled')"
              >
                {{ $t("profesores.disable") }}
              </button>
              <button
                v-else-if="p.status === 'disabled'"
                type="button"
                @click="setStatus(p, 'active')"
              >
                {{ $t("profesores.enable") }}
              </button>
              <button type="button" data-variant="danger" @click="revoke(p.userId)">
                {{ $t("profesores.revoke") }}
              </button>
            </td>
          </tr>
        </tbody>
      </table>
    </div>
  </PageSection>
</template>
