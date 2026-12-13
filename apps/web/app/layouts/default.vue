<script setup lang="ts">
const { user, logout } = useAuth();
const usable = computed(() => user.value && !restrictedPath(user.value));
const isStaff = computed(() => user.value?.type === "personal_catt");
const { clock, refresh: refreshClock } = useClock();
// Per page load and on login/logout; the clock page refreshes it after changes.
await callOnce("clock", refreshClock);
watch(() => user.value?.id, refreshClock);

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
      <nav class="mx-auto flex max-w-5xl flex-wrap items-center gap-4 px-4 py-3">
        <NuxtLink to="/" class="font-semibold">{{ $t("app.name") }}</NuxtLink>
        <ul v-if="usable" class="flex-1">
          <template v-if="isStaff">
            <li>
              <NuxtLink to="/admin/registrations">{{ $t("nav.registrations") }}</NuxtLink>
            </li>
            <li>
              <NuxtLink to="/admin/alumnos">{{ $t("nav.alumnos") }}</NuxtLink>
            </li>
            <li>
              <NuxtLink to="/admin/profesores">{{ $t("nav.profesores") }}</NuxtLink>
            </li>
            <li>
              <NuxtLink to="/admin/grupos">{{ $t("nav.grupos") }}</NuxtLink>
            </li>
          </template>
          <li v-if="user?.type === 'alumno'">
            <NuxtLink to="/protocolo">{{ $t("nav.protocolo") }}</NuxtLink>
          </li>
          <li v-if="user?.type !== 'personal_catt'">
            <NuxtLink to="/canal">{{ $t("nav.canal") }}</NuxtLink>
          </li>
          <li v-if="user?.type !== 'personal_catt'">
            <NuxtLink to="/agenda">{{ $t("nav.agenda") }}</NuxtLink>
          </li>
          <li v-if="user?.type === 'profesor'">
            <NuxtLink to="/grupos">{{ $t("nav.misGrupos") }}</NuxtLink>
          </li>
          <li v-if="user?.type === 'profesor'">
            <NuxtLink to="/sinodales">{{ $t("nav.sinodales") }}</NuxtLink>
          </li>
          <li v-if="user?.type === 'profesor' || user?.type === 'director_externo' || isStaff">
            <NuxtLink to="/protocolos">{{ $t("nav.protocolos") }}</NuxtLink>
          </li>
          <li v-if="user?.type !== 'director_externo'">
            <NuxtLink to="/propuestas">{{ $t("nav.propuestas") }}</NuxtLink>
          </li>
          <li>
            <NuxtLink to="/mensajes">{{ $t("nav.mensajes") }}</NuxtLink>
          </li>
          <li>
            <NuxtLink to="/notificaciones">
              {{ $t("nav.notificaciones") }}
              <span v-if="unread > 0">({{ unread }})</span>
            </NuxtLink>
          </li>
          <li>
            <NuxtLink to="/academias">{{ $t("nav.academias") }}</NuxtLink>
          </li>
          <li>
            <NuxtLink to="/calendar">{{ $t("nav.calendar") }}</NuxtLink>
          </li>
          <li v-if="isStaff && clock?.demoEnabled">
            <NuxtLink to="/admin/clock">{{ $t("nav.clock") }}</NuxtLink>
          </li>
          <li>
            <NuxtLink to="/profile">{{ $t("nav.profile") }}</NuxtLink>
          </li>
          <li>
            <NuxtLink to="/account/sessions">{{ $t("nav.sessions") }}</NuxtLink>
          </li>
          <li v-if="user?.type !== 'alumno'">
            <NuxtLink to="/account/username">{{ $t("nav.username") }}</NuxtLink>
          </li>
          <li>
            <NuxtLink to="/account/password">{{ $t("nav.password") }}</NuxtLink>
          </li>
        </ul>
        <span v-else class="flex-1" />
        <template v-if="user">
          <span>{{ user.username }}</span>
          <button type="button" @click="logout()">{{ $t("nav.logout") }}</button>
        </template>
        <template v-else>
          <NuxtLink to="/login">{{ $t("nav.login") }}</NuxtLink>
          <NuxtLink to="/register">{{ $t("nav.register") }}</NuxtLink>
        </template>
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
      <slot />
    </main>
  </div>
</template>
