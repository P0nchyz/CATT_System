<script setup lang="ts">
import type { ProtocoloDetail } from "@CATT_System/contracts";

const props = defineProps<{ protocolo: ProtocoloDetail }>();
const { t } = useI18n();
const phaseIndex = computed(() => protocoloPhaseIndex(props.protocolo.state));
const stepLabels = computed(() =>
  PROTOCOLO_PHASES.map((p) => ({ id: p.id, label: t(`protocoloUi.phases.${p.id}`) })),
);
const summary = computed(() =>
  props.protocolo.state === "canceled"
    ? t("stepper.canceled")
    : t("stepper.step", {
        n: phaseIndex.value + 1,
        total: PROTOCOLO_PHASES.length,
        label: t(`protocoloUi.phases.${PROTOCOLO_PHASES[phaseIndex.value]!.id}`),
      }),
);
const hasEvaluation = computed(
  () =>
    props.protocolo.sinodales.length ||
    props.protocolo.evaluaciones.length ||
    props.protocolo.dictamenes.length,
);
const apiBase = useRuntimeConfig().public.apiBase;
</script>

<template>
  <div class="proto">
    <header class="proto-banner">
      <div class="proto-banner-main">
        <p class="proto-banner-meta">
          <UiStatusBadge v-if="protocolo.publicId" tone="neutral" :label="protocolo.publicId" />
          <StateBadge vocab="protocolo" :state="protocolo.state" />
          <UiStatusBadge
            v-if="protocolo.track === 'recovery'"
            tone="warning"
            :label="$t('protocolo.recovery')"
          />
          <span v-if="protocolo.periodo" class="proto-period">
            <UiIcon name="calendar-dots" />{{ protocolo.periodo.label }}
          </span>
        </p>
        <p v-if="protocolo.propuesta" class="proto-from">
          {{ $t("protocolo.fromPropuesta") }}:
          <NuxtLink :to="`/propuestas/${protocolo.propuesta.id}`">{{
            protocolo.propuesta.title
          }}</NuxtLink>
        </p>
      </div>
      <div v-if="$slots['banner-actions']" class="proto-banner-actions">
        <slot name="banner-actions" />
      </div>
    </header>

    <UiStepper
      :steps="stepLabels"
      :current="phaseIndex"
      :stopped="protocolo.state === 'canceled'"
      :label="$t('protocoloUi.path')"
      :summary="summary"
    />

    <UiTabs
      :label="$t('protocoloUi.tabs')"
      :tabs="[
        { id: 'resumen', label: $t('protocoloUi.tabSummary') },
        { id: 'equipo', label: $t('protocoloUi.tabTeam') },
        ...(hasEvaluation ? [{ id: 'evaluacion', label: $t('protocoloUi.tabEvaluation') }] : []),
        { id: 'historial', label: $t('protocoloUi.tabHistory') },
        ...($slots.acciones ? [{ id: 'acciones', label: $t('protocoloUi.tabActions') }] : []),
      ]"
    >
      <!-- ============ Resumen ============ -->
      <template #resumen>
        <div class="proto-stack">
          <section class="panel" aria-labelledby="proto-desc">
            <h2 id="proto-desc">{{ $t("protocolo.description") }}</h2>
            <p v-if="protocolo.description" class="proto-text">{{ protocolo.description }}</p>
            <p v-else class="proto-none">{{ $t("protocoloUi.noDescription") }}</p>
            <p v-if="protocolo.formato">
              <a :href="`${apiBase}/archivos/${protocolo.formato.id}`" class="file-link">
                <UiIcon name="file-text" />
                <span>{{ $t("protocolo.formato") }}: {{ protocolo.formato.filename }}</span>
              </a>
            </p>
          </section>

          <section v-if="protocolo.ejecuciones.length" class="panel" aria-labelledby="proto-ej">
            <h2 id="proto-ej">{{ $t("protocolo.ejecuciones") }}</h2>
            <ul class="stage-cards">
              <li v-for="e in protocolo.ejecuciones" :key="e.id" class="stage-card">
                <div class="stage-card-head">
                  <strong>{{ $t(`grupos.stages.${e.stage}`) }}</strong>
                  <UiStatusBadge
                    :tone="
                      e.state === 'finalized'
                        ? 'neutral'
                        : e.state === 'in_progress'
                          ? 'success'
                          : 'info'
                    "
                    :label="$t(`grupos.ejecucionStates.${e.state}`)"
                  />
                </div>
                <p class="stage-card-sub">
                  {{ $t("grupos.group") }} {{ e.grupo.code }} · {{ formatDate(e.grupo.startsOn) }} —
                  {{ formatDate(e.grupo.endsOn) }}
                </p>
                <p class="stage-card-sub">
                  {{ $t("grupos.titular") }}: <PersonLink :person="e.titular" /> ·
                  {{ $t("grupos.seguimiento") }}: <PersonLink :person="e.seguimiento" />
                </p>
                <NuxtLink :to="`/canal/${e.id}`" class="button">
                  <UiIcon name="chat-circle-text" />{{ $t("canal.open") }}
                </NuxtLink>
              </li>
            </ul>
          </section>
          <slot name="resumen-extra" />
        </div>
      </template>

      <!-- ============ Equipo ============ -->
      <template #equipo>
        <div class="proto-stack">
          <section class="panel" aria-labelledby="proto-miembros">
            <h2 id="proto-miembros">{{ $t("protocolo.miembros") }}</h2>
            <ul class="person-list">
              <li v-for="m in protocolo.miembros" :key="m.userId">
                <UiPersonRow :person="m" :sub="`${$t('protocoloUi.boleta')}: ${m.numeroBoleta}`" />
              </li>
            </ul>
          </section>

          <section class="panel" aria-labelledby="proto-dir">
            <h2 id="proto-dir">{{ $t("protocolo.directores") }}</h2>
            <UiEmptyState v-if="!protocolo.directores.length" icon="chalkboard-teacher">{{
              $t("protocolo.noDirectores")
            }}</UiEmptyState>
            <ul v-else class="person-list">
              <li v-for="d in protocolo.directores" :key="d.position">
                <UiPersonRow :person="d" :sub="$t(`protocolo.directorTypes.${d.type}`)">
                  <UiStatusBadge
                    v-if="d.solicitud"
                    tone="warning"
                    :label="$t('protocolo.pendingExterno')"
                  />
                </UiPersonRow>
                <details v-if="d.solicitud" class="extra-data">
                  <summary>{{ $t("protocoloUi.extraData") }}</summary>
                  <dl class="def-list">
                    <dt>{{ $t("protocolo.email") }}</dt>
                    <dd>{{ d.solicitud.email }}</dd>
                    <dt>{{ $t("protocolo.phone") }}</dt>
                    <dd>{{ d.solicitud.phone }}</dd>
                    <dt>{{ $t("protocolo.cedula") }}</dt>
                    <dd>{{ d.solicitud.cedula }}</dd>
                  </dl>
                  <p class="file-chips">
                    <a :href="`${apiBase}/archivos/${d.solicitud.cv.id}`" class="file-link"
                      ><UiIcon name="file-text" /><span>{{ $t("protocolo.cv") }}</span></a
                    >
                    <a :href="`${apiBase}/archivos/${d.solicitud.cedulaFile.id}`" class="file-link"
                      ><UiIcon name="file-text" /><span>{{ $t("protocolo.cedulaFile") }}</span></a
                    >
                  </p>
                </details>
              </li>
            </ul>
          </section>

          <section v-if="protocolo.sinodales.length" class="panel" aria-labelledby="proto-sin">
            <h2 id="proto-sin">{{ $t("protocolo.sinodales") }}</h2>
            <ul class="slot-list">
              <li v-for="s in protocolo.sinodales" :key="s.slot" class="slot-row">
                <span class="slot-n">{{ s.slot }}</span>
                <div class="slot-main">
                  <p class="slot-academia">
                    {{ s.academia?.nombre ?? $t("protocolo.noAcademia") }}
                  </p>
                  <UiPersonRow v-if="s.sinodal" :person="s.sinodal" />
                  <p v-else class="proto-none">{{ $t("protocoloUi.slotEmpty") }}</p>
                  <small v-if="s.volunteers.length">
                    {{ $t("protocolo.volunteers") }}: {{ s.volunteers.map(fullName).join(", ") }}
                  </small>
                </div>
                <div class="slot-badges">
                  <UiStatusBadge
                    v-if="s.published"
                    tone="info"
                    :label="$t('protocolo.published')"
                  />
                  <UiStatusBadge v-if="s.overdue" tone="danger" :label="$t('protocolo.overdue')" />
                  <UiStatusBadge
                    v-else-if="s.evaluated"
                    tone="success"
                    :label="$t('protocolo.evaluated')"
                  />
                  <small v-if="s.dueDate"
                    >{{ $t("protocolo.due") }} {{ formatDate(s.dueDate) }}</small
                  >
                </div>
              </li>
            </ul>
          </section>
          <slot name="equipo-extra" />
        </div>
      </template>

      <!-- ============ Evaluación ============ -->
      <template v-if="hasEvaluation" #evaluacion>
        <div class="proto-stack">
          <section v-if="protocolo.dictamenes.length" class="panel" aria-labelledby="proto-dict">
            <h2 id="proto-dict">{{ $t("protocolo.dictamenes") }}</h2>
            <ul class="verdict-list">
              <li v-for="d in protocolo.dictamenes" :key="d.round">
                <div class="verdict-head">
                  <strong>{{ $t("protocolo.round", { n: d.round }) }}</strong>
                  <UiStatusBadge
                    :tone="d.approved ? 'success' : 'danger'"
                    :label="d.approved ? $t('protocolo.approved') : $t('protocolo.rejected')"
                  />
                </div>
                <p v-if="d.reason" class="proto-text">{{ d.reason }}</p>
                <a :href="`${apiBase}/archivos/${d.archivo.id}`" class="file-link"
                  ><UiIcon name="file-text" /><span>{{ d.archivo.filename }}</span></a
                >
              </li>
            </ul>
          </section>
          <section v-if="protocolo.evaluaciones.length" class="panel" aria-labelledby="proto-eval">
            <h2 id="proto-eval">{{ $t("protocolo.evaluaciones") }}</h2>
            <ul class="verdict-list">
              <li v-for="e in protocolo.evaluaciones" :key="`${e.round}-${e.slot}`">
                <div class="verdict-head">
                  <strong
                    >{{ $t("protocolo.round", { n: e.round }) }} ·
                    {{ $t("protocolo.slot", { n: e.slot }) }}</strong
                  >
                  <UiStatusBadge
                    :tone="e.verdict === 'approve' ? 'success' : 'danger'"
                    :label="$t(`protocolo.verdicts.${e.verdict}`)"
                  />
                </div>
                <UiPersonRow :person="e.sinodal" />
                <a :href="`${apiBase}/archivos/${e.archivo.id}`" class="file-link"
                  ><UiIcon name="file-text" /><span>{{ e.archivo.filename }}</span></a
                >
              </li>
            </ul>
          </section>
          <UiEmptyState
            v-if="!protocolo.dictamenes.length && !protocolo.evaluaciones.length"
            icon="clipboard-text"
            >{{ $t("protocoloUi.noEvaluation") }}</UiEmptyState
          >
        </div>
      </template>

      <!-- ============ Historial ============ -->
      <template #historial>
        <UiEmptyState v-if="!protocolo.timeline.length" icon="info">{{
          $t("protocoloUi.noHistory")
        }}</UiEmptyState>
        <section v-else class="panel" aria-labelledby="proto-hist">
          <h2 id="proto-hist">{{ $t("protocolo.timeline") }}</h2>
          <UiTimeline
            :items="
              [...protocolo.timeline].reverse().map((e) => ({
                at: e.at,
                title: $t(`protocolo.events.${e.kind}`),
                detail: e.reason,
              }))
            "
          />
        </section>
      </template>

      <!-- ============ Acciones (page-specific) ============ -->
      <template v-if="$slots.acciones" #acciones>
        <div class="proto-stack"><slot name="acciones" /></div>
      </template>
    </UiTabs>
  </div>
</template>
