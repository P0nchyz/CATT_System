# Protocolo phase: design for review

Status: **draft for review, no code written.** Everything here comes from the discussion; anything I
had to decide myself is marked **(to confirm)** and collected in section 11.

## 1. Scope

In: the protocolo from Draft to AwaitingStart or Canceled, including members and invitations,
directores (profesor or director_externo), director_externo requests, the format check, the public
ID, academia assignment, sinodal selection, evaluation, dictamen and the second round.

Out (later phases): postponement, classes, TT-I / TT-II / TT-R execution, grading and attempts, the
student track rule, the procedure to change members or directores after submission, notifications,
profiles, profesor-published propuestas.

Removed: the old `Protocolo` model, `Alumno.protocoloId`, the round-based status list in contracts.
Kept for later: the `PropuestaProtocolo` constants.

## 2. Roles

| Role             | In this phase                                                                            |
| ---------------- | ---------------------------------------------------------------------------------------- |
| alumno           | Creates a draft, invites students, picks directores, submits, resubmits, sees the result |
| profesor         | Can be a director (named by students), a sinodal, and a jefe de academia                 |
| director_externo | Created on approval; can only view the protocolos they direct                            |
| personal_CATT    | Format check, public ID, externo approval, academia assignment, dictamen, limits         |

"The academy" in the old notes means personal_CATT everywhere.

## 3. State machine

States: `DRAFT`, `FORMAT_CHECK`, `ACADEMY_APPROVED`, `SINODAL_SELECTION`, `IN_EVALUATION`,
`AWAITING_DICTAMEN`, `RESTRUCTURING`, `AWAITING_START`, `CANCELED`. A `round` field (1 or 2) goes with
the evaluation states. There is no stored "expired" state.

```mermaid
stateDiagram-v2
    [*] --> DRAFT: alumno creates
    DRAFT --> FORMAT_CHECK: submit
    FORMAT_CHECK --> DRAFT: personal rejects (reason)
    FORMAT_CHECK --> ACADEMY_APPROVED: personal approves (public ID)
    ACADEMY_APPROVED --> SINODAL_SELECTION: personal confirms academias
    SINODAL_SELECTION --> IN_EVALUATION: third slot filled
    IN_EVALUATION --> SINODAL_SELECTION: a sinodal is removed
    IN_EVALUATION --> AWAITING_DICTAMEN: three evaluations in
    AWAITING_DICTAMEN --> AWAITING_START: dictamen uploaded, all approved
    AWAITING_DICTAMEN --> RESTRUCTURING: dictamen uploaded, rejected, round 1
    AWAITING_DICTAMEN --> CANCELED: dictamen uploaded, rejected, round 2
    RESTRUCTURING --> IN_EVALUATION: resubmitted (round 2)
    DRAFT --> [*]: last member leaves (deleted)
    AWAITING_START --> [*]
    CANCELED --> [*]
```

| Transition                           | Who                                                                              | Guards                                                                                                                                                                                                | Effects                                                                                                     |
| ------------------------------------ | -------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------- |
| create                               | any active alumno                                                                | not in another protocolo                                                                                                                                                                              | rejects their other pending invites                                                                         |
| DRAFT → FORMAT_CHECK                 | any member                                                                       | inside a registration window of the current period; no pending invites; formato PDF present; 1 to 2 valid directores (4.4); director limits ok for the current period; every externo request complete | sets `periodoId` (current period), `submittedAt`                                                            |
| FORMAT_CHECK → DRAFT                 | personal                                                                         | reason required                                                                                                                                                                                       | members and directores keep their place; request data editable again                                        |
| FORMAT_CHECK → ACADEMY_APPROVED      | personal                                                                         | every externo director approved first (4.5)                                                                                                                                                           | public ID set                                                                                               |
| ACADEMY_APPROVED → SINODAL_SELECTION | personal                                                                         | academia chosen for all three slots                                                                                                                                                                   | slots become visible to the jefes of those academias                                                        |
| SINODAL_SELECTION → IN_EVALUATION    | automatic                                                                        | all three slots have a sinodal                                                                                                                                                                        | each gets 5 working days from now (round 1 or 2)                                                            |
| IN_EVALUATION → SINODAL_SELECTION    | jefe or personal removes a sinodal, or a missed deadline is flagged and acted on | the sinodal has not uploaded                                                                                                                                                                          | the slot empties; the replacement gets a fresh 5 working days                                               |
| IN_EVALUATION → AWAITING_DICTAMEN    | automatic                                                                        | three evaluations uploaded                                                                                                                                                                            |                                                                                                             |
| AWAITING_DICTAMEN → …                | personal                                                                         | uploads the dictamen PDF with a reason; the outcome is fixed by the verdicts: all approve means approved, otherwise rejected                                                                          | approved: AWAITING_START. Rejected in round 1: RESTRUCTURING. Rejected in round 2: CANCELED (members freed) |
| RESTRUCTURING → IN_EVALUATION        | any member                                                                       | title, description or formato changed (any subset); no deadline for now                                                                                                                               | round 2, same sinodales, fresh 5 working days each                                                          |

