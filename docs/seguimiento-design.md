# Continuous tracking (TT-I, TT-II, TT-R): design

Status: **design approved by the user, nothing built.** All earlier assumptions were confirmed in review.
`docs/project_model_reference.md` is out of date: it is used only as a source of ideas. Where it says "academy"
it means `personal_CATT`. The state machine in `docs/protocolo-design.md` is authoritative up to `AWAITING_START`.

## 1. Scope

In: groups, placing protocolos in groups, the TT-I / TT-II / TT-R stages, the per-protocolo channel (announcements,
assignments, submissions, meetings, chat), visibility per role, the final grade and what it does to the protocolo.

Out: postponement, grade corrections after finalization (none exist), manual overrides of the final grade,
the special procedure to change membership (to be defined later), email.

## 2. Vocabulary

- **Stage** (`TT-I`, `TT-II`, `TT-R`): a phase of the execution of a protocolo. A property of the protocolo, never of a single alumno.
- **Grupo**: what `personal_CATT` creates in a period: an id (free text, unique among all groups, e.g. `4CM11`), the stage it tracks, a `profesor_titular`, a start and an end. Its only job is to set the titular and the stage. Protocolos in the same group have no connection to each other.
- **Ejecución**: one protocolo running one stage inside one group, with its `profesor_seguimiento`. Everything that happens (the channel) belongs to the ejecución.
- **Canal**: the channel of an ejecución. Participants (roles, derived): `alumno` (team members), `director` (including externos), `sinodal` (the three), `seguimiento`, `titular`. One person may hold several roles (the titular can be the seguimiento); their rights are the union.
- **Intento** (attempt): one alumno in one ejecución, with the grades of that stage. The result (pass/fail) is derived.

## 3. Groups

| Field                | Rule                                                                                                                |
| -------------------- | ------------------------------------------------------------------------------------------------------------------- |
| `code`               | free text, unique among all groups (case-insensitive, trimmed). No pattern yet.                                     |
| `stage`              | `TT_I`, `TT_II`, `TT_R`                                                                                             |
| `periodo`            | the period the group runs in                                                                                        |
| `startsOn`, `endsOn` | inside the period's dates (checked on every change)                                                                 |
| `titular`            | an active profesor. May head several groups. Cannot be a director or a sinodal of any protocolo placed in the group |
| `state`              | `DRAFT` → `PUBLISHED`                                                                                               |

- Only `personal_CATT` creates, edits, publishes or deletes groups. A draft group can be deleted. A published group
  cannot; its dates can still move inside the period and its titular and stage do not change.
- "Ended" is derived (today is past `endsOn`), never stored. Posting happens only between `startsOn` and `endsOn`;
  outside that window the channel is read-only, except for grading and finalization.
- Assigning a protocolo to a draft group is allowed; publishing the group makes every assigned ejecución start.
  Assigning to a published group starts the ejecución immediately.

## 4. Protocolo and stage

### 4.1 Derived track

Reused from the old model, because the membership rules are unchanged:

- A student's track is **Recovery** if their latest finalized attempt is a failed TT-II or a failed TT-R. Otherwise **Normal**.
- All members of a protocolo share the same track. It is checked **when a protocolo is created, when an alumno is invited or accepts an invitation, and when it is submitted**; a student of another track cannot be invited.
- The protocolo shows its track: **a protocolo of Recovery students is marked as "recuperación"** everywhere it is listed or shown (the team's page, personal's lists, the group assignment screen, the channel header). The mark is derived, not stored.
- Next stage of a protocolo: Normal and no attempt yet → `TT-I`; after a pass in TT-I → `TT-II`; Recovery → `TT-R`.
- A passing grade is `>= 6` (on 0 to 10), only after finalization.

Because results are per alumno, a team can split: after TT-I, passers go on to TT-II and the others leave the protocolo
(`endedAt` set, as it is today for a cancellation), free to join a new protocolo.

### 4.2 State machine (additions after `AWAITING_START`)

