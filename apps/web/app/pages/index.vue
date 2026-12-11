<script setup lang="ts">
const api = useApi();
const { status } = await useAsyncData("api-health", () => api("/health/live"));
</script>

<template>
  <section class="space-y-2">
    <h1 class="text-2xl font-bold">{{ $t("home.title") }}</h1>
    <p>
      {{ $t("home.apiStatus") }}:
      <strong :class="status === 'success' ? 'text-green-700' : 'text-red-700'">
        {{ status === "success" ? $t("home.apiUp") : $t("home.apiDown") }}
      </strong>
    </p>
  </section>
</template>
