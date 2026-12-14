# CATT System design foundations

Status: first pass (phase 1 foundations + phase 2 specs). Owner: design agent.
Files: `apps/web/app/assets/css/{tokens,fonts,main}.css`, `assets/fonts`, `assets/icons`,
component specs in `docs/design/components/`, history in `CHANGELOG.md`.

## 1. Principles

1. **Calm and trustworthy.** The app handles grades, approvals and accounts. Soft shapes, quiet
   color, no playful copy or decorative motion.
2. **Two densities, one system.** Students and forms are roomy (44 px controls). Staff lists are
   compact (36 px) through one switch, `data-density="compact"`, never through one-off CSS.
3. **Plain over clever.** Words next to icons, status as text, one obvious primary action per view.
4. **Accessible by default (WCAG 2.2 AA).** Contrast, focus, target size and keyboard use are
   part of every component spec, not a later audit.
5. **Mobile first for alumnos.** Staff screens are desktop first but must not break on tablets.
6. **Roles, not values.** Components use semantic tokens (`bg-surface`, `text-fg-muted`,
   `border-line-strong`), never raw scales. This is what makes dark mode a token swap later.

## 2. Decisions log

These answer section 10 of the requirements brief. Items marked **Pending** need an answer.

| #   | Question             | Decision                                                                                                                                                                                                                                                                                                                                         |
| --- | -------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| 1   | Brand direction      | Own identity: CATT System cat-circuit mark plus the wordmark "CATT System". Teal primary (`#05566A`), action blue (`#04649A`). No Gobierno de México or IPN colors in the UI. Institutional logos are optional and limited to the auth layout footer. **Pending:** official logo files and whether the school requires the institutional header. |
| 2   | Audience             | Alumno tasks (agenda, canal, mensajes, entregas, notificaciones) are designed mobile first. Staff administration is desktop first with tablet support.                                                                                                                                                                                           |
| 3   | Dark mode            | Later. Tokens are already roles (`@theme inline` block), so it is one extra block.                                                                                                                                                                                                                                                               |
| 4   | Density              | Roomy by default; `data-density="compact"` for staff tables and lists (fine pointers only).                                                                                                                                                                                                                                                      |
| 5   | Icons / illustration | Icons yes: Phosphor **duotone**, MIT, copied as SVG. Empty-state illustration deferred to phase 6.                                                                                                                                                                                                                                               |
| 6   | Fonts                | Self-hosted variable fonts, 66.8 KB total (budget 100 KB). Montserrat for brand voice, Source Sans 3 for reading and forms.                                                                                                                                                                                                                      |
| 7   | Scope of first pass  | Phases 1 and 2 plus the data-display specs needed by the staff lists (table, badge). Core-journey screens come next, after review.                                                                                                                                                                                                               |
| 8   | Date format          | Recommended: `2 mar 2026`, time `14:30`. This changes components, so it is a request to the structure agent.                                                                                                                                                                                                                                     |
| 9   | Naming               | "CATT System" (from the drafts). Header: 32 px logo mark + text. **Pending:** final name for `app.name` and the `<title>`.                                                                                                                                                                                                                       |
| 10  | Accessibility        | WCAG 2.2 AA. No stricter institutional rule known.                                                                                                                                                                                                                                                                                               |
| 11  | Navigation layout    | **Pending, important.** The drafts use a left sidebar; the brief and `layouts/default.vue` use horizontal lists in a header. The navigation spec follows the brief (works with CSS only). A sidebar variant needs markup changes and the role-based menus that are still to be discussed.                                                        |

## 3. Tokens at a glance

Everything lives in `tokens.css`; this is the map.

**Color.** Three raw scales (`teal`, `blue`, `neutral`), a few feedback hues, and semantic roles on
top. Use roles in components.

| Role group | Tokens                                                                                                                         |
| ---------- | ------------------------------------------------------------------------------------------------------------------------------ |
| Text       | `fg`, `fg-secondary`, `fg-muted`, `fg-placeholder`, `fg-on-brand`, `heading`, `link`, `link-hover`                             |
| Surface    | `page`, `surface`, `surface-subtle`, `surface-sunken`, `surface-brand`, `surface-brand-soft`, `surface-action-soft`, `overlay` |
| Line       | `line` (decorative), `line-strong` (controls, 3:1), `focus`, `focus-on-brand`                                                  |
| Action     | `action`, `action-hover`, `action-active`, `brand`                                                                             |
| Tones      | `success`, `warning`, `danger`, `info`, `neutral-tone`, each with `-bg`, `-fg`, `-icon` (danger also `-solid`)                 |