Working days are Monday to Friday minus calendar events of kind `holiday`. A deadline is a date
computed from `ClockService`, so a simulated clock moves it too. "Missed" is derived (today is past
the due date and no evaluation exists), so no scheduler is needed; it shows up as a flag on the
jefe's and personal's lists.

## 4. Rules

1. **One protocolo per student.** Membership rows have `endedAt`; a unique partial index on
   `alumnoId WHERE endedAt IS NULL` enforces it. Cancel and delete end the memberships.
2. **Members.** All members are equal. Any member edits, invites and submits. The author is recorded
   for audit only. Members may leave only in DRAFT. When the last one leaves the draft and its
   files are hard-deleted, after a warning to that member.
3. **Invitations.** Only active alumnos found by boleta or name, and only ones without a protocolo.
   The invitee must accept. Any member can cancel. Accepting, or creating a draft, rejects the
   student's other pending invites.
4. **Directores.**
   1. One or two, each a profesor with an active account, or a director_externo (with an account, or a request).
   2. An externo requires a profesor as the other director, so two externos is invalid.
   3. The same person cannot appear twice.
   4. Per-period limits: a profesor at the limit cannot be chosen, and it is re-checked at submit. They apply with the
      current period's value; in a gap no director can be chosen and nothing can be submitted. The
      count is every director row on any non-terminal protocolo, drafts included. A jefe cannot override it.
   5. Directores and members can see the protocolo from the draft on. Externos without an account see nothing.
5. **Director externo requests.**
   - The request lives inside the draft: name, surnames, email, phone, CV PDF, cédula number
     (7 to 8 digits) and cédula PDF. Nothing exists outside it until approval.
   - Looking up a cédula shows name and email of an approved externo, who can then be selected. Externos
     with an account can also be picked from a list (name and email).
   - An email that already belongs to any user blocks the request at once.
   - The request is not editable while the protocolo is submitted, only after a rejection.
   - Personal approves it during the format check. That creates the user (type director_externo,
     no account yet) with the cédula as a unique key, and issues an invitation link handed over manually.
     If the cédula is already registered, personal cannot approve it and rejects the protocolo; the
     students resubmit selecting the existing account. There is no separate reject.
   - An externo with an account can only view the protocolos they direct.
6. **Limits** live on the period: directores per profesor and sinodales per profesor. A new period
   copies the previous one; the first must be set explicitly; empty is not allowed.
7. **Public ID.** Format `YYYY-AXXX`, unique. How it is produced: see section 11.
8. **Sinodales.**
   - Three slots. Personal sets an academia per slot (privately at first), then confirms all at once.
     An academia can fill several slots. A slot's academia can change while it has no sinodal.
   - Only profesores who belong to an academia can be sinodales. Never an externo or alumno.
   - The same profesor cannot hold two slots; a director of the protocolo cannot be its sinodal.
   - The jefe either assigns a member directly or publishes the slot. Members volunteer (any number of
     slots, can withdraw) and the jefe picks. Members at their limit are greyed out, and the limit
     is checked again when picked. The jefe cannot override it.
   - Volunteers, and assigned sinodales, can see everything in the protocolo.
   - Until all three slots are filled nobody can evaluate.
