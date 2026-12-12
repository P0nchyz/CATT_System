<script setup lang="ts">
import type { NuxtError } from "#app";

defineProps<{ error: NuxtError }>();
</script>

<template>
  <div class="mx-auto max-w-md space-y-4 px-4 py-16 text-center">
    <h1>{{ error.statusCode }}</h1>
    <p>{{ error.statusCode === 404 ? $t("error.notFound") : $t("error.generic") }}</p>
    <button type="button" @click="clearError({ redirect: '/' })">
      {{ $t("error.back") }}
    </button>
  </div>
</template>
