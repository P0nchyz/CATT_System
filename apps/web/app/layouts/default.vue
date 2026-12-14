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
    <header class="border-b border-slate-300">
      <div class="mx-auto flex max-w-5xl flex-wrap items-center gap-4 px-4 py-3">
        <NuxtLink to="/" class="font-semibold">{{ $t("app.name") }}</NuxtLink>
        <nav v-if="usable" :aria-label="$t('nav.primary')" class="flex-1">
          <ul>
            <li v-for="s in sections" :key="s.id">
              <NuxtLink
                :to="landing(s)"
                :aria-current="here.section?.id === s.id ? 'true' : undefined"
              >
                {{ $t(s.label) }}
              </NuxtLink>
            </li>
          </ul>
        </nav>
        <span v-else class="flex-1" />
        <nav v-if="user" :aria-label="$t('nav.utility')">
          <ul>
            <li v-if="usable">
              <NuxtLink to="/notificaciones">
                {{ $t("nav.notificaciones") }}
                <span v-if="unread > 0">({{ unread }})</span>
              </NuxtLink>
            </li>
            <li v-if="usable">
              <NuxtLink to="/perfil" :aria-current="here.account ? 'true' : undefined">
                {{ $t("nav.cuenta") }} ({{ user.username }})
              </NuxtLink>
            </li>
            <li>
              <button type="button" @click="logout()">{{ $t("nav.logout") }}</button>
            </li>
          </ul>
        </nav>
        <nav v-else :aria-label="$t('nav.utility')">
          <ul>
            <li>
              <NuxtLink to="/iniciar-sesion">{{ $t("nav.login") }}</NuxtLink>
            </li>
            <li>
              <NuxtLink to="/registro">{{ $t("nav.register") }}</NuxtLink>
            </li>
          </ul>
        </nav>
      </div>
      <nav
        v-if="usable && secondary.length > 1"
        :aria-label="$t('nav.secondary')"
        class="mx-auto max-w-5xl px-4 pb-3"
      >
        <ul>
          <li v-for="i in secondary" :key="i.to">
            <NuxtLink :to="i.to" :aria-current="active(i.to) ? 'page' : undefined">
              {{ $t(i.label) }}
            </NuxtLink>
          </li>
        </ul>
      </nav>
    </header>
    <p
      v-if="clock?.simulated"
      role="status"
      class="border-b border-slate-300 px-4 py-1 text-center"
    >
      {{ $t("clock.banner", { date: clock.today }) }}
    </p>
    <main class="mx-auto max-w-5xl px-4 py-8">
      <nav v-if="usable && crumbs.length" :aria-label="$t('nav.breadcrumb')">
        <ol>
          <li v-for="c in crumbs" :key="c.to">
            <NuxtLink :to="c.to">{{ $t(c.label) }}</NuxtLink>
          </li>
        </ol>
      </nav>
      <slot />
    </main>
  </div>
</template>
