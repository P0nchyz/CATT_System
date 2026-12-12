<script setup lang="ts">
import type { ConsultaList } from "@CATT_System/contracts";

definePageMeta({ types: ["alumno"] });

const api = useApi();
const { data } = await useAsyncData("my-consultas", () => api<ConsultaList>("/consultas/mine"));
</script>

<template>
  <PageSection :title="$t('propuesta.myConsultas')">
    <p v-if="!data?.items.length">{{ $t("propuesta.noConsultas") }}</p>
    <ul v-else>
      <li v-for="c in data.items" :key="c.id">
        <NuxtLink :to="`/propuestas/${c.propuestaId}`">{{ c.propuestaTitle }}</NuxtLink>
        — {{ $t(`propuesta.consultaStates.${c.state}`) }}
      </li>
    </ul>
  </PageSection>
</template>
