<script setup lang="ts">
/**
 * Month calendar. Presentational: the page passes `items` (already merged from periods, events and
 * meetings); month navigation and the selected day are internal. Dates are ISO `YYYY-MM-DD`.
 * Spec: docs/design/components/calendar.md
 */
export type CalendarItem = {
  id: string;
  /** `YYYY-MM-DD`; with `endsOn` the item spans every day in between. */
  startsOn: string;
  endsOn?: string;
  title: string;
  kind: "period" | "informational" | "registration" | "holiday" | "meeting";
  /** `14:30`, meetings only. */
  time?: string;
  to?: string;
};

const props = defineProps<{ items: CalendarItem[]; today?: string; initial?: string }>();
const { clock } = useClock();
// The system date (possibly simulated) unless the page passes one.
const todayIso = computed(
  () => props.today ?? clock.value?.today ?? new Date().toISOString().slice(0, 10),
);
const { t, locale } = useI18n();

const pad = (n: number) => String(n).padStart(2, "0");
const iso = (y: number, m: number, d: number) => `${y}-${pad(m + 1)}-${pad(d)}`;
const parse = (s: string) => ({ y: +s.slice(0, 4), m: +s.slice(5, 7) - 1, d: +s.slice(8, 10) });

const start = parse(props.initial ?? todayIso.value);
const year = ref(start.y);
const month = ref(start.m);
const selected = ref(props.initial ?? todayIso.value);
const focused = ref(selected.value);

const fmt = (o: Intl.DateTimeFormatOptions, s: string) => {
  const { y, m, d } = parse(s);
  return new Intl.DateTimeFormat(locale.value === "es" ? "es-MX" : locale.value, {
    ...o,
    timeZone: "UTC",
  }).format(new Date(Date.UTC(y, m, d)));
};

const title = computed(() =>
  fmt({ month: "long", year: "numeric" }, iso(year.value, month.value, 1)),
);
const weekdays = computed(() => {
  // Sunday first (es-MX). 2026-01-04 is a Sunday.
  return Array.from({ length: 7 }, (_, i) => ({
    long: fmt({ weekday: "long" }, iso(2026, 0, 4 + i)),
    short: fmt({ weekday: "short" }, iso(2026, 0, 4 + i)).replace(".", ""),
  }));
});

const MAX_LANES = 2;
type Band = {
  id: string;
  kind: CalendarItem["kind"];
  title: string;
  /** Where this day sits in the whole range. */
  pos: "start" | "mid" | "end" | "only";
  /** First cell of a week row that is not the range's start: shows a continuation mark. */
  cont: boolean;
};
type Day = {
  date: string;
  day: number;
  inMonth: boolean;
  items: CalendarItem[];
  /** One entry per lane (null = empty lane), same length for the whole week row. */
  bands: (Band | null)[];
  hiddenRanges: number;
  /** One-day items: dots on phones, chips on desktop. */
  singles: CalendarItem[];
};
const isRange = (it: CalendarItem) => !!it.endsOn && it.endsOn > it.startsOn;
const weeks = computed<Day[][]>(() => {
  const first = new Date(Date.UTC(year.value, month.value, 1));
  const lead = first.getUTCDay();
  const total =
    Math.ceil((lead + new Date(Date.UTC(year.value, month.value + 1, 0)).getUTCDate()) / 7) * 7;
  const days: Omit<Day, "bands" | "hiddenRanges" | "singles">[] = [];
  for (let i = 0; i < total; i++) {
    const dt = new Date(Date.UTC(year.value, month.value, 1 - lead + i));
    const date = iso(dt.getUTCFullYear(), dt.getUTCMonth(), dt.getUTCDate());
    days.push({
      date,
      day: dt.getUTCDate(),
      inMonth: dt.getUTCMonth() === month.value,
      items: props.items.filter((it) => it.startsOn <= date && date <= (it.endsOn ?? it.startsOn)),
    });
  }
  const ranges = props.items.filter(isRange);
  const result: Day[][] = [];
  for (let w = 0; w < days.length / 7; w++) {
    const row = days.slice(w * 7, w * 7 + 7);
    const rowStart = row[0]!.date;
    const rowEnd = row[6]!.date;
    // Longest first within the same start keeps big spans in the first lane.
    const here = ranges
      .filter((r) => r.startsOn <= rowEnd && r.endsOn! >= rowStart)
      .sort((a, b) => a.startsOn.localeCompare(b.startsOn) || b.endsOn!.localeCompare(a.endsOn!));
    const laneEnds: string[] = [];
    const laneOf = new Map<string, number>();
    for (const r of here) {
      const from = r.startsOn < rowStart ? rowStart : r.startsOn;
      let lane = laneEnds.findIndex((e) => e < from);
      if (lane < 0) lane = laneEnds.length;
      laneEnds[lane] = r.endsOn! > rowEnd ? rowEnd : r.endsOn!;
      laneOf.set(r.id, lane);
    }
    const lanes = Math.min(laneEnds.length, MAX_LANES);
    result.push(
      row.map((d, col) => {
        const bands: (Band | null)[] = Array.from({ length: lanes }, () => null);
        let hidden = 0;
        for (const r of here) {
          if (!(r.startsOn <= d.date && d.date <= r.endsOn!)) continue;
          const lane = laneOf.get(r.id)!;
          if (lane >= MAX_LANES) {
            hidden++;
            continue;
          }
          const isStart = d.date === r.startsOn;
          const isEnd = d.date === r.endsOn;
          bands[lane] = {
            id: r.id,
            kind: r.kind,
            title: r.title,
            pos: isStart ? "start" : isEnd ? "end" : "mid",
            cont: col === 0 && !isStart,
          };
        }
        return {
          ...d,
          bands,
          hiddenRanges: hidden,
          singles: d.items.filter((it) => !isRange(it)),
        };
      }),
    );
  }
  return result;
});

