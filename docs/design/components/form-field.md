# FormField and controls (Input, Select, Textarea, Checkbox, Radio, Date, File, Fieldset)

**Purpose.** 111 `FormField` uses in 25 files. One predictable pattern for label, hint, control and
errors, readable on a phone and fully associated for assistive technology.

## Anatomy (top to bottom)

1. **Label**: Source Sans 3 600 15 px, `fg`. Optional fields append ` (opcional)` in a
   `<span>` with `fg-muted` weight 400.
2. **Hint** (optional): 13 px `fg-muted`, between label and control, `id="{id}-hint"`.
3. **Control**: see below.
4. **Errors** (optional): one `<p>` per message, 15 px `danger-fg`, 500 weight, leading
   `warning-circle` icon 16 px (`danger-icon`), `id="{id}-error"`, `role="alert"` only when the
   error appears after the user acts (submit), not on initial render.

Spacing: label to control 6 px, hint 2 px under label, errors 6 px under control, between fields
`--row-gap` (20 roomy / 14 compact).

## Controls

| Control                               | Spec                                                                                                                                                                                                                                  |
| ------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Text, email, password, number, search | Height `--control-h`; padding 8 × `--control-px`; 16 px text; border 1 px `line-strong`; radius `md`; `surface` fill; width 100 %, max `container-form`.                                                                              |
| Select                                | Native `<select>`, same box; custom `caret-down` icon on the right (background image, 20 px), `padding-right` 40 px. Long option lists (people) must move to the Combobox (spec pending).                                             |
| Textarea                              | Same box, min height 96 px, vertical resize only. Optional counter below right: "120/500", `fg-muted`, becomes `danger-fg` at the limit and is announced politely.                                                                    |
| Checkbox / Radio                      | 20 px native control, `accent-color: action`. The whole row (control + label) is the target: min 44 px height, 8 px padding, hover `surface-subtle`. Group in a `<fieldset>` with `<legend>`.                                         |
| Date                                  | Native `input[type=date]`, width 12 rem, calendar icon from the browser. Do not replace with a custom picker in v1. Show format help in the hint when browsers differ ("aaaa-mm-dd").                                                 |
| File                                  | Native input with styled `::file-selector-button` (secondary button look). Selected/uploaded files are listed below as rows: file icon, name (wraps anywhere), size, "Quitar" tertiary button. Accept and size limits go in the hint. |
| Fieldset                              | Group related inputs: legend 15 px 600; no box by default. Use a bordered "sub-form" card only for sub-forms inside detail pages (1 px `line`, radius `lg`, `p-4`, title as `<legend>` or h3).                                        |

## States

| State         | Visual                                                                                       |
| ------------- | -------------------------------------------------------------------------------------------- |
| Default       | 1 px `line-strong` border                                                                    |
| Hover         | border `fg-secondary`                                                                        |
| Focus-visible | border `focus`, 3 px `focus` ring, no offset                                                 |
| Filled        | same as default                                                                              |
| Disabled      | `surface-sunken` fill, `fg-muted` text, `not-allowed`                                        |
| Read-only     | `surface-subtle` fill, normal text, no hover                                                 |
| Error         | `aria-invalid="true"`: 1 px + inset 1 px `danger-icon` border (2 px total), error text below |
| Success       | none by default (do not mark every valid field); show a toast or Alert after save            |
| Pending       | control stays editable unless the form is submitting, then `disabled` on submit button only  |

## Form-level behavior

- **Error summary**: when submit fails with more than one field error, show an `Alert` (danger)
  at the top of the form with the heading "Revisa los siguientes campos" and a list of links to
  each field (`href="#{id}"`). Move focus to the alert. Server (non-field) error: same Alert, no list.
- **Required**: not marked per field; a line at the top of long forms explains the convention.
- **Autocomplete**: set proper `autocomplete` tokens on identity fields.
- **Form width**: inputs max `container-form`; forms inside `container-narrow`.
- **Actions row**: right-aligned on ≥ 640 px (tertiary cancel, secondary, primary last), full-width
  stack on mobile. Sticky actions bar (`position: sticky; bottom: 0`, `surface` + top `line`) for
  forms longer than one screen.

## Tokens used

`line-strong`, `focus`, `surface`, `surface-sunken`, `surface-subtle`, `fg`, `fg-muted`,
`fg-placeholder`, `danger-fg`, `danger-icon`, `radius-md`, `--control-h`, `--control-px`, `--row-gap`.

## Accessibility

- Label is a real `<label for>`; placeholders are only examples, never labels, and meet 4.5:1.
- `aria-describedby="{id}-hint {id}-error"` (only ids that exist); `aria-invalid="true"` on error.
- Error text is text + icon, not color alone. Border change is a second cue.
- Group controls with fieldset/legend; radio groups are one tab stop, arrow keys inside.
- Never disable zoom; text inputs ≥ 16 px.

## Responsive

Single column on mobile. Two columns from 640 px only for natural pairs (nombre + apellidos,
fecha inicio + fecha fin) using `grid sm:grid-cols-2 gap-x-4`. File rows wrap; names break
anywhere (`overflow-wrap:anywhere`).

## Example

```html
<div class="grid gap-1.5">
  <label for="correo"
    >Correo institucional <span class="font-normal text-fg-muted">(opcional)</span></label
  >
  <p id="correo-hint" class="text-xs text-fg-muted">Usa tu correo @alumno.ipn.mx.</p>
  <input
    id="correo"
    type="email"
    autocomplete="email"
    aria-describedby="correo-hint correo-error"
    aria-invalid="true"
  />
  <p id="correo-error" role="alert" class="flex gap-1.5 text-sm font-medium text-danger-fg">
    <Icon name="warning-circle" class="size-4 text-danger-icon" aria-hidden="true" /> Escribe un
    correo válido.
  </p>
</div>
```
