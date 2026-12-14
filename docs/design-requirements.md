# Design-system requirements

A self-contained brief for the agent that designs the visual system of CATT_System. You have not seen
this codebase; everything you need to start is here or linked. The structure (routes, navigation,
logic, data) is done and stable; the look is yours to define. Facts below come from the code;
inferences are marked **Assumption**.

Related documents: [sitemap.md](sitemap.md) (structure and navigation, read it first),
[seguimiento-design.md](seguimiento-design.md) (what the stages and channels do),
[deployment.md](deployment.md).

## 1. Product overview

**What it is.** A web app to run the "Trabajos Terminales" (TT, the capstone projects of a
Mexican higher-education institution; **Assumption**: boleta, cédula profesional and CURP in the data
point to an IPN-style school). Students form a team, propose a **protocolo** (the project proposal),
get it reviewed by an academic committee (CATT), and then run it through the stages TT-I, TT-II
(and TT-R, recovery) with a follow-up professor, assignments, meetings and a final grade.

**Users (roles).**

| Role             | Who                                                                                                                 | Typical day                                                                                                     |
| ---------------- | ------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------- |
| alumno           | Student                                                                                                             | Finds a proposal or builds a team, edits their protocolo, hands in assignments, checks the agenda and messages. |
| profesor         | Professor (can also be director, sinodal/reviewer, follow-up professor, group head "titular", academia head "jefe") | Directs protocolos, evaluates as sinodal, publishes assignments and meetings, grades.                           |
| director_externo | Outside director of a protocolo                                                                                     | Reads their protocolos, publishes in channels, grades the presentation.                                         |
| personal_catt    | Committee staff (administrators)                                                                                    | Reviews applications and protocolos, creates groups, manages accounts and the calendar.                         |

Heavy daily users are alumnos and profesores; personal is the smallest, most data-dense audience.

**Language and locale.** Spanish only (es-MX), copy lives in `apps/web/i18n/locales/es.json`. Address
the user informally ("tú": "Eres titular del grupo..."). Dates are ISO in data and shown as given
today; formatting is open (see questions). Names are long (two last names, `name lastName
secondLastName`), so long-text handling matters.

