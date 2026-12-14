<script setup lang="ts">
import type { ExternoChoiceList, ExternoLookup, ProfesorChoiceList } from "@CATT_System/contracts";

const slot = defineModel<DirectorSlot>({ required: true });
const props = defineProps<{
  label: string;
  profesores: ProfesorChoiceList["items"];
  externos: ExternoChoiceList["items"];
  /** User ids already chosen in the other slot. */
  otherUserId: string;
}>();

const api = useApi();
const { run, pending } = useSubmit();
const found = ref<ExternoLookup["externo"]>(null);
const searched = ref(false);

const fullName = (p: { name: string; lastName: string; secondLastName: string | null }) =>
  [p.name, p.lastName, p.secondLastName].filter(Boolean).join(" ");

function setKind(kind: DirectorSlot["kind"]) {
  slot.value = { ...emptySlot(), kind };
  found.value = null;
  searched.value = false;
}
function pickFile(event: Event, target: SlotFile) {
  target.file = (event.target as HTMLInputElement).files?.[0] ?? null;
  target.id = "";
  target.filename = target.file?.name ?? "";
}
async function lookup() {
  const res = await run(() =>
    api<ExternoLookup>("/protocolos/directores/externos/lookup", {
      query: { cedula: slot.value.req.cedula },
    }),
  );
  found.value = res?.externo ?? null;
  searched.value = true;
}
function useFound() {
  if (found.value) slot.value = { ...emptySlot(), kind: "externo", userId: found.value.userId };
}
</script>

<template>
  <fieldset>
    <legend>{{ props.label }}</legend>
    <FormField v-slot="{ id, a11y }" :label="$t('protocolo.directorKind')">
      <select
        :id="id"
        v-bind="a11y"
        :value="slot.kind"
        @change="setKind(($event.target as HTMLSelectElement).value as DirectorSlot['kind'])"
      >
        <option value="">—</option>
        <option value="profesor">{{ $t("protocolo.kinds.profesor") }}</option>
        <option value="externo">{{ $t("protocolo.kinds.externo") }}</option>
        <option value="solicitud">{{ $t("protocolo.kinds.solicitud") }}</option>
      </select>
    </FormField>

    <FormField
      v-if="slot.kind === 'profesor'"
      v-slot="{ id, a11y }"
      :label="$t('protocolo.profesor')"
    >
      <select :id="id" v-bind="a11y" v-model="slot.userId">
        <option value="">—</option>
        <option
          v-for="p in props.profesores"
          :key="p.userId"
          :value="p.userId"
          :disabled="p.userId === props.otherUserId"
        >
          {{ fullName(p) }}<template v-if="p.atLimit"> ({{ $t("protocolo.full") }})</template>
        </option>
      </select>
    </FormField>

    <FormField
      v-if="slot.kind === 'externo'"
      v-slot="{ id, a11y }"
      :label="$t('protocolo.externo')"
    >
      <select :id="id" v-bind="a11y" v-model="slot.userId">
        <option value="">—</option>
        <option
          v-for="e in props.externos"
          :key="e.userId"
          :value="e.userId"
          :disabled="e.userId === props.otherUserId"
        >
          {{ fullName(e) }} · {{ e.email }}
        </option>
      </select>
    </FormField>

    <template v-if="slot.kind === 'solicitud'">
      <p>{{ $t("protocolo.requestHint") }}</p>
      <FormField v-slot="{ id, a11y }" :label="$t('protocolo.cedula')">
        <input :id="id" v-bind="a11y" v-model="slot.req.cedula" inputmode="numeric" maxlength="8" />
      </FormField>
      <button type="button" :disabled="pending" :aria-busy="pending || undefined" @click="lookup">
        {{ $t("protocolo.lookup") }}
      </button>
      <template v-if="searched">
        <p v-if="!found">{{ $t("protocolo.notRegistered") }}</p>
        <p v-else>
          {{ fullName(found) }} · {{ found.email }}
          <button type="button" @click="useFound">{{ $t("protocolo.useThis") }}</button>
        </p>
      </template>
      <FormField v-slot="{ id, a11y }" :label="$t('protocolo.name')">
        <input :id="id" v-bind="a11y" v-model="slot.req.name" maxlength="100" />
      </FormField>
      <FormField v-slot="{ id, a11y }" :label="$t('protocolo.lastName')">
        <input :id="id" v-bind="a11y" v-model="slot.req.lastName" maxlength="100" />
      </FormField>
      <FormField v-slot="{ id, a11y }" :label="$t('protocolo.secondLastName')">
        <input :id="id" v-bind="a11y" v-model="slot.req.secondLastName" maxlength="100" />
      </FormField>
      <FormField v-slot="{ id, a11y }" :label="$t('protocolo.email')">
        <input :id="id" v-bind="a11y" v-model="slot.req.email" type="email" />
      </FormField>
      <FormField v-slot="{ id, a11y }" :label="$t('protocolo.phone')">
        <input :id="id" v-bind="a11y" v-model="slot.req.phone" type="tel" />
      </FormField>
      <FormField v-slot="{ id, a11y }" :label="$t('protocolo.cv')">
        <input
          :id="id"
          v-bind="a11y"
          type="file"
          accept="application/pdf"
          @change="pickFile($event, slot.req.cv)"
        />
        <small v-if="slot.req.cv.filename">{{ slot.req.cv.filename }}</small>
      </FormField>
      <FormField v-slot="{ id, a11y }" :label="$t('protocolo.cedulaFile')">
        <input
          :id="id"
          v-bind="a11y"
          type="file"
          accept="application/pdf"
          @change="pickFile($event, slot.req.cedulaFile)"
        />
        <small v-if="slot.req.cedulaFile.filename">{{ slot.req.cedulaFile.filename }}</small>
      </FormField>
    </template>
  </fieldset>
</template>
