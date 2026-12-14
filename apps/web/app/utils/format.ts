const date = new Intl.DateTimeFormat("es-MX", {
  day: "numeric",
  month: "short",
  year: "numeric",
  timeZone: "UTC",
});
const dateTime = new Intl.DateTimeFormat("es-MX", {
  day: "numeric",
  month: "short",
  year: "numeric",
  hour: "2-digit",
  minute: "2-digit",
  hour12: false,
});

/** A calendar day (`2026-03-02`) as `2 mar 2026`. Days have no time zone, so none is applied. */
export const formatDate = (day: string) => date.format(new Date(`${day}T00:00:00Z`));

/** An instant (ISO timestamp) as `2 mar 2026, 14:30` in the viewer's time zone. */
export const formatDateTime = (iso: string) => dateTime.format(new Date(iso));