9. **Evaluations.** One per slot and round: verdict (approve or reject) plus a PDF. Files from earlier
   rounds are kept. Students see only the result and can download the dictamen, never the evaluations.
10. **Files.** PDF only, 10 MB each, validated by content. Uploaded first (unattached) and then
    referenced. Downloads go through the API with the same visibility as the protocolo.
11. **History.** Every transition and reason is stored (`ProtocoloEvento`) and shown as a timeline to
    members and personal. Everything is also audited as elsewhere.

## 5. Visibility

| Who                                                    | Sees                                                                   |
| ------------------------------------------------------ | ---------------------------------------------------------------------- |
| Members, directores (profesor or externo with account) | The protocolo from the draft on, its files, the timeline, the dictamen |
| personal_CATT                                          | Everything, including pre-assigned academias                           |
| Jefe                                                   | The protocolos where a slot has their academia, after confirmation     |
| Volunteers and sinodales                               | The whole protocolo and its files                                      |
| Anyone else                                            | Nothing                                                                |

## 6. Data model (sketch)

- `Archivo`: key, filename, size, sha256, uploader.
- `Protocolo`: title, description, state, round, publicId?, periodoId?, formatoId, author, submittedAt.
- `ProtocoloMiembro` (protocolo, alumno, endedAt?), `ProtocoloInvitacion` (protocolo, alumno, invitedBy).
- `ProtocoloDirector` (protocolo, position, exactly one of: profesor, externo user, externo request) and
  `SolicitudDirectorExterno` (1:1 with the director row, holds the request data and its two files).
- `DirectorExterno` gains `cedula` unique and file references in place of the old URLs.
- `SinodalSlot` (protocolo, slot 1 to 3, preAcademia, academia, published, sinodal, assignedAt, dueDate),
  `SinodalVoluntario` (slot, profesor).
- `Evaluacion` (protocolo, round, slot, profesor, verdict, file), `Dictamen` (protocolo, round, result, reason, file).
- `ProtocoloEvento` (timeline). `Periodo` gains `maxDirectoresPorProfesor` and `maxSinodalesPorProfesor`.
  `CalendarEvent` gains `kind`: informational, registration, holiday.

## 7. API (summary)

- **Alumno:** create or read my protocolo; edit title and description; invitations (send, cancel, mine, accept, reject);
  search students; leave; set directores; look up and list externos; submit; resubmit; upload and download files.
- **Personal:** list protocolos by state; approve or reject the format; approve an externo; pre-assign and confirm academias;
  change or remove a sinodal; upload the dictamen; set period limits.
- **Jefe:** list my slots; publish; see volunteers; assign or remove.
- **Profesor:** available slots; volunteer or withdraw; my evaluations; upload an evaluation.
- **Calendar:** event kinds; limits on periods.

## 8. Screens

Alumno: my protocolo (state, timeline, members, directores), invitations, new protocolo form, externo form,
dictamen download. Personal: protocolo list, format check (with externo approval and ID), academia assignment,
dictamen upload, limits on the period page. Jefe: slots to fill and volunteers. Profesor: open slots,
my evaluations. Externo: a read-only list of protocolos they direct.

## 9. Impact on existing code

Drop the old protocolo model and constants. Add storage upload and download. Add the event kind to the
calendar and its seed. Extend invitations to director_externo. Seed gains protocolos in several states.
Period creation now needs the two limits (existing periods need a backfill).

## 10. Order of work

1. Foundations: drop the old model; files; calendar kinds; period limits.
2. Drafts, members, invitations, directores, submit.
3. Externo requests, format check, public ID, externo approval, invitation.
4. Frontend for 2 and 3.
5. Academia assignment, jefe selection, volunteering.
6. Evaluation, dictamen, restructuring and round 2.
7. Frontend for 5 and 6.

Each step ends with tests and a seed update.

Status: steps 1 to 3, 5 and 6 (backend and basic frontend) are implemented, each with the basic frontend it needs (`/protocolo` for students;
`/protocolos` and `/protocolos/[id]` for directores, with the format check and externo approval for
personal). The seed creates one draft (two members, one pending invitation, a director when a period is
current); protocolos past the draft need file storage, so the seed leaves them to the tests.