const order: Record<CalendarItem["kind"], number> = {
  holiday: 0,
  registration: 1,
  meeting: 2,
  informational: 3,
  period: 4,
};
const sorted = (items: CalendarItem[]) =>
  [...items].sort(
    (a, b) => order[a.kind] - order[b.kind] || (a.time ?? "").localeCompare(b.time ?? ""),
  );
const selectedItems = computed(() => {
  const d = weeks.value.flat().find((x) => x.date === selected.value);
  return sorted(
    d?.items ??
      props.items.filter(
        (it) => it.startsOn <= selected.value && selected.value <= (it.endsOn ?? it.startsOn),
      ),
  );
});

function go(delta: number) {
  const dt = new Date(Date.UTC(year.value, month.value + delta, 1));
  year.value = dt.getUTCFullYear();
  month.value = dt.getUTCMonth();
  focused.value = iso(year.value, month.value, 1);
}
function goToday() {
  const p = parse(todayIso.value);
  year.value = p.y;
  month.value = p.m;
  selected.value = focused.value = todayIso.value;
}

const grid = ref<HTMLElement>();
function move(days: number) {
  const p = parse(focused.value);
  const dt = new Date(Date.UTC(p.y, p.m, p.d + days));
  focused.value = iso(dt.getUTCFullYear(), dt.getUTCMonth(), dt.getUTCDate());
  year.value = dt.getUTCFullYear();
  month.value = dt.getUTCMonth();
  nextTick(() => grid.value?.querySelector<HTMLElement>(`[data-date="${focused.value}"]`)?.focus());
}
function onKey(e: KeyboardEvent) {
  const map: Record<string, number> = { ArrowLeft: -1, ArrowRight: 1, ArrowUp: -7, ArrowDown: 7 };
  if (e.key in map) {
    e.preventDefault();
    move(map[e.key]!);
  } else if (e.key === "PageDown" || e.key === "PageUp") {
    e.preventDefault();
    const p = parse(focused.value);
    const dt = new Date(Date.UTC(p.y, p.m + (e.key === "PageDown" ? 1 : -1), p.d));
    move(Math.round((dt.getTime() - Date.UTC(p.y, p.m, p.d)) / 86400000));
  }
}

const label = (d: Day) => {
  const n = d.items.length;
  const base = fmt({ day: "numeric", month: "long", year: "numeric" }, d.date);
  const edges = d.items.flatMap((it) => [
    ...(isRange(it) && it.startsOn === d.date ? [t("calendarUi.starts", { title: it.title })] : []),
    ...(isRange(it) && it.endsOn === d.date ? [t("calendarUi.ends", { title: it.title })] : []),
  ]);
  return [n ? `${base}, ${t("calendarUi.count", { n }, n)}` : base, ...edges].join(". ");
};
const kindIcon: Record<CalendarItem["kind"], string> = {
  period: "calendar-dots",
  informational: "info",
  registration: "clipboard-text",
  holiday: "prohibit",
  meeting: "users",
};
</script>

