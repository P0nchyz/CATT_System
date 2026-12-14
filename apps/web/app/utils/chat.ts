type Msg = { id: string; authorId: string; createdAt: string };

export type ChatGroup<T extends Msg> = {
  key: string;
  authorId: string;
  /** Local day (`YYYY-MM-DD`) of the group's first message. */
  day: string;
  /** True when this group starts a new day (a separator is drawn above it). */
  newDay: boolean;
  messages: T[];
};

const GAP_MS = 5 * 60 * 1000;
/** Local calendar day of an instant, `YYYY-MM-DD` (viewer's time zone). */
export const localDay = (iso: string) => {
  const d = new Date(iso);
  const p = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
};

/** Consecutive messages of one author within five minutes of each other, split at day changes. */
export function groupMessages<T extends Msg>(items: T[]): ChatGroup<T>[] {
  const groups: ChatGroup<T>[] = [];
  for (const m of items) {
    const day = localDay(m.createdAt);
    const last = groups.at(-1);
    const prev = last?.messages.at(-1);
    if (
      last &&
      prev &&
      last.authorId === m.authorId &&
      last.day === day &&
      new Date(m.createdAt).getTime() - new Date(prev.createdAt).getTime() < GAP_MS
    ) {
      last.messages.push(m);
    } else {
      groups.push({
        key: m.id,
        authorId: m.authorId,
        day,
        newDay: !last || last.day !== day,
        messages: [m],
      });
    }
  }
  return groups;
}

/** `today`, `yesterday` or the date, for a day separator. */
export function chatDayLabel(day: string): { kind: "today" | "yesterday" | "date"; day: string } {
  const now = localDay(new Date().toISOString());
  const yesterday = localDay(new Date(Date.now() - 86_400_000).toISOString());
  if (day === now) return { kind: "today", day };
  if (day === yesterday) return { kind: "yesterday", day };
  return { kind: "date", day };
}

/** `14:30` of an instant in the viewer's time zone. */
export const formatTime = (iso: string) =>
  new Intl.DateTimeFormat("es-MX", { hour: "2-digit", minute: "2-digit", hour12: false }).format(
    new Date(iso),
  );
