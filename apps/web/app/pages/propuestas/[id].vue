<script setup lang="ts">
import { ARCHIVO_FIELD } from "@CATT_System/contracts";
import type { Consulta, PropuestaDetail } from "@CATT_System/contracts";

definePageMeta({ types: ["alumno", "profesor", "personal_catt"] });

const api = useApi();
const route = useRoute();
const apiBase = useRuntimeConfig().public.apiBase;
const base = `/propuestas/${route.params.id}`;
const { pending, message, fieldErrors, run } = useSubmit();

const { data } = await useAsyncData(`propuesta-${route.params.id}`, () =>
  api<PropuestaDetail>(base),
);
const edit = reactive({ title: "", description: "" });
const inquiry = ref("");
const notes = reactive<Record<string, string>>({});
watchEffect(() => {
  if (data.value)
    Object.assign(edit, { title: data.value.title, description: data.value.description });
});

async function act(path: string, method: "POST" | "PATCH" | "DELETE" = "POST", body?: object) {
  const res = await run(() => api<PropuestaDetail>(`${base}${path}`, { method, body }));
  if (res) {
    data.value = res;
    inquiry.value = "";
  }
}
async function startDraft() {
  const created = await run(() =>
    api<{ id: string }>("/protocolos", { method: "POST", body: { propuestaId: route.params.id } }),
  );
  if (created) await navigateTo("/protocolo");
}
const save = () => act("", "PATCH", { title: edit.title, description: edit.description });
const decide = (c: Consulta, action: "accept" | "deny" | "close" | "select" | "unselect") =>
  act(`/consultas/${c.id}/${action}`, "POST", notes[c.id] ? { message: notes[c.id] } : {});

async function upload(event: Event) {
  const input = event.target as HTMLInputElement;
  const file = input.files?.[0];
  if (!file) return;
  const body = new FormData();
  body.append(ARCHIVO_FIELD, file);
  const archivo = await run(() => api<{ id: string }>("/archivos", { method: "POST", body }));
  input.value = "";
  if (archivo) await act("/archivos", "POST", { archivoId: archivo.id });
}
</script>

