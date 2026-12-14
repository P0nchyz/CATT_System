<script setup lang="ts">
// Spec: docs/design/components/alert-toast.md. Success and info close after 6 s; the timer pauses
// on hover and while focus is inside. Warnings and errors stay until dismissed.
const { toasts, dismiss } = useToast();
const timers = new Map<number, ReturnType<typeof setTimeout>>();
const icons = {
  success: "check-circle",
  info: "info",
  warning: "warning-circle",
  danger: "warning-circle",
} as const;

function arm(id: number, tone: string) {
  if (tone === "warning" || tone === "danger" || timers.has(id)) return;
  timers.set(
    id,
    setTimeout(() => {
      timers.delete(id);
      dismiss(id);
    }, 6000),
  );
}
function pause(id: number) {
  clearTimeout(timers.get(id));
  timers.delete(id);
}
watch(
  toasts,
  (list) => {
    for (const t of list) arm(t.id, t.tone);
  },
  { deep: true, immediate: true },
);
onBeforeUnmount(() => timers.forEach((t) => clearTimeout(t)));
</script>

<template>
  <div class="ui-toasts" role="region" :aria-label="$t('toast.region')">
    <TransitionGroup name="ui-toast">
      <div
        v-for="t in toasts"
        :key="t.id"
        class="ui-toast"
        :data-tone="t.tone"
        role="status"
        @mouseenter="pause(t.id)"
        @mouseleave="arm(t.id, t.tone)"
        @focusin="pause(t.id)"
        @focusout="arm(t.id, t.tone)"
      >
        <UiIcon :name="icons[t.tone]" class="ui-toast-icon" />
        <div class="ui-toast-body">
          <p class="ui-toast-title">
            <NuxtLink v-if="t.to" :to="t.to" @click="(t.onOpen?.(), dismiss(t.id))">{{
              t.title
            }}</NuxtLink>
            <template v-else>{{ t.title }}</template>
          </p>
          <p v-if="t.body" class="ui-toast-text">{{ t.body }}</p>
        </div>
        <button
          type="button"
          data-variant="tertiary"
          class="ui-toast-close"
          :aria-label="$t('toast.close')"
          @click="dismiss(t.id)"
        >
          <UiIcon name="x" />
        </button>
      </div>
    </TransitionGroup>
  </div>
</template>
