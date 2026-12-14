# Button (and link-as-button)

**Purpose.** Trigger an action or submit a form. 134 buttons in the app: the system must make the
primary action obvious and destructive actions unmistakable.

## Anatomy

`[icon?] label [icon?]`. Label is Montserrat 600 15 px, `letter-spacing` 0.01em, sentence case,
verb first. Icon 20 px (24 px in icon-only), gap 8 px.

## Variants

| Variant   | Hook                               | Look                                              | Use                                               |
| --------- | ---------------------------------- | ------------------------------------------------- | ------------------------------------------------- |
| Primary   | `button[type="submit"]`, `.button` | `action` fill, white text                         | The one main action of a form or view             |
| Secondary | plain `<button>` (default)         | white fill, 1.5 px `action` border, `action` text | Other actions                                     |
| Tertiary  | `data-variant="tertiary"`          | no border, transparent, `action` text             | Cancel in forms, "Ver más", toolbar actions       |
| Danger    | `data-variant="danger"`            | `danger-solid` fill, white text                   | Delete, disable account, reject, leave, unpublish |
| Icon only | any variant + `aria-label`         | square 44 px, 24 px icon                          | Row menus, close buttons                          |

At most one primary per view region. Danger is never the default or first-focused action in a
dialog.

## Sizes

| Size    | Height                                                | When                                              |
| ------- | ----------------------------------------------------- | ------------------------------------------------- |
| Default | `--control-h` (44 roomy, 36 compact on fine pointers) | Everything                                        |
| Small   | `--control-h` − 8 px (min 32)                         | Inside table cells (`td button`, already in base) |
| Large   | 52 px                                                 | Auth card submit only (`w-full`)                  |

Minimum width = height (square when icon only). Horizontal padding 20 px.

## States

| State         | Primary                                                                                                     | Secondary                                       | Tertiary                   | Danger                      |
| ------------- | ----------------------------------------------------------------------------------------------------------- | ----------------------------------------------- | -------------------------- | --------------------------- |
| Hover         | `action-hover` fill                                                                                         | `surface-action-soft` fill, `action-hover` text | `surface-action-soft` fill | `danger-solid-hover` fill   |
| Pressed       | `action-active`                                                                                             | `blue-100` fill                                 | `blue-100` fill            | `danger-solid-hover`, inset |
| Focus-visible | 3 px `focus` ring, 2 px offset (white ring on teal surfaces)                                                | same                                            | same                       | same                        |
| Disabled      | `surface-sunken` fill, `fg-muted` text, `neutral-300` border, `cursor: not-allowed`                         | same                                            | text `fg-muted`            | same                        |
| Loading       | disabled look + 16 px spinner replaces the icon (or appears left of label); label stays; `aria-busy="true"` | same                                            | same                       | same                        |

Disabled buttons that the user needs to understand (e.g. "Finalizar" before all grades are set)
need a visible reason in text next to them; do not rely on the disabled look.

## Tokens used

`action`, `action-hover`, `action-active`, `surface`, `surface-action-soft`, `surface-sunken`,
`danger-solid`, `danger-solid-hover`, `fg-muted`, `focus`, `radius-md`, `font-display`,
`--control-h`, `--duration-fast`.

## Accessibility

- Contrast: white on `action` 6.4:1, on `danger-solid` 5.1:1; secondary text `action` on white 6.4:1.
- Always `type="button"` or `type="submit"`; icon-only buttons need `aria-label` (include the object:
  "Acciones de Ana Bauq").
- Loading keeps the accessible name; announce completion via the existing status/toast.
- Link styled as button: use `<NuxtLink class="button">`; it navigates, so it is not a `<button>`.
- Target ≥ 44 px on touch (guaranteed by density rule), ≥ 36 px compact.

## Responsive

Buttons keep size. In forms on < 640 px, the primary action goes full width; button rows wrap with
12 px gap, primary first in DOM order only when it is also first visually (keep DOM = visual order).

## Example

```html
<div class="flex flex-wrap items-center justify-end gap-3">
  <button type="button" data-variant="tertiary">Cancelar</button>
  <button type="button">Guardar borrador</button>
  <button type="submit">Enviar protocolo</button>
</div>
<button type="button" data-variant="danger">Eliminar usuario</button>
<button type="submit" disabled aria-busy="true">Guardando…</button>
```
