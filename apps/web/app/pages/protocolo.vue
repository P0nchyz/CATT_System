<script setup lang="ts">
import { ARCHIVO_FIELD } from "@CATT_System/contracts";
import type {
  DirectorInput,
  ExternoChoiceList,
  ProfesorChoiceList,
  ProtocoloDetail,
  ProtocoloInvitationList,
  AlumnoSearch,
} from "@CATT_System/contracts";

definePageMeta({ types: ["alumno"] });

const api = useApi();
const { t } = useI18n();
const { pending, error, message, fieldErrors, run } = useSubmit();

const { data: mine, refresh } = await useAsyncData("my-protocolo", () =>
  api<{ protocolo: ProtocoloDetail | null }>("/protocolos/mine"),
);
const protocolo = computed(() => mine.value?.protocolo ?? null);
const { data: invitations, refresh: refreshInvitations } = await useAsyncData(
  "my-invitations",
  () => api<ProtocoloInvitationList>("/protocolos/invitations"),
);

async function reload() {
  await Promise.all([refresh(), refreshInvitations()]);
}

// --- no protocolo yet
const createForm = reactive({ title: "", description: "" });
async function create() {
  const res = await run(() => api("/protocolos", { method: "POST", body: { ...createForm } }));
  if (res) await reload();
}
const accept = async (id: string) => {
  await run(() => api(`/protocolos/${id}/invitations/accept`, { method: "POST" }));
  await reload();
};
const reject = async (id: string) => {
  await run(() => api(`/protocolos/${id}/invitations/reject`, { method: "POST" }));
  await reload();
};

// --- title and description
const edit = reactive({ title: "", description: "" });
watchEffect(() => {
  if (protocolo.value)
    Object.assign(edit, { title: protocolo.value.title, description: protocolo.value.description });
});
async function saveText() {
  if (!protocolo.value) return;
  await run(() => api(`/protocolos/${protocolo.value!.id}`, { method: "PATCH", body: edit }));
  await refresh();
}

// --- formato
async function uploadFormato(event: Event) {
  const input = event.target as HTMLInputElement;
  const file = input.files?.[0];
  if (!file || !protocolo.value) return;
  const body = new FormData();
  body.append(ARCHIVO_FIELD, file);
  const archivo = await run(() => api<{ id: string }>("/archivos", { method: "POST", body }));
  input.value = "";
  if (!archivo) return;
  await run(() =>
    api(`/protocolos/${protocolo.value!.id}/formato`, {
      method: "PUT",
      body: { archivoId: archivo.id },
    }),
  );
  await refresh();
}

// --- members
const query = ref("");
const found = ref<AlumnoSearch["items"]>([]);
async function search() {
  const res = await run(() =>
    api<AlumnoSearch>("/protocolos/alumnos", { query: { q: query.value } }),
  );
  found.value = res?.items ?? [];
}
async function invite(alumnoId: string) {
  await run(() =>
    api(`/protocolos/${protocolo.value!.id}/invitations`, { method: "POST", body: { alumnoId } }),
  );
  found.value = found.value.filter((a) => a.userId !== alumnoId);
  await refresh();
}
async function cancelInvite(alumnoId: string) {
  await run(() =>
    api(`/protocolos/${protocolo.value!.id}/invitations/${alumnoId}`, { method: "DELETE" }),
  );
  await refresh();
}
async function leave() {
  const id = protocolo.value!.id;
  let res = await run(() =>
    api<{ deleted: boolean }>(`/protocolos/${id}/leave`, { method: "POST", body: {} }),
  );
  if (!res && error.value?.problem.detail === "last_member") {
    if (!confirm(t("protocolo.confirmDelete"))) return;
    res = await run(() =>
      api<{ deleted: boolean }>(`/protocolos/${id}/leave`, {
        method: "POST",
        body: { confirm: true },
      }),
    );
  }
  if (res) await reload();
}

// --- directores
const { data: choices, refresh: refreshChoices } = await useAsyncData("director-choices", () =>
  api<ProfesorChoiceList>("/protocolos/directores/profesores"),
);
const { data: externos, refresh: refreshExternos } = await useAsyncData("director-externos", () =>
  api<ExternoChoiceList>("/protocolos/directores/externos"),
);
const slots = reactive<[DirectorSlot, DirectorSlot]>([emptySlot(), emptySlot()]);
watchEffect(() => {
  const d = protocolo.value?.directores ?? [];
  slots[0] = slotFrom(d[0]);
  slots[1] = slotFrom(d[1]);
});
async function uploadPdf(file: File) {
  const body = new FormData();
  body.append(ARCHIVO_FIELD, file);
  return (await run(() => api<{ id: string }>("/archivos", { method: "POST", body })))?.id;
}
async function saveDirectores() {
  const directores: DirectorInput[] = [];
  for (const slot of slots) {
    const input = await slotToInput(slot, uploadPdf);
    if (input === undefined) return; // an upload failed: its error is shown
    if (input) directores.push(input);
  }
  const res = await run(() =>
    api(`/protocolos/${protocolo.value!.id}/directores`, { method: "PUT", body: { directores } }),
  );
  if (res !== undefined) await Promise.all([refresh(), refreshChoices(), refreshExternos()]);
}

// --- restructure
async function restructure() {
  const res = await run(() =>
    api(`/protocolos/${protocolo.value!.id}/restructure`, { method: "POST" }),
  );
  if (res) await refresh();
}

