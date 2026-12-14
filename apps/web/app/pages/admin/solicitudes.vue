<script setup lang="ts">
import type { ApplicationPage } from "@CATT_System/contracts";

definePageMeta({ types: ["personal_catt"] });

const api = useApi();
const { message, run } = useSubmit();

const status = ref<"pending_review" | "denied">("pending_review");
const { data, refresh } = await useAsyncData(
  "registrations",
  () => api<ApplicationPage>("/admin/registrations", { query: { status: status.value } }),
  { watch: [status] },
);

const denying = ref<string | null>(null);
const reason = ref("");

async function act(userId: string, path: string, method: "POST" | "DELETE", body?: object) {
  await run(() => api(`/admin/registrations/${userId}${path}`, { method, body }));
  denying.value = null;
  reason.value = "";
  await refresh();
}

const deny = (userId: string) =>
  act(userId, "/deny", "POST", reason.value.trim() ? { reason: reason.value.trim() } : {});
</script>

<template>
  <PageSection :title="$t('registrations.title')">
    <label>
      {{ $t("registrations.filter") }}
      <select v-model="status">
        <option value="pending_review">{{ $t("registrations.pending") }}</option>
        <option value="denied">{{ $t("registrations.denied") }}</option>
      </select>
    </label>
    <UiAlert v-if="message" tone="danger">{{ message }}</UiAlert>
    <UiEmptyState v-if="!data?.items.length">{{ $t("registrations.empty") }}</UiEmptyState>
    <div v-else class="table-wrap" role="region" :aria-label="$t('table.solicitudes')" tabindex="0">
      <table>
        <caption class="sr-only">
          {{
            $t("table.solicitudes")
          }}
        </caption>
        <thead>
          <tr>
            <th>{{ $t("register.boleta") }}</th>
            <th>{{ $t("registrations.applicant") }}</th>
            <th>{{ $t("person.email") }}</th>
            <th>{{ $t("person.phone") }}</th>
            <th>{{ $t("registrations.submitted") }}</th>
            <th />
          </tr>
        </thead>
        <tbody>
          <tr v-for="a in data.items" :key="a.userId">
            <td>{{ a.numeroBoleta }}</td>
            <td>{{ [a.name, a.lastName, a.secondLastName].filter(Boolean).join(" ") }}</td>
            <td>{{ a.email }}</td>
            <td>{{ a.phone }}</td>
            <td>{{ formatDateTime(a.submittedAt) }}</td>
            <td>
              <template v-if="denying === a.userId">
                <input v-model="reason" :placeholder="$t('registrations.reason')" maxlength="500" />
                <button type="button" @click="deny(a.userId)">{{ $t("common.confirm") }}</button>
                <button type="button" data-variant="tertiary" @click="denying = null">
                  {{ $t("common.cancel") }}
                </button>
              </template>
              <template v-else>
                <button type="button" @click="act(a.userId, '/approve', 'POST')">
                  {{ $t("registrations.approve") }}
                </button>
                <button
                  v-if="a.status === 'pending_review'"
                  type="button"
                  data-variant="danger"
                  @click="denying = a.userId"
                >
                  {{ $t("registrations.deny") }}
                </button>
                <button type="button" @click="act(a.userId, '', 'DELETE')">
                  {{ $t("registrations.release") }}
                </button>
              </template>
            </td>
          </tr>
        </tbody>
      </table>
    </div>
    <!-- Paging: `data.nextCursor` -> `?after=`. Left out of the skeleton. -->
  </PageSection>
</template>
