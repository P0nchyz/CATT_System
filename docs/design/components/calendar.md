# Calendar (UiCalendar) and toasts

## UiCalendar

**Purpose.** Show periods, events, holidays and meetings as a month calendar instead of tables.
Component: `components/ui/UiCalendar.vue`. Presentational: the page passes `items`, month
navigation and the selected day are internal. `today` defaults to the system clock (`useClock`).

**Props.** `items: { id, startsOn, endsOn?, title, kind, time?, to? }[]` where `kind` is `period`,
`registration`, `holiday`, `informational` or `meeting`; `today?`; `initial?` (a date in the month to
open). Dates are ISO `YYYY-MM-DD`; items with `endsOn` span every day in between.

**Layout.** Sunday-first (es-MX). Below 768 px: compact grid, one coloured marker per item (max 3),
the selected day's list underneath. From 768 px: cells show up to two titles plus "+n". The legend
and the day panel always list kinds as text, so colour is never the only signal (holidays also use
a square marker).

**Keyboard.** Grid pattern with a single tab stop: arrows move by day or week, PageUp/PageDown by
month; Enter or Space selects the day. Each day button carries a full label ("14 de diciembre de
2026, 2 actividades").

**Tokens.** `teal-400` (period), `success-icon` (registration), `danger-icon` (holiday), `action`
(meeting), `warning-icon` (informational), `brand` (today, selection).

## Ranges

Items with `endsOn` after `startsOn` (periods, registration windows, multi-day events, holidays)
are drawn as bands across their days instead of per-day chips. Each week row assigns them lanes
(two visible, "+n" for more). Only the first cell of a range shows its title and only the last cell
shows "Fin"; the first cell of a later week row shows a "‹" continuation mark. Tints: period
14 % teal (context), registration 30 % green with a 1 px outline (action), informational 24 % amber,
holiday 22 % red. On phones bands are 5 px lines and the day panel gives the detail. Screen readers
get "Inicia X" / "Termina X" in the day's label.

## Toasts

`useToast()` (`composables/useToast.ts`) plus `UiToastRegion` (mounted in the layout). Success and
info disappear after 6 s and pause on hover or focus; warning and danger stay. Maximum three. Bottom
of the screen on phones, top right under the header from 768 px.

Wiring that needs the structure agent (script changes): see CHANGELOG requests 13 and 14.
