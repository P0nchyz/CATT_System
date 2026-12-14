<script setup lang="ts">
import type { Canal } from "@CATT_System/contracts";

const props = defineProps<{ canal: Canal }>();
const apiBase = useRuntimeConfig().public.apiBase;
const groups = computed(() => {
  const by = new Map<string, Canal["participants"]>();
  for (const p of props.canal.participants) by.set(p.role, [...(by.get(p.role) ?? []), p]);
  return [...by.entries()];
});
</script>

<template>
  <UiEmptyState v-if="!groups.length" icon="users">{{ $t("canal.peopleEmpty") }}</UiEmptyState>
  <div v-else class="people">
    <section v-for="[role, list] in groups" :key="role" class="people-group">
      <h2>{{ $t(`canal.roles.${role}`) }}</h2>
      <ul>
        <li v-for="p in list" :key="p.person.userId">
          <UiAvatar
            :name="fullName(p.person)"
            :src="p.avatarId ? `${apiBase}/archivos/${p.avatarId}` : null"
            :size="40"
          />
          <PersonLink :person="p.person" />
        </li>
      </ul>
    </section>
  </div>
</template>
