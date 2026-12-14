<script setup lang="ts">
/**
 * The entry pages (iniciar-sesion, registro, invitacion, estado): no app navigation, one task per
 * screen. Spec: docs/design/components/auth-layout.md. Pages choose it with
 * `definePageMeta({ layout: "auth" })` and a wider card with `definePageMeta({ authWide: true })`.
 */
const { user, logout } = useAuth();
const route = useRoute();
const wide = computed(() => route.meta.authWide === true);
</script>

<template>
  <div class="min-h-dvh lg:grid lg:grid-cols-[minmax(0,2fr)_minmax(0,3fr)]">
    <a
      href="#contenido"
      class="sr-only focus:not-sr-only focus:fixed focus:top-4 focus:left-4 focus:z-(--z-toast) focus:rounded-md focus:bg-surface focus:px-4 focus:py-2 focus:font-display focus:font-semibold focus:shadow-lg"
      >{{ $t("nav.skip") }}</a
    >
    <div
      class="flex items-center justify-center bg-surface-brand px-6 py-8 text-fg-on-brand lg:min-h-dvh"
      data-surface="brand"
    >
      <div class="text-center">
        <p class="font-display text-2xl font-bold lg:text-3xl">{{ $t("app.name") }}</p>
        <p class="mt-2 hidden max-w-xs text-lg text-fg-on-brand-muted lg:block">
          {{ $t("auth.tagline") }}
        </p>
      </div>
    </div>
    <main
      id="contenido"
      tabindex="-1"
      class="flex items-start justify-center bg-page px-4 py-8 focus:outline-none lg:items-center lg:py-12"
    >
      <div
        class="w-full rounded-xl border border-line bg-surface p-6 shadow-md md:p-8"
        :class="wide ? 'max-w-xl' : 'max-w-form'"
      >
        <slot />
        <p v-if="user" class="mt-6 border-t border-line pt-4">
          <button type="button" data-variant="tertiary" @click="logout()">
            {{ $t("nav.logout") }}
          </button>
        </p>
      </div>
    </main>
    <UiToastRegion />
  </div>
</template>
