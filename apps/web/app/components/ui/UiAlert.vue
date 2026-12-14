<script setup lang="ts">
import type { Tone } from "./UiStatusBadge.vue";
const props = withDefaults(defineProps<{ tone?: Tone; title?: string; live?: boolean }>(), {
  title: undefined,
  tone: "info",
  live: false,
});
const icons: Record<Tone, string> = {
  neutral: "info",
  info: "info",
  success: "check-circle",
  warning: "warning-circle",
  danger: "warning-circle",
};
// Errors announced after a user action are assertive; the rest are polite status text.
const role = computed(() => (props.tone === "danger" ? "alert" : props.live ? "status" : "note"));
</script>

<template>
  <div class="ui-alert" :data-tone="tone" :role="role">
    <UiIcon :name="icons[tone]" class="ui-alert-icon" />
    <div class="ui-alert-body">
      <p v-if="title" class="ui-alert-title">{{ title }}</p>
      <slot />
    </div>
    <div v-if="$slots.action" class="ui-alert-action"><slot name="action" /></div>
  </div>
</template>
