<script setup lang="ts">
import type { CanalItem, Meeting } from "@CATT_System/contracts";
import { ATTENDANCE_STATUSES, CANAL_ROLES } from "@CATT_System/contracts";

const props = defineProps<{ item: CanalItem; meeting: Meeting; base: string; open: boolean }>();
const emit = defineEmits<{ changed: [] }>();

const api = useApi();
const { pending, message, run } = useSubmit();
const url = computed(() => `${props.base}/items/${props.item.id}`);

// ---- the author changes day, time or place
const edit = reactive({ heldOn: "", heldAt: "", place: "", invitedRoles: [] as string[] });
watchEffect(() => {
  Object.assign(edit, {
    heldOn: props.meeting.heldOn,
    heldAt: props.meeting.heldAt,
    place: props.meeting.place,
    invitedRoles: [...props.meeting.invitedRoles],
  });
});
async function save() {
  if (await run(() => api(url.value, { method: "PATCH", body: { ...edit } }))) emit("changed");
}

// ---- the invitee answers
async function rsvp(willAttend: boolean) {
  const body = { willAttend };
  if (await run(() => api(`${url.value}/rsvp`, { method: "PUT", body }))) emit("changed");
}

// ---- attendance
const marks = reactive<Record<string, string>>({});
watchEffect(() => {
  for (const a of props.meeting.attendance) marks[a.person.userId] = a.status ?? "";
});
async function mark() {
  const body = {
    marks: Object.entries(marks)
      .filter(([, status]) => status)
      .map(([userId, status]) => ({ userId, status })),
  };
  if (body.marks.length === 0) return;
  if (await run(() => api(`${url.value}/attendance`, { method: "PUT", body }))) emit("changed");
}
</script>

<template>
  <section>
    <h4>{{ $t("canal.meeting") }}</h4>
    <p>
      {{ meeting.heldOn }} · {{ meeting.heldAt }}
      <template v-if="meeting.place"> · {{ meeting.place }}</template>
    </p>
    <p>
      {{ $t("canal.invited") }}:
      {{ meeting.invitedRoles.map((r) => $t(`canal.roles.${r}`)).join(", ") }}
    </p>
    <UiAlert v-if="message" tone="danger">{{ message }}</UiAlert>

    <p v-if="meeting.canRsvp">
      {{ $t("canal.willAttend") }}:
      <button
        type="button"
        :disabled="pending"
        :aria-busy="pending || undefined"
        @click="rsvp(true)"
      >
        {{ $t("common.yes") }}
      </button>
      <button
        type="button"
        :disabled="pending"
        :aria-busy="pending || undefined"
        @click="rsvp(false)"
      >
        {{ $t("common.no") }}
      </button>
      <template v-if="!item.mine && meeting.attendance[0]">
        ·
        {{
          meeting.attendance[0].willAttend === null
            ? $t("canal.notAnswered")
            : meeting.attendance[0].willAttend
              ? $t("canal.willYes")
              : $t("canal.willNo")
        }}
      </template>
    </p>

    <form v-if="item.mine && open" @submit.prevent="save">
      <input v-model="edit.heldOn" type="date" required :aria-label="$t('canal.heldOn')" />
      <input v-model="edit.heldAt" type="time" required :aria-label="$t('canal.heldAt')" />
      <input v-model="edit.place" maxlength="200" :aria-label="$t('canal.place')" />
      <fieldset>
        <legend>{{ $t("canal.invited") }}</legend>
        <label v-for="r in CANAL_ROLES" :key="r">
          <input v-model="edit.invitedRoles" type="checkbox" :value="r" />
          {{ $t(`canal.roles.${r}`) }}
        </label>
      </fieldset>
      <button type="submit" :disabled="pending" :aria-busy="pending || undefined">
        {{ $t("common.save") }}
      </button>
    </form>

    <template v-if="meeting.attendance.length">
      <h5>{{ $t("canal.attendance") }}</h5>
      <form v-if="meeting.canMark" @submit.prevent="mark">
        <p v-for="a in meeting.attendance" :key="a.person.userId">
          <label>
            <PersonLink :person="a.person" /> ({{ $t(`canal.roles.${a.role}`) }})
            <template v-if="a.willAttend !== null">
              · {{ a.willAttend ? $t("canal.willYes") : $t("canal.willNo") }}
            </template>
            <select v-model="marks[a.person.userId]">
              <option value="">—</option>
              <option v-for="s in ATTENDANCE_STATUSES" :key="s" :value="s">
                {{ $t(`canal.attendanceStatus.${s}`) }}
              </option>
            </select>
          </label>
        </p>
        <button type="submit" :disabled="pending" :aria-busy="pending || undefined">
          {{ $t("canal.saveAttendance") }}
        </button>
      </form>
      <ul v-else>
        <li v-for="a in meeting.attendance" :key="a.person.userId">
          <PersonLink :person="a.person" />
          <template v-if="a.willAttend !== null">
            ({{ a.willAttend ? $t("canal.willYes") : $t("canal.willNo") }})
          </template>
          :
          {{ a.status ? $t(`canal.attendanceStatus.${a.status}`) : $t("canal.notMarked") }}
        </li>
      </ul>
    </template>
  </section>
</template>
