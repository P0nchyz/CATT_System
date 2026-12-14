<script setup lang="ts">
definePageMeta({ types: ["alumno", "profesor", "personal_catt", "director_externo"] });
</script>

<template>
  <UiEmptyState icon="chat-circle-text">{{ $t("messages.pick") }}</UiEmptyState>
</template>
