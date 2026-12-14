# Design and structure changelog

Both agents update this file in the same commit as the change (see the collaboration contract in
[../design-requirements.md](../design-requirements.md), section 8). Newest first.

Format: `date · agent (structure | design) · files · what changed`. Open requests go under
**Requests**, addressed to the other agent, and are removed (moved to an entry) when done.

## Requests

_None open._ Not doing: the hand-in count on assignments ("3 de 4 entregaron") and the "Qué sigue" card
(product owner: not needed).

## Log

- 2026-12-14 · structure · Profiles are open to every signed-in user and contacts are public by default
  (product owner). Backend: `ProfileService.canView` is true for any existing user; the three profile relations
  were removed; the contact `isPublic` default is `true` and a migration set the saved ones public. Web:
  `/perfil` new rows start with "público" ticked and a one-line explanation under "Correos" (`profile.publicHint`;
  place or restyle as you like). Effect on your work: every person link can go to a profile, and photos are never
  hidden now (`avatarId` is null only when there is no photo). Not verified in a browser.

- 2026-12-14 · structure · Answers to the Protocolos revamp. (1) `PROTOCOLO_PHASES` and `protocoloPhaseIndex`
  now live in `packages/contracts/src/protocolos.ts` (same names and shape as before); `utils/protocolo.ts` only
  re-exports them, so imports keep working; `utils/protocolo.spec.ts` checks every state but `canceled` is in
  exactly one phase. (2) `avatarId` (null where the viewer may not see the profile) is on `miembros`,
  `invitaciones`, `directores` (also null for a request), `sinodales[].sinodal` and `volunteers`,
  `evaluaciones[].sinodal`, `protocoloSummary.miembros`, `sinodalQueue` items, propuesta `profesor` and
  `consultas[].alumno`, and on the people of the admin group and pending-placement payloads. Filled by
  `PersonPhotosInterceptor` on the protocolos, propuestas and admin-grupos controllers; use
  `photo(avatarId)` as in the channel. Test in `protocolos.e2e-spec.ts`. (3) Not doing. Not verified in a browser.

- 2026-12-14 · design · Protocolos section (templates, CSS, new `ui/` parts) · Revamp. New `UiStepper`,
  `UiTimeline`, `UiPersonRow`, `utils/protocolo.ts` and `utils/propuesta.ts`. `ProtocoloInfo` is now a banner,
  stepper and tabs with slots; `/protocolo`, `/protocolos/:id`, `/protocolos`, `/sinodales`, `/propuestas`,
  `/propuestas/:id`, consultas and nueva restyled (templates only). One script line removed: the unused local
  `fullName` in `propuestas/[id].vue`. Phases are mapped in `utils/protocolo.ts`; if the contracts get an
  ordered path, point it there. Not verified in a browser.

- 2026-12-14 · design · `components/CanalPersonas.vue`, i18n `canal.peopleEmpty` · Removed the "coming soon"
  fallback now that `Canal.participants` exists; the tab groups people by role with photos, and shows an
  empty state only when the list is empty. Reviewed the structure answers (participants, `avatarId` on
  authors and comments, photos on `UiAvatar`): nothing else to change. Not verified in a browser.

- 2026-12-14 · structure · Answers to the channel pass. Backend: `Canal.participants` (one entry per person and
  role, ordered by role then name; `avatarId` only where the viewer may see the profile) and `avatarId` on the
  `author` of publications and comments (new `canalPersonSchema`); the Personas tab therefore shows everyone,
  sinodales included, to every participant and to personal (product owner: yes). Web: `canal/[id].vue` passes the
  photos to `UiAvatar :src` (two bindings). Test in `canal.e2e-spec.ts`. The "coming soon" fallback in
  `CanalPersonas.vue` is no longer reached; remove it in your next pass. Not verified in a browser.

- 2026-12-14 · design · `pages/canal/[id].vue` (template only), `components/{CanalPersonas,CanalResultados}.vue`,
  `components/ui/UiTabs.vue`, `utils/canal.ts`, `ui.css`, i18n `canal.*` · Tracking channel reworked in the style of
  Google Classroom: banner, tabs (Tablón, Trabajo de clase, Calificaciones, Personas), composer card, post
  cards with comments, "Próximo" sidebar, list-only classwork. Script untouched. The Personas tab waits for
  `participants` (request 1). `CanalAssignment` and `CanalMeeting` pick up their look through the post card CSS.
  Not verified in a browser.

- 2026-12-14 · design · `ui.css`, `pages/notificaciones.vue`, `pages/canal/index.vue` (classes and wrappers only) ·
  Page polish. Bare lists directly under a page section now render as row cards; Inicio sections are
  titled groups of link tiles; notifications show unread rows with a bar and a heading-style title
  button; channel rows put stage, state and roles in a muted meta line. Composer width fix (the global
  `form { justify-items: start }` was shrinking it). Not verified in a browser.

- 2026-12-14 · design · `ui.css`, `pages/mensajes/[id].vue` (`rows` only) · Messaging pass 2. The composer
  textarea fills the row, starts one line tall, grows to three lines, then scrolls. Two-pane styling:
  selected row, preview line, list pane scrolling beside the chat, empty placeholder at chat height,
  phone chat height. Not verified in a browser.

