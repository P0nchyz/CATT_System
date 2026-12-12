<script setup lang="ts">
/** Captcha widget. `v-model` holds the solved payload (null until solved). */
const model = defineModel<string | null>({ default: null });
const config = useRuntimeConfig();
const key = ref(0);

function onVerified(e: Event) {
  model.value = (e as CustomEvent<{ payload: string }>).detail.payload;
}

/** Payloads are single use: call after every submit attempt. */
function reset() {
  model.value = null;
  key.value++;
}
defineExpose({ reset });
</script>

<template>
  <ClientOnly>
    <altcha-widget
      :key="key"
      :challenge="`${config.public.apiBase}/auth/altcha`"
      auto="onload"
      @verified="onVerified"
      @expired="model = null"
    />
  </ClientOnly>
</template>
