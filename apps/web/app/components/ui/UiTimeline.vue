<script setup lang="ts">
defineProps<{ items: { at: string; title: string; detail?: string | null }[] }>();
</script>

<template>
  <ol class="ui-timeline">
    <li v-for="(e, i) in items" :key="i">
      <span class="ui-timeline-dot" aria-hidden="true" />
      <div>
        <p class="ui-timeline-title">{{ e.title }}</p>
        <p v-if="e.detail" class="ui-timeline-detail">{{ e.detail }}</p>
        <small
          ><time :datetime="e.at">{{ formatDateTime(e.at) }}</time></small
        >
      </div>
    </li>
  </ol>
</template>
