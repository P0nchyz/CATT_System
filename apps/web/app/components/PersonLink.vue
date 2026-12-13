<script setup lang="ts">
/** A person's name, linking to their profile when the viewer can open it (`userId` given). */
defineProps<{
  person: {
    userId?: string | null;
    name: string;
    lastName: string;
    secondLastName?: string | null;
  };
}>();
</script>

<template>
  <NuxtLink v-if="person.userId" :to="`/users/${person.userId}`">{{ fullName(person) }}</NuxtLink>
  <span v-else>{{ fullName(person) }}</span>
</template>
