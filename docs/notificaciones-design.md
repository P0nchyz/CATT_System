# Notifications: design

Status: decisions agreed; **all four steps are built** (core and inbox, domain events and rules, browser push, scheduler and reminders). Written before implementation, like the other phase docs.

## 1. Goals and scope

One notification system that every present and future module uses (protocolos, proposals, messages now;
TT class tracking "Classroom style" and more later). Adding a new kind of notification must mean adding
rules in the module that owns the event, not touching the notification core.

Decided with the user:

- **No email, ever** (out of scope for the project). Channels are the in-app inbox, the websocket, and browser
  push (Web Push).
- Events are emitted **after commit** (`DomainEvents`). A crash between commit and emit can lose one
  notification; accepted. Time-based reminders do not depend on events (section 6), so they are not lost.
- Messages get **read markers** now (one `lastReadAt` per participant), so unread counts and aggregated
  message notifications work.
- **Scheduled reminders are in** (review deadlines first).
- **No per-user preferences** this phase, but the data model leaves room for them (a `category` on every type).
- Alumno registration approved/denied is not notified (they cannot log in yet and there is no email).

## 2. What exists today

- `DomainEvents` (`shared/events`): in-process, `emit({type, recipients, data})`, handlers never break the emitter.
- Emitted now: `inquiry.received|accepted|denied|selected`, `message.created|updated`,
  `conversation.opened|closed`. Protocolo, identity and calendar emit nothing.
- The websocket gateway (inside the messaging module) pushes a fixed whitelist of events to connected users.
- pg-boss and a worker process exist; the queue registry (`shared/event-bus/queues.ts`) is empty.
- The protocolo timeline (`protocolo_eventos`) and the audit log are records, not notifications.
- Sinodal review due dates exist only as dates in the database; nothing watches them.

## 3. Architecture

```
domain write ──commit──▶ DomainEvents.emit(event)            (ids only, never text)
                               │
                 NotificationService (core)  ◀── rules registered by each domain
                   1. find rule(s) for event.type
                   2. rule.recipients(event) → user ids       (active accounts only, de-duplicated)
                   3. rule.render(event) → title, body, url   (Spanish text, snapshot)
                   4. insert Notification rows (dedupe / aggregate)
                               │
                       emit `notification.created`
                               │
              ┌────────────────┼──────────────────┐
         inbox (the row)   websocket push     Web Push job (pg-boss) ── only if the user
         source of truth   to open tabs       has no open socket
```

### 3.1 Modules

- `shared/realtime` (new, moved out of messaging): the authenticated websocket (`RealtimeGateway`): session
  auth, same-origin check, `pushTo(userIds, event)`, `isOnline(userId)`, stale-session sweep. Messaging and
  notifications both use it; neither depends on the other for sockets. This removes the module cycle that
  would appear if notifications had to ask the messaging module whether a user is connected.
- `domain/notification` (new): the core. Imports no other domain. Exports `NotificationService` and
  `NotificationRegistry`.
- Each domain registers its rules in its own constructor, the same pattern as `ArchivoService.registerReader`
  and `ProfileService.registerRelation`:

```ts
notifications.register({
  event: "protocolo.submitted",
  category: "protocolo",
  recipients: async (e) => personalIds(),
  render: (e) => ({
    title: "Protocolo enviado a revisión",
    body: e.data.title,
    url: `/protocolos/${e.data.protocoloId}`,
  }),
});
```

A rule may also set `group` (aggregation key) and `dedupe` (idempotency key), see 3.3.

### 3.2 Data model

- `Notification`: `id` (uuid v7), `userId`, `type` (event name), `category` (`protocolo`, `propuesta`,
  `mensaje`, `calendario`, later `seguimiento`...), `title`, `body`, `url`, `data` (json, ids only),
  `groupKey?`, `count` (default 1), `dedupeKey?`, `createdAt`, `readAt?`. Indexes: `(userId, readAt, createdAt)`;
  unique `(userId, dedupeKey)` where `dedupeKey` is not null; unique `(userId, groupKey)` where `readAt` is null.
- `PushSubscription`: `id`, `userId`, `endpoint` (unique), `p256dh`, `auth`, `userAgent?`, `createdAt`,
  `lastSuccessAt?`, `failures`.
