<script setup lang="ts">
// Replaces native confirm(). Parent calls open(); listens for @confirm.
// Spec: docs/design/components/dialog.md
const props = withDefaults(
  defineProps<{
    title: string;
    confirmLabel: string;
    cancelLabel?: string;
    destructive?: boolean;
    icon?: string;
    pending?: boolean;
    consequences?: string[];
  }>(),
  {
    consequences: () => [],
    cancelLabel: "Cancelar",
    destructive: false,
    icon: "warning-circle",
    pending: false,
  },
);
const emit = defineEmits<{ confirm: []; cancel: [] }>();

const dialog = ref<HTMLDialogElement>();
const titleId = useId();
const bodyId = useId();

function open() {
  dialog.value?.showModal();
}
function close() {
  dialog.value?.close();
}
function onCancel(e: Event) {
  if (props.pending) e.preventDefault(); // Esc is ignored while an action runs
}
function onClose() {
  emit("cancel");
}
function onBackdrop(e: MouseEvent) {
  if (!props.destructive && !props.pending && e.target === dialog.value) close();
}
defineExpose({ open, close });
</script>

<template>
  <dialog
    ref="dialog"
    class="ui-dialog"
    :aria-labelledby="titleId"
    :aria-describedby="bodyId"
    @cancel="onCancel"
    @close="onClose"
    @click="onBackdrop"
  >
    <div class="ui-dialog-grid">
      <div class="ui-dialog-rail"><UiIcon :name="icon" /></div>
      <div class="ui-dialog-main">
        <h2 :id="titleId">{{ title }}</h2>
        <div :id="bodyId" class="ui-dialog-body">
          <slot />
          <div v-if="consequences.length" class="ui-dialog-consequence">
            <UiIcon name="warning-circle" />
            <ul>
              <li v-for="c in consequences" :key="c">{{ c }}</li>
            </ul>
          </div>
        </div>
        <slot name="fields" />
        <div class="ui-dialog-actions">
          <button type="button" :autofocus="destructive || undefined" @click="close">
            {{ cancelLabel }}
          </button>
          <button
            type="button"
            :data-variant="destructive ? 'danger' : undefined"
            :class="{ 'is-primary': !destructive }"
            :disabled="pending"
            :aria-busy="pending || undefined"
            :autofocus="!destructive || undefined"
            @click="emit('confirm')"
          >
            {{ confirmLabel }}
          </button>
        </div>
      </div>
    </div>
  </dialog>
</template>