```mermaid
stateDiagram-v2
    AWAITING_START --> GROUP_ASSIGNED: personal assigns a group of the next stage
    GROUP_ASSIGNED --> AWAITING_START: personal moves it out (before the group starts)
    GROUP_ASSIGNED --> TT_I: group published, stage TT-I
    GROUP_ASSIGNED --> TT_II: group published, stage TT-II
    GROUP_ASSIGNED --> TT_R: group published, stage TT-R
    TT_I --> AWAITING_START: finalized, at least one passed (next: TT-II, only passers)
    TT_I --> CLOSED: finalized, all failed
    TT_II --> CLOSED: finalized
    TT_R --> CLOSED: finalized
    CLOSED --> [*]
```

- The existing machine up to `AWAITING_START` does not change (and the stage is not in `state` before that).
- Entering `TT_x` is the **start** of the stage. Failing members leave at finalization; passers of TT-II/TT-R finish with the protocolo `CLOSED`.
- A protocolo returning to `AWAITING_START` after TT-I waits for a TT-II group; its stage is derived, not stored.
- The ejecución itself: `ASSIGNED` (group still a draft) → `IN_PROGRESS` → `FINALIZED`. The protocolo reacts only to the finalization.
- Assignment guards: the titular is not a director or sinodal of the protocolo (`personal_CATT` cannot place it, and the error says why); the seguimiento is not a director of it; the group's stage equals the protocolo's derived next stage; the group's period is not before the
  period of the protocolo's submission, nor before the previous stage's period. A protocolo is in at most one ejecución at a time.
- Moving a protocolo to another group (or changing its seguimiento) is allowed for `personal_CATT` until the ejecución is finalized, and the channel and its content stay with the ejecución.
- Directores and sinodales are read live from the protocolo. Changing them after approval is the special procedure (to be defined), so it is not part of this phase. (I will check in step 1 what the code allows today.)

## 5. Channel

### 5.1 Who sees what

Every item of the channel (announcement, assignment, meeting) has a set of **roles that can see it**:
`alumno` (always, cannot be removed), `director`, `sinodal`, `seguimiento`, `titular`. The publisher always sees their own items.
The publisher can change the set at any time. Rights to act (publish, grade) are separate from visibility:

| Action                                       | alumno         | director   | sinodal | seguimiento | titular    |
| -------------------------------------------- | -------------- | ---------- | ------- | ----------- | ---------- |
| read items visible to their role             | yes            | yes        | yes     | yes         | yes        |
| publish announcements, assignments, meetings | no             | yes        | no      | yes         | yes        |
| comment on an item they can see              | yes            | yes        | yes     | yes         | yes        |
| submit work                                  | yes (the team) | no         | no      | no          | no         |
| grade an assignment                          | no             | the author | no      | the author  | the author |
| chat                                         | yes            | yes        | no      | no          | no         |
| set the 20% (seguimiento grade)              | no             | no         | no      | yes         | no         |
| set the 80% (presentation grade)             | no             | yes        | no      | no          | no         |
| finalize                                     | no             | no         | no      | no          | yes        |

- Default visibility for a new item: every role; the publisher narrows it. Notifications go only to those who can see the item, and to roles that gain visibility later.
- `titular` can read and publish in every channel of their group; `seguimiento` only in the channels of the protocolos assigned to them.
- A titular post targets one channel at a time (no posting to all channels of the group).
- The seguimiento may be the titular. The seguimiento cannot be a director of the same protocolo. A sinodal of the protocolo cannot be its seguimiento either.

### 5.2 Content

Every publication (announcement, assignment, meeting) has a **comment thread**, visible to whoever can see the publication and writable by them (alumnos included). A comment's author can edit or delete it (a deleted comment stays as a tombstone, as in messages); nobody else can delete it. New comments notify the publication's author and the people who already commented on it.