Decisions taken in step 6 (user answers first, then mine to confirm):

- Evaluations are final once uploaded. The deadline is the 5th working day after the start day (the start day
  is not counted; weekends and holiday events are skipped).
- After a removal, the slot's refill resumes the review by itself (`review_resumed`); only sinodales without a
  clock get a fresh one. The first start is still manual.
- Sinodales see each other's evaluations. I made that "once you have uploaded yours" (and the earlier rounds),
  so nobody is influenced beforehand. Personal always sees them; students, directores and jefes never do.
- A sinodal who has not uploaded can be removed by their jefe or personal during the review, which returns the
  protocolo to `sinodal_selection`; the others keep evaluating. Someone who uploaded cannot be removed.
- Late sinodales are flagged (`overdue`) in the jefe's queue and on the protocolo; they can still upload.
- The dictamen needs a PDF; the reason is required only when rejecting, and only members and personal read it.
- The first rejection goes to `restructuring` (students change name, description and/or formato; the evaluated
  formato is kept); a change is required to send round 2. A second rejection cancels and frees the students.

Decisions taken in step 5 (flag if wrong):

- The academia of a slot is private while the protocolo is `ACADEMY_APPROVED`; confirming moves it to
  `SINODAL_SELECTION` and makes it visible to that academia's jefe.
- An academia without a jefe can still be confirmed, but its slot waits: only the jefe can assign or publish.
- Filling the third slot does not start anything. Personal sees the sinodales and starts the review by hand
  (`POST /protocolos/:id/sinodales/start` -> `IN_EVALUATION`). The 5-working-day timers belong to step 6.
- Only held slots count toward the sinodal limit (volunteering does not). Checked at assignment and volunteering,
  with the profesor row locked; the same lock now guards the director limit.
- Until the review starts, the jefe of the slot's academia or personal can unassign a sinodal.
- Students and directores do not see the sinodales (names or academias); personal, the jefes, sinodales and
  volunteers do. Only personal and the slot's jefe see the volunteers.
- An academia with slots cannot be deleted (`in_use`). A volunteer or sinodal removed from an academia is
  only re-checked when assigning; existing assignments are kept.

Decisions taken in step 3 (flag if wrong):

- An approved externo can be picked before accepting their invitation (they are listed and found by cédula
  as soon as they exist); only a disabled account blocks. This is what lets students resubmit after a cédula clash.
- Password reset links also work for externos with an account, and invitation links for externos without one
  (the admin endpoints are generic).
- Rejecting the format clears `periodoId` and `submittedAt`; resubmitting sets them again.
- Approved-externo files move from the request to the externo (CV and cédula PDF).

## 11. Resolved and still open

Resolved:

1. Public ID format is `YYYY-AXXX` (e.g. `2026-A001`); it will change once the students' career attribute exists.
2. Academias are confirmed for all three slots at once.
3. Once a sinodal's timer is set they can keep evaluating, even if another slot becomes empty.
4. The dictamen reason is required only for a rejection.
5. The current period's limit applies at sinodal assignment too.
6. Existing periods are backfilled with limits (placeholder values, editable on the period).
7. Student search showing only active alumnos without a protocolo is acceptable.

8. The public ID is produced by `personal_CATT` when approving, with the whole ID pre-filled: the year of the
   current period, the letter `A` and the next number (highest + 1). The system validates the pattern
   `^\d{4}-[A-Z]\d{3}$` and uniqueness; sequence enforcement is left for later.

## Update 2026-12-14: photos and the phase path

- Contracts export `PROTOCOLO_PHASES` (the normal path as ordered phases) and `protocoloPhaseIndex`; `canceled` is outside it.
- People in the protocolo, propuesta and admin-grupo payloads carry `avatarId`, set only when the viewer may see that profile
  (`ProfileService.canView`, so the photo never 404s). Mappers leave it `null`; `PersonPhotosInterceptor` (profile module) fills
  it on those controllers' responses, with one query for the photos plus a visibility check per photo. A request-only
  director has no user and therefore no photo.
