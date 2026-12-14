<script setup lang="ts">
/** A person as a row: avatar, linked name, a sub line and a trailing slot. */
defineProps<{
  person: {
    userId?: string | null;
    name: string;
    lastName: string;
    secondLastName?: string | null;
  };
  src?: string | null;
  sub?: string;
}>();
</script>

<template>
  <div class="ui-person">
    <UiAvatar :name="fullName(person)" :src="src ?? null" :size="40" />
    <div class="ui-person-main">
      <PersonLink :person="person" class="ui-person-name" />
      <small v-if="sub">{{ sub }}</small>
      <slot name="sub" />
    </div>
    <div v-if="$slots.default" class="ui-person-end"><slot /></div>
  </div>
</template>