<template>
  <div class="ui-cal">
    <div class="ui-cal-bar">
      <h2 class="ui-cal-title" aria-live="polite">{{ title }}</h2>
      <div class="ui-cal-nav">
        <button
          type="button"
          data-variant="tertiary"
          :aria-label="$t('calendarUi.prev')"
          @click="go(-1)"
        >
          <UiIcon name="caret-down" class="ui-cal-prev" />
        </button>
        <button type="button" @click="goToday">{{ $t("calendarUi.today") }}</button>
        <button
          type="button"
          data-variant="tertiary"
          :aria-label="$t('calendarUi.next')"
          @click="go(1)"
        >
          <UiIcon name="caret-down" class="ui-cal-next" />
        </button>
      </div>
    </div>

    <div ref="grid" class="ui-cal-grid" role="grid" :aria-label="title" @keydown="onKey">
      <div class="ui-cal-row ui-cal-head" role="row">
        <div v-for="w in weekdays" :key="w.long" role="columnheader" :aria-label="w.long">
          <span aria-hidden="true">{{ w.short }}</span>
        </div>
      </div>
      <div v-for="(week, wi) in weeks" :key="wi" class="ui-cal-row" role="row">
        <div
          v-for="d in week"
          :key="d.date"
          role="gridcell"
          class="ui-cal-cell"
          :data-outside="d.inMonth ? undefined : ''"
          :data-today="d.date === todayIso ? '' : undefined"
          :data-selected="d.date === selected ? '' : undefined"
          :aria-selected="d.date === selected"
          :style="{ '--lanes': d.bands.length }"
        >
          <button
            type="button"
            class="ui-cal-day"
            :data-date="d.date"
            :tabindex="d.date === focused ? 0 : -1"
            :aria-label="label(d)"
            :aria-current="d.date === todayIso ? 'date' : undefined"
            @click="selected = focused = d.date"
          >
            <span class="ui-cal-num" aria-hidden="true">{{ d.day }}</span>
            <span class="ui-cal-marks" aria-hidden="true">
              <span
                v-for="it in sorted(d.singles).slice(0, 3)"
                :key="it.id"
                class="ui-cal-dot"
                :data-kind="it.kind"
              />
            </span>
            <span class="ui-cal-titles" aria-hidden="true">
              <span
                v-for="it in sorted(d.singles).slice(0, 2)"
                :key="it.id"
                class="ui-cal-chip"
                :data-kind="it.kind"
                >{{ it.title }}</span
              >
              <span v-if="d.singles.length > 2" class="ui-cal-more"
                >+{{ d.singles.length - 2 }}</span
              >
              <span v-if="d.hiddenRanges" class="ui-cal-more">+{{ d.hiddenRanges }}</span>
            </span>
          </button>
          <div v-if="d.bands.length" class="ui-cal-bands" aria-hidden="true">
            <span
              v-for="(b, li) in d.bands"
              :key="li"
              class="ui-cal-band"
              :data-kind="b?.kind"
              :data-pos="b?.pos"
              :data-cont="b?.cont ? '' : undefined"
              :data-empty="b ? undefined : ''"
            >
              <template v-if="b?.pos === 'start'">{{ b.title }}</template>
              <template v-else-if="b?.pos === 'end'">{{ $t("calendarUi.end") }}</template>
            </span>
          </div>
        </div>
      </div>
    </div>

    <ul class="ui-cal-legend" :aria-label="$t('calendarUi.legend')">
      <li
        v-for="k in ['period', 'registration', 'holiday', 'informational', 'meeting'] as const"
        :key="k"
      >
        <span class="ui-cal-dot" :data-kind="k" aria-hidden="true" />
        {{ $t(`calendarUi.kinds.${k}`) }}
      </li>
    </ul>

    <section
      class="ui-cal-day-panel"
      aria-live="polite"
      :aria-label="fmt({ day: 'numeric', month: 'long' }, selected)"
    >
      <h3>
        {{ fmt({ weekday: "long", day: "numeric", month: "long", year: "numeric" }, selected) }}
      </h3>
      <p v-if="!selectedItems.length" class="ui-cal-none">{{ $t("calendarUi.none") }}</p>
      <ul v-else>
        <li v-for="it in selectedItems" :key="it.id" :data-kind="it.kind">
          <UiIcon :name="kindIcon[it.kind]" />
          <div>
            <p class="ui-cal-item-title">
              <NuxtLink v-if="it.to" :to="it.to">{{ it.title }}</NuxtLink>
              <template v-else>{{ it.title }}</template>
            </p>
            <small
              >{{ $t(`calendarUi.kinds.${it.kind}`)
              }}<template v-if="it.time"> · {{ it.time }}</template
              ><template v-if="it.endsOn && it.endsOn !== it.startsOn">
                · {{ fmt({ day: "numeric", month: "short" }, it.startsOn) }} –
                {{ fmt({ day: "numeric", month: "short" }, it.endsOn) }}</template
              ></small
            >
          </div>
        </li>
      </ul>
    </section>
  </div>
</template>
