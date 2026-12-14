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
  <article class="aviso-post" :data-pinned="aviso.pinned ? '' : undefined">
    <header class="aviso-head">
      <UiAvatar :name="fullName(aviso.author)" :size="40" />
      <div class="aviso-meta">
        <PersonLink :person="aviso.author" class="aviso-author" />
        <small>
          <time :datetime="aviso.createdAt">{{ formatDateTime(aviso.createdAt) }}</time>
          <template v-if="aviso.editedAt"> · {{ $t("avisos.edited") }}</template>
        </small>
      </div>
      <div v-if="aviso.pinned || (staff && aviso.expired)" class="aviso-markers">
        <UiStatusBadge v-if="aviso.pinned" tone="info" :label="$t('avisos.pinned')" />
        <UiStatusBadge v-if="staff && aviso.expired" tone="neutral" :label="$t('avisos.expired')" />
      </div>
    </header>
    <a
      v-if="aviso.image"
      :href="`${apiBase}/archivos/${aviso.image.original.id}`"
      class="aviso-image"
    >
      <img
        :src="`${apiBase}/archivos/${aviso.image.feed.id}`"
        :alt="$t('avisos.imageAlt', { title: aviso.title })"
        loading="lazy"
      />
    </a>
    <div class="aviso-content">
      <component :is="`h${level}`" class="aviso-title">
        <NuxtLink v-if="link" :to="`/avisos/${aviso.id}`">{{ aviso.title }}</NuxtLink>
        <template v-else>{{ aviso.title }}</template>
      </component>
      <p v-if="staff" class="aviso-audience">
        <UiIcon name="eye" />
        <small>{{ audience }}</small>
      </p>
      <p v-if="aviso.body" class="aviso-body whitespace-pre-line">{{ aviso.body }}</p>
      <ul v-if="aviso.archivos.length" class="aviso-files">
        <li v-for="a in aviso.archivos" :key="a.id">
          <a :href="`${apiBase}/archivos/${a.id}`"
            ><UiIcon name="file-text" /><span>{{ a.filename }}</span></a
          >
        </li>
      </ul>
    </div>
  </article>
</template>
