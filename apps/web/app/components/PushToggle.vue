<script setup lang="ts">
const { state, load, enable, disable } = usePush();
const { pending, run } = useSubmit();
onMounted(load);
</script>

<template>
  <section v-if="state !== 'unknown' && state !== 'disabled'">
    <h2>{{ $t("push.title") }}</h2>
    <p>{{ $t(`push.states.${state}`) }}</p>
    <button
      v-if="state === 'off'"
      type="button"
      :disabled="pending"
      :aria-busy="pending || undefined"
      @click="run(enable)"
    >
      {{ $t("push.enable") }}
    </button>
    <button
      v-if="state === 'on'"
      type="button"
      :disabled="pending"
      :aria-busy="pending || undefined"
      @click="run(disable)"
    >
      {{ $t("push.disable") }}
    </button>
  </section>
</template>
