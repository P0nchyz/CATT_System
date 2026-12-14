<script setup lang="ts">
defineProps<{ title?: string; icon?: string }>();
</script>

<template>
  <div class="ui-empty">
    <UiIcon :name="icon ?? 'info'" class="ui-empty-icon" />
    <p v-if="title" class="ui-empty-title">{{ title }}</p>
    <p class="ui-empty-text"><slot /></p>
    <div v-if="$slots.action" class="ui-empty-action"><slot name="action" /></div>
  </div>
</template>
