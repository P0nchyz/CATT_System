<script setup lang="ts">
const props = defineProps<{ label: string; errors?: string[]; hint?: string }>();
const id = useId();
const hintId = `${id}-hint`;
const errorId = `${id}-error`;
// Spread on the control: `<input :id="id" v-bind="a11y" />`.
const a11y = computed(() => {
  const ids = [props.hint ? hintId : "", props.errors?.length ? errorId : ""].filter(Boolean);
  return {
    "aria-describedby": ids.length ? ids.join(" ") : undefined,
    "aria-invalid": props.errors?.length ? ("true" as const) : undefined,
  };
});
</script>

<template>
  <div class="field">
    <label :for="id">{{ label }}</label>
    <slot :id="id" :a11y="a11y" />
    <small v-if="hint" :id="hintId" class="field-hint">{{ hint }}</small>
    <div v-if="errors?.length" :id="errorId" class="field-errors">
      <p v-for="e in errors" :key="e" role="alert" class="field-error">
        <UiIcon name="warning-circle" />
        <span>{{ e }}</span>
      </p>
    </div>
  </div>
</template>