- **Announcement**: title, body, attachments.
- **Assignment**: title, description, due date, attachments, optional max points, optional rubric (criteria with max points). Submitted by the team (one submission per ejecución and assignment, with files and text; it can be replaced until graded). Late submissions are accepted and marked late. Graded **per alumno**: points, rubric scores, comment. Points are integers (zero or more); a grade cannot exceed the assignment's max points when one is set. "Grade once, apply to the whole team, then edit exceptions" is a UI convenience. Assignment grades are informational: they do **not** feed the final grade.
- **Meeting**: title, date and time, optional place or link, optional description. Attendance per person: present, absent or excused; recorded by the creator for the people who can see it (alumnos and directores only). Meetings show in a personal agenda for those who can see them. They are **not** in the institutional calendar, which is public to everyone.
- **Chat**: one conversation per ejecución, using the existing messaging, with the alumnos and the directores as participants (kept in sync when members change).
- **Files**: today `Archivo` accepts only PDF and images. Channel attachments need more types (office documents, zip, text) (a whitelist and a size limit; downloads are never rendered inline).

### 5.3 Notifications (existing registry and scheduler)

Rules: new announcement, new assignment, assignment graded, new meeting, meeting changed, visibility gained, protocolo assigned to a group, stage started, finalized. Scheduled: assignment due tomorrow (not submitted), meeting tomorrow, and a reminder to the titular when a group has ended and an ejecución is not finalized. Recipients are resolved from roles and visibility; the author is never notified of their own action.

## 6. Final grade

Per alumno, stored in the `Intento`:

- `seguimientoGrade`: an integer, 0 to 2, entered by the profesor_seguimiento. This is the 20%.
- `presentationGrade`: an integer, 0 to 8, one number per alumno, entered by a director. This is the 80%.
- The weights are the ranges themselves: `finalGrade = seguimiento + presentation`, computed once both exist, an **integer from 0 to 10** (no rounding needed). No manual override.
- The pass test uses the integer final grade: `>= 6`.
- Both inputs are editable until finalization. After finalization there are no corrections (so there is a finalize action, see below).

**Finalization** (manual, confirmed): the titular finalizes the ejecución, allowed only when every alumno has a final grade. This gives a window to catch typos before it locks. Finalizing computes each result, moves the protocolo (4.2), ends the membership of the alumnos who failed, and notifies.

## 7. Data model (draft)

- `Grupo`: id, code (unique), stage, periodoId, startsOn, endsOn, titularId, state, createdAt.
- `Ejecucion`: id, grupoId, protocoloId, seguimientoId, state, startedAt, finalizedAt. One active per protocolo (partial unique index); one per (protocolo, stage) ever.
- `Intento`: ejecucionId, alumnoId, seguimientoGrade? (integer 0 to 2), presentationGrade? (integer 0 to 8), presentationById?, finalGrade? (integer 0 to 10), passed? (set at finalization).
- `CanalItem`: id, ejecucionId, kind (ANNOUNCEMENT, ASSIGNMENT, MEETING), authorId, authorRole, title, body, visibleRoles (set), createdAt, editedAt; assignment and meeting fields in their own tables.
- `Entrega` (submission), `Calificacion` (assignment grade per alumno), `RubricCriterion`, `CanalAdjunto`, `Asistencia`, `CanalComentario` (on any item).
- Chat: a new `ConversationKind` and participants synced from the ejecución.
- Contracts: a `tt_stage` enum (`TT-I`, `TT-II`, `TT-R`), the group, channel and grade schemas shared with the web app.

## 8. Build steps

1. **Groups and placement**: `Grupo`, `Ejecucion`, `Intento` rows, protocolo states, derived track and its guards, assign/move/publish, notifications for those, UI for personal and for the team's "my stage" view.
2. **Channel core**: roles and access check in one place, announcements, visibility, files, chat, notifications.
3. **Assignments**: submissions, grades, rubrics, due reminders.
4. **Meetings**: creation, attendance, agenda, reminders.
5. **Final grade and finalization**: the two inputs, the computed grade, finalize, stage transitions, end of membership, reminders.

## 9. Open questions

None pending. Answered in review: the titular cannot be a director or sinodal of a protocolo in their group; nobody is seguimiento of a protocolo they direct, and a sinodal of the protocolo cannot be its seguimiento; no posting to all channels at once; an assignment grade cannot exceed its max points; comments are deleted only by their own author.

