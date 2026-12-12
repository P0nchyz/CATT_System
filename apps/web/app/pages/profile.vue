<script setup lang="ts">
import { ARCHIVO_FIELD } from "@CATT_System/contracts";
import type { Profile } from "@CATT_System/contracts";

definePageMeta({ types: ["alumno", "profesor", "personal_catt", "director_externo"] });

const api = useApi();
const apiBase = useRuntimeConfig().public.apiBase;
const { pending, message, fieldErrors, run } = useSubmit();
const saved = ref("");

const { data: profile, refresh } = await useAsyncData("my-profile", () => api<Profile>("/profile"));

type Email = { id?: string; email: string; label: string; isPrimary: boolean; isPublic: boolean };
type Phone = { id?: string; phone: string; label: string; isPrimary: boolean; isPublic: boolean };
type Social = { id?: string; url: string; label: string; isPublic: boolean };

const names = reactive({ name: "", lastName: "", secondLastName: "" });
const emails = ref<Email[]>([]);
const phones = ref<Phone[]>([]);
const socials = ref<Social[]>([]);
watchEffect(() => {
  const p = profile.value;
  if (!p) return;
  Object.assign(names, {
    name: p.name,
    lastName: p.lastName,
    secondLastName: p.secondLastName ?? "",
  });
  emails.value = p.emails.map((e) => ({ ...e }));
  phones.value = p.phones.map((e) => ({ ...e }));
  socials.value = p.socials.map((e) => ({ ...e }));
});

async function save(fn: () => Promise<unknown>) {
  saved.value = "";
  const res = await run(fn);
  if (res !== undefined) {
    saved.value = "ok";
    await refresh();
  }
}
const saveNames = () =>
  save(() =>
    api("/profile", {
      method: "PATCH",
      body: { ...names, secondLastName: names.secondLastName || null },
    }),
  );
const saveList = (path: string, items: object[]) =>
  save(() => api(`/profile/${path}`, { method: "PUT", body: { items } }));

function setPrimary(list: { isPrimary: boolean }[], index: number) {
  list.forEach((item, i) => (item.isPrimary = i === index));
}

async function setAvatar(event: Event) {
  const input = event.target as HTMLInputElement;
  const file = input.files?.[0];
  if (!file) return;
  const body = new FormData();
  body.append(ARCHIVO_FIELD, file);
  const archivo = await run(() =>
    api<{ id: string }>("/archivos", { method: "POST", body, query: { kind: "image" } }),
  );
  input.value = "";
  if (archivo)
    await save(() => api("/profile/avatar", { method: "PUT", body: { archivoId: archivo.id } }));
}
const clearAvatar = () =>
  save(() => api("/profile/avatar", { method: "PUT", body: { archivoId: null } }));
</script>

