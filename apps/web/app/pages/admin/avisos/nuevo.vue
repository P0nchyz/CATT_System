<script setup lang="ts">
definePageMeta({ types: ["personal_catt"] });
</script>

<template>
  <PageSection :title="$t('avisos.new')">
    <AvisoForm @saved="navigateTo('/admin/avisos')" />
  </PageSection>
</template>
