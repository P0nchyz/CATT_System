<script setup lang="ts">
import type { CurrentPeriodo } from "@CATT_System/contracts";

const api = useApi();
const { user } = useAuth();
const { data: current } = await useAsyncData("home-current", () =>
  api<CurrentPeriodo>("/periodos/current"),
);
</script>

<template>
  <PageSection :title="$t('home.title')">
    <p>{{ $t("home.welcome", { name: user?.name }) }}</p>
    <p v-if="current?.current">{{ $t("calendar.current") }}: {{ current.current.label }}</p>
    <p v-else-if="current?.next">
      {{ $t("calendar.noCurrent") }} {{ $t("calendar.next") }}: {{ current.next.label }} ({{
        $t("calendar.startsOn", { date: current.next.startsOn })
      }})
    </p>
    <ul>
      <li>
        <NuxtLink to="/calendar">{{ $t("nav.calendar") }}</NuxtLink>
      </li>
      <li>
        <NuxtLink to="/academias">{{ $t("nav.academias") }}</NuxtLink>
      </li>
    </ul>
    <ul v-if="user?.type === 'personal_catt'">
      <li>
        <NuxtLink to="/admin/registrations">{{ $t("nav.registrations") }}</NuxtLink>
      </li>
      <li>
        <NuxtLink to="/admin/profesores">{{ $t("nav.profesores") }}</NuxtLink>
      </li>
    </ul>
  </PageSection>
</template>
