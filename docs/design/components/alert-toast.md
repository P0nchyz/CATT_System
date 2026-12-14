# Alert (inline) and Toast

**Purpose.** Separate server errors, field errors, warnings, info and success feedback, which today
all look like small red text (31 `role="alert"`, success feedback only in the profile page).

## Alert (inline)

**Anatomy.** Row: tone icon (20 px, `{tone}-icon`) · content (optional title in Montserrat 600
15 px, message in Source Sans 3 16 px, optional list or link) · optional action (tertiary button
or link) · optional dismiss (icon-only, 44 px, only for success/info).

**Look.** Fill `{tone}-bg`, text `{tone}-fg`, 1 px border `{tone}-icon`, radius `md`, padding
12 × 16 px. No side stripes: the icon and the text carry the tone.

| Tone    | Icon             | Use                                                        | Role            |
| ------- | ---------------- | ---------------------------------------------------------- | --------------- |
| danger  | `warning-circle` | Server error, form error summary, failed load              | `role="alert"`  |
| warning | `warning-circle` | Needs attention: late, channel closed notice, clock banner | `role="status"` |
| info    | `info`           | Neutral guidance, simulated clock, push blocked            | `role="status"` |
| success | `check-circle`   | Saved, sent (also as Toast)                                | `role="status"` |
| neutral | `info`           | Hints that are not warnings                                | `role="note"`   |

Field-level errors are **not** Alerts; they use the FormField error pattern.

## Toast

For short-lived success feedback after an action that does not navigate ("Cambios guardados",
"Entrega enviada").

- Position: bottom center on < 768 px (above any sticky action bar), top right under the header on
  ≥ 768 px. Width up to 24 rem. Max 3 stacked, newest on top.
- Look: `surface`, 1 px `line`, tone icon on the left (20 px), radius `lg`, `shadow-lg`, `z-(--z-toast)`.
- Behavior: success/info disappear after 6 s; pause on hover and on keyboard focus within; errors
  and warnings never auto-dismiss (use Alert instead of a toast for errors where possible).
  Dismiss button always present. Enter animation: fade and 8 px rise, 200 ms; none under
  reduced motion.
- Container: one `<div role="region" aria-label="Notificaciones del sistema">` with each toast a
  `role="status"` (polite). Do not steal focus.
- Do not use for information needed later; put it on the page too.

## States

Alert: static. Optional dismissed state removes it from DOM and returns focus to the previously
focused element only if it was inside the alert. Toast: entering, visible, paused, leaving.

## Tokens used

`success|warning|danger|info` `-bg`, `-fg`, `-icon`; `surface`, `line`, `shadow-lg`, `radius-md`,
`radius-lg`, `--z-toast`, `--duration-base`.

## Accessibility

- Contrast of `-fg` on `-bg` ≥ 5.6:1 for all tones; icons ≥ 3:1 on white.
- Meaning is conveyed by icon + text, never color alone.
- Errors use `role="alert"` (assertive) only when inserted after a user action; the same message
  present at page load uses `role="status"` or no role.
- Toast text stays readable for at least 6 s and is also available on the page (status line).

## Responsive

Alerts are full width of their container; icon stays top-aligned; action drops below the message on
< 480 px. Toasts are full width minus 16 px margins on mobile.

## Example

```html
<div
  role="alert"
  data-tone="danger"
  class="flex gap-3 rounded-md border border-danger-icon bg-danger-bg px-4 py-3 text-danger-fg"
>
  <Icon name="warning-circle" class="mt-0.5 size-5 shrink-0 text-danger-icon" aria-hidden="true" />
  <div>
    <p class="font-display text-[0.9375rem] font-semibold">Revisa los siguientes campos</p>
    <ul class="mt-1 list-disc pl-5">
      <li><a href="#correo">Correo: escribe un correo válido.</a></li>
    </ul>
  </div>
</div>
```
