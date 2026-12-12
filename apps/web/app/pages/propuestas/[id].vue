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
const fullName = (p: { name: string; lastName: string; secondLastName: string | null }) =>
  [p.name, p.lastName, p.secondLastName].filter(Boolean).join(" ");
</script>

<template>
  <PageSection v-if="data" :title="data.title">
    <p v-if="message" role="alert">{{ message }}</p>
    <p>
      {{ $t(`propuesta.states.${data.state}`) }} ·
      <NuxtLink :to="`/users/${data.profesor.userId}`">{{ fullName(data.profesor) }}</NuxtLink>
    </p>

    <template v-if="data.isOwner">
      <form @submit.prevent="save">
        <FormField v-slot="{ id }" :label="$t('propuesta.fieldTitle')" :errors="fieldErrors.title">
          <input :id="id" v-model="edit.title" maxlength="200" required />
        </FormField>
        <FormField v-slot="{ id }" :label="$t('propuesta.description')">
          <textarea :id="id" v-model="edit.description" maxlength="4000" rows="6" />
        </FormField>
        <button type="submit" :disabled="pending">{{ $t("common.save") }}</button>
      </form>
    </template>
    <p v-else style="white-space: pre-wrap">{{ data.description }}</p>

    <p v-if="data.protocoloId">
      <NuxtLink :to="`/protocolos/${data.protocoloId}`">{{
        $t("propuesta.implementedBy")
      }}</NuxtLink>
    </p>

    <h2>{{ $t("propuesta.files") }}</h2>
    <ul>
      <li v-for="a in data.archivos" :key="a.id">
        <a :href="`${apiBase}/archivos/${a.id}`">{{ a.filename }}</a>
        <button v-if="data.isOwner" type="button" @click="act(`/archivos/${a.id}`, 'DELETE')">
          {{ $t("common.delete") }}
        </button>
      </li>
    </ul>
    <FormField v-if="data.isOwner" v-slot="{ id }" :label="$t('propuesta.addFile')">
      <input :id="id" type="file" accept="application/pdf" @change="upload" />
    </FormField>

    <template v-if="data.isOwner">
      <button v-if="data.state !== 'archived'" type="button" @click="act('/archive')">
        {{ $t("propuesta.archive") }}
      </button>
      <button v-else type="button" @click="act('/unarchive')">
        {{ $t("propuesta.unarchive") }}
      </button>
    </template>

    <!-- Alumno: my inquiry -->
    <template v-if="data.myConsulta">
      <h2>{{ $t("propuesta.myConsulta") }}</h2>
      <p>{{ $t(`propuesta.consultaStates.${data.myConsulta.state}`) }}</p>
      <p style="white-space: pre-wrap">{{ data.myConsulta.message }}</p>
      <NuxtLink
        v-if="data.myConsulta.conversationId"
        :to="`/mensajes/${data.myConsulta.conversationId}`"
      >
        {{ $t("propuesta.openConversation") }}
      </NuxtLink>
      <button v-if="data.canStartDraft" type="button" :disabled="pending" @click="startDraft">
        {{ $t("propuesta.startDraft") }}
      </button>
      <p v-if="data.myConsulta.response">
        {{ $t("propuesta.response") }}: {{ data.myConsulta.response }}
      </p>
      <button
        v-if="['pending', 'accepted', 'selected'].includes(data.myConsulta.state)"
        type="button"
        @click="act('/consultas/withdraw')"
      >
        {{ $t("propuesta.withdraw") }}
      </button>
    </template>
    <form v-if="data.canInquire" @submit.prevent="act('/consultas', 'POST', { message: inquiry })">
      <h2>{{ $t("propuesta.inquire") }}</h2>
      <FormField v-slot="{ id }" :label="$t('propuesta.why')" :errors="fieldErrors.message">
        <textarea :id="id" v-model="inquiry" maxlength="2000" rows="4" required />
      </FormField>
      <button type="submit" :disabled="pending">{{ $t("propuesta.send") }}</button>
    </form>

    <!-- Owner and personal: every inquiry -->
    <template v-if="data.consultas.length">
      <h2>{{ $t("propuesta.consultas") }}</h2>
      <ul>
        <li v-for="c in data.consultas" :key="c.id">
          <NuxtLink :to="`/users/${c.alumno.userId}`">{{ fullName(c.alumno) }}</NuxtLink>
          ({{ c.alumno.numeroBoleta }}) — {{ $t(`propuesta.consultaStates.${c.state}`) }}
          <p style="white-space: pre-wrap">{{ c.message }}</p>
          <p v-if="c.response">{{ $t("propuesta.response") }}: {{ c.response }}</p>
          <NuxtLink v-if="c.conversationId" :to="`/mensajes/${c.conversationId}`">
            {{ $t("propuesta.openConversation") }}
          </NuxtLink>
          <template v-if="data.isOwner">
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
            <input
              v-if="['pending', 'accepted'].includes(c.state)"
              v-model="notes[c.id]"
              maxlength="1000"
              :aria-label="$t('propuesta.note')"
            />
            <button
              v-if="['pending', 'denied'].includes(c.state)"
              type="button"
              @click="decide(c, 'accept')"
            >
              {{ $t("propuesta.accept") }}
            </button>
            <button v-if="c.state === 'pending'" type="button" @click="decide(c, 'deny')">
              {{ $t("propuesta.deny") }}
            </button>
            <button v-if="c.state === 'accepted'" type="button" @click="decide(c, 'close')">
              {{ $t("propuesta.closeConsulta") }}
            </button>
          </template>
        </li>
      </ul>
    </template>
  </PageSection>
</template>
