# Auth layout (iniciar-sesion, registro, invitacion, estado)

**Purpose.** One shell for the four entry pages: no app navigation, calm, one task per screen.
Implemented as `layouts/auth.vue` (structure agent) with classes from this spec.

## Anatomy

- **Brand panel** (left, ≥ 1024 px): `surface-brand` full height, centered logo (96 px), product
  name (Montserrat 600 28 px, `fg-on-brand`), tagline (Source Sans 3 18 px, `fg-on-brand-muted`,
  max 32 ch). Optional institutional logos at the bottom, white versions only.
- **Form side:** `page` background, centered **auth card**.
- **Auth card:** `surface`, 1 px `line`, radius `xl`, `shadow-md`, width up to `container-form`
  (28 rem) plus `p-8` (`p-6` on mobile). Contents: h1 (Montserrat 700 28 px, `heading`), optional
  subtitle (`fg-secondary`), form, secondary links (e.g. "¿Olvidaste tu contraseña?"), divider,
  alternative action ("¿No tienes cuenta? Regístrate", tertiary button or link).
- Role subtitle from the drafts ("Acceso para Secretario ejecutivo") stays as the subtitle if the
  role is known; otherwise omit.

## Variants

| Page             | Card width | Notes                                                                                                    |
| ---------------- | ---------- | -------------------------------------------------------------------------------------------------------- |
| `iniciar-sesion` | 28 rem     | Usuario, Contraseña, primary full width "Iniciar sesión"                                                 |
| `registro`       | 36 rem     | Longer form; fields in one column on mobile, two on ≥ 640 px where pairs make sense (nombre / apellidos) |
| `invitacion`     | 28 rem     | Greeting + one action                                                                                    |
| `estado`         | 28 rem     | Status message with icon, tone from the status                                                           |

## States

Everything from `form-field.md` and `button.md`, plus: captcha (`altcha-widget`) sits above the
submit button, full card width, and is themed through its CSS variables (see below); form-level
error appears as an `Alert` at the top of the card.

## Altcha theming (assumption, verify against its docs)

```css
altcha-widget {
  --altcha-color-base: var(--color-surface);
  --altcha-color-text: var(--color-fg);
  --altcha-color-border: var(--color-line-strong);
  --altcha-color-border-focus: var(--color-focus);
  --altcha-color-active: var(--color-action);
  --altcha-border-radius: var(--radius-md);
  --altcha-max-width: 100%;
}
```

## Tokens used

`surface-brand`, `fg-on-brand`, `fg-on-brand-muted`, `page`, `surface`, `line`, `heading`,
`radius-xl`, `shadow-md`, `container-form`.

## Accessibility

- One `<h1>` per page (the card title). Landmark: `<main>` wraps the card.
- Labels are always visible above fields (the drafts' "* Ingresa tu usuario" placeholder-as-label
  is replaced by a label "Usuario" and no placeholder).
- Password field offers a "Mostrar contraseña" toggle button (44 px, `aria-pressed`).
- `autocomplete` attributes: `username`, `current-password`, `new-password`, `email`.

## Responsive

- < 1024 px: brand panel becomes a 120 px teal band at the top with logo (48 px) and name; card
  overlaps it by 24 px (negative margin) or sits below it, full width with `p-6`.
- < 400 px: card edges to page edges with `rounded-none` only if viewport height is tight; otherwise
  keep 16 px gutter.