- `ConversationParticipant.lastReadAt`.
- Later (not now): `NotificationPreference(userId, category, channel, enabled)`. `category` already exists on
  every row, so no migration of notifications is needed to add it.

### 3.3 Rules of the core

- **Recipients** are resolved when the event is handled, from the database (team of a protocolo, sinodales of
  a slot, jefe of an academia, all personal...). Only active accounts receive anything. The actor of an
  event never notifies themselves.
- **Content** is rendered once, in Spanish, and stored as a snapshot (the push worker and the service worker
  cannot call the API). Payloads carry ids and titles, never message text or file contents.
- **Aggregation** (`group`): while a notification with the same `groupKey` is unread, a new event updates
  that row (count +1, newer body and `createdAt`) instead of adding another. Used for messages: one entry
  per conversation, not one per message. Opening the conversation (`POST /conversations/:id/read`) marks it read.
- **Dedupe** (`dedupe`): a repeat of the same key for the same user is ignored. Used by scheduled reminders
  (`review.due:{slot}:{date}`) so a scan can run twice safely.
- **Fan-out on write**: one row per recipient. Fine at this scale (a class is tens of people); batch insert.
- **Retention**: read notifications are deleted after 90 days by a daily job.

### 3.4 API (all for the logged-in user)

`GET /notifications?before=&unread=` (newest first, cursor), `GET /notifications/unread-count`,
`POST /notifications/:id/read`, `POST /notifications/read-all`. Messages: `POST /conversations/:id/read`;
the conversation summary gains `unreadCount`. Push: `GET /push/key`, `POST /push/subscriptions`,
`DELETE /push/subscriptions`. Socket event: `notification.created` (the full notification) and
`notification.read` (so other tabs update the badge).

### 3.5 Web Push

