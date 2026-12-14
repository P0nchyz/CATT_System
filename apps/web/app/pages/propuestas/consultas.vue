<script setup lang="ts">
import type { ConsultaList } from "@CATT_System/contracts";

definePageMeta({ types: ["alumno"] });

const api = useApi();
const { data } = await useAsyncData("my-consultas", () => api<ConsultaList>("/consultas/mine"));
</script>

<template>
  <PageSection :title="$t('propuesta.myConsultas')">
    <UiEmptyState v-if="!data?.items.length" icon="chat-circle-text">{{
      $t("propuesta.noConsultas")
    }}</UiEmptyState>
    <ul v-else class="card-list">
      <li v-for="c in data.items" :key="c.id" class="list-card">
        <NuxtLink :to="`/propuestas/${c.propuestaId}`" class="list-card-title">{{
          c.propuestaTitle
        }}</NuxtLink>
        <p class="list-card-badges">
          <UiStatusBadge
            :tone="consultaTone(c.state)"
            :label="$t(`propuesta.consultaStates.${c.state}`)"
          />
        </p>
      </li>
    </ul>
  </PageSection>
</template>
