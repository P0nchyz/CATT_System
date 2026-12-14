<script setup lang="ts">
import { ARCHIVO_FIELD } from "@CATT_System/contracts";
import type { Profile } from "@CATT_System/contracts";

definePageMeta({ types: ["alumno", "profesor", "personal_catt", "director_externo"] });

const api = useApi();
const apiBase = useRuntimeConfig().public.apiBase;
const { pending, message, fieldErrors, run } = useSubmit();
const toast = useToast();
const { t } = useI18n();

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
  const res = await run(fn);
  if (res !== undefined) {
    toast.success(t("profile.saved"));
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
    <div aria-live="polite">
      <UiAlert v-if="message" tone="danger">{{ message }}</UiAlert>
    </div>
    <template v-if="profile">
      <p class="profile-summary">
        <UiStatusBadge tone="neutral" :label="$t(`profile.types.${profile.type}`)" />
        <span v-if="profile.username">{{ profile.username }}</span>
        <span v-if="profile.numeroBoleta">{{ profile.numeroBoleta }}</span>
      </p>

      <section class="panel" aria-labelledby="perfil-foto">
        <h2 id="perfil-foto">{{ $t("profile.avatar") }}</h2>
        <div class="profile-avatar">
          <img
            v-if="profile.avatar"
            :src="`${apiBase}/archivos/${profile.avatar.id}`"
            alt=""
            width="96"
            height="96"
          />
          <UiAvatar v-else :name="fullName(profile)" :size="96" />
          <div class="profile-avatar-actions">
            <FormField v-slot="{ id, a11y }" :label="$t('profile.avatarHint')">
              <input
                :id="id"
                v-bind="a11y"
                type="file"
                accept="image/png,image/jpeg,image/webp"
                @change="setAvatar"
              />
            </FormField>
            <button
              v-if="profile.avatar"
              type="button"
              data-variant="tertiary"
              :disabled="pending"
              :aria-busy="pending || undefined"
              @click="clearAvatar"
            >
              {{ $t("profile.removeAvatar") }}
            </button>
          </div>
        </div>
      </section>

      <section class="panel" aria-labelledby="perfil-nombre">
        <h2 id="perfil-nombre">{{ $t("profile.names") }}</h2>
        <UiAlert v-if="!profile.canEditName" tone="info">{{ $t("profile.nameLocked") }}</UiAlert>
        <form @submit.prevent="saveNames">
          <div class="form-grid">
            <FormField
              v-slot="{ id, a11y }"
              :label="$t('protocolo.name')"
              :errors="fieldErrors.name"
            >
              <input
                :id="id"
                v-bind="a11y"
                v-model="names.name"
                :disabled="!profile.canEditName"
                required
              />
            </FormField>
            <FormField
              v-slot="{ id, a11y }"
              :label="$t('protocolo.lastName')"
              :errors="fieldErrors.lastName"
            >
              <input
                :id="id"
                v-bind="a11y"
                v-model="names.lastName"
                :disabled="!profile.canEditName"
                required
              />
            </FormField>
            <FormField v-slot="{ id, a11y }" :label="$t('protocolo.secondLastName')">
              <input
                :id="id"
                v-bind="a11y"
                v-model="names.secondLastName"
                :disabled="!profile.canEditName"
              />
            </FormField>
          </div>
          <button
            v-if="profile.canEditName"
            type="submit"
            :disabled="pending"
            :aria-busy="pending || undefined"
          >
            {{ $t("common.save") }}
          </button>
        </form>
      </section>

      <section class="panel" aria-labelledby="perfil-correos">
        <h2 id="perfil-correos">{{ $t("profile.emails") }}</h2>
        <p>{{ $t("profile.publicHint") }}</p>
        <form @submit.prevent="saveList('emails', emails)">
          <fieldset v-for="(e, i) in emails" :key="e.id ?? i" class="contact-row">
            <legend>{{ $t("protocolo.email") }} {{ i + 1 }}</legend>
            <div class="form-grid">
              <FormField v-slot="{ id, a11y }" :label="$t('protocolo.email')">
                <input
                  :id="id"
                  v-bind="a11y"
                  v-model="e.email"
                  type="email"
                  autocomplete="email"
                  required
                />
              </FormField>
              <FormField v-slot="{ id, a11y }" :label="$t('profile.label')">
                <input :id="id" v-bind="a11y" v-model="e.label" required />
              </FormField>
            </div>
            <div class="contact-row-options">
              <label class="check">
                <input
                  type="radio"
                  name="email-primary"
                  :checked="e.isPrimary"
                  @change="setPrimary(emails, i)"
                />
                <span>{{ $t("profile.primary") }}</span>
              </label>
              <label class="check">
                <input v-model="e.isPublic" type="checkbox" />
                <span>{{ $t("profile.public") }}</span>
              </label>
              <button type="button" data-variant="danger-quiet" @click="emails.splice(i, 1)">
                {{ $t("common.delete") }}
                <span class="sr-only">{{ $t("protocolo.email") }} {{ i + 1 }}</span>
              </button>
            </div>
          </fieldset>
          <div class="form-actions">
            <button
              type="button"
              @click="
                emails.push({ email: '', label: '', isPrimary: !emails.length, isPublic: true })
              "
            >
              {{ $t("profile.add") }}
            </button>
            <button type="submit" :disabled="pending" :aria-busy="pending || undefined">
              {{ $t("common.save") }}
            </button>
          </div>
        </form>
      </section>

      <section class="panel" aria-labelledby="perfil-telefonos">
        <h2 id="perfil-telefonos">{{ $t("profile.phones") }}</h2>
        <form @submit.prevent="saveList('phones', phones)">
          <fieldset v-for="(e, i) in phones" :key="e.id ?? i" class="contact-row">
            <legend>{{ $t("protocolo.phone") }} {{ i + 1 }}</legend>
            <div class="form-grid">
              <FormField v-slot="{ id, a11y }" :label="$t('protocolo.phone')">
                <input
                  :id="id"
                  v-bind="a11y"
                  v-model="e.phone"
                  type="tel"
                  autocomplete="tel"
                  required
                />
              </FormField>
              <FormField v-slot="{ id, a11y }" :label="$t('profile.label')">
                <input :id="id" v-bind="a11y" v-model="e.label" required />
              </FormField>
            </div>
            <div class="contact-row-options">
              <label class="check">
                <input
                  type="radio"
                  name="phone-primary"
                  :checked="e.isPrimary"
                  @change="setPrimary(phones, i)"
                />
                <span>{{ $t("profile.primary") }}</span>
              </label>
              <label class="check">
                <input v-model="e.isPublic" type="checkbox" />
                <span>{{ $t("profile.public") }}</span>
              </label>
              <button type="button" data-variant="danger-quiet" @click="phones.splice(i, 1)">
                {{ $t("common.delete") }}
                <span class="sr-only">{{ $t("protocolo.phone") }} {{ i + 1 }}</span>
              </button>
            </div>
          </fieldset>
          <div class="form-actions">
            <button
              type="button"
              @click="
                phones.push({ phone: '', label: '', isPrimary: !phones.length, isPublic: true })
              "
            >
              {{ $t("profile.add") }}
            </button>
            <button type="submit" :disabled="pending" :aria-busy="pending || undefined">
              {{ $t("common.save") }}
            </button>
          </div>
        </form>
      </section>

      <section class="panel" aria-labelledby="perfil-enlaces">
        <h2 id="perfil-enlaces">{{ $t("profile.socials") }}</h2>
        <form @submit.prevent="saveList('socials', socials)">
          <fieldset v-for="(e, i) in socials" :key="e.id ?? i" class="contact-row">
            <legend>{{ $t("profile.url") }} {{ i + 1 }}</legend>
            <div class="form-grid">
              <FormField v-slot="{ id, a11y }" :label="$t('profile.url')">
                <input
                  :id="id"
                  v-bind="a11y"
                  v-model="e.url"
                  type="url"
                  autocomplete="url"
                  required
                />
              </FormField>
              <FormField v-slot="{ id, a11y }" :label="$t('profile.label')">
                <input :id="id" v-bind="a11y" v-model="e.label" required />
              </FormField>
            </div>
            <div class="contact-row-options">
              <label class="check">
                <input v-model="e.isPublic" type="checkbox" />
                <span>{{ $t("profile.public") }}</span>
              </label>
              <button type="button" data-variant="danger-quiet" @click="socials.splice(i, 1)">
                {{ $t("common.delete") }}
                <span class="sr-only">{{ $t("profile.url") }} {{ i + 1 }}</span>
              </button>
            </div>
          </fieldset>
          <div class="form-actions">
            <button type="button" @click="socials.push({ url: '', label: '', isPublic: true })">
              {{ $t("profile.add") }}
            </button>
            <button type="submit" :disabled="pending" :aria-busy="pending || undefined">
              {{ $t("common.save") }}
            </button>
          </div>
        </form>
      </section>
    </template>
  </PageSection>
</template>
