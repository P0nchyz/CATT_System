<script setup lang="ts">
import { ARCHIVO_FIELD } from "@CATT_System/contracts";
import type {
  AcademiaList,
  InvitationIssued,
  ProfesorOptions,
  ProtocoloDetail,
} from "@CATT_System/contracts";

definePageMeta({ types: ["profesor", "director_externo", "personal_catt"] });

const api = useApi();
const route = useRoute();
const { user } = useAuth();
const { pending, message, fieldErrors, run } = useSubmit();

const { data: protocolo, refresh } = await useAsyncData(`protocolo-${route.params.id}`, () =>
  api<ProtocoloDetail>(`/protocolos/${route.params.id}`),
);
const reviewing = computed(
  () => user.value?.type === "personal_catt" && protocolo.value?.state === "format_check",
);

const selecting = computed(
  () =>
    user.value?.type === "personal_catt" &&
    (protocolo.value?.state === "academy_approved" ||
      protocolo.value?.state === "sinodal_selection"),
);
const { data: academias } = await useAsyncData("academias-for-slots", () =>
  user.value?.type === "personal_catt"
    ? api<AcademiaList>("/academias")
    : Promise.resolve({ items: [] } as AcademiaList),
);
async function setAcademia(slot: number, academiaId: string) {
  if (!academiaId) return;
  const res = await run(() =>
    api(`/protocolos/${route.params.id}/sinodales/${slot}/academia`, {
      method: "PUT",
      body: { academiaId },
    }),
  );
  if (res !== undefined) await refresh();
}
async function slotAction(path: string, method: "POST" = "POST") {
  const res = await run(() => api(`/protocolos/${route.params.id}/sinodales/${path}`, { method }));
  if (res !== undefined || !message.value) await refresh();
}

// --- evaluation (sinodal) and dictamen (personal)
const verdict = ref<"approve" | "reject">("approve");
const dictamenReason = ref("");
const upload = ref<File | null>(null);
function pick(event: Event) {
  upload.value = (event.target as HTMLInputElement).files?.[0] ?? null;
}
async function sendPdf(path: string, body: object) {
  if (!upload.value) return;
  const form = new FormData();
  form.append(ARCHIVO_FIELD, upload.value);
  const archivo = await run(() => api<{ id: string }>("/archivos", { method: "POST", body: form }));
  if (!archivo) return;
  const res = await run(() =>
    api(`/protocolos/${route.params.id}/${path}`, {
      method: "POST",
      body: { archivoId: archivo.id, ...body },
    }),
  );
  if (res) {
    upload.value = null;
    dictamenReason.value = "";
    await refresh();
  }
}
const evaluate = () => sendPdf("evaluacion", { verdict: verdict.value });
const sendDictamen = () =>
  sendPdf("dictamen", dictamenReason.value ? { reason: dictamenReason.value } : {});

const publicId = ref("");
watchEffect(() => {
  if (protocolo.value?.suggestedPublicId && !publicId.value) {
    publicId.value = protocolo.value.suggestedPublicId;
  }
});
const reason = ref("");
const issued = ref<InvitationIssued | null>(null);

async function approveExterno(position: number) {
  const res = await run(() =>
    api<InvitationIssued>(`/protocolos/${route.params.id}/externos/${position}/approve`, {
      method: "POST",
    }),
  );
  if (res) {
    issued.value = res;
    await refresh();
  }
}
async function approveFormat() {
  const res = await run(() =>
    api(`/protocolos/${route.params.id}/format/approve`, {
      method: "POST",
      body: { publicId: publicId.value },
    }),
  );
  if (res) await refresh();
}
async function rejectFormat() {
  const res = await run(() =>
    api(`/protocolos/${route.params.id}/format/reject`, {
      method: "POST",
      body: { reason: reason.value },
    }),
  );
  if (res) {
    reason.value = "";
    await refresh();
  }
}

/** Personal can put another profesor in the place of a director until the protocolo closes. */
const replaceable = computed(
  () =>
    user.value?.type === "personal_catt" &&
    !["draft", "closed", "canceled"].includes(protocolo.value?.state ?? "draft"),
);
const { data: profesores } = await useAsyncData("director-replacements", () =>
  user.value?.type === "personal_catt"
    ? api<ProfesorOptions>("/admin/grupos/profesores")
    : Promise.resolve({ items: [] } as ProfesorOptions),
);
const swap = reactive({ position: 0, userId: "" });
async function replaceDirector() {
  if (!swap.position || !swap.userId) return;
  const res = await run(() =>
    api(`/protocolos/${route.params.id}/directores/${swap.position}`, {
      method: "PUT",
      body: { type: "profesor", userId: swap.userId },
    }).then(() => true),
  );
  if (res) {
    Object.assign(swap, { position: 0, userId: "" });
    await refresh();
  }
}
useLive(["protocolos", `protocolo:${route.params.id}`], refresh);
</script>