## 10. Step 1 as built (groups and placement)

Built: `Grupo`, `Ejecucion`, `Intento` (only the final grade and result for now), the new protocolo states, the
derived track and its guards, placement, publishing and the pages for personal. Migration `20261212001300_grupos_ejecuciones`.

- **Code:** module `src/domain/seguimiento` (`GrupoService`, `EjecucionService`, controllers `admin/grupos`, `admin/ejecuciones`, `grupos/mine`); track helpers and the execution reference in `src/domain/protocolo` (`protocolo.track.ts`, `ejecucion-ref.ts`). Contracts: `tt.ts`, `grupos.ts`.
- **States:** `GROUP_ASSIGNED`, `TT_I`, `TT_II`, `TT_R`, `CLOSED` were added to `ProtocoloState`. Nothing moves a protocolo to `CLOSED` or back to `AWAITING_START` yet: that is step 5 (finalization).
- **Track:** derived by `tracksOf` from finalized attempts (latest one a failed TT-II or TT-R means recovery). It is checked on invite, accept and submit; the student search shows only students of the searcher's track; a protocolo that ran TT-R is a recovery one for good. Marked "Recuperación" in the team's page, the director and personal lists, and the group page.
- **Placement guards:** the protocolo is `AWAITING_START`; the group's stage is the protocolo's next stage (TT-R if recovery, else TT-I, TT-II after a finalized TT-I); the group's period is not before the protocolo's submission period and strictly after an earlier stage's period; the titular is neither director nor sinodal of the protocolo; the seguimiento is neither its director nor one of its sinodales. Directores and sinodales cannot change after approval today, so checking at placement is enough.
- **Placed, then:** an `Intento` row is created for every active member. A draft group leaves the protocolo `GROUP_ASSIGNED`; publishing (or placing in a published group) starts the stage (`TT_x`). Before it starts a protocolo can be taken out; until finalized it can be moved to another group of the same stage (a started one only to a published group) or get another seguimiento.
- **Group edits:** code and dates change any time (dates must stay inside the period); stage, period and titular only while it is a draft with no protocolos. Only a draft group without protocolos is deleted. Code uniqueness ignores case (index on `lower(code)`).
- **Who sees it:** the titular and the seguimiento can open the protocolo (and download its formato), like its directores.
- **Notifications:** `group_assigned`, `group_changed`, `group_removed`, `stage_started`, `seguimiento_named`, `seguimiento_removed` (in `protocolo.notifications.ts`). Each person's text depends on their role in it. The sinodales are told when the stage starts.
- **Not done in this step:** the channel (step 2), grades beyond the columns, finalization.

## 11. Step 2 as built (the channel core)

Built: publications (announcements) with an audience, attachments, comments, the chat and notifications, the
read-only rules, and the channel page. Migration `20261212001400_canal`. Assignments and meetings (steps 3 and 4)
will add values to `CanalItemKind` and use the same audience, comments and attachments.

