# StatusBadge

**Purpose.** Replace states written as plain words ("— Abierta") with one badge. There are 8
vocabularies (protocolo 14 states, group, stage, account, consulta, assignment, attendance,
sinodal slot) and zero shared styling today.

## Anatomy

`[icon 16 px] label`, pill, height 24 px, padding 2 × 10 px, Source Sans 3 600 13 px, radius `full`,
fill `{tone}-bg`, text `{tone}-fg`, icon `{tone}-icon`. Label is always text; never abbreviate.

## Tones

| Tone    | Meaning                                         | Icon             | Typical states                                     |
| ------- | ----------------------------------------------- | ---------------- | -------------------------------------------------- |
| neutral | Inactive, closed, draft, archived, not started  | none or `info`   | Borrador, Cerrada, Archivado, Sin entregar         |
| info    | In progress, scheduled, waiting on someone else | `info`           | En revisión, Programada, En curso                  |
| success | Done, approved, active, graded                  | `check-circle`   | Activo, Aprobado, Calificada, Asistió              |
| warning | Needs the viewer's attention, late, expiring    | `warning-circle` | Pendiente de tu acción, Entrega tardía, Por vencer |
| danger  | Rejected, revoked, failed, blocked              | `x-circle`       | Rechazado, Acceso revocado, No asistió             |

Rule of thumb: tone follows what the **viewer** should feel or do, not just the state name.
"Pendiente" is `warning` for the person who must act and `info` for the person waiting.

The mapping `{ state → tone, label }` per vocabulary lives in the app (structure agent), not in CSS.

## Variants

- Default (icon + label). `dot` variant (8 px dot + label, no fill) for dense lists and calendar
  rows. Dot variant uses `{tone}-icon` and `fg` text.
- Count badge (Notificaciones): not a StatusBadge; see `navigation.md`.

## States

Static. In tables the badge is not interactive. If a badge opens a filter, wrap it in a button
(not covered in v1).

## Tokens used

`success|warning|danger|info|neutral-tone` `-bg` and `-fg`, `-icon`, `radius-full`.

## Accessibility

- Text label always present: color is never the only signal.
- Icon is `aria-hidden="true"`. No tooltip is needed; if the label is shortened, the full state
  goes in a visually hidden span.
- Contrast: 5.6–7.2:1 for all tones.

## Responsive

Never wraps inside the pill (`white-space: nowrap`); in cards the badge moves under the title on
< 400 px. In stacked table rows it sits next to its column label.

## Example

```html
<span
  data-tone="success"
  class="inline-flex h-6 items-center gap-1 rounded-full bg-success-bg px-2.5 text-xs font-semibold text-success-fg"
>
  <Icon name="check-circle" class="size-4 text-success-icon" aria-hidden="true" /> Activo
</span>
```
