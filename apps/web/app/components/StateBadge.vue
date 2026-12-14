<script setup lang="ts">
import type { StateVocabulary } from "~/utils/status";

/** A state as a badge: tone from `utils/status.ts`, label from `<ns>.states.<state>`. */
const props = defineProps<{ vocab: StateVocabulary; state: string; dot?: boolean }>();
const { t } = useI18n();
const label = computed(() => t(`${STATE_VOCABULARIES[props.vocab].ns}.states.${props.state}`));
</script>

<template>
  <UiStatusBadge :tone="stateTone(vocab, state)" :label="label" :dot="dot" />
</template>
