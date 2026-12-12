<script setup lang="ts">
defineProps<{ title: string }>();
</script>

<template>
  <section>
    <h1>{{ title }}</h1>
    <slot />
  </section>
</template>
