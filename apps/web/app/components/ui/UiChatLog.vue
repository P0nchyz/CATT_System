<script setup lang="ts">
/**
 * Scrolling message log. Opens at the newest message, follows new ones while the reader is near the
 * bottom, and keeps the reading position when older messages are added above.
 * Spec: docs/design/components/chat.md
 */
const el = ref<HTMLElement>();
let firstKey = "";
let lastHeight = 0;
let stick = true;

const near = () => {
  const e = el.value;
  return !e || e.scrollHeight - e.scrollTop - e.clientHeight < 120;
};
const firstId = () => el.value?.querySelector<HTMLElement>("[data-msg]")?.dataset.msg ?? "";

function onScroll() {
  stick = near();
}
onMounted(() => {
  const e = el.value;
  if (!e) return;
  e.scrollTop = e.scrollHeight;
  firstKey = firstId();
  lastHeight = e.scrollHeight;
  const obs = new MutationObserver(() => {
    const prependedAbove = firstKey && firstId() !== firstKey && !stick;
    if (prependedAbove) e.scrollTop += e.scrollHeight - lastHeight;
    else if (stick) e.scrollTop = e.scrollHeight;
    firstKey = firstId();
    lastHeight = e.scrollHeight;
  });
  obs.observe(e, { childList: true, subtree: true });
  onBeforeUnmount(() => obs.disconnect());
});
</script>

<template>
  <div
    ref="el"
    class="chat-log"
    role="log"
    aria-live="polite"
    aria-relevant="additions"
    tabindex="0"
    :aria-label="$t('chat.log')"
    @scroll.passive="onScroll"
  >
    <slot />
  </div>
</template>
