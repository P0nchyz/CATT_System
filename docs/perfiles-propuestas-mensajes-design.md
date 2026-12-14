# Profiles, profesor proposals and messaging: design

Status: under discussion, no code yet. "Proposal" here is the profesor's proposal (`PropuestaProfesor`), not
the students' protocolo.

## 1. Scope

In: profiles; profesor proposals and student inquiries; a request-based messaging core with direct
conversations; starting a protocolo draft from a proposal.
Out (planned): read markers, group conversations, other request kinds, notification delivery. The messaging core
is built so that they plug in later.

## 2. Profiles

- Every account sees and edits its own profile: name, last names, email(s), phone(s), socials, avatar.
- Alumnos cannot change boleta, username (tied to boleta) or name. Everything else is editable.
- Visibility to others (changed 2026-12-14, product owner): **every signed-in user may open every profile**, whatever
  the type or relation. This also means avatars are readable by every signed-in user.
- What others see: name, role, boleta (alumnos) and avatar always, plus every email, phone and social link that is
  not marked private. Each of those has its own public flag, **public by default** (the migration also made the
  existing ones public); the owner unticks "público" to hide one. Personal and the owner always see everything.
  The username is for the owner and personal.
- Contact data is edited as whole lists (add, change, remove). Exactly one email and one phone is primary, and
  alumnos always keep at least one of each.
- Avatar: an image upload. Needs the image file kind (section 7).

## 3. Proposals

- A profesor creates as many as they want. Only the title is required (max 200). Description (max 4000) is
  optional. Zero or more files (PDF, 10 MB each), shown as reference material.
- Public to everyone logged in. Only active alumnos can send inquiries.
- States:
  - `OPEN`: nobody implements it; inquiries can be made.
  - `IN_DEVELOPMENT`: a draft implements it, from the moment the profesor selects an inquiry until the draft gets
    its public ID, including while the draft is in format check.
  - `CLOSED`: the draft implementing it got a public ID.
  - `ARCHIVED`: the profesor withdrew it.
- Only one draft implements a proposal at once. If that draft is deleted, canceled, or its student leaves it, the
  proposal goes back to `OPEN`. A draft rejected back from format check keeps it `IN_DEVELOPMENT`.
- The profesor can edit a proposal in any state. Edits are not copied to a draft that already took the data.
- Archiving closes the proposal's pending inquiries and conversations and detaches the implementing draft (the
  draft keeps its data, it just stops implementing).

## 4. Inquiries

- An active alumno sends one inquiry per proposal, with a message (max 2000). They can withdraw it at any time.
- A student may have several pending inquiries, up to 10.
- The profesor sees the inquiries on their proposals and accepts or denies them (a denial may carry a message).
  Accepting opens a direct conversation alumno to profesor. Denying, withdrawing, or archiving closes it. A profesor can reverse a denial.
- The profesor can accept several inquiries on one proposal (several conversations).
- Selecting one accepted inquiry starts the implementation: the proposal becomes `IN_DEVELOPMENT` and the
  student can start a draft from it. The title and description are copied (editable); the files stay visible
  as a reference, not attached. The student's other inquiries cannot be accepted any more and are withdrawn
  (same rule as pending protocolo invitations).
- Other accepted inquiries on that proposal and their conversations stay open until the proposal is
  `CLOSED`. If the proposal returns to `OPEN`, any of them can be selected.
- A student already in a draft or protocolo cannot send inquiries.

## 5. Messaging

- A `Conversation` has a `kind` (now `DIRECT`), participants, a state (`OPEN`, `CLOSED`) and the request
  that opened it (here an inquiry). Every future conversation follows the same shape: a request, an
  acceptance, then messages. A conversation can be closed from either end; a closed conversation is read-only.
- A message has text (max 2000) and up to 5 attachments (section 7). It can be edited and deleted by its
  author, and both are shown to everyone as "edited" and "deleted". (A deletion blanks the text and removes the
  attachments, only the tombstone remains: to confirm.)
- Real time with websockets: the client opens one authenticated socket (session cookie) and receives events for
  its conversations and inquiries. Everything also works by plain HTTP (history, send), the socket only pushes.
- Notification hook: the domain emits events (`inquiry.received`, `inquiry.accepted`, `message.created`, ...)
  through an internal event bus. The notification module will subscribe later. Nothing is delivered in this phase
  other than the socket push.
- Privacy: personal can read any conversation, every conversation shows participants a fixed notice that
  personal can read it, and each time personal opens one it is written to the audit log. (proposal)
- Limits (proposal): 20 messages per minute per user, 5 attachments and 2000 characters per message, 10
  pending inquiries per student. No block or mute: closing the conversation is the exit.

## 6. Data model (sketch)

- `Profile` data stays on `User` (+ `UserEmail`, `UserPhone`, `UserSocial`); `avatarUrl` becomes an `Archivo`
  reference.
- `PropuestaProfesor` (profesor, title, description, state, createdAt), `PropuestaArchivo` (proposal, archivo).
- `Consulta` (inquiry: proposal, alumno, message, state `PENDING|ACCEPTED|DENIED|WITHDRAWN|SELECTED|CLOSED`,
  response message, timestamps). Unique per proposal and alumno.