**Tone and personality (Assumption).** Institutional, calm and trustworthy: this handles grades,
approvals and accounts for students. Clear over clever; plain Spanish ("Solicitudes", "Mis
canales"); no playful copy. Dense data screens for staff, simple task screens for students.

**Brand constraints.** None yet: no logo, palette, typography or references have been given. The
header shows the text "app.name" (`es.json`) as a plain link. See the open questions.

## 2. Information architecture

The full structure is in [sitemap.md](sitemap.md). The design must support four navigation tiers,
all already rendered as plain semantic lists by `apps/web/app/layouts/default.vue`:

1. **Primary (global)**: up to six sections by role (Inicio, Protocolos, Seguimiento, Mensajes,
   Calendario y academias, Administración for personal). The current section is marked with
   `aria-current="true"`.
2. **Secondary (in a section)**: shown only when the section has two or more items; current item has
   `aria-current="page"`. The account pages have their own secondary list.
3. **Utility**: Notificaciones (with an unread count), Mi cuenta, logout; logged-out: login and
   register.
4. **Contextual**: a breadcrumb on detail pages (ancestors only, the `<h1>` names the page), and the
   in-page links (names link to profiles through `PersonLink`).

Also a status line under the header: the simulated-clock banner (`role="status"`), shown only in
demos.

Behavior to design (specified in sitemap section 6): desktop shows primary and secondary as
horizontal lists; mobile collapses the primary list behind one menu control while keeping
Notificaciones visible; breadcrumb on mobile shows only the parent link.

## 3. Screen and component inventory

Everything is currently unstyled HTML plus a short base layer (`assets/css/main.css`). 42 page
files, 14 components, 1 layout. Counts are occurrences in `pages/`, `components/` and `layouts/`.

### 3.1 Page types (42 pages)

| Page type                    | Count | Pages                                                                                                                                                                                          | Notes                                                                                                             |
| ---------------------------- | ----- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------- |
| Entry / auth (no navigation) | 4     | `iniciar-sesion`, `registro`, `invitacion`, `estado`                                                                                                                                           | Forms with a captcha widget (`AltchaField`, a third-party web component) on two of them.                          |
| Home / launcher              | 1     | `index`                                                                                                                                                                                        | Greeting, current period, section links; personal also gets "Pendientes" (`PersonalOverview`).                    |
| Simple lists                 | 11    | `avisos/index`, `admin/avisos/index`, `mensajes/index`, `canal/index`, `propuestas/index`, `propuestas/consultas`, `grupos/index`, `protocolos/index`, `notificaciones`, `agenda`, `sinodales` | Bulleted lists of links with a state word; a few have a filter or action buttons.                                 |
| Manage lists (form + table)  | 6     | `admin/profesores`, `admin/solicitudes`, `admin/alumnos/index`, `admin/grupos/index`, `academias/index`, `calendario/index`                                                                    | Create form above a table; account-state actions per row.                                                         |
| Detail / workspace           | 10    | `protocolo`, `protocolos/[id]`, `canal/[id]`, `propuestas/[id]`, `grupos/[id]`, `admin/grupos/[id]`, `calendario/[id]`, `academias/[id]`, `admin/alumnos/[id]`, `users/[id]`                   | The heaviest screens: many sections on one page (`canal/[id]` 371 lines, `protocolo` 299, `protocolos/[id]` 279). |
| Conversation                 | 1     | `mensajes/[id]`                                                                                                                                                                                | Message list, composer, attachments, avatars.                                                                     |
| Settings / single form       | 6     | `perfil`, `cuenta/contrasena`, `cuenta/usuario`, `cuenta/sesiones`, `propuestas/nueva`, `admin/reloj`                                                                                          |                                                                                                                   |

### 3.2 Layout patterns

- **One layout** (`layouts/default.vue`): header (brand link, primary nav, utility nav), optional
  secondary nav, optional clock banner, `<main>` capped at `max-w-5xl` with page padding. No footer.
- **`PageSection`** (`components/PageSection.vue`): wraps every page's content with an `<h1>`.
  Used 38 times in 37 files; it is the only page-level wrapper and the natural place for a page
  header (title, actions, description).
- **Section blocks inside pages**: an `<h2>` followed by content, repeated 58 times in 22 files,
  with no shared component. Candidates for a "Section" component.
- **Multi-section detail pages** stack many `<h2>` blocks vertically: a design question is whether
  they need tabs, an in-page contents list, or cards.

### 3.3 Components (today)

| Component          | Where                             | Used                             | What it is                                                                                                                          | Issues                                                                                           |
| ------------------ | --------------------------------- | -------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------ |
| `PageSection`      | `components/PageSection.vue`      | 38                               | Page wrapper with `<h1>`                                                                                                            | Only title; no slot for actions or description.                                                  |
| `FormField`        | `components/FormField.vue`        | 111 uses in 25 files             | Label + control (slot) + hint + field errors                                                                                        | Good base; error text is plain red, no icon, no description link to the control.                 |
| `PersonLink`       | `components/PersonLink.vue`       | 23                               | A person's full name as a profile link                                                                                              | Name only; no avatar or role chip.                                                               |
| `ProtocoloInfo`    | `components/ProtocoloInfo.vue`    | 2 pages                          | Read-only summary of a protocolo (team, directores, stages, sinodales, timeline)                                                    | Large, many sub-blocks of definition-like text.                                                  |
| `DirectorSlot`     | `components/DirectorSlot.vue`     | 1 page                           | Picker for a director (existing profesor, externo, or a request form with two file uploads)                                         | Most complex form widget; mixes select, search, fieldset and file inputs.                        |
| `CanalAssignment`  | `components/CanalAssignment.vue`  | `canal/[id]`                     | An assignment: hand-in form, grade form per alumno, rubric                                                                          |                                                                                                  |
| `CanalMeeting`     | `components/CanalMeeting.vue`     | `canal/[id]`                     | A meeting: invitation, RSVP, attendance                                                                                             |                                                                                                  |
| `CanalResultados`  | `components/CanalResultados.vue`  | `canal/[id]`                     | Grades table, grade inputs, finalize                                                                                                |                                                                                                  |
| `PushToggle`       | `components/PushToggle.vue`       | `notificaciones`                 | Enable/disable browser push                                                                                                         |                                                                                                  |
| `AvisoPost`        | `components/AvisoPost.vue`        | Inicio, `/avisos`, `/avisos/:id` | One announcement: feed image (opens the original), title, markers, text, PDFs, author, date. "Instagram style" feed card requested. | Unstyled; see the changelog request.                                                             |
| `AvisoForm`        | `components/AvisoForm.vue`        | 2 pages                          | Create or edit an announcement (text, audience checkboxes, date, image, PDFs).                                                      |                                                                                                  |
| `PersonalOverview` | `components/PersonalOverview.vue` | `index`                          | "Pendientes" list for personal                                                                                                      |                                                                                                  |
| `AltchaField`      | `components/AltchaField.vue`      | 2                                | Captcha web component (`<altcha-widget>`, third party)                                                                              | Its appearance comes from the library; needs theming through its CSS variables (**Assumption**). |

### 3.4 UI elements and how many times they appear

| Element                                                     | Occurrences                                                           | Files                 | Consistency                                                                                                                                                                       |
| ----------------------------------------------------------- | --------------------------------------------------------------------- | --------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `<button>`                                                  | 134                                                                   | 33                    | All styled by one rule in `main.css`; no variants (primary, secondary, danger). Destructive buttons (delete, disable, reject) look the same as safe ones.                         |
| `<input>`                                                   | 118                                                                   | 30                    | One base rule. Includes 14 date inputs, 10 file inputs, checkboxes (unstyled).                                                                                                    |
| `<form>`                                                    | 47                                                                    | 25                    | Spacing from a base rule. Submit buttons are plain buttons.                                                                                                                       |
| `<select>`                                                  | 29                                                                    | 13                    | One base rule. Used for filters and person pickers (long option lists).                                                                                                           |
| `<textarea>`                                                | 12                                                                    | 8                     |                                                                                                                                                                                   |
| `<fieldset>`                                                | 11                                                                    | 5                     | Used inconsistently: sometimes a group of inputs (profile rows), sometimes a card around a whole sub-form (channel publish, grade rows).                                          |
| `<table>`                                                   | 10                                                                    | 10                    | Same base rule; no sorting, paging controls, sticky header, row actions style or responsive behavior. 5 are admin lists, 2 are inside the channel/results, 3 are other lists.     |
| Lists (`<ul>`/`<ol>`)                                       | 44                                                                    | 24                    | The default container for almost everything (links, people, files, messages, notifications). They are not cards or rows yet; status is a plain word after the link ("— Abierta"). |
| Links (`<NuxtLink>`)                                        | 56                                                                    | 27                    | Underlined; no button-like links (a `.button` class exists in CSS but is unused).                                                                                                 |
| Headings                                                    | 1× `h1` per page via `PageSection`, 58 `h2`, 1 `h3`                   |                       | Hierarchy is flat.                                                                                                                                                                |
| Alerts (`role="alert"`)                                     | 31                                                                    | 30                    | Red small text under a form or field. Server errors and field errors look the same.                                                                                               |
| Status messages (`role="status"`)                           | 3                                                                     | 3                     | Clock banner, "saved" in profile, "channel closed" notice. Success feedback exists only in the profile page.                                                                      |
| Notes (`role="note"`)                                       | 2                                                                     | 1                     | Hint paragraphs.                                                                                                                                                                  |
| Empty states                                                | about 24                                                              |                       | A plain sentence ("No hay ..."), no illustration or next action.                                                                                                                  |
| Loading states                                              | 1 text ("Cargando...") plus buttons disabled while pending (about 90) |                       | Pages block on data before rendering, so there is no skeleton.                                                                                                                    |
| Confirmations                                               | 9 native `confirm()`                                                  | 9                     | Delete, disable account, leave protocolo, unpublish... Needs a real dialog (see below).                                                                                           |
| Images                                                      | 3 `<img>` (avatars)                                                   | 3                     | No avatar component, no fallback for people without a photo.                                                                                                                      |
| Paging                                                      | 1 "Ver más" button                                                    | `admin/alumnos/index` | `admin/solicitudes` has paging left out (a code comment says so).                                                                                                                 |
| Badges / chips for state                                    | 0                                                                     |                       | States are words. There are many state vocabularies: protocolo states (14), group (2), stage (3), account (4), consulta, assignment, attendance, sinodal slot.                    |
| Tabs, modals, menus, tooltips, toasts, breadcrumbs (styled) | 0 (breadcrumb is plain `<ol>`)                                        |                       | None exist; several are needed.                                                                                                                                                   |

### 3.5 Inconsistent duplicates that should be unified

1. **Status as a word** repeated per feature, with no shared badge: needs one `StatusBadge` with
   semantic tones (neutral, info, success, warning, danger) mapped by the app.
2. **Person lists**: names, boleta, role, avatar are rendered in about 6 different ways (inline in
   lists, in tables, in `ProtocoloInfo`, in the channel). Needs a `Person` component/row.
3. **Admin tables with a create form above** (6 pages): one "management list" pattern (toolbar with
   search and filters, table, row actions, paging).
4. **Pickers**: `<select>` of people in `DirectorSlot`, `admin/grupos/*`, `academias/*`, `sinodales`,
   `calendario`: long lists with no search. Needs one combobox/select pattern.
5. **Sub-forms inside detail pages** (channel publish, assignment grade, meeting attendance): each
   wraps itself differently (fieldset, plain form, inline buttons).
6. **Feedback**: server error vs field error vs success are all small text; need an inline alert
   with tones and a toast or banner for success.
7. **Destructive actions**: native `confirm()` in 9 places; replace with one confirm dialog that can
   list consequences (the disable-profesor confirmation lists duties).
8. **Entry pages** (login, register, invitation, status): four standalone forms using the full app
   layout; they should share an "auth card" layout without app navigation (they currently show only
   the logo and the login/register links).

## 4. States to design for

For every interactive component: default, hover, focus-visible, active/pressed, disabled, loading
(pending submit: today the button is just `disabled`), and where it applies error, success and
read-only. In particular:

- **Forms**: field error (one or several messages per field), form-level error, submit pending,
  success; required and optional markers (labels say "(opcional)" in text today); help text; date
  and file inputs; checkbox and radio groups; character limits.
- **Lists and tables**: empty, loading, error (failed load), partial data, many rows (paging or "Ver
  más"), row hover and selected, row with actions, long cell content, narrow screens (tables with up
  to 8 columns).
- **Navigation**: default, hover, focus, active/current, with unread badge; collapsed (mobile) and
  expanded; disabled sections do not exist (items are hidden by role).
- **Status badges**: every vocabulary in 3.5 (neutral, info, success, warning, danger).
- **Notifications**: unread vs read rows, grouped rows ("3 mensajes nuevos"), push permission states
  (off, on, blocked, unsupported).
- **Channel content**: publication kinds (announcement, assignment, meeting), late hand-in marker,
  graded/ungraded, meeting RSVP and attendance, read-only channel (closed), comment thread.
- **Conversation**: own vs other messages, deleted message, attachment chips, composer disabled when
  closed.
- **Long content and overflow**: names with two last names, long protocolo titles (no length limit
  beyond the API's), long file names, many directores or members, a person without an avatar.
- **Live updates**: pages reload data when the server pushes a change (debounced, paused while the
  user types). A subtle "updated" indication is optional; avoid layout jumps.
- **Offline or error**: API failure messages come as `{title, detail}`; the app shows the
  translated detail as plain text.

## 5. Design system scope

Define, then hand off (section 8):

- **Tokens**
  - Color: neutral scale, brand/primary, semantic (success, warning, danger, info), surface and text
    roles, border, focus ring, link. Light mode required; dark mode is an open question.
  - Typography: font families (web-safe or self-hosted; see performance limits), type scale,
    weights, line heights, measure for long text. The app is text and table heavy.
  - Spacing scale, layout widths (the content container is `max-w-5xl` today; wide tables may need
    more), grid.
  - Radius, border widths, elevation (shadow) levels, z-index layers (nav, dialog, toast).
  - Motion: durations and easing; honor `prefers-reduced-motion`. Keep motion minimal (**Assumption**:
    institutional tone).
- **Components** to specify (priority in section 9): Button (variants primary, secondary, tertiary,
  danger; sizes; icon only; link-as-button), Link, FormField (label, hint, error), Input, Select,
  Combobox/searchable select, Textarea, Checkbox, Radio, Date input, File input with list of
  files, Fieldset/Group, Alert (inline, tones), Toast, Dialog (confirm and form), Badge/StatusBadge,
  Avatar, Person row, Card/Panel, Section (heading + content + actions), Page header, Table (+ row
  actions, empty, paging), List/Row, Tabs (if detail pages adopt them), Breadcrumb, Primary/secondary
  navigation and mobile menu, Empty state, Skeleton/loading, Pagination ("Ver más"), Timeline
  (protocolo events), Definition list (key-value summaries), Chat bubble and composer, Notification
  item, Stat/summary item (for "Pendientes").
- **Layout and grid rules**: page container and gutters per breakpoint, vertical rhythm between
  sections, two-column layouts for detail pages (if wanted), table overflow handling, form
  widths (inputs are capped at `max-w-sm` today), sticky elements (header, form actions).
- **Iconography**: none today. Decide an icon set (outlined, 24 px) or none.

## 6. Non-functional requirements

- **Accessibility: WCAG 2.2 AA.** Text contrast 4.5:1 (3:1 large text and UI components); visible
  focus with 3:1 contrast and not hidden by sticky headers (2.4.11); targets at least 24 px and 44
  px on touch (2.5.8); keyboard operation of every control including the new dialog, menu and
  combobox; logical focus order (skip link, primary, secondary, utility, main); focus returns to
  the trigger when a dialog closes; errors identified in text and associated with their field
  (`aria-describedby`; today only a visual association); color is never the only signal (status
  badges carry text); respect `prefers-reduced-motion` and zoom to 400 %. Already in place: one
  `<h1>` per page, labelled `<nav>` regions, `aria-current` in navigation, `role="alert"` on errors,
  a route announcer (`NuxtRouteAnnouncer`). Not yet: skip link, error summaries, dialogs.
- **Responsive.** Mobile-first. Suggested breakpoints (Tailwind defaults): 640, 768, 1024, 1280.
  Daily student tasks (agenda, channel, messages, hand-ins, notifications) must work well on a phone;
  staff administration is desktop first but must not break on tablets. Tables need a mobile
  strategy (stacked rows or horizontal scroll with a pinned first column).
- **Performance.** Budget suggestions (**Assumption**, confirm): total web fonts at most 100 KB
  (two families or one variable file, `font-display: swap`, subset to Latin with Spanish
  accents), no raster images in the UI chrome (SVG for icons), avatars are user content and
  lazily loaded, no heavy animation libraries, CSS stays in the Tailwind build (current JS+CSS
  bundle is about 960 KB gzip in total, mostly framework).
- **Dark mode: open question** (recommendation: later; build tokens as roles so it can be added
  without touching components).
- **Browsers.** Evergreen; the app uses `fetch`, WebSocket, Service Worker and Web Push.
- **i18n.** Spanish now; avoid text baked into images; allow 30 % longer strings.

## 7. Technical constraints

- **Stack.** Nuxt 4 (Vue 3, `<script setup>`), TypeScript, **Tailwind CSS 4** through the Vite plugin
  (`@tailwindcss/vite`, no `tailwind.config` file: Tailwind 4 reads its theme from CSS),
  `@nuxtjs/i18n`, Pinia. No component library (no Nuxt UI, no Headless UI, no Vuetify). Native HTML
  elements everywhere.
- **Where styling lives.** `apps/web/app/assets/css/main.css` (loaded by `nuxt.config.ts`): a
  `@layer base` with element rules (`body`, `h1`, `h2`, `label`, inputs, `button`, `table`, `nav ul`,
  `[role="alert"]`), plus a few Tailwind utility classes in `layouts/default.vue` (the container,
  borders, spacing). Pages and components carry no classes at all (the only 8 `class` attributes are in the layout), so appearance is driven by element selectors. This is an advantage: most of the visual
  work can happen in CSS without touching templates.
- **How tokens should be exposed.** CSS custom properties in a Tailwind 4 `@theme` block in a new
  `apps/web/app/assets/css/tokens.css` (imported from `main.css`), so each token is both a CSS
  variable and a Tailwind utility. Semantic role tokens (`--color-text`, `--color-surface`,
  `--color-danger`...) on top of raw scales.
- **Third-party widgets.** `altcha-widget` is a web component; style it through its documented CSS
  variables. The push service worker (`public/sw.js`) shows OS notifications and is not styled.
- **Unused dependency (FYI).** `socket.io-client` is listed in `apps/web/package.json` but not used
  (the app uses the native WebSocket); it can be removed.
- **The design agent may modify:** `assets/css/*`, new files under `assets/` (fonts, icons), the
  theme tokens, `class` attributes and wrapper markup of the presentational components listed in
  the contract below, and new presentational components under `components/ui/`.
- **The design agent may not modify:** `<script>` blocks, props, emits, `v-if`/`v-for`/`v-model`
  logic, route files and names, `composables/`, `utils/`, `middleware/`, `plugins/`, `public/sw.js`,
  `i18n` keys and values (ask for copy changes), the `apps/backend` and `packages/*` folders, or
  accessibility attributes (it can add them; removing needs sign-off).

## 8. Collaboration contract

Two agents work in the same repository.

**Ownership**

| Area                                                                                                                                | Owner                                                                        |
| ----------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------- |
| Routes, page logic, data, API use, component behavior (props, events, state, validation), navigation structure and items, i18n keys | **Structure agent** (the one that wrote this brief)                          |
| Visual tokens, component appearance, layout styling, iconography, motion                                                            | **Design agent**                                                             |
| Semantics and accessibility attributes                                                                                              | Shared: the design agent may add, the structure agent keeps behavior correct |

**Handoff format**

- Tokens: `apps/web/app/assets/css/tokens.css` (Tailwind 4 `@theme` block), documented with a
  comment per group.
- Component specs: one Markdown file per component in `docs/design/components/<name>.md` with:
  purpose, anatomy, variants, states (section 4), spacing and size, tokens used, accessibility notes,
  responsive behavior, and an HTML/Tailwind example.
- Component implementations for new presentational parts: `apps/web/app/components/ui/<Name>.vue`
  with the props documented in the spec. The structure agent wires pages to them (it changes the
  templates and keeps behavior); the design agent does not edit pages.
- Foundations file: `docs/design/README.md` (principles, token overview, how to use).

**Shared files and conflicts**

- `assets/css/main.css`: owned by the design agent. The structure agent asks before adding any rule.
- `layouts/*.vue`, `components/` and pages: the design agent may edit **template markup and classes**
  (never `<script>`, props, bindings or i18n keys), in small commits announced in the changelog, and the
  structure agent reviews each pass. Anything needing script changes is a request to the structure agent.
- If an agent needs a change in the other's area, it writes a request in the changelog under
  "Requests" and does not edit. If both touched a file, the later one rebases and the change is
  re-checked against `pnpm lint`, `pnpm typecheck`, `pnpm test` and `pnpm format:check`.
- A visual need that requires a structural change (for example "this page should have tabs") is a
  request to the structure agent; a behavior need that implies a visual (for example a new dialog)
  is a request to the design agent.
- Do not rename or remove existing CSS hooks (element selectors, `[role]`, `aria-*`) without
  telling the other agent: the structure and the tests rely on semantic markup, not on classes.

**Changelog.** `docs/design/CHANGELOG.md`, newest on top, one entry per change with date, agent,
files, and a "Requests" section. Both agents update it in the same commit as the change.

## 9. Priorities and phasing

1. **Foundations**: tokens (color, type, spacing, radius, elevation, motion), base element styles
   (typography, links, focus), layout container, and the header/navigation (primary, secondary,
   utility, breadcrumb, mobile menu) since it appears on every page.
2. **Shared form kit**: Button variants, FormField/Input/Select/Textarea/Checkbox/Radio, Alert
   (inline), error pattern, Dialog (replaces the 9 `confirm()`), Toast/success feedback. These cover
   the 47 forms and 134 buttons.
3. **Core journey screens** (see sitemap journeys): entry pages, Inicio, `protocolo` (the alumno's
   main screen), `canal/[id]` and `canal/index`, `agenda`, `mensajes`, `notificaciones`.
4. **Data display kit**: Table (with mobile strategy), List row, StatusBadge, Person/Avatar, Card
   or Panel, Section/Page header, Empty state, Skeleton, paging.
5. **Staff and detail screens**: administration lists (profesores, solicitudes, alumnos, grupos),
   `protocolos/[id]` and `ProtocoloInfo`, group pages, calendar, academias, profile and account.
6. **Polish**: icons, dark mode (if approved), print styles if needed (**Assumption**: not needed),
   illustration for empty states.

## 10. Open questions for you

1. **Brand direction**: is there a logo, name treatment, palette, institutional colors or a
   style guide the school requires? Any reference sites you like or want to avoid?
2. **Audience priorities**: is the mobile experience for alumnos the main target, or desktop
   first with mobile support?
3. **Dark mode**: yes, no, or later? (The brief assumes later.)
4. **Density**: should staff screens be compact (many rows, small controls) while student screens
   are roomier, or one density everywhere?
5. **Icons and illustration**: allowed and wanted (icon set, empty-state art), or text only?
6. **Fonts**: self-hosted custom fonts allowed, or system fonts only (the performance budget above
   assumes at most 100 KB of fonts)?
7. **Scope of the first design pass**: the full app, or only the core journeys (phases 1 to 3)?
8. **Date and number format**: dates appear as ISO (`2026-03-02`) today; should they be shown in a
   Spanish format ("2 mar 2026")? This changes components, not just styling, so it goes to the
   structure agent.
9. **Naming**: the product name shown in the header (`app.name`) and the page `<title>`: final name
   and whether a logo goes in the header.
10. **Accessibility target**: WCAG 2.2 AA is assumed; is there a stricter institutional requirement?
