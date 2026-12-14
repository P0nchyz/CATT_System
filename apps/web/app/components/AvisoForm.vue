<script setup lang="ts">
import { ARCHIVO_FIELD, AVISO_AUDIENCES, MAX_AVISO_FILES } from "@CATT_System/contracts";
import type { Archivo, Aviso } from "@CATT_System/contracts";

/**
 * Create or edit an announcement. With `aviso` it edits (no "notify": editing never notifies).
 * Files are uploaded as they are chosen and attached when the form is saved.
 */
const props = defineProps<{ aviso?: Aviso }>();
const emit = defineEmits<{ saved: [aviso: Aviso] }>();

const api = useApi();
const apiBase = useRuntimeConfig().public.apiBase;
const { pending, message, fieldErrors, run } = useSubmit();

const form = reactive({
  title: props.aviso?.title ?? "",
  body: props.aviso?.body ?? "",
  audience: [...(props.aviso?.audience ?? [])] as string[],
  pinned: props.aviso?.pinned ?? false,
  expiresOn: props.aviso?.expiresOn ?? "",
  notify: false,
});
const image = ref<Archivo | null>(props.aviso?.image?.original ?? null);
const files = ref<Archivo[]>([...(props.aviso?.archivos ?? [])]);

async function upload(file: File, kind: "image" | "pdf") {
  const body = new FormData();
  body.append(ARCHIVO_FIELD, file);
  return run(() => api<Archivo>("/archivos", { method: "POST", body, query: { kind } }));
}
async function chooseImage(event: Event) {
  const input = event.target as HTMLInputElement;
  const file = input.files?.[0];
  input.value = "";
  const archivo = file && (await upload(file, "image"));
  if (archivo) image.value = archivo;
}
async function addFile(event: Event) {
  const input = event.target as HTMLInputElement;
  const file = input.files?.[0];
  input.value = "";
  const archivo = file && (await upload(file, "pdf"));
  if (archivo) files.value.push(archivo);
}

async function submit() {
  const common = {
    title: form.title,
    body: form.body,
    audience: form.audience,
    pinned: form.pinned,
    expiresOn: form.expiresOn || null,
    imageId: image.value?.id ?? null,
    archivoIds: files.value.map((f) => f.id),
  };
  const saved = await run(() =>
    props.aviso
      ? api<Aviso>(`/avisos/${props.aviso.id}`, { method: "PATCH", body: common })
      : api<Aviso>("/avisos", { method: "POST", body: { ...common, notify: form.notify } }),
  );
  if (saved) emit("saved", saved);
}
</script>

<template>
  <form @submit.prevent="submit">
    <UiAlert v-if="message" tone="danger">{{ message }}</UiAlert>
    <FormField v-slot="{ id, a11y }" :label="$t('avisos.fieldTitle')" :errors="fieldErrors.title">
      <input :id="id" v-bind="a11y" v-model="form.title" maxlength="200" required />
    </FormField>
    <FormField v-slot="{ id, a11y }" :label="$t('avisos.fieldBody')" :errors="fieldErrors.body">
      <textarea :id="id" v-bind="a11y" v-model="form.body" maxlength="4000" rows="6" />
    </FormField>

    <fieldset>
      <legend>{{ $t("avisos.audience") }}</legend>
      <p>
        <small>{{ $t("avisos.audienceHint") }}</small>
      </p>
      <label v-for="a in AVISO_AUDIENCES" :key="a">
        <input v-model="form.audience" type="checkbox" :value="a" />
        {{ $t(`avisos.roles.${a}`) }}
      </label>
    </fieldset>

    <label>
      <input v-model="form.pinned" type="checkbox" />
      {{ $t("avisos.fieldPinned") }}
    </label>
    <FormField
      v-slot="{ id, a11y }"
      :label="$t('avisos.fieldExpires')"
      :hint="$t('avisos.expiresHint')"
      :errors="fieldErrors.expiresOn"
    >
      <input :id="id" v-bind="a11y" v-model="form.expiresOn" type="date" />
    </FormField>

    <fieldset>
      <legend>{{ $t("avisos.image") }}</legend>
      <template v-if="image">
        <p>
          <a :href="`${apiBase}/archivos/${image.id}`">{{ image.filename }}</a>
        </p>
        <button type="button" data-variant="danger" @click="image = null">
          {{ $t("avisos.removeImage") }}
        </button>
      </template>
      <FormField
        v-slot="{ id, a11y }"
        :label="image ? $t('avisos.replaceImage') : $t('avisos.addImage')"
      >
        <input
          :id="id"
          v-bind="a11y"
          type="file"
          accept="image/png,image/jpeg,image/webp"
          @change="chooseImage"
        />
      </FormField>
    </fieldset>

    <fieldset>
      <legend>{{ $t("avisos.files") }}</legend>
      <ul v-if="files.length">
        <li v-for="f in files" :key="f.id">
          <a :href="`${apiBase}/archivos/${f.id}`">{{ f.filename }}</a>
          <button
            type="button"
            data-variant="danger"
            @click="files = files.filter((x) => x.id !== f.id)"
          >
            {{ $t("common.delete") }}
          </button>
        </li>
      </ul>
      <FormField
        v-if="files.length < MAX_AVISO_FILES"
        v-slot="{ id, a11y }"
        :label="$t('avisos.addFile')"
      >
        <input :id="id" v-bind="a11y" type="file" accept="application/pdf" @change="addFile" />
      </FormField>
    </fieldset>

    <label v-if="!aviso">
      <input v-model="form.notify" type="checkbox" />
      {{ $t("avisos.fieldNotify") }}
    </label>
    <button type="submit" :disabled="pending" :aria-busy="pending || undefined">
      {{ $t("common.save") }}
    </button>
  </form>
</template>
