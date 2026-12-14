# Table (management list: toolbar, table, row actions, paging)

**Purpose.** Ten tables, six of them admin lists with a create form above. One pattern: toolbar,
table, row actions, paging, empty and error states; usable with a keyboard and on a phone.

## Anatomy

1. **Page header** (h1) with the primary action to the right ("Registrar profesor").
2. **Toolbar**: search field (left, grows, max 28 rem, `magnifying-glass` icon, label "Buscar
   profesor" visible or `sr-only`), filters (select with label, e.g. "Estado: Todos"), result count
   ("3 resultados", `aria-live="polite"`).
3. **Table region**: `<div role="region" aria-label="Lista de profesores" tabindex="0">` with
   horizontal scroll; inside, `<table>` with `<caption class="sr-only">`.
4. **Row actions**: last column "Acciones", kebab menu button (icon `dots-three-vertical`).
5. **Footer**: "Ver más" tertiary button, centered, plus a live region ("Se cargaron 20 más").

## Visual

- Table box: `surface`, 1 px `line`, radius `lg` (wrapper `overflow: hidden`), no outer shadow.
- Header row: `teal-100` fill, `heading` text, Montserrat 600 13 px, not sticky on desktop; sticky
  (`top: var(--header-h)`) when the table is taller than one screen.
- Cells: Source Sans 3 15/22, padding `--cell-py` × `--cell-px`; 1 px `line` bottom border; last row
  no border. Row hover `surface-brand-soft`; selected row `surface-brand-soft` plus a checked checkbox in the
  first column (the checkbox, not color, is the signal).
- Numbers right-aligned with `font-variant-numeric: tabular-nums`. Names wrap; never truncate a
  person's name. Long free text clamps at 2 lines with the full text on the detail page.
- Status column uses `StatusBadge`; the draft's pale-green pill becomes `success` tone.

## Row action menu (replaces the draft's tiny menu)

- Trigger: icon-only tertiary button 44 × 44 (36 compact), `aria-haspopup="menu"`,
  `aria-expanded`, `aria-label="Acciones de {nombre}"`.
- Menu: `surface`, 1 px `line`, radius `lg`, `shadow-lg`, `z-(--z-dropdown)`, min width 13 rem,
  `role="menu"`; items `role="menuitem"` 44 px tall (36 compact), icon 20 px duotone `text-brand` +
  label Source Sans 3 16 px `fg` (the draft's 12 px faded labels are not allowed).
- Item order: Consultar (`eye`), Modificar (`pencil-simple`), Revocar acceso (`prohibit`),
  separator, Eliminar (`trash`, label and icon `danger-fg`). Destructive items always last and open
  a Dialog; never act on first click.
- Keyboard: Enter/Space/ArrowDown open and focus first item; Up/Down move, Home/End jump, Esc
  closes and returns focus to the trigger, Tab closes.
- Menu positions below, right-aligned; flips up near the viewport bottom.

## States

| State                 | Behavior                                                                                                |
| --------------------- | ------------------------------------------------------------------------------------------------------- |
| Empty                 | One cell (`colspan`), icon, "No hay profesores registrados." and the next action ("Registrar profesor") |
| Empty search          | "No encontramos resultados para «{texto}»." + "Limpiar búsqueda"                                        |
| Loading               | 5 skeleton rows (shimmer 1.2 s, static under reduced motion); region `aria-busy="true"`                 |
| Error                 | Alert (danger) in place of the table with "Reintentar" button                                           |
| Many rows             | Paging with "Ver más" (append rows, keep focus on the first new row via `tabindex="-1"`)                |
| Row with long content | wraps within the column; actions column fixed 72 px                                                     |

## Responsive

- **≥ 768 px:** full table. Compact density for staff lists (`data-density="compact"`).
- **< 768 px, up to 8 columns:** the region scrolls horizontally and the **first column is sticky**
  (`position: sticky; left: 0; background: surface; box-shadow` 1 px right `line`), actions column
  sticky right. Visible scrollbar thumb or a fade hint on the edge.
- **< 768 px, simple lists (≤ 4 columns, e.g. notifications, agenda):** stacked rows (each row a
  card: name as title, other fields as label/value pairs, actions at top right). Implement with
  `<table>` semantics kept by CSS `display: grid` plus `data-label` attributes only if the
  structure agent adds them; otherwise use scroll.

## Tokens used

`surface`, `line`, `teal-100` (via `th`), `heading`, `surface-brand-soft`, `brand`, `fg`,
`fg-muted`, `danger-fg`, `shadow-lg`, `radius-lg`, `--cell-py`, `--cell-px`, `--control-h`,
`--z-dropdown`.

## Accessibility

- Real `<table>`, `<th scope="col">` and `<th scope="row">` for the name column when it identifies
  the row. Caption names the table and, if sorted or filtered, says so.
- The scroll region is focusable and named so keyboard users can scroll it.
- Menus follow the WAI-ARIA menu button pattern; each trigger's name includes the row object.
- Result count and "Se cargaron más" are polite live regions.
- Header contrast: `heading` (teal 800) on `teal-100` ≥ 7:1.

## Example

```html
<div
  role="region"
  aria-label="Lista de profesores"
  tabindex="0"
  class="overflow-x-auto rounded-lg border border-line"
  data-density="compact"
>
  <table>
    <caption class="sr-only">
      Profesores registrados
    </caption>
    <thead>
      <tr>
        <th scope="col">Nombre</th>
        <th scope="col">Usuario</th>
        <th scope="col">Rol</th>
        <th scope="col">Academia</th>
        <th scope="col">Estado</th>
        <th scope="col">Acciones</th>
      </tr>
    </thead>
    <tbody>
      <tr>
        <th scope="row" class="font-semibold">Pastrana</th>
        <td>S_Pastrana</td>
        <td>Sinodal</td>
        <td>Digitales</td>
        <td><StatusBadge tone="success">Activo</StatusBadge></td>
        <td>
          <button
            type="button"
            data-variant="tertiary"
            aria-haspopup="menu"
            aria-expanded="false"
            aria-label="Acciones de Pastrana"
          >
            <Icon name="dots-three-vertical" />
          </button>
        </td>
      </tr>
    </tbody>
  </table>
</div>
```