<template>
  <PageSection :title="protocolo?.title ?? $t('protocolo.title')">
    <p v-if="message" role="alert">{{ message }}</p>
    <ProtocoloInfo v-if="protocolo" :protocolo="protocolo" />

    <form v-if="protocolo && replaceable" @submit.prevent="replaceDirector">
      <h2>{{ $t("protocolo.replaceDirector") }}</h2>
      <FormField v-slot="{ id }" :label="$t('protocolo.replaceWhich')">
        <select :id="id" v-model="swap.position" required>
          <option :value="0" disabled>—</option>
          <option
            v-for="d in protocolo.directores.filter((x) => x.userId)"
            :key="d.position"
            :value="d.position"
          >
            {{ fullName(d) }}
          </option>
        </select>
      </FormField>
      <FormField v-slot="{ id }" :label="$t('protocolo.replaceWith')">
        <select :id="id" v-model="swap.userId" required>
          <option value="" disabled>—</option>
          <option v-for="p in profesores?.items" :key="p.userId" :value="p.userId">
            {{ fullName(p) }}
          </option>
        </select>
      </FormField>
      <button type="submit" :disabled="pending">{{ $t("protocolo.replace") }}</button>
    </form>

    <template v-if="protocolo && reviewing">
      <h2>{{ $t("protocolo.review") }}</h2>

      <template v-for="d in protocolo.directores" :key="d.position">
        <p v-if="d.solicitud">
          {{ d.name }} {{ d.lastName }} — {{ $t("protocolo.pendingExterno") }}
          <button type="button" :disabled="pending" @click="approveExterno(d.position)">
            {{ $t("protocolo.approveExterno") }}
          </button>
        </p>
      </template>
      <div v-if="issued">
        <p>{{ $t("protocolo.linkOnce") }}</p>
        <input readonly :value="issued.link" />
      </div>

      <form @submit.prevent="approveFormat">
        <FormField v-slot="{ id }" :label="$t('protocolo.publicId')" :errors="fieldErrors.publicId">
          <input :id="id" v-model="publicId" required />
        </FormField>
        <button type="submit" :disabled="pending">{{ $t("protocolo.approveFormat") }}</button>
      </form>

      <form @submit.prevent="rejectFormat">
        <FormField v-slot="{ id }" :label="$t('protocolo.reason')" :errors="fieldErrors.reason">
          <textarea :id="id" v-model="reason" maxlength="2000" required />
        </FormField>
        <button type="submit" :disabled="pending">{{ $t("protocolo.rejectFormat") }}</button>
      </form>
    </template>

    <template v-if="protocolo && selecting">
      <h2>{{ $t("protocolo.sinodalSelection") }}</h2>
      <p v-if="protocolo.state === 'academy_approved'">{{ $t("protocolo.preassignHint") }}</p>
      <div v-for="n in [1, 2, 3]" :key="n">
        <FormField v-slot="{ id }" :label="$t('protocolo.slot', { n })">
          <select
            :id="id"
            :value="protocolo.sinodales.find((s) => s.slot === n)?.academia?.id ?? ''"
            @change="setAcademia(n, ($event.target as HTMLSelectElement).value)"
          >
            <option value="">—</option>
            <option v-for="a in academias?.items" :key="a.id" :value="a.id">{{ a.nombre }}</option>
          </select>
        </FormField>
        <button
          v-if="protocolo.sinodales.find((s) => s.slot === n)?.sinodal"
          type="button"
          :disabled="pending"
          @click="slotAction(`${n}/unassign`)"
        >
          {{ $t("protocolo.unassign") }}
        </button>
      </div>
      <button
        v-if="protocolo.state === 'academy_approved'"
        type="button"
        :disabled="pending"
        @click="slotAction('confirm')"
      >
        {{ $t("protocolo.confirmAcademias") }}
      </button>
      <button v-else type="button" :disabled="pending" @click="slotAction('start')">
        {{ $t("protocolo.startReview") }}
      </button>
    </template>

    <template v-if="protocolo?.canEvaluate">
      <h2>{{ $t("protocolo.evaluate") }}</h2>
      <p>{{ $t("protocolo.evaluateHint") }}</p>
      <form @submit.prevent="evaluate">
        <FormField v-slot="{ id }" :label="$t('protocolo.evaluationFile')">
          <input :id="id" type="file" accept="application/pdf" required @change="pick" />
        </FormField>
        <FormField v-slot="{ id }" :label="$t('protocolo.verdict')">
          <select :id="id" v-model="verdict">
            <option value="approve">{{ $t("protocolo.verdicts.approve") }}</option>
            <option value="reject">{{ $t("protocolo.verdicts.reject") }}</option>
          </select>
        </FormField>
        <button type="submit" :disabled="pending">{{ $t("protocolo.sendEvaluation") }}</button>
      </form>
    </template>

    <template
      v-if="protocolo && user?.type === 'personal_catt' && protocolo.state === 'awaiting_dictamen'"
    >
      <h2>{{ $t("protocolo.dictamen") }}</h2>
      <p>{{ $t("protocolo.dictamenHint") }}</p>
      <form @submit.prevent="sendDictamen">
        <FormField v-slot="{ id }" :label="$t('protocolo.dictamenFile')">
          <input :id="id" type="file" accept="application/pdf" required @change="pick" />
        </FormField>
        <FormField v-slot="{ id }" :label="$t('protocolo.reason')">
          <textarea :id="id" v-model="dictamenReason" maxlength="2000" />
        </FormField>
        <button type="submit" :disabled="pending">{{ $t("protocolo.sendDictamen") }}</button>
      </form>
    </template>
  </PageSection>
</template>
