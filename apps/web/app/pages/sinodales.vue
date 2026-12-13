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
    <p v-if="message" role="alert">{{ message }}</p>
    <p v-if="!queue?.items.length">{{ $t("sinodales.none") }}</p>
    <ul v-else>
      <li v-for="i in queue.items" :key="key(i)">
        <NuxtLink
          v-if="i.isJefe || i.volunteered || i.isSinodal"
          :to="`/protocolos/${i.protocoloId}`"
        >
          {{ i.publicId ?? i.title }}
        </NuxtLink>
        <template v-else>{{ i.publicId ?? i.title }}</template>
        · {{ $t("protocolo.slot", { n: i.slot }) }} · {{ i.academia.nombre }}
        <template v-if="i.sinodal"> — <PersonLink :person="i.sinodal" /></template>
        <template v-else-if="i.published"> — {{ $t("protocolo.published") }}</template>
        <template v-if="i.dueDate">
          · {{ $t("protocolo.due") }} {{ i.dueDate }}
          <strong v-if="i.overdue"> {{ $t("protocolo.overdue") }}</strong>
          <template v-else-if="i.evaluated"> ({{ $t("protocolo.evaluated") }})</template>
        </template>

        <strong v-if="i.canEvaluate"> {{ $t("sinodales.toEvaluate") }}</strong>

        <!-- Volunteer side -->
        <template v-if="!i.isJefe">
          <button
            v-if="i.canVolunteer"
            type="button"
            :disabled="pending"
            @click="act(i, 'volunteer')"
          >
            {{ $t("sinodales.volunteer") }}
          </button>
          <button
            v-if="i.volunteered"
            type="button"
            :disabled="pending"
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
              @click="act(i, 'publish')"
            >
              {{ $t("sinodales.publish") }}
            </button>
            <button v-else type="button" :disabled="pending" @click="act(i, 'unpublish')">
              {{ $t("sinodales.unpublish") }}
            </button>
            <ul v-if="i.volunteers.length">
              <li v-for="v in i.volunteers" :key="v.userId">
                <PersonLink :person="v" />
                <button
                  type="button"
                  :disabled="pending"
                  @click="act(i, 'assign', 'POST', { profesorId: v.userId })"
                >
                  {{ $t("sinodales.choose") }}
                </button>
              </li>
            </ul>
            <FormField v-slot="{ id }" :label="$t('sinodales.assignMember')">
              <select :id="id" v-model="chosen[key(i)]">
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
            @click="act(i, 'unassign')"
          >
            {{ $t("protocolo.unassign") }}
          </button>
        </template>
      </li>
    </ul>
  </PageSection>
</template>
