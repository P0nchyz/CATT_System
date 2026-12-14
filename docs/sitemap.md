# Sitemap and navigation architecture

Scope: the web app (`apps/web`). Everything here comes from the code (pages under `apps/web/app/pages`,
the layout, the route middleware and each page's `definePageMeta`). Anything inferred is marked
**Assumption**. Structure only: no visual decisions.

Roles (account types in the code): **alumno**, **profesor** (a profesor who heads an academia, a
"jefe", has the same account type and extra rights inside some pages), **director_externo**,
**personal_catt** ("personal", the administrators). Not logged in: anonymous. Logged in but not yet
active (pending review or denied): restricted. A forced password change also restricts the account.

## 1. Current state

_This section describes the app **before** the restructure and uses the old route names (see section 7 for the new ones). Sections 2 to 6 use the new names._

What exists now: 37 page routes, one header bar, one layout (`layouts/default.vue`).

Problems found:

1. **One flat bar.** A profesor sees up to 14 links in a row (Mis canales, Mi agenda, Mis grupos,
   Sinodales, Protocolos que dirijo, Propuestas, Mensajes, Notificaciones, Academias, Calendario, Mi
   perfil, Sesiones, Usuario, Contraseña) plus the user name and "Cerrar sesión". Account pages, daily work and
   reference pages share the same level.
2. **No grouping by journey.** Pieces of one journey are scattered: an alumno's way to a protocolo
   (browse proposals, ask, chat, then build the team) is split across "Propuestas", "Mensajes" and "Mi
   protocolo", and "Mis consultas" is not in the bar at all.
3. **Orphans and near dead ends.** `/consultas` is reachable only from the proposals page.
   `/status` and `/users/:id` have no entry other than redirects and name links (fine for those, but
   they have no way back). `/canal` and `/agenda` open for personal but are hidden from it.
4. **Duplicates.** The home page repeats four of the bar's links. Two "group" areas
   (`/grupos`, for the profesor, and `/admin/grupos`, for personal) and two "protocolo" areas
   (`/protocolo` for the alumno, `/protocolos` for everyone else) have near-identical names.
   "Mi agenda", "Mis canales" and "Mis grupos" all lead to the same channels.
5. **Labels in system words.** "Sinodales" names a page that is really "my evaluations and
   sinodal calls"; "Protocolos que dirijo" is also the label personal sees for every protocolo.
6. **No hierarchy aids.** No breadcrumbs, no secondary navigation, no "you are here" beyond the
   browser's link state. Detail pages (`/protocolos/:id`, `/canal/:id`, `/admin/grupos/:id`, ...) have
   no way back except the browser.
7. **Mixed route languages.** Spanish (`/protocolos`, `/propuestas`) and English (`/calendar`,
   `/profile`, `/account`, `/admin/registrations`).
8. **Modals:** none. The app has no dialog component; the only overlay-like interactions are 9 native
   `confirm()` prompts (delete, disable account, leave protocolo, ...). There is no help or legal
   page.

## 2. Inventory

Access legend: "any" = any active logged-in account; "R" = restricted accounts only.
Kind: **core** (used regularly), **supp** (occasional), **util** (account, settings, help, legal).

| Route                   | Purpose                                                                       | Who                                  | Arrives from                                | Goes next                                                       | Kind                                           |
| ----------------------- | ----------------------------------------------------------------------------- | ------------------------------------ | ------------------------------------------- | --------------------------------------------------------------- | ---------------------------------------------- |
| `/`                     | Home: welcome, current period, a few links                                    | any                                  | login, logo                                 | calendar, academias, admin links                                | core                                           |
| `/iniciar-sesion`       | Sign in                                                                       | anonymous                            | any redirect, logout                        | `/`, `/estado`, forced `/cuenta/contrasena`                     | util                                           |
| `/registro`             | Alumno application                                                            | anonymous                            | `/iniciar-sesion`                           | `/iniciar-sesion`                                               | util                                           |
| `/invitacion`           | Accept an invitation or reset link (token in the URL)                         | public                               | link given by personal                      | `/iniciar-sesion`                                               | util                                           |
| `/estado`               | "Your application is pending/denied"                                          | R                                    | login redirect                              | logout only                                                     | util                                           |
| `/perfil`               | My profile (names, contacts, avatar, socials)                                 | any                                  | nav                                         | nav                                                             | util                                           |
| `/users/:id`            | Someone's profile                                                             | any (the API decides whose)          | name links everywhere                       | back (browser)                                                  | supp                                           |
| `/cuenta/contrasena`    | Change password (also forced)                                                 | any, R when forced                   | nav, forced redirect                        | nav                                                             | util                                           |
| `/cuenta/usuario`       | Change username                                                               | profesor, director_externo, personal | nav                                         | nav                                                             | util                                           |
| `/cuenta/sesiones`      | Active sessions, sign out others                                              | any                                  | nav                                         | nav                                                             | util                                           |
| `/notificaciones`       | Inbox, mark read                                                              | any                                  | nav, push                                   | the notification's own URL                                      | core                                           |
| `/mensajes`             | Conversations: list on the left; the open conversation on the right (desktop) | any                                  | nav                                         | `/mensajes/:id`                                                 | core                                           |
| `/mensajes/:id`         | One conversation (child route of `/mensajes`; a full screen on mobile)        | participants                         | list, channel, proposal                     | back                                                            | core                                           |
| `/propuestas`           | Proposals (profesores offer topics, alumnos ask)                              | alumno, profesor, personal           | nav                                         | `/propuestas/:id`, `/propuestas/nueva`, `/propuestas/consultas` | core                                           |
| `/propuestas/nueva`     | Create a proposal                                                             | profesor                             | `/propuestas`                               | `/propuestas/:id`                                               | supp                                           |
| `/propuestas/:id`       | Proposal, inquiries, accept                                                   | alumno, profesor, personal           | list, notifications                         | `/mensajes/:id`, `/protocolo`, `/protocolos/:id`, `/users/:id`  | core                                           |
| `/propuestas/consultas` | My inquiries (alumno)                                                         | alumno                               | `/propuestas`, notifications                | `/propuestas/:id`                                               | supp                                           |
| `/protocolo`            | **My** protocolo: team, directores, formato, submit                           | alumno                               | nav, notifications                          | `/propuestas/:id`, `/canal/:id` (via info)                      | core                                           |
| `/protocolos`           | Protocolos I direct (profesor, externo) or all (personal)                     | profesor, director_externo, personal | nav                                         | `/protocolos/:id`                                               | core                                           |
| `/protocolos/:id`       | One protocolo; review actions for personal                                    | profesor, director_externo, personal | list, notifications, sinodales, group pages | `/canal/:id`, `/propuestas/:id`, `/users/:id`                   | core                                           |
| `/sinodales`            | Sinodal queue: calls to volunteer, slots to evaluate, jefe assignment         | profesor                             | nav, notifications                          | `/protocolos/:id`                                               | core (profesores with sinodal duty), else supp |
| `/grupos`               | My groups (as titular or seguimiento)                                         | profesor                             | nav                                         | `/grupos/:id`, `/canal/:id`, `/protocolos/:id`                  | core                                           |
| `/grupos/:id`           | A group I head                                                                | profesor                             | `/grupos`                                   | `/canal/:id`                                                    | supp                                           |
| `/canal`                | My channels (goes straight to one if there is one)                            | any (hidden from personal)           | nav                                         | `/canal/:id`                                                    | core                                           |
| `/canal/:id`            | A channel: publications, assignments, meetings, results, chat link            | participants; personal read-only     | list, notifications, agenda, group pages    | `/mensajes/:id`, `/protocolos/:id`                              | core                                           |
| `/agenda`               | Upcoming meetings                                                             | any (hidden from personal)           | nav                                         | `/canal/:id`                                                    | core                                           |
| `/calendario`           | Periods and the current one                                                   | any (personal edits)                 | nav, home                                   | `/calendario/:id`                                               | supp                                           |
| `/calendario/:id`       | One period: dates, events, limits                                             | any (personal edits)                 | `/calendario`                               | back to `/calendario`                                           | supp                                           |
| `/academias`            | Academias and their heads                                                     | any (personal edits)                 | nav, home                                   | `/academias/:id`                                                | supp                                           |
| `/academias/:id`        | One academia: members, head                                                   | any (personal edits)                 | `/academias`                                | back to `/academias`                                            | supp                                           |
| `/admin/solicitudes`    | Alumno applications to approve or deny                                        | personal                             | nav, home, notifications                    | back                                                            | core (personal)                                |
| `/admin/alumnos`        | Alumnos: search, account state, track                                         | personal                             | nav                                         | `/admin/alumnos/:id`, `/protocolos/:id`                         | core (personal)                                |
| `/admin/alumnos/:id`    | An alumno's progress and attempts                                             | personal                             | list                                        | `/canal/:id`, `/protocolos/:id`, `/users/:id`, back             | supp                                           |
| `/admin/profesores`     | Create, invite, enable/disable profesores                                     | personal                             | nav, home                                   | none                                                            | core (personal)                                |
| `/avisos`               | Feed of announcements from personal (pinned first, newest, paged)             | any                                  | Inicio, secondary nav, notification         | `/avisos/:id`                                                   | core                                           |
| `/avisos/:id`           | One announcement (image, text, PDFs); personal gets Edit                      | any                                  | feed, notification                          | `/admin/avisos/:id` (personal)                                  | supp                                           |
| `/admin/avisos`         | Manage announcements, including expired                                       | personal                             | nav, Inicio                                 | `/admin/avisos/nuevo`, `/admin/avisos/:id`                      | core (personal)                                |
| `/admin/avisos/nuevo`   | Publish an announcement                                                       | personal                             | list                                        | `/admin/avisos`                                                 | supp                                           |
| `/admin/avisos/:id`     | Edit or delete an announcement                                                | personal                             | list, `/avisos/:id`                         | `/avisos/:id`, `/admin/avisos`                                  | supp                                           |
| `/admin/grupos`         | Groups per period; create                                                     | personal                             | nav                                         | `/admin/grupos/:id`                                             | core (personal)                                |
| `/admin/grupos/:id`     | One group: place protocolos, publish, reassign titular                        | personal                             | list                                        | `/canal/:id`, `/protocolos/:id`, back                           | core (personal)                                |
| `/admin/reloj`          | Demo clock (only when the demo flag is on)                                    | personal                             | nav                                         | none                                                            | util                                           |

Major in-page views that are not routes (inside `/canal/:id`): publication list, assignment (hand-in,
grades), meeting (invitation, attendance), results and finalization. Inside `/protocolo` and
`/protocolos/:id`: team, directores (pickers), formato upload, sinodal slots, review panel, timeline.

Cross-cutting: the live websocket refresh (no UI), the push toggle, the unread count on
"Notificaciones", and the simulated-clock banner shown under the header.

## 3. Main journeys

1. **Getting in.** Alumno: `/registro` → `/estado` (waits) → personal approves in
   `/admin/solicitudes` → `/iniciar-sesion` → `/`. Profesor / externo: personal creates them in
   `/admin/profesores` or approves an externo inside a protocolo → link opens `/invitacion` → `/iniciar-sesion`
   → `/`. Forced password change goes through `/cuenta/contrasena`.
2. **Finding a protocolo (alumno).** `/propuestas` → `/propuestas/:id` (inquire) → `/mensajes/:id`
   (talk) → accepted → `/protocolo` (draft, team, directores, formato, submit). Also `/propuestas/consultas` to
   follow inquiries.
3. **Protocolo review (personal, sinodales, jefes, directores).** Notification →
   `/protocolos` → `/protocolos/:id` (format check, academias, sinodal selection, evaluation,
   dictamen); profesores with sinodal duty work from `/sinodales`.
4. **Running a stage.** Personal: `/admin/grupos` → `/admin/grupos/:id` (create, place protocolos,
   publish). Participants: `/canal` → `/canal/:id` (publications, assignments, meetings, grades),
   `/agenda`; titular finalizes inside the channel. Profesores also use `/grupos` → `/grupos/:id`.
5. **Personal's administration.** `/admin/solicitudes`, `/admin/alumnos` (+ detail),
   `/admin/profesores`, `/calendario` (periods), `/academias`, `/admin/reloj`.
6. **Account.** `/perfil`, `/cuenta/contrasena`, `/cuenta/usuario`, `/cuenta/sesiones`,
   `/notificaciones`, logout.

## 4. Proposed structure

Principles: six or fewer top-level items per role; the same section names for every role (what is
inside changes with the role); utility items leave the main bar; secondary navigation shows
only inside a section; detail pages show a breadcrumb.

### Tree (what each role sees)

```
Inicio                                   /                            all (latest avisos; personal: Pendientes)
  Avisos                                 /avisos                      all
Protocolos
  Mi protocolo                           /protocolo                   alumno
  Protocolos que dirijo                  /protocolos                  profesor, director_externo
  Todos los protocolos                   /protocolos                  personal
  Evaluaciones                           /sinodales                   profesor
  Propuestas                             /propuestas                  alumno, profesor, personal
  Mis consultas                          /propuestas/consultas        alumno
Seguimiento
  Mis grupos                             /grupos                      profesor
  Mis canales                            /canal                       alumno, profesor, director_externo
  Mi agenda                              /agenda                      alumno, profesor, director_externo
  Grupos                                 /admin/grupos                personal
Mensajes                                 /mensajes                    all
Calendario y academias
  Calendario                             /calendario                    all
  Academias                              /academias                   all
Administración                           (personal only)
  Solicitudes                            /admin/solicitudes
  Alumnos                                /admin/alumnos
  Profesores                             /admin/profesores
  Administrar avisos                     /admin/avisos
  Reloj de demo                          /admin/reloj                 only with the demo flag
--- utility (not in the main bar) ---
Notificaciones (with unread count)       /notificaciones              all
Mi cuenta
  Mi perfil                              /perfil
  Contraseña                             /cuenta/contrasena
  Nombre de usuario                      /cuenta/usuario            not alumno
  Sesiones                               /cuenta/sesiones
Cerrar sesión                            action
```

Top-level count: profesor 5 (Inicio, Protocolos, Seguimiento, Mensajes, Calendario y academias);
alumno 5 and director_externo 5 (the same); personal 6 (adds Administración). "Seguimiento" has one
item for personal ("Grupos"), so it shows as a direct link.

Sections with a single visible item skip the secondary bar. Personal does not get "Mis canales" or
"Mi agenda" (it is not a participant; it opens channels from a group).

### Flow diagram

```mermaid
flowchart LR
  subgraph Entry
    R[/registro/] --> S[/estado/]
    L[/iniciar-sesion/] --> H[Inicio]
    I[/invitacion/] --> L
  end
  subgraph Protocolos
    P[Propuestas] --> PD[Propuesta :id]
    PD --> M[Mensajes :id]
    PD --> MP[Mi protocolo]
    PL[Protocolos] --> PRD[Protocolo :id]
    EV[Evaluaciones] --> PRD
  end
  subgraph Seguimiento
    AG[Admin Grupos] --> AGD[Grupo :id]
    MG[Mis grupos] --> CH
    CL[Mis canales] --> CH[Canal :id]
    AGD --> CH
    AGN[Mi agenda] --> CH
  end
  H --> P
  H --> PL
  H --> CL
  MP --> CH
  PRD --> CH
  NT[Notificaciones] -.-> PRD
  NT -.-> CH
  NT -.-> PD
```

## 5. Page table

Section / tier: **P** primary item of a section, **S** secondary item, **C** contextual (reached
from a list or link, shows a breadcrumb), **U** utility, **E** entry (public, no navigation).

| Page                                          | Section                | Tier                             | Roles                            | Entry points                                   | Exits                                                               |
| --------------------------------------------- | ---------------------- | -------------------------------- | -------------------------------- | ---------------------------------------------- | ------------------------------------------------------------------- |
| `/`                                           | Inicio                 | P                                | all                              | login, logo                                    | section links, `/avisos/:id`                                        |
| `/avisos`                                     | Inicio                 | S                                | all                              | secondary nav, Inicio, notifications           | `/avisos/:id`                                                       |
| `/avisos/:id`                                 | Inicio                 | C                                | all                              | feed, notifications                            | `/admin/avisos/:id` (personal)                                      |
| `/protocolo`                                  | Protocolos             | S                                | alumno                           | secondary nav, notifications                   | `/propuestas/:id`, `/canal/:id`                                     |
| `/protocolos`                                 | Protocolos             | S                                | profesor, externo, personal      | secondary nav                                  | `/protocolos/:id`                                                   |
| `/protocolos/:id`                             | Protocolos             | C                                | profesor, externo, personal      | list, notifications, `/sinodales`, group pages | `/canal/:id`, `/propuestas/:id`, `/users/:id`                       |
| `/sinodales`                                  | Protocolos             | S                                | profesor                         | secondary nav, notifications                   | `/protocolos/:id`                                                   |
| `/propuestas`                                 | Protocolos             | S                                | alumno, profesor, personal       | secondary nav                                  | `/propuestas/:id`, `/propuestas/nueva`, `/propuestas/consultas`     |
| `/propuestas/nueva`                           | Protocolos             | C                                | profesor                         | `/propuestas`                                  | `/propuestas/:id`                                                   |
| `/propuestas/:id`                             | Protocolos             | C                                | alumno, profesor, personal       | list, notifications                            | `/mensajes/:id`, `/protocolo`, `/protocolos/:id`, `/users/:id`      |
| `/propuestas/consultas` (was `/consultas`)    | Protocolos             | S                                | alumno                           | secondary nav, notifications                   | `/propuestas/:id`                                                   |
| `/grupos`                                     | Seguimiento            | S                                | profesor                         | secondary nav                                  | `/grupos/:id`, `/canal/:id`, `/protocolos/:id`                      |
| `/grupos/:id`                                 | Seguimiento            | C                                | profesor                         | `/grupos`                                      | `/canal/:id`                                                        |
| `/canal`                                      | Seguimiento            | S                                | alumno, profesor, externo        | secondary nav                                  | `/canal/:id`                                                        |
| `/canal/:id`                                  | Seguimiento            | C                                | participants; personal read-only | list, agenda, notifications, group pages       | `/mensajes/:id`, `/protocolos/:id`                                  |
| `/agenda`                                     | Seguimiento            | S                                | alumno, profesor, externo        | secondary nav                                  | `/canal/:id`                                                        |
| `/admin/grupos`                               | Seguimiento            | P (direct link)                  | personal                         | primary nav                                    | `/admin/grupos/:id`                                                 |
| `/admin/grupos/:id`                           | Seguimiento            | C                                | personal                         | list                                           | `/canal/:id`, `/protocolos/:id`                                     |
| `/mensajes`                                   | Mensajes               | P                                | all                              | primary nav                                    | `/mensajes/:id`                                                     |
| `/mensajes/:id`                               | Mensajes               | C                                | participants                     | list, channel, proposal, notifications         | back to the list (mobile only; the list stays beside it on desktop) |
| `/calendario`                                 | Calendario y academias | S                                | all                              | secondary nav                                  | `/calendario/:id`                                                   |
| `/calendario/:id`                             | Calendario y academias | C                                | all                              | list                                           | list                                                                |
| `/academias`                                  | Calendario y academias | S                                | all                              | secondary nav                                  | `/academias/:id`                                                    |
| `/academias/:id`                              | Calendario y academias | C                                | all                              | list                                           | list                                                                |
| `/admin/solicitudes`                          | Administración         | S                                | personal                         | secondary nav, notifications                   | none                                                                |
| `/admin/alumnos`                              | Administración         | S                                | personal                         | secondary nav                                  | `/admin/alumnos/:id`, `/protocolos/:id`                             |
| `/admin/alumnos/:id`                          | Administración         | C                                | personal                         | list                                           | `/canal/:id`, `/protocolos/:id`, `/users/:id`                       |
| `/admin/profesores`                           | Administración         | S                                | personal                         | secondary nav                                  | none                                                                |
| `/admin/avisos`                               | Administración         | S                                | personal                         | secondary nav, Inicio                          | `/admin/avisos/nuevo`, `/admin/avisos/:id`                          |
| `/admin/avisos/nuevo`, `/admin/avisos/:id`    | Administración         | C                                | personal                         | list                                           | `/admin/avisos`, `/avisos/:id`                                      |
| `/admin/reloj`                                | Administración         | S                                | personal (demo flag)             | secondary nav                                  | none                                                                |
| `/notificaciones`                             | (utility)              | U                                | all                              | utility bar, push                              | the notification's URL                                              |
| `/perfil`                                     | Mi cuenta              | U (S inside the account section) | all                              | utility bar                                    | account items                                                       |
| `/cuenta/contrasena`                          | Mi cuenta              | U                                | all                              | account items, forced redirect                 | account items                                                       |
| `/cuenta/usuario`                             | Mi cuenta              | U                                | not alumno                       | account items                                  | account items                                                       |
| `/cuenta/sesiones`                            | Mi cuenta              | U                                | all                              | account items                                  | account items                                                       |
| `/users/:id`                                  | none                   | C                                | all (API decides)                | name links                                     | back                                                                |
| `/iniciar-sesion`, `/registro`, `/invitacion` | none                   | E                                | anonymous / public               | direct                                         | `/`, `/iniciar-sesion`                                              |
| `/estado`                                     | none                   | E                                | restricted                       | login redirect                                 | logout                                                              |

## 6. Navigation spec

**Tiers**

1. **Primary (global).** One list, always visible when logged in, role-aware: the sections above.
   The current section is marked (`aria-current="page"` on the item when on its landing page, or
   `aria-current="true"` inside the section). Landing of a section = its first visible item.
   Order: Inicio, Protocolos, Seguimiento, Mensajes, Calendario y academias, Administración.
2. **Secondary (within a section).** A second list under the primary bar, shown only when the
   active section has two or more visible items. Active item marked the same way. Account pages have
   their own secondary list (Mi cuenta).
3. **Utility.** Right side of the header: Notificaciones (with unread count), Mi cuenta (to
   `/perfil`), the user name, Cerrar sesión. Logged out: Iniciar sesión, Registrarse. The simulated-clock
   banner stays under the header (a status line, not navigation).
4. **Contextual.** Breadcrumb on detail pages and sub-pages; in-page actions and links (names
   link to profiles, channel/protocolo cross-links) stay where they are.

**Breadcrumb rules.** Shown when the current route is deeper than its section item (detail or
"new" pages). Trail = Section › Item (the list the page belongs to). The current page is not
repeated: its heading identifies it. Pages outside a section (`/users/:id`) show none. Every crumb
but the last is a link; labels are the same as in the navigation.

**Mobile vs desktop** (spec for the design agent; the code renders plain semantic lists):

- Desktop: primary and secondary visible as horizontal lists; utility on the right.
- Mobile: primary collapses behind one "Menú" control that opens the primary list with the active
  section's items below it; utility keeps Notificaciones (with its count) outside the collapse; the
  breadcrumb shows only the parent link ("‹ Item") to save space. Touch targets 44 px (design
  decision, see the brief).
- Keyboard: the first focusable element is a "skip to content" link (**Assumption**: to be added
  by the design agent's accessibility work; not part of this structure change); tab order = primary,
  secondary, utility, main.

## 7. Migration list

Route names are now Spanish throughout. The old addresses redirect (HTTP 308) through
`routeRules` in `apps/web/nuxt.config.ts`, so bookmarks, stored notification links and shared
invitation links keep working (a URL fragment such as `#token` survives the redirect).

| Old route                                                                                                                            | New route                                                           | Notes                                                                                        | Status      |
| ------------------------------------------------------------------------------------------------------------------------------------ | ------------------------------------------------------------------- | -------------------------------------------------------------------------------------------- | ----------- |
| `/consultas`                                                                                                                         | `/propuestas/consultas`                                             | Belongs to Propuestas. Backend notification URL updated.                                     | applied     |
| `/login`                                                                                                                             | `/iniciar-sesion`                                                   |                                                                                              | applied     |
| `/register`                                                                                                                          | `/registro`                                                         |                                                                                              | applied     |
| `/invitation`                                                                                                                        | `/invitacion`                                                       | `INVITATION_PAGE_PATH` (contracts) now `/invitacion`; links already issued use the redirect. | applied     |
| `/status`                                                                                                                            | `/estado`                                                           |                                                                                              | applied     |
| `/profile`                                                                                                                           | `/perfil`                                                           |                                                                                              | applied     |
| `/calendar`, `/calendar/:id`                                                                                                         | `/calendario`, `/calendario/:id`                                    |                                                                                              | applied     |
| `/account/password`, `/account/username`, `/account/sessions`                                                                        | `/cuenta/contrasena`, `/cuenta/usuario`, `/cuenta/sesiones`         | The forced password change goes to the new route.                                            | applied     |
| `/admin/registrations`                                                                                                               | `/admin/solicitudes`                                                | Backend notification URL updated.                                                            | applied     |
| `/admin/clock`                                                                                                                       | `/admin/reloj`                                                      |                                                                                              | applied     |
| `/propuestas/new`                                                                                                                    | `/propuestas/nueva`                                                 |                                                                                              | applied     |
| Single header bar                                                                                                                    | primary / secondary / utility / breadcrumbs                         | structure                                                                                    | applied     |
| Home links hard-coded                                                                                                                | generated from the navigation tree; personal also gets "Pendientes" | structure                                                                                    | applied     |
| Labels: "Sinodales" to "Evaluaciones", "Protocolos que dirijo" (personal) to "Todos los protocolos", account pages under "Mi cuenta" | labels only                                                         |                                                                                              | applied     |
| `/protocolo` to `/mi-protocolo`, `/sinodales` to `/protocolos/evaluaciones`                                                          | not requested in the review                                         |                                                                                              | not applied |
| `/grupos` and `/admin/grupos`                                                                                                        | kept: two audiences, one concept                                    |                                                                                              | no change   |

Removed routes: none. API paths (`/api/...`) are untouched.

## 8. Decisions, assumptions and open questions

Decisions (from the review)

- D1. Route names unified in Spanish (section 7).
- D2. Personal's Inicio is an overview of what waits for them ("Pendientes"), above the section links.
- D3. Propuestas stays under Protocolos for every role.
- D4. Evaluaciones stays under Protocolos for profesores.
- D5. No help or legal page for now (the utility tier has none).
- D6. Avisos (feed from personal) live in the Inicio section: the latest three on Inicio, the full feed at
  `/avisos` (secondary item next to Inicio), management in Administración. See [avisos-design.md](avisos-design.md).

Personal's "Pendientes" (built from existing endpoints, no new API): alumno applications waiting
(up to 100, shown as "100+"), protocolos waiting for personal (format check, academias to confirm,
waiting for a group) linking to the protocolo list with that state chosen, and published groups
past their end date with unfinalized stages (one detail request per ended group).

Assumptions

- A1. Section names ("Protocolos", "Seguimiento", "Calendario y academias", "Administración") are the
  user's language for the activity, not the system's; they can change without changing structure.
- A2. "Seguimiento" is the right home for groups and channels: it matches the stage name used in the
  product ("seguimiento continuo").
- A3. Messages are separate from Protocolos because conversations also come from proposals and
  channels.
- A4. The jefe de academia needs no separate section: their work happens in "Evaluaciones" and the
  protocolo pages, available to every profesor.
- A5. Mobile behavior in section 6 is a recommendation; the markup supports it without a framework.
- A6. Hidden but open routes (`/canal`, `/agenda` for personal) stay as they are.
- A7. "Waiting for personal" in the overview means the protocolo states `format_check`,
  `academy_approved` and `awaiting_start` (the states where the personal pages offer an action).
  Other personal actions (for example reviewing a dictamen) are not counted.

Open questions

1. Should the overview ever count more than it does (sinodal evaluations overdue, accounts disabled
   with open duties)? Today it is limited to the three signals above.
2. Do profesores or alumnos also want a "next step" overview on Inicio (for example "your protocolo is
   waiting for sinodales")? Today only personal has one.
