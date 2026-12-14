import type { CanalItem } from "@CATT_System/contracts";

export type UpcomingEntry = {
  id: string;
  kind: "assignment" | "meeting";
  title: string;
  /** `YYYY-MM-DD` */
  day: string;
  time?: string;
};

/** Open assignments (not handed in) and meetings from `today` on, soonest first. */
export function upcomingItems(items: CanalItem[], limit = 5): UpcomingEntry[] {
  // The system date (possibly simulated), as the layout keeps it.
  const today =
    useState<{ today: string } | null>("clock").value?.today ??
    new Date().toISOString().slice(0, 10);
  const out: UpcomingEntry[] = [];
  for (const i of items) {
    if (i.assignment?.dueOn && i.assignment.dueOn >= today && !i.assignment.submission) {
      out.push({ id: i.id, kind: "assignment", title: i.title, day: i.assignment.dueOn });
    } else if (i.meeting && i.meeting.heldOn >= today) {
      out.push({
        id: i.id,
        kind: "meeting",
        title: i.title,
        day: i.meeting.heldOn,
        time: i.meeting.heldAt,
      });
    }
  }
  return out
    .sort((a, b) => a.day.localeCompare(b.day) || (a.time ?? "").localeCompare(b.time ?? ""))
    .slice(0, limit);
}
