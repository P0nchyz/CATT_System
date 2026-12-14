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
const { ask } = useConfirm();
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
    const sure = await ask({
      title: t("dialog.protocoloLeave"),
      body: t("protocolo.confirmDelete"),
      confirmLabel: t("dialog.protocoloLeaveLabel"),
      destructive: true,
    });
    if (!sure) return;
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
    <UiAlert v-if="message" tone="danger">{{ message }}</UiAlert>

    <!-- Not in a protocolo -->
    <div v-if="!protocolo" class="proto-start">
      <section class="panel" aria-labelledby="proto-inv">
        <h2 id="proto-inv">{{ $t("protocolo.invitations") }}</h2>
        <UiEmptyState v-if="!invitations?.items.length" icon="users">{{
          $t("protocolo.noInvitations")
        }}</UiEmptyState>
        <ul v-else class="invite-list">
          <li v-for="i in invitations.items" :key="i.protocoloId" class="invite-card">
            <p class="invite-title">{{ i.title }}</p>
            <UiPersonRow :person="i.invitedBy" :sub="formatDate(i.createdAt.slice(0, 10))" />
            <div class="form-actions">
              <button
                type="button"
                :disabled="pending"
                :aria-busy="pending || undefined"
                @click="accept(i.protocoloId)"
              >
                {{ $t("protocolo.accept") }}
              </button>
              <button
                type="button"
                :disabled="pending"
                data-variant="danger-quiet"
                :aria-busy="pending || undefined"
                @click="reject(i.protocoloId)"
              >
                {{ $t("protocolo.reject") }}
              </button>
            </div>
          </li>
        </ul>
      </section>
      <section class="panel" aria-labelledby="proto-new">
        <h2 id="proto-new">{{ $t("protocolo.new") }}</h2>
        <form @submit.prevent="create">
          <FormField
            v-slot="{ id, a11y }"
            :label="$t('protocolo.name')"
            :errors="fieldErrors.title"
          >
            <input :id="id" v-bind="a11y" v-model="createForm.title" maxlength="200" required />
          </FormField>
          <FormField
            v-slot="{ id, a11y }"
            :label="$t('protocolo.description')"
            :errors="fieldErrors.description"
          >
            <textarea
              :id="id"
              v-bind="a11y"
              v-model="createForm.description"
              rows="5"
              maxlength="4000"
            />
          </FormField>
          <button type="submit" :disabled="pending" :aria-busy="pending || undefined">
            {{ $t("protocolo.create") }}
          </button>
        </form>
      </section>
    </div>

    <!-- In a protocolo -->
    <ProtocoloInfo v-else :protocolo="protocolo">
      <template v-if="protocolo.canEdit" #banner-actions>
        <button type="button" :disabled="pending" :aria-busy="pending || undefined" @click="submit">
          {{ $t("protocolo.submit") }}
        </button>
      </template>

      <template v-if="protocolo.canEdit || protocolo.canRestructure" #resumen-extra>
        <section class="panel" aria-labelledby="proto-edit">
          <h2 id="proto-edit">{{ $t("protocolo.editText") }}</h2>
          <form @submit.prevent="saveText">
            <FormField
              v-slot="{ id, a11y }"
              :label="$t('protocolo.name')"
              :errors="fieldErrors.title"
            >
              <input :id="id" v-bind="a11y" v-model="edit.title" maxlength="200" required />
            </FormField>
            <FormField
              v-slot="{ id, a11y }"
              :label="$t('protocolo.description')"
              :errors="fieldErrors.description"
            >
              <textarea
                :id="id"
                v-bind="a11y"
                v-model="edit.description"
                rows="6"
                maxlength="4000"
              />
            </FormField>
            <button type="submit" :disabled="pending" :aria-busy="pending || undefined">
              {{ $t("common.save") }}
            </button>
          </form>
        </section>

        <section class="panel" aria-labelledby="proto-formato">
          <h2 id="proto-formato">{{ $t("protocolo.formato") }}</h2>
          <FormField v-slot="{ id, a11y }" :label="$t('protocolo.formatoHint')">
            <input
              :id="id"
              v-bind="a11y"
              type="file"
              accept="application/pdf"
              :disabled="pending"
              @change="uploadFormato"
            />
          </FormField>
          <template v-if="protocolo.canRestructure">
            <UiAlert tone="info">{{ $t("protocolo.restructureHint") }}</UiAlert>
            <div class="form-actions">
              <button
                type="button"
                :disabled="pending"
                :aria-busy="pending || undefined"
                @click="restructure"
              >
                {{ $t("protocolo.restructure") }}
              </button>
            </div>
          </template>
        </section>
      </template>

      <template v-if="protocolo.canEdit" #equipo-extra>
        <section class="panel" aria-labelledby="proto-edit-dir">
          <h2 id="proto-edit-dir">{{ $t("protocolo.directores") }}</h2>
          <UiAlert v-if="!choices?.periodoLabel" tone="warning">{{
            $t("protocolo.noPeriod")
          }}</UiAlert>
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
            <button type="submit" :disabled="pending" :aria-busy="pending || undefined">
              {{ $t("common.save") }}
            </button>
          </form>
        </section>

        <section class="panel" aria-labelledby="proto-invite">
          <h2 id="proto-invite">{{ $t("protocolo.invite") }}</h2>
          <form class="search-row" role="search" @submit.prevent="search">
            <FormField
              v-slot="{ id, a11y }"
              :label="$t('protocolo.searchHint')"
              :errors="fieldErrors.q"
            >
              <input :id="id" v-bind="a11y" v-model="query" minlength="3" required />
            </FormField>
            <button type="submit" :disabled="pending" :aria-busy="pending || undefined">
              {{ $t("protocolo.search") }}
            </button>
          </form>
          <ul v-if="found.length" class="person-list">
            <li v-for="a in found" :key="a.userId">
              <UiPersonRow :person="a" :sub="`${$t('protocoloUi.boleta')}: ${a.numeroBoleta}`">
                <button
                  type="button"
                  :disabled="pending"
                  :aria-busy="pending || undefined"
                  @click="invite(a.userId)"
                >
                  {{ $t("protocolo.sendInvite") }}
                </button>
              </UiPersonRow>
            </li>
          </ul>
          <template v-if="protocolo.invitaciones.length">
            <h3>{{ $t("protocolo.pendingInvites") }}</h3>
            <ul class="person-list">
              <li v-for="a in protocolo.invitaciones" :key="a.userId">
                <UiPersonRow :person="a" :sub="`${$t('protocoloUi.boleta')}: ${a.numeroBoleta}`">
                  <button
                    type="button"
                    :disabled="pending"
                    data-variant="tertiary"
                    :aria-busy="pending || undefined"
                    @click="cancelInvite(a.userId)"
                  >
                    {{ $t("common.cancel") }}
                  </button>
                </UiPersonRow>
              </li>
            </ul>
          </template>
        </section>
      </template>

      <template v-if="protocolo.canEdit" #acciones>
        <section class="panel" aria-labelledby="proto-submit">
          <h2 id="proto-submit">{{ $t("protocolo.submitTitle") }}</h2>
          <UiAlert tone="info">{{ $t("protocolo.submitHint") }}</UiAlert>
          <div class="form-actions">
            <button
              type="button"
              :disabled="pending"
              :aria-busy="pending || undefined"
              @click="submit"
            >
              {{ $t("protocolo.submit") }}
            </button>
            <button
              type="button"
              :disabled="pending"
              data-variant="danger"
              :aria-busy="pending || undefined"
              @click="leave"
            >
              {{ $t("protocolo.leave") }}
            </button>
          </div>
        </section>
      </template>
    </ProtocoloInfo>
  </PageSection>
</template>