**Typography.** `font-display` (Montserrat) for h1–h3, buttons, nav, tabs, table headers and stat
numbers. `font-sans` (Source Sans 3) for everything read or typed. Scale: 13 / 15 / 16 / 18 / 20 / 24
/ 30 px, plus `stat` 48 px. Inputs are never below 16 px. Measure for long text: `max-w-prose`
(42 rem). Page title is 24 px on mobile and 30 px from 768 px.

| Role             | Font          | Weight    | Size / line          |
| ---------------- | ------------- | --------- | -------------------- |
| h1 page title    | Montserrat    | 700       | 24/32, 30/38 from md |
| h2 section       | Montserrat    | 600       | 20/28                |
| h3 card title    | Montserrat    | 600       | 18/26                |
| Button, nav, tab | Montserrat    | 600       | 15/20                |
| Table header     | Montserrat    | 600       | 13/20                |
| Body, input      | Source Sans 3 | 400       | 16/24                |
| Form label       | Source Sans 3 | 600       | 15/22                |
| Table cell       | Source Sans 3 | 400       | 15/22                |
| Helper, badge    | Source Sans 3 | 400 / 600 | 13/20                |

**Space and layout.** 4 px base. Page gutters 16 / 24 / 32 px (mobile / md / lg). Vertical rhythm
between sections `gap-8` (32), between fields `--row-gap` (20 roomy, 14 compact). Containers:
`page` 72 rem (replaces `max-w-5xl`, wide tables), `narrow` 48 rem, `form` 28 rem, `prose` 42 rem.
Inputs are capped at `form`. Breakpoints are the Tailwind defaults (640, 768, 1024, 1280).

**Shape and elevation.** Radius: `sm` 6 (badges, menu items), `md` 10 (inputs, buttons), `lg` 16
(cards, menus), `xl` 24 (auth card, dialog). Shadows: `sm` cards at rest, `md` raised card,
`lg` menus and toasts, `dialog`. Cards use a 1 px `line` border and `shadow-sm`, not heavy shadows.

**Motion.** 120 / 200 / 320 ms, one easing. Only color, border and opacity transitions, plus a
small fade and 8 px rise for dialog and menus. Everything collapses to 0.01 ms under
`prefers-reduced-motion`.

**Layers.** `header` 30, `dropdown` 40, `dialog` 50, `toast` 60 (`class="z-(--z-dialog)"`).

## 4. Iconography

- **Set:** Phosphor Icons, duotone weight, MIT. A 28-icon starter subset is in `assets/icons/`
  (one SVG per icon, `fill="currentColor"`, 256 viewBox). Add icons by copying from
  `@phosphor-icons/core/assets/duotone/`; do not mix weights.
- **How duotone works here:** the SVG draws a 20 % tint under a solid shape, both in
  `currentColor`. So "two tones" come from one role color: set the icon's `color` and the tint
  follows. Do not recolor layers. Exception: single-stroke glyphs (`plus`, `x`, `dots-three-vertical`, `caret-down`, `list`) use the **regular** weight, because their duotone tint renders as a stray box; these five are already copied in regular weight.
- **Color by role:** navigation and headings icons `text-brand` (teal); actions and stat cards
  `text-action` (blue); feedback uses the tone's `-icon` color; icons inside buttons inherit the
  button text color.
- **Size:** 24 px default, 20 px in compact density, 16 px only inside badges. Stat-card icons 40 px
  inside a `surface-brand-soft` rounded square.
- **Rules:** icons never carry meaning alone (always a text label, or `aria-label` on icon-only
  buttons, 44 px target). Decorative icons get `aria-hidden="true"`. The sidebar icons in the drafts
  (black outline) are replaced by this set.
- **Delivery:** `components/ui/Icon.vue` (`<Icon name="house" />`) imports SVGs with
  `import.meta.glob('~/assets/icons/*.svg', { query: '?raw', eager: true })` and inlines them. No
  runtime icon fetch, no icon font.

## 5. Contrast table (WCAG 2.2 AA, checked with `tools/contrast.py`)

