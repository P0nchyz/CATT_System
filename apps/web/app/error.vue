<script setup lang="ts">
import type { NuxtError } from "#app";

defineProps<{ error: NuxtError }>();
</script>

<template>
  <div class="mx-auto max-w-md space-y-4 px-4 py-16 text-center">
    <h1 class="text-4xl font-bold">{{ error.statusCode }}</h1>
    <p>{{ error.statusCode === 404 ? $t("error.notFound") : $t("error.generic") }}</p>
    <button
      class="rounded bg-slate-900 px-4 py-2 text-white"
      @click="clearError({ redirect: '/' })"
    >
      {{ $t("error.back") }}
    </button>
  </div>
</template>