- `Protocolo.propuestaId` (nullable, unique while the proposal is implemented): the link for 3 and 4.
- `Conversacion`, `ConversacionParticipante`, `Mensaje` (text, editedAt, deletedAt), `MensajeArchivo`.
  The origin request is a nullable reference per kind (`consultaId` for now).

## 7. Files

Today only PDFs are accepted. This phase adds PNG, JPEG and WebP (validated by content) for avatars and message
attachments. Images get a server-generated thumbnail so conversations can embed them. (decision: add an image
library for thumbnails, or leave thumbnails for later?)

## 8. Order of work

Step 1 (profiles and the image kind) is implemented: `GET/PATCH /profile`, `PUT /profile/{emails,phones,socials,avatar}`,
`GET /users/:id/profile`, `POST /archivos?kind=image`. Images are PNG, JPEG or WebP (checked by content), served
inline; PDF-only places (formato, requests, evaluations, dictamen) reject them. Thumbnails come later.

Step 2 (proposals and inquiries) is implemented: `/propuestas` (list, mine, create, edit, archive/unarchive, up to
5 PDFs) and `/propuestas/:id/consultas` (send, withdraw, accept, deny with note, close, reverse a denial),
`GET /consultas/mine`. Accepting an inquiry opens no chat yet (step 3). `IN_DEVELOPMENT`, `CLOSED` and `SELECTED`
exist in the schema but are set only by step 4. A profesor may view the profile of any student who inquired on
their proposals. Accepting also checks the student is not in a protocolo.

Step 4 (link to drafts) is implemented. `POST .../consultas/:id/select` (accepted inquiry only, proposal must be
open) puts the proposal `IN_DEVELOPMENT` and the inquiry `SELECTED`, and withdraws that student's other inquiries
(closing their conversations). The student starts the draft with `POST /protocolos {propuestaId}`: title and
description are copied (editable), the proposal's files stay reference only, the proposal's profesor becomes the
first director (checked against the per-period limit; with no current period nobody can pick directores yet, so
none is added), and the draft stores `propuestaId`. Until the draft exists the profesor can `unselect` and the
student can withdraw (proposal back to `OPEN`). Deleting the draft (last member leaves) reopens the proposal and
the inquiry returns to `ACCEPTED`. A rejected format keeps it in development. Approving the format (public id)
closes the proposal and ends its other pending/accepted inquiries and conversations; the selected one stays.
Archiving detaches the draft (it keeps its data) and closes every inquiry. Students may later remove the profesor
from the directores like any other director. A selected student cannot send new inquiries.

Step 3 (messaging) is implemented. Accepting an inquiry opens a `DIRECT` conversation (origin `consulta`); closing
the inquiry, withdrawing it or archiving the proposal closes it, and either participant can close it too (a closed
conversation stays readable). Endpoints: `GET /conversations` (mine), `GET /conversations/all` (personal, no
content), `GET /conversations/:id`, `GET/POST /conversations/:id/messages` (newest first, `before` cursor),
`PATCH/DELETE /messages/:id`, `POST /conversations/:id/close`. Personal can read but never write; each opening is
audited (`conversation.read_by_staff`) and the detail carries the fixed notice. Messages: text up to 2000 and up to
five files (PDF or image, the sender's own and unused), 20 per minute per person.

Websocket: `ws://host/api/ws`, same origin, authenticated by the session cookie. The server only pushes
`message.created`, `message.updated`, `conversation.opened` and `conversation.closed`, to the participants. Sockets
are dropped when the session ends or the account is disabled (checked every minute). The connections live in one
process, so a second server instance would need a shared channel (Postgres LISTEN/NOTIFY or Redis) first.
`DomainEvents` (`shared/events`) is the hook for the notification module: besides the socket events it emits
`inquiry.received`, `inquiry.accepted` and `inquiry.denied`. Files now declare when they are in use
(`ArchivoService.registerUsage`) so nothing can be attached twice. The old unused socket.io placeholders in the
contracts were replaced. New dependency: `ws`.

1. Profiles (view and edit own, view others) and the image file kind.
2. Proposals and inquiries (without messaging: accept/deny only).
3. Messaging core, direct conversations opened by an accepted inquiry, websocket push.
4. Link to protocolo drafts (selection, copy, in development, closed) and the seed.

Each step ends with tests, a minimal skeleton frontend and a seed update.

## Update 2026-12-14: inbox as two panes, previews, photos, read receipts

- `/mensajes` is the parent route: the list on the left, the child route (`/mensajes/:id`, or an "elige una
  conversación" placeholder at `/mensajes`) on the right from 768 px; on a phone only one of them shows. Links from
  notifications still land on `/mensajes/:id`.
- The list carries `lastMessage` (author, the first 80 characters, deleted flag, number of files); personal's list
  of other people's conversations has no content (`null`), as before.
- Participants carry `avatarId`, set only when the viewer may see that person's profile (`ProfileService.canView`),
  so the photo request never returns 404 to the browser. Events pushed to everyone (`conversation.opened`) carry none.
- Read receipts: the conversation detail has `reads` (each _other_ participant's `lastReadAt`), empty for personal.
  The page shows "Visto" (or "Visto por N" in a group) under my last message once someone has read up to it. Reading
  a conversation emits `data.changed` (`conversation:<id>`) to the others so it appears live. This tells people when
  you read their messages; decided with the product owner.
- Deleting a message asks for confirmation (it is permanent: text and files are removed).
