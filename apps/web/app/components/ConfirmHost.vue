<script setup lang="ts">
/** The one confirmation dialog of the app; pages use `useConfirm().ask(...)`. */
const { current, settle } = useConfirm();
const { t } = useI18n();
const dialog = ref<{ open: () => void } | null>(null);
watch(current, async (c) => {
  if (!c) return;
  await nextTick();
  dialog.value?.open();
});
</script>

<template>
  <UiConfirmDialog
    v-if="current"
    ref="dialog"
    :title="current.title"
    :confirm-label="current.confirmLabel"
    :cancel-label="t('common.cancel')"
    :destructive="current.destructive"
    :consequences="current.consequences"
    @confirm="settle(true)"
    @cancel="settle(false)"
  >
    <p v-if="current.body">{{ current.body }}</p>
  </UiConfirmDialog>
</template>