// --- submit
async function submit() {
  const res = await run(() => api(`/protocolos/${protocolo.value!.id}/submit`, { method: "POST" }));
  if (res) await refresh();
}
useLive(
  () => ["protocolos", `protocolo:${protocolo.value?.id ?? ""}`],
  () => Promise.all([refresh(), refreshInvitations()]),
);
</script>

<template>
  <PageSection :title="protocolo ? protocolo.title : $t('protocolo.title')">
    <p v-if="message" role="alert">{{ message }}</p>

    <!-- Not in a protocolo -->
    <template v-if="!protocolo">
      <h2>{{ $t("protocolo.invitations") }}</h2>
      <p v-if="!invitations?.items.length">{{ $t("protocolo.noInvitations") }}</p>
      <ul v-else>
        <li v-for="i in invitations.items" :key="i.protocoloId">
          {{ i.title }} — <PersonLink :person="i.invitedBy" />
          <button type="button" :disabled="pending" @click="accept(i.protocoloId)">
            {{ $t("protocolo.accept") }}
          </button>
          <button type="button" :disabled="pending" @click="reject(i.protocoloId)">
            {{ $t("protocolo.reject") }}
          </button>
        </li>
      </ul>
      <h2>{{ $t("protocolo.new") }}</h2>
      <form @submit.prevent="create">
        <FormField v-slot="{ id }" :label="$t('protocolo.name')" :errors="fieldErrors.title">
          <input :id="id" v-model="createForm.title" maxlength="200" required />
        </FormField>
        <FormField
          v-slot="{ id }"
          :label="$t('protocolo.description')"
          :errors="fieldErrors.description"
        >
          <textarea :id="id" v-model="createForm.description" maxlength="4000" />
        </FormField>
        <button type="submit" :disabled="pending">{{ $t("protocolo.create") }}</button>
      </form>
    </template>

    <!-- In a protocolo -->
    <template v-else>
      <ProtocoloInfo :protocolo="protocolo" />

      <template v-if="protocolo.canEdit || protocolo.canRestructure">
        <h2>{{ $t("protocolo.editText") }}</h2>
        <form @submit.prevent="saveText">
          <FormField v-slot="{ id }" :label="$t('protocolo.name')" :errors="fieldErrors.title">
            <input :id="id" v-model="edit.title" maxlength="200" required />
          </FormField>
          <FormField
            v-slot="{ id }"
            :label="$t('protocolo.description')"
            :errors="fieldErrors.description"
          >
            <textarea :id="id" v-model="edit.description" maxlength="4000" />
          </FormField>
          <button type="submit" :disabled="pending">{{ $t("common.save") }}</button>
        </form>

        <h2>{{ $t("protocolo.formato") }}</h2>
        <FormField v-slot="{ id }" :label="$t('protocolo.formatoHint')">
          <input
            :id="id"
            type="file"
            accept="application/pdf"
            :disabled="pending"
            @change="uploadFormato"
          />
        </FormField>

        <template v-if="protocolo.canRestructure">
          <p>{{ $t("protocolo.restructureHint") }}</p>
          <button type="button" :disabled="pending" @click="restructure">
            {{ $t("protocolo.restructure") }}
          </button>
        </template>
      </template>

      <template v-if="protocolo.canEdit">
        <h2>{{ $t("protocolo.directores") }}</h2>
        <p v-if="!choices?.periodoLabel">{{ $t("protocolo.noPeriod") }}</p>
        <form @submit.prevent="saveDirectores">
          <DirectorSlot
            v-model="slots[0]"
            :label="$t('protocolo.director1')"
            :profesores="choices?.items ?? []"
            :externos="externos?.items ?? []"
            :other-user-id="slots[1].userId"
          />
          <DirectorSlot
            v-model="slots[1]"
            :label="$t('protocolo.director2')"
            :profesores="choices?.items ?? []"
            :externos="externos?.items ?? []"
            :other-user-id="slots[0].userId"
          />
          <button type="submit" :disabled="pending">{{ $t("common.save") }}</button>
        </form>

        <h2>{{ $t("protocolo.invite") }}</h2>
        <form @submit.prevent="search">
          <FormField v-slot="{ id }" :label="$t('protocolo.searchHint')" :errors="fieldErrors.q">
            <input :id="id" v-model="query" minlength="3" required />
          </FormField>
          <button type="submit" :disabled="pending">{{ $t("protocolo.search") }}</button>
        </form>
        <ul>
          <li v-for="a in found" :key="a.userId">
            <PersonLink :person="a" /> ({{ a.numeroBoleta }})
            <button type="button" :disabled="pending" @click="invite(a.userId)">
              {{ $t("protocolo.sendInvite") }}
            </button>
          </li>
        </ul>
        <template v-if="protocolo.invitaciones.length">
          <h2>{{ $t("protocolo.pendingInvites") }}</h2>
          <ul>
            <li v-for="a in protocolo.invitaciones" :key="a.userId">
              <PersonLink :person="a" /> ({{ a.numeroBoleta }})
              <button type="button" :disabled="pending" @click="cancelInvite(a.userId)">
                {{ $t("common.cancel") }}
              </button>
            </li>
          </ul>
        </template>

        <h2>{{ $t("protocolo.submitTitle") }}</h2>
        <p>{{ $t("protocolo.submitHint") }}</p>
        <button type="button" :disabled="pending" @click="submit">
          {{ $t("protocolo.submit") }}
        </button>
        <button type="button" :disabled="pending" @click="leave">
          {{ $t("protocolo.leave") }}
        </button>
      </template>
    </template>
  </PageSection>
</template>
