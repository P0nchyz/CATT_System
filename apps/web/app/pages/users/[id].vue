<script setup lang="ts">
import type { Profile } from "@CATT_System/contracts";

definePageMeta({ types: ["alumno", "profesor", "personal_catt", "director_externo"] });

const api = useApi();
const route = useRoute();
const apiBase = useRuntimeConfig().public.apiBase;
const { data: p } = await useAsyncData(`profile-${route.params.id}`, () =>
  api<Profile>(`/users/${route.params.id}/profile`),
);
const fullName = computed(() =>
  p.value ? [p.value.name, p.value.lastName, p.value.secondLastName].filter(Boolean).join(" ") : "",
);
</script>

<template>
  <PageSection :title="fullName || $t('profile.title')">
    <template v-if="p">
      <img
        v-if="p.avatar"
        :src="`${apiBase}/archivos/${p.avatar.id}`"
        :alt="$t('profile.avatar')"
        width="96"
        height="96"
      />
      <p>
        {{ $t(`profile.types.${p.type}`) }}
        <template v-if="p.numeroBoleta"> · {{ p.numeroBoleta }}</template>
      </p>
      <ul>
        <li v-for="e in p.emails" :key="e.id">{{ e.label }}: {{ e.email }}</li>
        <li v-for="e in p.phones" :key="e.id">{{ e.label }}: {{ e.phone }}</li>
        <li v-for="e in p.socials" :key="e.id">
          {{ e.label }}: <a :href="e.url" rel="noopener noreferrer">{{ e.url }}</a>
        </li>
      </ul>
    </template>
  </PageSection>
</template>