- **Code:** module `src/domain/canal` (`CanalAccess` is the one place that says who is who; `CanalService`; `canal/:id` routes where `:id` is the execution). Contracts: `canal.ts`. Tables: `canal_items` (with `visible_roles`), `canal_item_archivos`, `canal_comentarios`; the enum `TtRole` reuses the contracts' role names.
- **Roles are derived, never stored:** alumno (has an `Intento`), director (of the protocolo), sinodal (holds a slot), profesor_seguimiento (of the execution), profesor_titular (of the group). personal_CATT has none and only reads.
- **Visibility:** the alumnos always see a publication; the others when their role is in its audience (default all) or they wrote it. Items a person may not see do not exist for them (404, also for its files and comments). The author changes the audience at any time, even when the channel is read-only.
- **Rights:** directores, seguimiento and titular publish (as the first of titular, seguimiento, director they hold). Whoever sees a publication comments. Authors edit and delete their own publications (their comments and files go with it) and comments (a tombstone stays). Nobody else can.
- **Open for writing:** the execution is `IN_PROGRESS` and today (the clock) is inside the group's dates. Otherwise reads work and writes answer `channel_closed`.
- **Files:** `POST /archivos?kind=document` accepts PDF, PNG/JPEG/WebP, zip containers (zip, docx, xlsx, pptx, odt...), legacy Office files and plain UTF-8 text, decided by content; up to 10 MB, 5 per publication. Downloads are always attachments with `nosniff`. Whoever sees the publication downloads its files.
- **Chat:** `ConversationKind.CHANNEL`, one per execution (origin `ejecucion`), with the alumnos and directores as participants. It is opened the first time someone asks for the channel once the stage runs, and read in the existing `/mensajes` pages. Personal can read it (audited, as for any conversation). Closing it at finalization is for step 5.
- **Notifications:** `canal.item_published` (the people who see it, and those who gain it later) and `canal.comment` (the publication's author and earlier commenters who still see it, grouped per publication while unread).
- **Pages:** `/canal/:id` (publish, audience, files, comments, link to the chat), `/grupos/:id` for the titular (the way to each channel), links from the protocolo page, "Mis grupos" and the group page of personal.
- **Not done:** older publications are not paged (the latest 100 are shown); attachments cannot be added after publishing; no live updates (notifications and a reload).

## 12. Fixes after step 2, and step 3 as built (assignments)

**Fixes.** (1) Alumnos have a direct "Mi canal" link in the navigation (`/canal`): it opens the running stage of their protocolo, or the latest one. (2) Once a protocolo has a dictamen, everyone who can see it sees who its sinodales are (never the volunteers); before, only personal, the jefe, and the sinodales themselves do.

**Assignments** are publications of kind `ASSIGNMENT` in the channel, with the same audience, comments and attachments. Migration `20261212001500_canal_tareas` (the file that existed before was renamed in place; it is applied to the test DB only).

- **Creation:** by whoever publishes. Optional due day; required maximum (`maxPoints`) or a rubric (1 to 20 criteria; the maximum is their sum). Points are whole numbers (max 1000). Maximum and rubric cannot change afterwards; the due day can (`PATCH` with `dueOn`, null removes it).
- **Hand-in:** one per assignment for the whole team. Any alumno of the stage hands in text and/or up to 5 files, while the channel is open; anyone on the team can replace it (the old files are deleted) until the assignment has any grade. Late work is accepted and marked, comparing the business day (the clock) with the due day. Only the alumnos and the author see the hand-in and its files.
- **Grades:** only the author, per alumno, while the stage runs. Without a rubric: points up to the maximum. With a rubric: one score per criterion, each up to its maximum, the grade being the sum. Grades can be corrected by the author; a comment is optional. Each alumno sees only their own grade; the author sees the whole team (ungraded members with no points); nobody else sees any. Grades do not feed the final grade (step 5 uses the separate seguimiento grade of 0 to 2).
- **Notifications:** `canal.submitted` (to the author, grouped per assignment), `canal.graded` (to each alumno whose grade is new or changed), `canal.assignment_due` (the day before the due day, to the alumnos of a running stage whose team has not handed in, once per assignment and day; scanner `canal.assignment-due` at 07:00).
- **Code:** `canal.view.ts` (read model), `submit` and `grade` in `CanalService`, `canal.scanners.ts`; routes `PUT canal/:id/items/:itemId/submission` and `…/grades`; web `CanalAssignment.vue` inside `/canal/:id`.

## 13. Step 4 as built (alumnos publish; meetings and the agenda)

**Rule change.** Alumnos also publish: announcements and meetings (not assignments). The author role of a publication can now be `alumno` (`TtRole.ALUMNO`); an alumno may narrow the audience of their own publication like any author. Sinodales still only read. Migration `20261212001600_canal_reuniones` (test DB only).

- **Meeting:** kind `MEETING` with a day (`heldOn`, inside the group's dates), a time (`heldAt`, "HH:MM" in the institution's time) and an optional place or link. Same audience, comments and attachments as any publication. The author may change day, time and place while the channel is open; if something changed, everyone who sees it (but the author) is notified (`canal.meeting_changed`).
- **Attendance:** recorded by the author for the alumnos and directores who can see the meeting (present, absent, excused), from the day it is held and while the stage runs, and it can be corrected. The author sees every line; each attendee only their own; others none. Nothing else depends on attendance.
- **Agenda:** `GET /agenda` and the page `/agenda` list the upcoming meetings (today onwards, running stages) of every channel the person is in and may see, with a link to the channel. Meetings are not in the institutional calendar. personal_CATT has no agenda.
- **Reminder:** the day before, everyone who sees a meeting gets `canal.meeting_due` once per day and time (scanner `canal.meeting-due`, 07:00).
- **Code:** `CanalReunion`, `CanalAsistencia`; `markAttendance` and `agenda` in `CanalService`; routes `PUT canal/:id/items/:itemId/attendance` and `GET agenda`; web `CanalMeeting.vue`, `/agenda`, nav "Mi agenda".

## 14. Meeting invitations and "will attend" (after step 4)

Migration `20261212001700_reunion_invitados` (test DB only).

- **Invitation:** creating a meeting requires `invitedRoles`: one or more of any role (alumno, director, sinodal, profesor_seguimiento, profesor_titular). Everyone holding an invited role is invited. The author can change the invitation while the channel is open; the people who become invited are notified, and the answers of those no longer invited are dropped.
- **Visibility follows the invitation:** a meeting is seen by the invited roles (alumnos always see everything, invited or not); the audience editor does not apply to meetings (`use_invitation`). The author sees the meeting even if not invited.
- **Will attend:** every invitee may answer yes or no (`PUT canal/:id/items/:itemId/rsvp`) while the channel is open and until the day of the meeting, inclusive; it can be changed. The author sees all answers, each invitee only their own.
- **Attendance** is now recorded for all invitees (any role), not only alumnos and directores; recording an attendance keeps the answer. The agenda and the day-before reminder go to the invitees and the author; alumnos who are not invited see the meeting in the channel but not in their agenda.
- **Time simulation:** the demo clock remains a day-level clock. Deadlines and meetings only compare days, and a meeting's time is informative; see the decision in the conversation record.

## 15. Channel list and step 5 as built (final grade and finalization)

**Channel list.** Every participant, whatever the role, has "Mis canales" (`/canal`, backed by `GET /canal`): the channels of published groups where they are alumno, director, sinodal, seguimiento or titular, running ones first. With a single channel the page goes straight to it. Before, directores, sinodales and the profesores of seguimiento could only reach a channel from a notification.

**Step 5.** Migration `20261212001800_resultados` (test DB only). Routes `GET/PUT /ejecuciones/:id/resultados` and `POST /ejecuciones/:id/finalize` (module `seguimiento`, `ResultadoService`); web `CanalResultados.vue` inside `/canal/:id`.

- **Inputs:** per alumno, the seguimiento grade (integer 0 to 2) entered by the profesor de seguimiento, and the presentation grade (integer 0 to 8) entered by any director of the protocolo. Each person can enter and correct only their part, while the stage runs. The database checks the ranges.
- **Result:** final grade = seguimiento + presentation (integer 0 to 10), written when the titular finalizes. 6 or more passes. No override.
- **Who sees what:** seguimiento, directores, the titular and personal see every line with its parts; an alumno sees only their own line, and only after finalization; sinodales see none.
- **Finalize:** only the titular, only while the stage runs and every alumno has both grades; it cannot be undone. Results are written, the execution becomes `FINALIZED`, and the protocolo moves: TT-I with at least one passer goes back to `AWAITING_START` (to be placed in a TT-II group) and the members who did not pass leave it (`endedAt`); in every other case the protocolo is `CLOSED` and all its members leave. The chat of the stage is closed, the channel and the results become read-only, and the team, directores, sinodales, seguimiento are notified (`protocolo.stage_finalized`, also a timeline entry).
- **Reminder:** once per stage, when a group's end date has passed and the stage is not finalized, the titular is told (`seguimiento.finalize_due`, scanner at 07:00).
- **Assignment grades** (step 3) stay informative; they do not enter the final grade.

## 16. Bringing it together (after step 5)

No migration in this round.

- **Director limit:** directores can be chosen at any time (no period needed, no limit check). The limit is checked only when the protocolo is submitted, counting the profesor's protocolos that are submitted or running (everything except DRAFT, CANCELED and CLOSED). The sinodal limit also stops counting CLOSED. `atLimit` in the choices list is only a hint ("cupo lleno por ahora").
- **Live refresh:** the server emits `data.changed` over the websocket with topics (`canal:<id>`, `protocolo:<id>`, `protocolos`, `canales`, `agenda`, `grupos`, `admin:users`) to the people concerned (channel participants plus personal; the whole audience of a protocolo for its events; personal for account changes). Pages use `useLive(topics, reload)`: a reload is debounced, waits while the person is typing in a field, and also fires on any new notification. Proposals and messages keep their own paths.
- **Push when the tab is not in front:** each tab reports `{type: "presence", active}` (visible and focused) over the socket. Browser push is skipped only when some tab of the person is active (`RealtimeGateway.isViewing`); it is sent when tabs are in the background, unfocused or closed.
- **Accounts (personal_CATT):** `PUT /admin/users/:id/status` (`active` or `disabled`) for profesores and alumnos (never oneself); disabling ends their sessions. Before disabling, `GET /admin/users/:id/responsibilities` lists what the profesor still holds (titular, seguimiento, director, sinodal in unfinished work); the UI shows it in the confirmation. Duties are not moved by disabling.
- **Alumnos (personal_CATT):** `GET /admin/alumnos` (name or boleta search, account state, track, paged) and `GET /admin/alumnos/:id` with every attempt (stage, group, period, grades, result). Page `/admin/alumnos`, `/admin/alumnos/:id`. The track is derived as before.
- **Profile links:** `PersonLink` replaces plain names across the pages. Profile access widened: people of the same stage (alumnos, directores, sinodales, seguimiento, titular) can open each other's profile. personal_CATT already opened every profile.
- **Reassigning:** personal replaces the titular of a group (`PUT /admin/grupos/:id/titular`, until all its stages are finalized, same people rules as when placing) and a director (`PUT /protocolos/:id/directores/:position`, any state but DRAFT, CLOSED, CANCELED; an existing profesor or externo; no limit check; not someone who is titular, seguimiento or sinodal of it). The ones leaving and arriving are notified and an audit entry is written. A position still waiting for an externo's approval cannot be replaced.

## 17. Fixes after the first review

- **Volunteers:** the members of an academia whose slot is open to volunteers (published, no sinodal, protocolo in `SINODAL_SELECTION`: the same call the sinodal queue shows) can open that protocolo and download its formato before offering themselves, to judge whether they fit. Access ends when no slot of their academia is open any more (unless they hold or volunteered for a slot).
- **Grades and the dates:** grading an assignment (the form and `PUT …/grades`) works only while the channel is open: the stage runs and today is inside the group's dates (`channel_closed` otherwise). The final grades (seguimiento, presentation) and the finalization are not tied to the dates: they stay open until the titular finalizes, so a stage can still be closed after its end date.
- **Group codes:** unique within a period (ignoring case), not across the system; migration `20261213000000_grupo_code_per_periodo`. Notifications and some lists show only the code, so the same code in two periods reads the same there.
- **Custom SQL** is documented in the migrations and cataloged in `docs/migrations-custom-sql.md` (with the squash checklist).

## Update 2026-12-14: people and photos in the channel

- `GET /canal/:id` also returns `participants`: everyone in the channel, one entry per role (a person with two roles
  appears twice), ordered by role then name. Every participant and personal receive the same list, sinodales included
  (decided with the product owner; people of one stage can already open each other's profile).
- `avatarId` (a file id) is set on participants and on the authors of publications and comments only when the viewer
  may see that person's profile (`ProfileService.canView`), so the photo never 404s in the browser. Someone who left
  the channel keeps no photo (initials).
