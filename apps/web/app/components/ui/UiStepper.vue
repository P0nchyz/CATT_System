<script setup lang="ts">
/**
 * Progress through ordered steps. `current` is the index of the active step (-1: none, e.g. canceled).
 * Wide screens show every step; phones show "Paso n de N" with a bar. Spec: docs/design/components/stepper.md
 */
const props = defineProps<{
  steps: { id: string; label: string }[];
  current: number;
  stopped?: boolean;
  label: string;
  summary: string;
}>();
const percent = computed(() =>
  props.current < 0 ? 0 : Math.round(((props.current + 1) / props.steps.length) * 100),
);
</script>

<template>
  <div class="ui-stepper" :data-stopped="stopped ? '' : undefined">
    <p class="ui-stepper-summary">
      {{ summary }}
      <span class="ui-stepper-bar" aria-hidden="true"
        ><span :style="{ width: `${percent}%` }"
      /></span>
    </p>
    <ol class="ui-steps" :aria-label="label">
      <li
        v-for="(s, i) in steps"
        :key="s.id"
        :data-state="
          current < 0 ? 'todo' : i < current ? 'done' : i === current ? 'current' : 'todo'
        "
        :aria-current="i === current ? 'step' : undefined"
      >
        <span class="ui-step-dot" aria-hidden="true">
          <UiIcon v-if="i < current" name="check-circle" />
          <template v-else>{{ i + 1 }}</template>
        </span>
        <span class="ui-step-label">
          {{ s.label }}
          <span class="sr-only">
            {{
              current < 0
                ? ""
                : i < current
                  ? $t("stepper.done")
                  : i === current
                    ? $t("stepper.current")
                    : $t("stepper.todo")
            }}
          </span>
        </span>
      </li>
    </ol>
  </div>
</template>
