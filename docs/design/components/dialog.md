# Dialog (confirm and form)

**Purpose.** Replace the 9 native `confirm()` calls (delete, disable account, leave protocolo,
unpublish…) with one dialog that can list consequences, and host short forms (reject with reason,
assign director).

## Implementation note

Use the native `<dialog>` element with `showModal()`: it gives focus trapping, `Esc`, inert
background and focus return to the trigger. Style `::backdrop` with `overlay`. No dialog library.

## Anatomy

```
┌──────────────────────────────────────────────┐
│ ┌────┐  [h2 title]                         [×]│
│ │icon│  [body text]                           │
│ │rail│  [object card: avatar + name + id]     │
│ └────┘  [consequence box]                     │
│         [form fields (form dialog only)]      │
│                       [Cancelar] [Confirmar]  │
└──────────────────────────────────────────────┘
```

- **Icon rail** (≥ 640 px): 72 px wide `surface-brand` strip on the left with a 32 px white duotone
  icon (`lock-key` for access, `trash` for delete, `warning-circle` for others). On mobile it
  becomes a 56 px band on top. Decorative, `aria-hidden`.
- **Title** `h2`, Montserrat 700 24 px, `heading`. Names the action: "Revocar acceso".
- **Body** 16 px `fg`. Question in plain Spanish: "¿Deseas revocar el acceso de este usuario?"
- **Object card** (optional): avatar 48 px, name (Montserrat 600 16 px), secondary line
  (`Boleta: 2026XXXX`, `fg-muted`).
- **Consequence box**: `surface-sunken`, radius `md`, `p-3`, `warning-circle` icon in `warning-icon`
  and text. Use a list when there are several duties (disable-profesor confirmation).
- **Actions**: right-aligned, 12 px gap: Cancelar (secondary) then Confirmar (primary, or danger
  for destructive). Both min 120 px wide.
- **Close (×)**: top right, 44 px icon-only tertiary, `aria-label="Cerrar"`.

## Variants and sizes

| Variant               | Width                                                        | Confirm button                                                       |
| --------------------- | ------------------------------------------------------------ | -------------------------------------------------------------------- |
| Confirm (safe)        | `max-w-lg` (32 rem)                                          | primary                                                              |
| Confirm (destructive) | 32 rem                                                       | danger, label repeats the action ("Eliminar usuario", not "Aceptar") |
| Form                  | `max-w-xl` (36 rem); body scrolls, header and actions pinned | primary                                                              |

Radius `xl`, `shadow-dialog`, `surface`, `z-(--z-dialog)`.

## States

- **Open**: backdrop fades in, dialog fades and rises 8 px in `--duration-slow` (none under
  reduced motion). Page behind does not scroll.
- **Pending**: confirm button gets the loading state; Cancel and × stay enabled unless the action
  cannot be aborted; `Esc` ignored while pending for irreversible actions.
- **Error**: Alert (danger) above the actions; the dialog stays open.
- **Success**: closes; a toast confirms; focus returns to the trigger (or to the nearest sensible
  element if the trigger was removed, e.g. the table row).

## Tokens used

`surface`, `overlay`, `surface-brand`, `surface-sunken`, `heading`, `warning-icon`,
`radius-xl`, `shadow-dialog`, `--z-dialog`, `--duration-slow`.

## Accessibility

- `aria-labelledby` = title id; `aria-describedby` = body (and consequence) id.
- **Initial focus**: destructive → the Cancelar button; form → first field; safe confirm → the
  confirm button. Set with `autofocus` on the target.
- `Esc` closes; click on the backdrop closes only for non-destructive confirms and not for forms
  with typed data.
- Focus is trapped by `showModal()`; returns to the trigger on close.
- Do not nest dialogs. Do not auto-close.

## Responsive

< 640 px: dialog is a bottom sheet (full width, radius `xl` on top corners only, max height 90 dvh,
rail becomes top band); actions stack full width in DOM order Cancelar, Confirmar (visual order equals
DOM order).

## Example (from the draft, copy corrected)

```html
<dialog
  aria-labelledby="t"
  aria-describedby="d"
  class="w-full max-w-lg overflow-hidden rounded-xl p-0 shadow-dialog backdrop:bg-overlay"
>
  <form method="dialog" class="grid sm:grid-cols-[4.5rem_1fr]">
    <div
      class="hidden bg-surface-brand text-fg-on-brand sm:grid place-items-start justify-center pt-6"
    >
      <Icon name="lock-key" class="size-8" aria-hidden="true" />
    </div>
    <div class="p-6">
      <h2 id="t">Revocar acceso</h2>
      <p id="d" class="mt-2">¿Deseas revocar el acceso de este usuario?</p>
      <div class="mt-4 flex items-center gap-3">
        … <strong>Ana Bauq</strong> <span class="text-fg-muted">Boleta: 2026XXXX</span>
      </div>
      <p class="mt-4 flex gap-2 rounded-md bg-surface-sunken p-3">
        <Icon name="warning-circle" class="size-5 text-warning-icon" aria-hidden="true" /> El
        usuario no podrá iniciar sesión mientras el acceso esté revocado.
      </p>
      <div class="mt-6 flex justify-end gap-3">
        <button value="cancel" autofocus>Cancelar</button>
        <button type="submit" data-variant="danger" value="confirm">Revocar acceso</button>
      </div>
    </div>
  </form>
</dialog>
```
