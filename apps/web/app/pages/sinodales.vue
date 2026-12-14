<script setup lang="ts">
import type { AcademiaDetail, SinodalQueue } from "@CATT_System/contracts";

definePageMeta({ types: ["profesor"] });

const api = useApi();
const { pending, message, run } = useSubmit();
const { data: queue, refresh } = await useAsyncData("sinodal-queue", () =>
  api<SinodalQueue>("/protocolos/sinodales/queue"),
);

/** Members of each academia the viewer heads, for direct assignment. */
const members = ref<Record<string, AcademiaDetail["miembros"]>>({});
watchEffect(async () => {
  for (const item of queue.value?.items ?? []) {
    if (item.isJefe && !members.value[item.academia.id]) {
      members.value[item.academia.id] = [];
      members.value[item.academia.id] = (
        await api<AcademiaDetail>(`/academias/${item.academia.id}`)
      ).miembros.filter((m) => m.status === "active");
    }
  }
});
const chosen = reactive<Record<string, string>>({});
const key = (i: { protocoloId: string; slot: number }) => `${i.protocoloId}:${i.slot}`;
const fullName = (p: { name: string; lastName: string; secondLastName: string | null }) =>
  [p.name, p.lastName, p.secondLastName].filter(Boolean).join(" ");

async function act(
  i: { protocoloId: string; slot: number },
  action: string,
  method = "POST",
  body?: object,
) {
  const res = await run(() =>
    api(`/protocolos/${i.protocoloId}/sinodales/${i.slot}/${action}`, {
      method: method as "POST",
      body,
    }),
  );
  if (res !== undefined || !message.value) await refresh();
}
useLive(["protocolos"], refresh);
</script>

<template>
  <PageSection :title="$t('sinodales.title')">
    <UiAlert v-if="message" tone="danger">{{ message }}</UiAlert>
    <UiEmptyState v-if="!queue?.items.length">{{ $t("sinodales.none") }}</UiEmptyState>
    <ul v-else class="card-list">
      <li v-for="i in queue.items" :key="key(i)" class="list-card">
        <div class="list-card-head">
          <NuxtLink
            v-if="i.isJefe || i.volunteered || i.isSinodal"
            :to="`/protocolos/${i.protocoloId}`"
            class="list-card-title"
          >
            {{ i.publicId ?? i.title }}
          </NuxtLink>
          <span v-else class="list-card-title">{{ i.publicId ?? i.title }}</span>
        </div>
        <p class="list-card-badges">
          <UiStatusBadge tone="neutral" :label="$t('protocolo.slot', { n: i.slot })" />
          <UiStatusBadge tone="info" :label="i.academia.nombre" />
          <UiStatusBadge v-if="i.canEvaluate" tone="warning" :label="$t('sinodales.toEvaluate')" />
          <UiStatusBadge
            v-if="i.published && !i.sinodal"
            tone="info"
            :label="$t('protocolo.published')"
          />
          <UiStatusBadge v-if="i.overdue" tone="danger" :label="$t('protocolo.overdue')" />
          <UiStatusBadge
            v-else-if="i.evaluated"
            tone="success"
            :label="$t('protocolo.evaluated')"
          />
        </p>
        <UiPersonRow v-if="i.sinodal" :person="i.sinodal" />
        <p v-if="i.dueDate" class="list-card-people">
          <UiIcon name="calendar-dots" />
          {{ $t("protocolo.due") }} {{ formatDate(i.dueDate) }}
        </p>

        <div class="list-card-actions">
          <!-- Volunteer side -->
          <template v-if="!i.isJefe">
            <button
              v-if="i.canVolunteer"
              type="button"
              :disabled="pending"
              :aria-busy="pending || undefined"
              @click="act(i, 'volunteer')"
            >
              {{ $t("sinodales.volunteer") }}
            </button>
            <button
              v-if="i.volunteered"
              type="button"
              :disabled="pending"
              data-variant="danger"
              :aria-busy="pending || undefined"
              @click="act(i, 'volunteer', 'DELETE')"
            >
              {{ $t("sinodales.withdraw") }}
            </button>
            <small v-if="i.atLimit && !i.volunteered">{{ $t("protocolo.full") }}</small>
          </template>

          <!-- Jefe side -->
          <template v-else>
            <template v-if="!i.sinodal">
              <button
                v-if="!i.published"
                type="button"
                :disabled="pending"
                :aria-busy="pending || undefined"
                @click="act(i, 'publish')"
              >
                {{ $t("sinodales.publish") }}
              </button>
              <button
                v-else
                type="button"
                :disabled="pending"
                data-variant="danger"
                :aria-busy="pending || undefined"
                @click="act(i, 'unpublish')"
              >
                {{ $t("sinodales.unpublish") }}
              </button>
              <ul v-if="i.volunteers.length">
                <li v-for="v in i.volunteers" :key="v.userId">
                  <PersonLink :person="v" />
                  <button
                    type="button"
                    :disabled="pending"
                    :aria-busy="pending || undefined"
                    @click="act(i, 'assign', 'POST', { profesorId: v.userId })"
                  >
                    {{ $t("sinodales.choose") }}
                  </button>
                </li>
              </ul>
              <FormField v-slot="{ id, a11y }" :label="$t('sinodales.assignMember')">
                <select :id="id" v-bind="a11y" v-model="chosen[key(i)]">
                  <option value="">—</option>
                  <option v-for="m in members[i.academia.id]" :key="m.userId" :value="m.userId">
                    {{ fullName(m) }}
                  </option>
                </select>
              </FormField>
              <button
                type="button"
                :disabled="pending || !chosen[key(i)]"
                @click="act(i, 'assign', 'POST', { profesorId: chosen[key(i)] })"
              >
                {{ $t("sinodales.assign") }}
              </button>
            </template>
            <button
              v-else-if="!i.evaluated"
              type="button"
              :disabled="pending"
              data-variant="danger"
              :aria-busy="pending || undefined"
              @click="act(i, 'unassign')"
            >
              {{ $t("protocolo.unassign") }}
            </button>
          </template>
        </div>
      </li>
    </ul>
  </PageSection>
</template>