<template>
  <PageSection v-if="data" :title="data.title">
    <UiAlert v-if="message" tone="danger">{{ message }}</UiAlert>
    <header class="proto-banner">
      <div class="proto-banner-main">
        <p class="proto-banner-meta">
          <StateBadge vocab="propuesta" :state="data.state" />
          <UiStatusBadge
            v-if="data.myConsulta"
            :tone="consultaTone(data.myConsulta.state)"
            :label="`${$t('propuestaUi.yourConsulta')}: ${$t(`propuesta.consultaStates.${data.myConsulta.state}`)}`"
          />
        </p>
        <UiPersonRow :person="data.profesor" :sub="$t('propuestaUi.by')" />
        <p v-if="data.protocoloId" class="proto-from">
          <NuxtLink :to="`/protocolos/${data.protocoloId}`">{{
            $t("propuesta.implementedBy")
          }}</NuxtLink>
        </p>
      </div>
      <div v-if="data.isOwner" class="proto-banner-actions">
        <button
          v-if="data.state !== 'archived'"
          type="button"
          data-variant="danger"
          @click="act('/archive')"
        >
          {{ $t("propuesta.archive") }}
        </button>
        <button v-else type="button" @click="act('/unarchive')">
          {{ $t("propuesta.unarchive") }}
        </button>
      </div>
    </header>

    <UiTabs
      :label="$t('propuestaUi.tabs')"
      :tabs="[
        { id: 'resumen', label: $t('propuestaUi.tabSummary') },
        ...(data.myConsulta || data.canInquire || data.consultas.length
          ? [{ id: 'consultas', label: $t('propuestaUi.tabConsultas') }]
          : []),
      ]"
    >
      <template #resumen>
        <div class="proto-stack">
          <section class="panel" aria-labelledby="prop-desc">
            <h2 id="prop-desc">{{ $t("propuesta.description") }}</h2>
            <form v-if="data.isOwner" @submit.prevent="save">
              <FormField
                v-slot="{ id, a11y }"
                :label="$t('propuesta.fieldTitle')"
                :errors="fieldErrors.title"
              >
                <input :id="id" v-bind="a11y" v-model="edit.title" maxlength="200" required />
              </FormField>
              <FormField v-slot="{ id, a11y }" :label="$t('propuesta.description')">
                <textarea
                  :id="id"
                  v-bind="a11y"
                  v-model="edit.description"
                  maxlength="4000"
                  rows="6"
                />
              </FormField>
              <button type="submit" :disabled="pending" :aria-busy="pending || undefined">
                {{ $t("common.save") }}
              </button>
            </form>
            <p v-else class="proto-text">{{ data.description }}</p>
          </section>

          <section class="panel" aria-labelledby="prop-files">
            <h2 id="prop-files">{{ $t("propuesta.files") }}</h2>
            <p v-if="!data.archivos.length" class="proto-none">{{ $t("propuestaUi.noFiles") }}</p>
            <ul v-else class="file-rows">
              <li v-for="a in data.archivos" :key="a.id">
                <a :href="`${apiBase}/archivos/${a.id}`" class="file-link"
                  ><UiIcon name="file-text" /><span>{{ a.filename }}</span></a
                >
                <button
                  v-if="data.isOwner"
                  type="button"
                  data-variant="danger-quiet"
                  @click="act(`/archivos/${a.id}`, 'DELETE')"
                >
                  {{ $t("common.delete") }}
                  <span class="sr-only">{{ a.filename }}</span>
                </button>
              </li>
            </ul>
            <FormField v-if="data.isOwner" v-slot="{ id, a11y }" :label="$t('propuesta.addFile')">
              <input :id="id" v-bind="a11y" type="file" accept="application/pdf" @change="upload" />
            </FormField>
          </section>
        </div>
      </template>

      <template v-if="data.myConsulta || data.canInquire || data.consultas.length" #consultas>
        <div class="proto-stack">
          <!-- Alumno: my inquiry -->
          <section v-if="data.myConsulta" class="panel" aria-labelledby="prop-mine">
            <h2 id="prop-mine">{{ $t("propuesta.myConsulta") }}</h2>
            <p>
              <UiStatusBadge
                :tone="consultaTone(data.myConsulta.state)"
                :label="$t(`propuesta.consultaStates.${data.myConsulta.state}`)"
              />
            </p>
            <p class="proto-text">{{ data.myConsulta.message }}</p>
            <UiAlert v-if="data.myConsulta.response" tone="info">
              <strong>{{ $t("propuesta.response") }}:</strong> {{ data.myConsulta.response }}
            </UiAlert>
            <div class="form-actions">
              <NuxtLink
                v-if="data.myConsulta.conversationId"
                :to="`/mensajes/${data.myConsulta.conversationId}`"
                class="button"
              >
                <UiIcon name="chat-circle-text" />{{ $t("propuesta.openConversation") }}
              </NuxtLink>
              <button
                v-if="data.canStartDraft"
                type="button"
                :disabled="pending"
                :aria-busy="pending || undefined"
                @click="startDraft"
              >
                {{ $t("propuesta.startDraft") }}
              </button>
              <button
                v-if="['pending', 'accepted', 'selected'].includes(data.myConsulta.state)"
                type="button"
                data-variant="danger"
                @click="act('/consultas/withdraw')"
              >
                {{ $t("propuesta.withdraw") }}
              </button>
            </div>
          </section>

          <section v-if="data.canInquire" class="panel" aria-labelledby="prop-inquire">
            <h2 id="prop-inquire">{{ $t("propuesta.inquire") }}</h2>
            <form @submit.prevent="act('/consultas', 'POST', { message: inquiry })">
              <FormField
                v-slot="{ id, a11y }"
                :label="$t('propuesta.why')"
                :errors="fieldErrors.message"
              >
                <textarea
                  :id="id"
                  v-bind="a11y"
                  v-model="inquiry"
                  maxlength="2000"
                  rows="4"
                  required
                />
              </FormField>
              <button type="submit" :disabled="pending" :aria-busy="pending || undefined">
                {{ $t("propuesta.send") }}
              </button>
            </form>
          </section>

          <!-- Owner and personal: every inquiry -->
          <section v-if="data.consultas.length" class="panel" aria-labelledby="prop-all">
            <h2 id="prop-all">{{ $t("propuesta.consultas") }}</h2>
            <ul class="verdict-list">
              <li v-for="c in data.consultas" :key="c.id">
                <div class="verdict-head">
                  <UiPersonRow
                    :person="c.alumno"
                    :sub="`${$t('protocoloUi.boleta')}: ${c.alumno.numeroBoleta}`"
                  />
                  <UiStatusBadge
                    :tone="consultaTone(c.state)"
                    :label="$t(`propuesta.consultaStates.${c.state}`)"
                  />
                </div>
                <p class="proto-text">{{ c.message }}</p>
                <UiAlert v-if="c.response" tone="info">
                  <strong>{{ $t("propuesta.response") }}:</strong> {{ c.response }}
                </UiAlert>
                <NuxtLink
                  v-if="c.conversationId"
                  :to="`/mensajes/${c.conversationId}`"
                  class="button"
                >
                  <UiIcon name="chat-circle-text" />{{ $t("propuesta.openConversation") }}
                </NuxtLink>
                <div v-if="data.isOwner" class="consulta-actions">
                  <input
                    v-if="['pending', 'accepted'].includes(c.state)"
                    v-model="notes[c.id]"
                    maxlength="1000"
                    :aria-label="$t('propuesta.note')"
                    :placeholder="$t('propuesta.note')"
                  />
                  <div class="form-actions">
                    <button
                      v-if="c.state === 'accepted' && data.state === 'open'"
                      type="button"
                      @click="decide(c, 'select')"
                    >
                      {{ $t("propuesta.select") }}
                    </button>
                    <button
                      v-if="c.state === 'selected' && !data.protocoloId"
                      type="button"
                      @click="decide(c, 'unselect')"
                    >
                      {{ $t("propuesta.unselect") }}
                    </button>
                    <button
                      v-if="['pending', 'denied'].includes(c.state)"
                      type="button"
                      @click="decide(c, 'accept')"
                    >
                      {{ $t("propuesta.accept") }}
                    </button>
                    <button
                      v-if="c.state === 'pending'"
                      type="button"
                      data-variant="danger"
                      @click="decide(c, 'deny')"
                    >
                      {{ $t("propuesta.deny") }}
                    </button>
                    <button v-if="c.state === 'accepted'" type="button" @click="decide(c, 'close')">
                      {{ $t("propuesta.closeConsulta") }}
                    </button>
                  </div>
                </div>
              </li>
            </ul>
          </section>
        </div>
      </template>
    </UiTabs>
  </PageSection>
</template>
