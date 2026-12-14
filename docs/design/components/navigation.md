# Navigation (header, primary, secondary, utility, mobile menu, breadcrumb, skip link)

**Purpose.** Show where the user is and where they can go, in four tiers (brief section 2), on
every page. Markup stays as rendered by `layouts/default.vue` (semantic lists in labelled `<nav>`s).
This spec is the **horizontal** layout from the brief. A sidebar variant is an open product decision
(see README, decision 11) and would need markup changes.

## Anatomy

```
[skip link]
┌ header (teal-700, 56 px, sticky) ───────────────────────────────────────────┐
│ [logo 32] CATT System   Inicio  Protocolos  Seguimiento  Mensajes  …   🔔 3  Mi cuenta  Salir │
└─────────────────────────────────────────────────────────────────────────────┘
┌ secondary bar (white, 1 px line below) ─────────────────────────────────────┐
│ Mis canales   Propuestas   Agenda            ← current: teal-800 + 3 px underline │
└─────────────────────────────────────────────────────────────────────────────┘
┌ clock banner (role="status", only in demos): warning tone, full width ───────┐
 breadcrumb (ancestors only)                      › in main, above the h1
```

## Variants and sizes

| Tier       | Container                   | Item style                                                                     |
| ---------- | --------------------------- | ------------------------------------------------------------------------------ |
| Primary    | in header, left after brand | Montserrat 600 15 px, white; padding `px-3`, 56 px tall hit area               |
| Utility    | in header, right            | same type, `fg-on-brand-muted` until hover                                     |
| Secondary  | bar under header            | Montserrat 600 15 px `fg-secondary`, 48 px tall, bottom border 3 px on current |
| Breadcrumb | top of `<main>`             | Source Sans 3 15 px, links `link`, separator `›`                               |

## States

| State                    | Primary / utility (on teal)                                       | Secondary (on white)                       |
| ------------------------ | ----------------------------------------------------------------- | ------------------------------------------ |
| Default                  | white text                                                        | `fg-secondary`                             |
| Hover                    | `teal-800` background, white text                                 | `surface-brand-soft` background            |
| Focus-visible            | 3 px white ring, offset −3 (inside the item so it never clips)    | 3 px `focus` ring inside                   |
| Current (`aria-current`) | white text, 3 px white bottom border, `teal-800` background       | `heading` text, 3 px `brand` bottom border |
| Pressed                  | `teal-900` background                                             | `teal-100` background                      |
| Unread badge             | white pill, `teal-800` text, Montserrat 700 13 px, min 20 px wide | n/a                                        |

Items are hidden by role, never disabled.

## Spacing and size

- Header height `--header-h` (56 px), gutter equals page gutter, content max `container-page`.
- Item padding `px-3` (12); gap between items 0 (hit areas touch), so visual spacing comes from
  padding. Brand link: logo 32 px, 8 px gap, text Montserrat 700 18 px.
- Header is sticky (`position: sticky; top: 0; z-index: var(--z-header)`). `scroll-padding-top` is
  already set on `html` so focused elements are not hidden (WCAG 2.4.11).

## Tokens used

`surface-brand`, `fg-on-brand`, `fg-on-brand-muted`, `focus-on-brand`, `surface-brand-soft`,
`heading`, `brand`, `line`, `warning-bg/fg/icon` (clock banner), `--header-h`, `--z-header`.

## Accessibility

- Skip link ("Saltar al contenido") is the first focusable element, visible on focus, targets
  `<main id="contenido" tabindex="-1">`.
- Focus order: skip link, brand, primary, secondary, utility, main. Keep DOM order equal to visual
  order.
- `aria-current="true"` (section) and `aria-current="page"` (item) are styled; do not use a class.
- Mobile menu button: `aria-expanded`, `aria-controls`, label "Menú"; Escape closes and returns
  focus to the button; clicking a link closes it.
- The unread count is text inside the link ("Notificaciones, 3 sin leer"); the visual pill is
  `aria-hidden` only if a visually hidden sentence repeats it.
- Color is not the only current-page signal (weight and underline).
- Clock banner keeps `role="status"`; tone `warning`, text + icon.

## Responsive

- **< 1024 px:** primary list collapses behind a "Menú" button (icon `list` + text). Notificaciones
  stays visible next to it. The panel opens full width under the header, items 48 px tall, 1 px
  dividers, slide-down 200 ms (none with reduced motion).
- **Secondary bar** scrolls horizontally on small screens (no wrapping), with the current item
  scrolled into view; a 24 px fade on the right edge hints at overflow.
- **Breadcrumb** on < 768 px shows only the parent link with a left chevron ("‹ Protocolos").
- **≥ 1024 px:** everything visible. If six primary items plus utility exceed the width at 1024 px,
  utility "Mi cuenta" collapses to an icon-only button with `aria-label`.

## Example

```html
<a
  href="#contenido"
  class="sr-only focus:not-sr-only focus:fixed focus:left-4 focus:top-4 focus:z-(--z-toast)
   focus:rounded-md focus:bg-surface focus:px-4 focus:py-2 focus:font-display focus:font-semibold"
  >Saltar al contenido</a
>
<header
  class="sticky top-0 z-(--z-header) bg-surface-brand text-fg-on-brand h-(--header-h)"
  data-surface="brand"
>
  <div class="mx-auto flex h-full max-w-page items-center gap-2 px-4 md:px-6 lg:px-8">
    <a
      href="/"
      class="flex items-center gap-2 font-display text-lg font-bold text-fg-on-brand no-underline"
    >
      <img src="/logo-mark.svg" alt="" width="32" height="32" /> CATT System
    </a>
    <nav aria-label="Principal" class="hidden lg:block">
      <ul class="flex">
        <li>
          <a
            aria-current="true"
            class="block px-3 py-4 font-display text-[0.9375rem] font-semibold
            text-fg-on-brand no-underline hover:bg-teal-800 aria-[current]:border-b-[3px]
            aria-[current]:border-white aria-[current]:bg-teal-800"
            >Inicio</a
          >
        </li>
      </ul>
    </nav>
  </div>
</header>
```