- Standard Web Push with VAPID keys (`VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY`, `VAPID_SUBJECT` as the site URL,
  not a person's address) and the `web-push` library (new dependency).
- A pg-boss queue `notification.push` (with a dead-letter queue) is declared in the registry. The API enqueues
  one job per subscription of each recipient who has **no open socket**; the worker sends it. Subscriptions
  answering 404 or 410 are deleted.
- The browser side is a service worker (`public/sw.js`: show the notification, open `url` on click) and an
  opt-in switch (needs a user gesture) on the notifications page. Works on `localhost` and HTTPS only.
  Safari on iPhone needs the site installed as an app. Push is best effort; the inbox is the source of truth.
- If the worker is not running (development), push jobs wait in the queue; the inbox and socket still work.

### 3.6 Scheduled reminders

A domain registers a scanner: `scheduler.register({ name, cron, run })`. The core schedules each one with
pg-boss in the worker. A scanner asks the database "what is due" using `ClockService` (so the simulated
clock works for demos) and emits events with a dedupe key. Changing the simulated date also enqueues a scan.
First scanner: sinodal review due tomorrow and overdue (to the sinodal and to personal). The calendar
registration-window reminders use the same mechanism (optional).

### 3.7 What this gives later (TT class tracking)

A new module only has to: emit events after commit, register rules (recipients by class membership, text,
url), and optionally scanners. Grouping, dedupe, inbox, socket, push, read state and (later) preferences
come for free. If volume ever outgrows fan-out on write, the rule interface does not change.

## 4. Event catalog (rules to register)

Default: all yes. Recipients exclude the actor.

| Domain    | Event                                                           | Recipients                                   |
| --------- | --------------------------------------------------------------- | -------------------------------------------- |
| protocolo | invited to a draft                                              | the invited alumno                           |
|           | invitation accepted, rejected, cancelled; member joined or left | team                                         |
|           | submitted for format check                                      | personal                                     |
|           | format approved, format rejected                                | team and directores                          |
|           | named director of a draft                                       | that profesor                                |
|           | externo director approved                                       | team                                         |
|           | sinodal slot open                                               | jefe of the academia                         |
|           | sinodal assigned, unassigned                                    | that profesor (and team on assignment)       |
|           | review started (due date)                                       | sinodales, team, personal                    |
|           | evaluation uploaded                                             | personal                                     |
|           | dictamen, restructuring, round 2, canceled, awaiting start      | team, directores, sinodales                  |
| propuesta | inquiry received                                                | the profesor                                 |
|           | inquiry accepted, denied, selected, closed                      | the alumno                                   |
|           | proposal closed or archived                                     | students with accepted or selected inquiries |
| mensaje   | new messages (aggregated per conversation)                      | other participants                           |
| identity  | new alumno registration                                         | personal                                     |
| scheduler | review due tomorrow, review overdue                             | sinodal, personal                            |

## 5. Order of work

1. **Core and inbox.** Move the gateway to `shared/realtime`; notification module (tables, registry, service,
   API, socket events); message read markers; rules for proposals, inquiries and messages (events already
   exist); frontend bell, unread badge and `/notificaciones` page.
2. **Domain events and rules** for protocolo (all states, slots, evaluation), identity (new registration)
   and calendar.
3. **Web Push**: keys, subscriptions, `notification.push` queue, worker, service worker, opt-in UI.
4. **Scheduler and reminders**: scanner registry, review deadline scanner, retention job, clock hook.

Each step ends with tests, a minimal frontend, a seed update and docs, as before.

## 6. Assumptions to confirm

- "Personal" means every active personal_CATT account. (confirmed)
- The notification text is Spanish only, rendered once on the server. (confirmed)
- Push is sent only when the user has no open tab (socket) at that moment. (confirmed)
- A single API instance (the websocket presence check lives in memory). (confirmed)
- Notification rows for inquiries/messages of a closed or archived entity stay until read or 90 days.

## 7. Step 1 as built

- `shared/realtime`: `RealtimeGateway` (moved from messaging), global module; `isOnline(userId)` is ready for
  Web Push. It pushes the whitelisted domain events (messages, conversations, `notification.created`,
  `notification.read`) to `recipients`. The socket schema now lives in `contracts/realtime.ts`.
- `domain/notification`: `NotificationRegistry` (rules: `event`, `category`, `recipients?`, `render`, `group?`,
  `dedupe?`), `NotificationService` (resolves active recipients, never the `actorId`, stores, emits
  `notification.created`; list, unread count, read one / all / by group) and the `/notifications` API.
  `DomainEvent` gained `actorId?`; `DomainEvents.idle()` waits for handlers (used by the seed and tests).
- Table `notifications` (migration `20261212001100_notifications`) with a partial unique index so a group has one
  unread row; `ConversationParticipant.lastReadAt` (existing participants start as read).
- Messages: `POST /conversations/:id/read`, `unreadCount` on the summary and detail; the rule groups messages
  per conversation (the row's `count` grows; the text of the messages is never stored in the notification).
- Proposals: rules for `inquiry.received|accepted|denied|selected`.
- Frontend: one shared websocket per tab (`useRealtime`), unread badge in the nav, `/notificaciones` page,
  unread marker in the conversations list; opening a conversation marks it read.

## 8. Step 2 as built

- **After-commit events inside transactions.** `DomainEvents.transaction(prisma, fn)` runs a transaction;
  `DomainEvents.queue(tx, event)` inside it holds the event until the commit (nothing goes out on rollback).
  `ProtocoloService.transact` wraps it and every write of the four protocolo services uses it. `queue` outside
  such a transaction throws, so a forgotten wrapper fails loudly in tests.
- **Protocolo.** Every timeline entry (`ProtocoloService.event`) now also queues `protocolo.<kind>`; `notify`
  queues the ones with no timeline entry (`director_named`, `evaluation_uploaded`). Rules live in
  `protocolo.notifications.ts`; recipients are read from the database when the event is handled (team,
  directores, sinodales, jefes of the three academias, personal). A rule's `render(event, to)` now receives the
  reader, so the link fits them (students `/protocolo`, others `/protocolos/:id`, profesores `/sinodales` for
  sinodal and jefe events).
- **Propuesta.** New `inquiry.closed` (reason `closed`, `archived` or `implemented`).
- **Identity.** `alumno.registered` tells personal (`/admin/solicitudes`). Approval and denial are not notified.
- **Aviso.** `aviso.published` (only when personal ticks "notify"; editing never re-notifies) goes to the post's
  audience, never the author; link `/avisos/:id`. See `avisos-design.md`.
- **Calendar:** nothing, see below.
- Differences from the catalog in section 4, on purpose:
  - Students and directores are **not** told who the sinodales are (the protocolo view hides it from them), so
    "sinodal assigned" goes only to that profesor.
  - "Invitation cancelled" goes to the invited alumno (the team did it); accepted and rejected go to the team.
  - Personal is not told about actions it did itself (starting the review, the dictamen): the actor is never
    notified. Rejection reasons (format, dictamen) are copied into the notification body for the people who can
    already read them.
  - Calendar has no events yet: the catalog lists none. The registration-window reminders belong to the
    scheduler (step 4).
  - A profesor whose proposal is archived or implemented tells only students with an **accepted** or
    **selected** inquiry (archive) or an **accepted** one (implemented).

## 9. Step 3 as built

- **Keys.** `VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY`, `VAPID_SUBJECT` (https URL or `mailto:`), all three or none
  (checked at startup). Generate them with `pnpm --filter @CATT_System/backend vapid` and add them to `.env`
  (see `.env.example`). Without them push is off: `GET /push/key` answers 404, nothing is queued, the worker
  logs a warning and the inbox and websocket keep working.
- **Table** `push_subscriptions` (migration `20261212001200_push_subscriptions`), one row per browser;
  subscribing again, or from another login on the same browser, updates the row. At most 10 browsers per person
  (the oldest go).
- **API:** `GET /push/key`, `GET /push/subscriptions` (my endpoints), `POST /push/subscriptions`,
  `DELETE /push/subscriptions` (body `{endpoint}`).
- **Endpoint allowlist.** The server POSTs to the endpoint the browser gives, so only `https` hosts of the push
  services are accepted: `fcm.googleapis.com` (Chrome, Edge, Brave, Opera), `*.push.services.mozilla.com`
  (Firefox), `*.push.apple.com` (Safari), `*.notify.windows.com`. Anything else is a 400 (no internal
  addresses). A new browser vendor means adding its host in `push.service.ts`.
- **Flow.** After a notification is stored, `PushService.announce` queues one `notification.push` job per browser
  of the person, only when `RealtimeGateway.isOnline` is false. The worker (`PushWorker`, in `WorkerModule`)
  loads the subscription and the notification, skips it if it was read meanwhile, sends the snapshot
  `{id, title, body, url}` with `web-push` (TTL one day), records the success, deletes the subscription on 404 or
  410, and throws on other failures so the queue retries (3 times with backoff, then the dead-letter queue).
  Without the worker running, jobs wait in the queue.
- **Browser.** `public/sw.js` shows the notification (`tag` = notification id, so a grouped one replaces itself) and
  opens or focuses the site on click (same-origin links only). The switch is on `/notificaciones`
  (`PushToggle`, `usePush`); it needs `localhost` or HTTPS, and on iPhone the site installed on the home screen.
- **Not verified:** a real browser receiving a push (needs VAPID keys in `.env` and the worker running).
  The tests use a fake sender for the queue and the worker, and check the real sender is configured with valid keys.

## 10. Step 4 as built

- **`shared/scheduler`.** `SchedulerService.register({name, cron, run})`, called from a domain's constructor.
  At startup it writes each cron entry to pg-boss (`schedule`, keyed by name, institution time zone, `missed: once`
  so a day the worker was down is caught up once) and handles the queue `scheduler.run`.
- **Where it runs (differs from section 3.6).** Cron entries are enqueued by the **worker** process (it already
  owns scheduling), but the scanners run in the **API** process: that is where the notification rules, the
  websocket and the "has a tab open" check live. Without the worker, the schedule does not fire, but moving the
  demo clock still works (below). A scanner failing is logged and the job fails.
- **Clock hook.** `PUT` and `DELETE /admin/clock` call `runAllSoon()`: one `scheduler.run` job per scanner
  (de-duplicated while pending), so a demo sees the reminders as soon as the date moves.
- **Scanners.**
  - `protocolo.review-deadlines` (daily 07:00): for each slot of a running review whose sinodal has not uploaded
    this round's evaluation: due **tomorrow** (calendar day, by the business clock) gives `protocolo.review_due`
    to that sinodal; due **before today** gives `protocolo.review_overdue` to the sinodal and every personal
    account. Rules dedupe on protocolo, slot, round and due date, so each reminder is sent once; a refilled slot
    with a new due date reminds again.
  - `notifications.retention` (daily 03:30): deletes read notifications older than 90 days; unread ones stay.
- **Choices to confirm:** "tomorrow" is the next calendar day, so a Monday deadline is reminded on Sunday (the
  daily scan runs on weekends); overdue is notified once, not every day; personal is told only about overdue
  reviews, not about the day before. The calendar registration-window reminders were optional and are not built.
