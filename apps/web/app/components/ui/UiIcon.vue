<script setup lang="ts">
// Phosphor icons (MIT) inlined from assets/icons. One role color through currentColor.
const files = import.meta.glob("~/assets/icons/*.svg", {
  query: "?raw",
  import: "default",
  eager: true,
}) as Record<string, string>;

const props = defineProps<{ name: string }>();
const svg = computed(() => {
  const hit = Object.entries(files).find(([path]) => path.endsWith(`/${props.name}.svg`));
  return hit ? hit[1] : "";
});
</script>

<template>
  <!-- eslint-disable-next-line vue/no-v-html -- trusted, bundled SVG files -->
  <span class="ui-icon" aria-hidden="true" v-html="svg" />
</template>