| Pair                                                | Ratio                 | Need |
| --------------------------------------------------- | --------------------- | ---- |
| `fg` on `surface` / on `page`                       | 16.3 / 15.2           | 4.5  |
| `fg-secondary` on `surface`                         | 9.0                   | 4.5  |
| `fg-muted` on `surface` / `page` / `surface-sunken` | 6.4 / 6.0 / 5.6       | 4.5  |
| `fg-placeholder` on `surface` / `page`              | 5.1 / 4.8             | 4.5  |
| `line-strong` (control border) on `surface`         | 5.1                   | 3.0  |
| `heading` (teal 800) on `surface-brand-soft`        | 9.5                   | 4.5  |
| `fg-on-brand` on `surface-brand`                    | 8.3                   | 4.5  |
| `fg-on-brand-muted` on `surface-brand`              | 6.5                   | 4.5  |
| white on `action` / `action-hover`                  | 6.4 / 8.3             | 4.5  |
| `link` on `surface` / `page`                        | 6.4 / 5.9             | 4.5  |
| `focus` ring on `surface` / `page`                  | 6.4 / 5.9             | 3.0  |
| `focus-on-brand` on `surface-brand`                 | 8.3                   | 3.0  |
| success / warning / danger / info text on its bg    | 6.1 / 6.7 / 5.6 / 7.2 | 4.5  |
| white on `danger-solid`                             | 5.1                   | 4.5  |
| tone icons on white (success / warning / danger)    | 4.3 / 3.7 / 5.1       | 3.0  |

Not allowed for text or control borders: `neutral-400` and lighter (2.5:1). They are for
decorative lines only (`line`).

## 6. Writing rules (Spanish, es-MX)

- Address the user as **tú**; short sentences; verbs on buttons ("Guardar cambios", "Revocar
  acceso", not "Aceptar" when something more specific exists).
- Sentence case everywhere, including headings and buttons. Keep tildes on capitals (`Álvarez`).
- Optional fields are marked with "(opcional)"; required fields are not marked. Put one line at
  the top of long forms: "Los campos son obligatorios salvo los marcados como opcionales."
- Errors say what happened and what to do: "La contraseña debe tener al menos 8 caracteres."
  Never blame the user, never use only color.
- Confirmations name the object and the consequence: "¿Revocar el acceso de Ana Bauq? No podrá
  iniciar sesión mientras el acceso esté revocado."
- Typos found in the drafts to fix when copy is wired: "revicion" → "revisión", "contraceña" →
  "contraseña", "no podra" → "no podrá", "este revocado" → "esté revocado", "de esta usuario" →
  "de este usuario" (or "de la usuaria" by data), "Registrate" → "Regístrate".

## 7. How to use

1. `main.css` imports Tailwind, `fonts.css` and `tokens.css` in that order. Do not add raw colors
   or sizes anywhere else; add a token first.
2. Pages keep using plain elements. Style hooks are element selectors, `[role]`, `[aria-*]`, and
   three data attributes: `data-variant`, `data-tone`, `data-density` (plus `data-surface="brand"`
   for focus rings on teal).
3. New presentational parts go in `components/ui/` with a spec in `docs/design/components/`.
4. Check with the contrast script after changing any raw color.

## 8. Component specs

| Spec                                                                                                                  | Status                       |
| --------------------------------------------------------------------------------------------------------------------- | ---------------------------- |
| `navigation.md` (header, primary, secondary, utility, mobile menu, breadcrumb, skip link)                             | Done                         |
| `auth-layout.md` (login, register, invitation, status)                                                                | Done                         |
| `button.md`                                                                                                           | Done                         |
| `form-field.md` (FormField, Input, Select, Textarea, Checkbox, Radio, Date, File)                                     | Done                         |
| `alert-toast.md`                                                                                                      | Done                         |
| `dialog.md` (replaces the 9 `confirm()`)                                                                              | Done                         |
| `status-badge.md`                                                                                                     | Done                         |
| `table.md` (with row actions and paging)                                                                              | Done                         |
| Combobox, Avatar, Person row, Card/Section, Empty state, Skeleton, Tabs, Timeline, Chat, Stat card, Notification item | Phase 3–5, not yet specified |

## 9. Open items for the structure agent

See `CHANGELOG.md`, "Requests".
