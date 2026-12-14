<script setup lang="ts">
import type { CurrentPeriodo } from "@CATT_System/contracts";

const api = useApi();
const { user } = useAuth();
const { clock } = useClock();
const sections = computed(() =>
  user.value
    ? buildNavigation({ role: user.value.type, demoClock: !!clock.value?.demoEnabled })
    : [],
);
const { data: current } = await useAsyncData("home-current", () =>
  api<CurrentPeriodo>("/periodos/current"),
);
</script>

<template>
  <PageSection :title="$t('home.title')">
    <p>{{ $t("home.welcome", { name: user?.name }) }}</p>
    <p v-if="current?.current">{{ $t("calendar.current") }}: {{ current.current.label }}</p>
    <p v-else-if="current?.next">
      {{ $t("calendar.noCurrent") }} {{ $t("calendar.next") }}: {{ current.next.label }} ({{
        $t("calendar.startsOn", { date: formatDate(current.next.startsOn) })
      }})
    </p>
    <PersonalOverview v-if="user?.type === 'personal_catt'" />
    <AvisosLatest />
    <nav
      v-for="s in sections.filter((x) => x.id !== 'home')"
      :key="s.id"
      :aria-labelledby="`home-${s.id}`"
    >
      <h2 :id="`home-${s.id}`">{{ $t(s.label) }}</h2>
      <ul>
        <li v-for="i in s.items" :key="i.to">
          <NuxtLink :to="i.to">{{ $t(i.label) }}</NuxtLink>
        </li>
      </ul>
    </nav>
  </PageSection>
</template>