<template>
  <PageSection :title="$t('profile.title')">
    <p v-if="message" role="alert">{{ message }}</p>
    <p v-else-if="saved" role="status">{{ $t("profile.saved") }}</p>
    <template v-if="profile">
      <p>
        {{ $t(`profile.types.${profile.type}`) }}
        <template v-if="profile.username"> · {{ profile.username }}</template>
        <template v-if="profile.numeroBoleta"> · {{ profile.numeroBoleta }}</template>
      </p>

      <h2>{{ $t("profile.avatar") }}</h2>
      <img
        v-if="profile.avatar"
        :src="`${apiBase}/archivos/${profile.avatar.id}`"
        :alt="$t('profile.avatar')"
        width="96"
        height="96"
      />
      <FormField v-slot="{ id }" :label="$t('profile.avatarHint')">
        <input :id="id" type="file" accept="image/png,image/jpeg,image/webp" @change="setAvatar" />
      </FormField>
      <button v-if="profile.avatar" type="button" :disabled="pending" @click="clearAvatar">
        {{ $t("profile.removeAvatar") }}
      </button>

      <h2>{{ $t("profile.names") }}</h2>
      <p v-if="!profile.canEditName">{{ $t("profile.nameLocked") }}</p>
      <form @submit.prevent="saveNames">
        <FormField v-slot="{ id }" :label="$t('protocolo.name')" :errors="fieldErrors.name">
          <input :id="id" v-model="names.name" :disabled="!profile.canEditName" required />
        </FormField>
        <FormField v-slot="{ id }" :label="$t('protocolo.lastName')" :errors="fieldErrors.lastName">
          <input :id="id" v-model="names.lastName" :disabled="!profile.canEditName" required />
        </FormField>
        <FormField v-slot="{ id }" :label="$t('protocolo.secondLastName')">
          <input :id="id" v-model="names.secondLastName" :disabled="!profile.canEditName" />
        </FormField>
        <button v-if="profile.canEditName" type="submit" :disabled="pending">
          {{ $t("common.save") }}
        </button>
      </form>

      <h2>{{ $t("profile.emails") }}</h2>
      <form @submit.prevent="saveList('emails', emails)">
        <fieldset v-for="(e, i) in emails" :key="e.id ?? i">
          <input v-model="e.email" type="email" :aria-label="$t('protocolo.email')" required />
          <input v-model="e.label" :aria-label="$t('profile.label')" required />
          <input
            type="radio"
            name="email-primary"
            :checked="e.isPrimary"
            :aria-label="$t('profile.primary')"
            @change="setPrimary(emails, i)"
          />
          <span>{{ $t("profile.primary") }}</span>
          <input v-model="e.isPublic" type="checkbox" :aria-label="$t('profile.public')" />
          <span>{{ $t("profile.public") }}</span>
          <button type="button" @click="emails.splice(i, 1)">{{ $t("common.delete") }}</button>
        </fieldset>
        <button
          type="button"
          @click="emails.push({ email: '', label: '', isPrimary: !emails.length, isPublic: false })"
        >
          {{ $t("profile.add") }}
        </button>
        <button type="submit" :disabled="pending">{{ $t("common.save") }}</button>
      </form>

      <h2>{{ $t("profile.phones") }}</h2>
      <form @submit.prevent="saveList('phones', phones)">
        <fieldset v-for="(e, i) in phones" :key="e.id ?? i">
          <input v-model="e.phone" type="tel" :aria-label="$t('protocolo.phone')" required />
          <input v-model="e.label" :aria-label="$t('profile.label')" required />
          <input
            type="radio"
            name="phone-primary"
            :checked="e.isPrimary"
            :aria-label="$t('profile.primary')"
            @change="setPrimary(phones, i)"
          />
          <span>{{ $t("profile.primary") }}</span>
          <input v-model="e.isPublic" type="checkbox" :aria-label="$t('profile.public')" />
          <span>{{ $t("profile.public") }}</span>
          <button type="button" @click="phones.splice(i, 1)">{{ $t("common.delete") }}</button>
        </fieldset>
        <button
          type="button"
          @click="phones.push({ phone: '', label: '', isPrimary: !phones.length, isPublic: false })"
        >
          {{ $t("profile.add") }}
        </button>
        <button type="submit" :disabled="pending">{{ $t("common.save") }}</button>
      </form>

      <h2>{{ $t("profile.socials") }}</h2>
      <form @submit.prevent="saveList('socials', socials)">
        <fieldset v-for="(e, i) in socials" :key="e.id ?? i">
          <input v-model="e.url" type="url" :aria-label="$t('profile.url')" required />
          <input v-model="e.label" :aria-label="$t('profile.label')" required />
          <input v-model="e.isPublic" type="checkbox" :aria-label="$t('profile.public')" />
          <span>{{ $t("profile.public") }}</span>
          <button type="button" @click="socials.splice(i, 1)">{{ $t("common.delete") }}</button>
        </fieldset>
        <button type="button" @click="socials.push({ url: '', label: '', isPublic: false })">
          {{ $t("profile.add") }}
        </button>
        <button type="submit" :disabled="pending">{{ $t("common.save") }}</button>
      </form>
    </template>
  </PageSection>
</template>
