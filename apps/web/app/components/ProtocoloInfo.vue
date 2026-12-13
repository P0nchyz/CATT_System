<script setup lang="ts">
import type { ProtocoloDetail } from "@CATT_System/contracts";

defineProps<{ protocolo: ProtocoloDetail }>();
const apiBase = useRuntimeConfig().public.apiBase;
const fullName = (p: { name: string; lastName: string; secondLastName: string | null }) =>
  [p.name, p.lastName, p.secondLastName].filter(Boolean).join(" ");
</script>

<template>
  <div>
    <p>
      {{ $t("protocolo.state") }}: <strong>{{ $t(`protocolo.states.${protocolo.state}`) }}</strong>
      <template v-if="protocolo.publicId"> · {{ protocolo.publicId }}</template>
      <template v-if="protocolo.periodo"> · {{ protocolo.periodo.label }}</template>
      <strong v-if="protocolo.track === 'recovery'"> · {{ $t("protocolo.recovery") }}</strong>
    </p>
    <p v-if="protocolo.description">{{ protocolo.description }}</p>
    <p v-if="protocolo.formato">
      {{ $t("protocolo.formato") }}:
      <a :href="`${apiBase}/archivos/${protocolo.formato.id}`">{{ protocolo.formato.filename }}</a>
    </p>

    <p v-if="protocolo.propuesta">
      {{ $t("protocolo.fromPropuesta") }}:
      <NuxtLink :to="`/propuestas/${protocolo.propuesta.id}`">{{
        protocolo.propuesta.title
      }}</NuxtLink>
    </p>

    <template v-if="protocolo.ejecuciones.length">
      <h2>{{ $t("protocolo.ejecuciones") }}</h2>
      <ul>
        <li v-for="e in protocolo.ejecuciones" :key="e.id">
          {{ $t(`grupos.stages.${e.stage}`) }} · {{ $t("grupos.group") }} {{ e.grupo.code }} ·
          {{ e.grupo.startsOn }} — {{ e.grupo.endsOn }} ·
          {{ $t(`grupos.ejecucionStates.${e.state}`) }} ·
          <NuxtLink :to="`/canal/${e.id}`">{{ $t("canal.open") }}</NuxtLink>
          <br />
          {{ $t("grupos.titular") }}: <PersonLink :person="e.titular" /> ·
          {{ $t("grupos.seguimiento") }}:
          <PersonLink :person="e.seguimiento" />
        </li>
      </ul>
    </template>

    <h2>{{ $t("protocolo.miembros") }}</h2>
    <ul>
      <li v-for="m in protocolo.miembros" :key="m.userId">
        <NuxtLink :to="`/users/${m.userId}`">{{ fullName(m) }}</NuxtLink> ({{ m.numeroBoleta }})
      </li>
    </ul>

    <h2>{{ $t("protocolo.directores") }}</h2>
    <p v-if="!protocolo.directores.length">{{ $t("protocolo.noDirectores") }}</p>
    <ul v-else>
      <li v-for="d in protocolo.directores" :key="d.position">
        <NuxtLink v-if="d.userId" :to="`/users/${d.userId}`">{{ fullName(d) }}</NuxtLink>
        <template v-else>{{ fullName(d) }}</template>
        ({{ $t(`protocolo.directorTypes.${d.type}`) }})
        <template v-if="d.solicitud">
          · {{ d.solicitud.email }} · {{ d.solicitud.phone }} · {{ $t("protocolo.cedula") }}
          {{ d.solicitud.cedula }} ·
          <a :href="`${apiBase}/archivos/${d.solicitud.cv.id}`">{{ $t("protocolo.cv") }}</a> ·
          <a :href="`${apiBase}/archivos/${d.solicitud.cedulaFile.id}`">{{
            $t("protocolo.cedulaFile")
          }}</a>
        </template>
      </li>
    </ul>

    <template v-if="protocolo.sinodales.length">
      <h2>{{ $t("protocolo.sinodales") }}</h2>
      <ul>
        <li v-for="s in protocolo.sinodales" :key="s.slot">
          {{ $t("protocolo.slot", { n: s.slot }) }}:
          {{ s.academia?.nombre ?? $t("protocolo.noAcademia") }} —
          <template v-if="s.sinodal"><PersonLink :person="s.sinodal" /></template>
          <template v-else>{{ $t("protocolo.empty") }}</template>
          <template v-if="s.published"> ({{ $t("protocolo.published") }})</template>
          <template v-if="s.dueDate">
            · {{ $t("protocolo.due") }} {{ s.dueDate }}
            <strong v-if="s.overdue"> {{ $t("protocolo.overdue") }}</strong>
            <template v-else-if="s.evaluated"> ({{ $t("protocolo.evaluated") }})</template>
          </template>
          <template v-if="s.volunteers.length">
            · {{ $t("protocolo.volunteers") }}: {{ s.volunteers.map(fullName).join(", ") }}
          </template>
        </li>
      </ul>
    </template>

    <template v-if="protocolo.evaluaciones.length">
      <h2>{{ $t("protocolo.evaluaciones") }}</h2>
      <ul>
        <li v-for="e in protocolo.evaluaciones" :key="`${e.round}-${e.slot}`">
          {{ $t("protocolo.round", { n: e.round }) }} · {{ $t("protocolo.slot", { n: e.slot }) }} ·
          <PersonLink :person="e.sinodal" /> · {{ $t(`protocolo.verdicts.${e.verdict}`) }} ·
          <a :href="`${apiBase}/archivos/${e.archivo.id}`">{{ e.archivo.filename }}</a>
        </li>
      </ul>
    </template>

    <template v-if="protocolo.dictamenes.length">
      <h2>{{ $t("protocolo.dictamenes") }}</h2>
      <ul>
        <li v-for="d in protocolo.dictamenes" :key="d.round">
          {{ $t("protocolo.round", { n: d.round }) }} ·
          {{ d.approved ? $t("protocolo.approved") : $t("protocolo.rejected") }}
          <template v-if="d.reason"> — {{ d.reason }}</template> ·
          <a :href="`${apiBase}/archivos/${d.archivo.id}`">{{ d.archivo.filename }}</a>
        </li>
      </ul>
    </template>

    <template v-if="protocolo.timeline.length">
      <h2>{{ $t("protocolo.timeline") }}</h2>
      <ul>
        <li v-for="(e, i) in protocolo.timeline" :key="i">
          {{ new Date(e.at).toLocaleString() }} · {{ $t(`protocolo.events.${e.kind}`) }}
          <template v-if="e.reason"> — {{ e.reason }}</template>
        </li>
      </ul>
    </template>
  </div>
</template>
