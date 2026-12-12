<script setup lang="ts">
const { user } = useAuth();
</script>

<template>
  <PageSection :title="$t('home.title')">
    <p>{{ $t("home.welcome", { name: user?.name }) }}</p>
    <ul>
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
