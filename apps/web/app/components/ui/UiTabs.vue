<script setup lang="ts">
/**
 * Tabs with panels as named slots (`<template #id>`). Arrow keys, Home and End move between tabs;
 * the active tab is kept in `?tab=` so a link or a reload lands on it. Spec: docs/design/components/tabs.md
 */
const props = defineProps<{ tabs: { id: string; label: string }[]; label: string }>();
const route = useRoute();
const router = useRouter();
const uid = useId();

const active = computed(() => {
  const q = String(route.query.tab ?? "");
  return props.tabs.some((t) => t.id === q) ? q : props.tabs[0]!.id;
});
function select(id: string) {
  void router.replace({ query: { ...route.query, tab: id }, hash: route.hash });
}
const list = ref<HTMLElement>();
function onKey(e: KeyboardEvent) {
  const i = props.tabs.findIndex((t) => t.id === active.value);
  const to =
    e.key === "ArrowRight"
      ? (i + 1) % props.tabs.length
      : e.key === "ArrowLeft"
        ? (i - 1 + props.tabs.length) % props.tabs.length
        : e.key === "Home"
          ? 0
          : e.key === "End"
            ? props.tabs.length - 1
            : -1;
  if (to < 0) return;
  e.preventDefault();
  const id = props.tabs[to]!.id;
  select(id);
  nextTick(() => list.value?.querySelector<HTMLElement>(`[data-tab="${id}"]`)?.focus());
}
</script>

<template>
  <div class="ui-tabs">
    <div ref="list" class="ui-tablist" role="tablist" :aria-label="label" @keydown="onKey">
      <button
        v-for="t in tabs"
        :id="`${uid}-tab-${t.id}`"
        :key="t.id"
        type="button"
        role="tab"
        class="ui-tab"
        :data-tab="t.id"
        :aria-selected="t.id === active"
        :aria-controls="`${uid}-panel-${t.id}`"
        :tabindex="t.id === active ? 0 : -1"
        @click="select(t.id)"
      >
        {{ t.label }}
      </button>
    </div>
    <template v-for="t in tabs" :key="t.id">
      <div
        v-show="t.id === active"
        :id="`${uid}-panel-${t.id}`"
        class="ui-tabpanel"
        role="tabpanel"
        tabindex="0"
        :aria-labelledby="`${uid}-tab-${t.id}`"
      >
        <slot :name="t.id" />
      </div>
    </template>
  </div>
</template>
