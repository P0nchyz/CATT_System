<script setup lang="ts">
import type { Aviso } from "@CATT_System/contracts";

/**
 * One announcement of the feed: image on top (the feed copy; it opens the original), title, text,
 * PDFs, who and when. `link` makes the title a link to the post's page; `staff` also shows the
 * audience and whether it is expired.
 */
const props = withDefaults(
  defineProps<{ aviso: Aviso; link?: boolean; staff?: boolean; level?: 2 | 3 }>(),
  { link: false, staff: false, level: 2 },
);
const apiBase = useRuntimeConfig().public.apiBase;
const { t } = useI18n();
const audience = computed(() =>
  props.aviso.audience.length
    ? t("avisos.onlyFor", {
        roles: props.aviso.audience.map((a) => t(`avisos.roles.${a}`)).join(", "),
      })
    : t("avisos.everyone"),
);
</script>

<template>
  <article>
    <a v-if="aviso.image" :href="`${apiBase}/archivos/${aviso.image.original.id}`">
      <img
        :src="`${apiBase}/archivos/${aviso.image.feed.id}`"
        :alt="$t('avisos.imageAlt', { title: aviso.title })"
        loading="lazy"
      />
    </a>
    <component :is="`h${level}`">
      <NuxtLink v-if="link" :to="`/avisos/${aviso.id}`">{{ aviso.title }}</NuxtLink>
      <template v-else>{{ aviso.title }}</template>
    </component>
    <p>
      <strong v-if="aviso.pinned">{{ $t("avisos.pinned") }}</strong>
      <strong v-if="staff && aviso.expired">{{ $t("avisos.expired") }}</strong>
      <small v-if="staff">{{ audience }}</small>
    </p>
    <p v-if="aviso.body" class="whitespace-pre-line">{{ aviso.body }}</p>
    <ul v-if="aviso.archivos.length">
      <li v-for="a in aviso.archivos" :key="a.id">
        <a :href="`${apiBase}/archivos/${a.id}`">{{ a.filename }}</a>
      </li>
    </ul>
    <small>
      <PersonLink :person="aviso.author" /> ·
      <time :datetime="aviso.createdAt">{{
        new Date(aviso.createdAt).toLocaleString("es-MX")
      }}</time>
      <template v-if="aviso.editedAt"> · {{ $t("avisos.edited") }}</template>
    </small>
  </article>
</template>
