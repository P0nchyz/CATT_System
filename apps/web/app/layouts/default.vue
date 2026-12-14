<script setup lang="ts">
const { user, logout } = useAuth();
const usable = computed(() => user.value && !restrictedPath(user.value));
const { clock, refresh: refreshClock } = useClock();
// Per page load and on login/logout; the clock page refreshes it after changes.
await callOnce("clock", refreshClock);
watch(() => user.value?.id, refreshClock);

const route = useRoute();
const sections = computed(() =>
  user.value
    ? buildNavigation({ role: user.value.type, demoClock: !!clock.value?.demoEnabled })
    : [],
);
const account = computed(() => (user.value ? accountItems(user.value.type) : []));
const here = computed(() => locate(sections.value, account.value, route.path));
/** The secondary tier: the items of the active section, or the account pages. */
const secondary = computed(() =>
  here.value.account ? account.value : (here.value.section?.items ?? []),
);
/** The ancestors of a page deeper than its list (the page itself is the heading). */
const crumbs = computed(() => {
  const { section, item } = here.value;
  if (!section || !item || route.path === item.to) return [];
  return [
    ...(section.items.length > 1 ? [{ to: landing(section), label: section.label }] : []),
    { to: item.to, label: item.label },
  ];
});

/** Staff screens (lists and tables) use the compact density. */
const compact = computed(
  () => route.path.startsWith("/admin") || ["/academias", "/calendario"].includes(route.path),
);

const menuOpen = ref(false);
const menuButton = ref<HTMLButtonElement | null>(null);
watch(
  () => route.path,
  () => (menuOpen.value = false),
);
function closeMenu() {
  if (!menuOpen.value) return;
  menuOpen.value = false;
  menuButton.value?.focus();
}

const active = (to: string) =>
  here.value.account ? route.path === to : here.value.item?.to === to;

const { unread, refreshCount, onEvent } = useNotifications();
useRealtime(onEvent, () => !!usable.value);
onMounted(() => {
  watch(
    () => !!usable.value,
    (v) => v && void refreshCount(),
    { immediate: true },
  );
});
</script>

<template>
  <div>
    <a
      href="#contenido"
      class="sr-only focus:not-sr-only focus:fixed focus:top-4 focus:left-4 focus:z-(--z-toast) focus:rounded-md focus:bg-surface focus:px-4 focus:py-2 focus:font-display focus:font-semibold focus:shadow-lg"
      >{{ $t("nav.skip") }}</a
    >
    <header
      class="sticky top-0 z-(--z-header) bg-surface-brand text-fg-on-brand"
      data-surface="brand"
    >
      <div
        class="mx-auto flex max-w-page flex-wrap items-center gap-x-2 px-4 md:px-6 lg:min-h-(--header-h) lg:flex-nowrap lg:px-8"
      >
        <NuxtLink
          to="/"
          class="order-1 flex min-h-(--header-h) items-center py-2 pr-4 font-display text-lg font-bold text-fg-on-brand no-underline hover:text-fg-on-brand"
          >{{ $t("app.name") }}</NuxtLink
        >
        <button
          v-if="usable"
          ref="menuButton"
          type="button"
          class="menu-toggle order-2 ml-auto lg:hidden"
          aria-controls="menu-principal"
          :aria-expanded="menuOpen"
          @click="menuOpen = !menuOpen"
        >
          {{ $t("nav.menu") }}
        </button>
        <nav
          v-if="usable"
          id="menu-principal"
          :aria-label="$t('nav.primary')"
          class="primary-nav order-4 -mx-4 w-[calc(100%+2rem)] px-4 md:-mx-6 md:w-[calc(100%+3rem)] md:px-6 lg:order-2 lg:mx-0 lg:block lg:w-auto lg:flex-1 lg:px-0"
          :class="{ hidden: !menuOpen }"
          :data-open="menuOpen ? '' : undefined"
          @keydown.esc="closeMenu"
        >
          <ul class="flex flex-col lg:flex-row">
            <li v-for="s in sections" :key="s.id" class="shrink-0">
              <NuxtLink
                :to="landing(s)"
                :aria-current="here.section?.id === s.id ? 'true' : undefined"
                >{{ $t(s.label) }}</NuxtLink
              >
            </li>
          </ul>
        </nav>
        <span v-else class="order-2 flex-1" />
        <nav
          v-if="user"
          :aria-label="$t('nav.utility')"
          class="utility-nav order-2 lg:order-3 lg:ml-0"
        >
          <ul class="flex items-center">
            <li v-if="usable">
              <NuxtLink to="/notificaciones" class="inline-flex items-center gap-2">
                {{ $t("nav.notificaciones") }}
                <span
                  v-if="unread > 0"
                  class="inline-flex min-w-5 items-center justify-center rounded-full bg-surface px-1.5 font-display text-xs font-bold text-heading"
                  >{{ unread }}</span
                >
              </NuxtLink>
            </li>
            <li v-if="usable">
              <NuxtLink to="/perfil" :aria-current="here.account ? 'true' : undefined">
                {{ $t("nav.cuenta") }} ({{ user.username }})
              </NuxtLink>
            </li>
            <li>
              <button type="button" data-variant="header" @click="logout()">
                {{ $t("nav.logout") }}
              </button>
            </li>
          </ul>
        </nav>
        <nav
          v-else
          :aria-label="$t('nav.utility')"
          class="utility-nav order-2 ml-auto lg:order-3 lg:ml-0"
        >
          <ul class="flex items-center">
            <li>
              <NuxtLink to="/iniciar-sesion">{{ $t("nav.login") }}</NuxtLink>
            </li>
            <li>
              <NuxtLink to="/registro">{{ $t("nav.register") }}</NuxtLink>
            </li>
          </ul>
        </nav>
      </div>
    </header>
    <nav
      v-if="usable && secondary.length > 1"
      :aria-label="$t('nav.secondary')"
      class="secondary-nav overflow-x-auto border-b border-line bg-surface"
    >
      <ul class="mx-auto flex max-w-page px-2 md:px-4 lg:px-6">
        <li v-for="i in secondary" :key="i.to" class="shrink-0">
          <NuxtLink :to="i.to" :aria-current="active(i.to) ? 'page' : undefined">{{
            $t(i.label)
          }}</NuxtLink>
        </li>
      </ul>
    </nav>
    <p
      v-if="clock?.simulated"
      role="status"
      class="border-b border-warning-icon bg-warning-bg px-4 py-2 text-center text-sm font-medium text-warning-fg"
    >
      {{ $t("clock.banner", { date: clock.today }) }}
    </p>
    <UiToastRegion />
    <ConfirmHost />
    <main
      id="contenido"
      tabindex="-1"
      :data-density="compact ? 'compact' : undefined"
      class="mx-auto max-w-page px-4 py-6 focus:outline-none md:px-6 md:py-8 lg:px-8"
    >
      <nav
        v-if="usable && crumbs.length"
        :aria-label="$t('nav.breadcrumb')"
        class="breadcrumb mb-4"
      >
        <ol class="flex flex-wrap items-center">
          <li v-for="c in crumbs" :key="c.to">
            <NuxtLink :to="c.to">{{ $t(c.label) }}</NuxtLink>
          </li>
        </ol>
      </nav>
      <slot />
    </main>
  </div>
</template>