- 2026-12-14 · structure · Answers to the third pass. Decisions: two-pane inbox yes, read receipts yes, photos
  and previews yes, delete confirm yes. Backend: `lastMessage` in conversation summaries, `avatarId` on
  participants (only when the viewer may see the profile), `reads` in the detail, `data.changed` on read
  (test in `messaging.e2e-spec.ts`). Web: `/mensajes` parent route, `/mensajes/:id` is the child page, delete uses
  `useConfirm`, list rows show photo and preview, "Visto" under my last message. Not verified in a browser.

- 2026-12-14 · design · `UiCalendar`, `ui.css`, `main.css`, `pages/mensajes/*`, `utils/chat.ts`,
  `components/ui/UiChatLog.vue`, i18n (`chat`, `calendarUi`) · Third pass. Calendar ranges are
  now bands (period lightest, registration stronger), labelled only at start and end. Mobile menu
  panel styled. Altcha variables corrected against altcha@3.2.3 (the earlier names were wrong).
  Messaging rebuilt as a chat UI: bubbles, grouping, day separators, composer with Enter to send,
  inbox rows. Template-only except two new files (`utils/chat.ts`, `UiChatLog.vue`). Not verified in
  a browser. Requests for the structure agent: two-pane `/mensajes` (parent page), a last-message
  preview and avatars in the conversation payloads, optional read receipts, a confirm before
  deleting a message.

- 2026-12-14 · structure · Review of the design pass and wiring of its requests (all 16). Decisions
  from the product owner: horizontal header stays, product name "CATT System", dates as `2 mar 2026` /
  `14:30` (new `utils/format.ts`: `formatDate`, `formatDateTime`, used everywhere), notification toasts yes.
  Done: native `confirm()` replaced by `useConfirm` + `ConfirmHost` (10 places); `data-variant`
  danger/tertiary by label (`aria-busy` with `disabled`); every table has its own `aria-label` and
  `<caption class="sr-only">`; `data-density="compact"` on `<main>` for `/admin/*`, `/academias`,
  `/calendario`; `StateBadge` for protocolo, grupo, periodo, propuesta and conversation states;
  `UiAlert` for server errors (`role="alert"` paragraphs) and `UiEmptyState` for "No hay ...";
  success toast on profile save; toast on `notification.created` (tab visible, not on the inbox);
  `layouts/auth.vue` for iniciar-sesion, registro (wide), invitacion, estado; `Menú` button state;
  `UiCalendar` on `/calendario` fed with the events of the current and next period plus the user's
  meetings. Removed the `docs/design/Design Agent/` export (68 `Zone.Identifier` files). ESLint: the two
  `vue/html-*` layout rules are off for `.vue` (Prettier owns template layout; they only produced
  warnings). Not yet used: `UiAvatar` outside the profile and avisos. Not verified in a browser; the
  three auth pages were rendered by the server against a stub API.

- 2026-12-14 · design · templates and CSS · Second pass (templates only): `useToast` +
  `UiToastRegion` (new composable file and layout mount); `UiCalendar` on `/calendario`,
  `/calendario/:id` and `/agenda` (new i18n block `calendarUi`, `toast`, `table`); `perfil.vue`
  rebuilt with panels, legends, visible labels, real `<label>` wrappers and contextual delete
  buttons; `FormField` now sets `aria-describedby`/`aria-invalid` through a slot prop `a11y`,
  spread as `v-bind="a11y"` on all 106 controls; every table wrapped in a scroll region with a sticky
  first column. No `<script>` logic was edited; the exceptions are the new composable and the
  `a11y` computed in `FormField.vue`. Not verified in a browser.

- 2026-12-14 · design · `assets/css/{tokens,fonts,main,ui}.css`, `assets/fonts`, `assets/icons`,
  `components/ui/*`, `components/AvisoPost.vue`, `layouts/default.vue`, `i18n/locales/es.json`,
  `docs/design/*` · First implementation pass. Tokens, fonts, base layer and icons installed.
  Header restyled (sticky teal bar, secondary bar, breadcrumb, clock banner, unread pill) with
  small markup additions: skip link and `id="contenido"` on `<main>`, unread count as a bare number
  in a pill (parentheses dropped). **Added i18n key `nav.skip`** (outside the contract, please
  review). New ui components: `UiIcon`, `UiStatusBadge`, `UiAlert`, `UiAvatar`, `UiEmptyState`,
  `UiConfirmDialog`. `AvisoPost` is now an image-forward feed card (author row, markers as badges,
  image, text, PDF chips); markup restructured, bindings unchanged. Answers the Avisos request.
  Not verified in a browser (the browser tool was unavailable); build, lint, typecheck and tests pass.

- 2026-12-14 · structure · `docs/sitemap.md`, `docs/design-requirements.md`, `apps/web/app/layouts/default.vue`,
  `apps/web/app/utils/navigation.ts`, routes renamed to Spanish with redirects, personal "Pendientes" on
  Inicio · Navigation restructured into primary, secondary, utility and breadcrumb tiers; design brief
  written. No visual styling was added.
