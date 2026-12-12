<script setup lang="ts">
import type { SessionInfo } from "@CATT_System/contracts";

const api = useApi();
const { message, run } = useSubmit();

const { data: sessions, refresh } = await useAsyncData("sessions", () =>
  api<SessionInfo[]>("/auth/sessions"),
);

async function revoke(id: string) {
  await run(() => api(`/auth/sessions/${id}`, { method: "DELETE" }));
  await refresh();
}
</script>

<template>
  <PageSection :title="$t('sessions.title')">
    <p v-if="message" role="alert">{{ message }}</p>
    <table>
      <thead>
        <tr>
          <th>{{ $t("sessions.device") }}</th>
          <th>{{ $t("sessions.ip") }}</th>
          <th>{{ $t("sessions.started") }}</th>
          <th>{{ $t("sessions.remember") }}</th>
          <th />
        </tr>
      </thead>
      <tbody>
        <tr v-for="s in sessions" :key="s.id">
          <td>{{ s.userAgent ?? "—" }}</td>
          <td>{{ s.ip ?? "—" }}</td>
          <td>{{ new Date(s.createdAt).toLocaleString() }}</td>
          <td>{{ s.remember ? $t("common.yes") : $t("common.no") }}</td>
          <td>
            <strong v-if="s.current">{{ $t("sessions.current") }}</strong>
            <button v-else type="button" @click="revoke(s.id)">{{ $t("sessions.revoke") }}</button>
          </td>
        </tr>
      </tbody>
    </table>
  </PageSection>
</template>
