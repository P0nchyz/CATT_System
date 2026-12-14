# Messaging (inbox, chat log, composer)

**Pages.** `/mensajes` (inbox) and `/mensajes/:id` (conversation). Pieces: `UiChatLog`
(`components/ui/UiChatLog.vue`), grouping helpers in `utils/chat.ts` (`groupMessages`,
`chatDayLabel`, `formatTime`), styles `.inbox*`, `.chat*`, `.msg*`, `.bubble*`, `.composer*` in `ui.css`.

## Inbox

Rows in one card: avatar (initials), names, state dot and last-activity time, unread pill (also read
as "n sin leer"). Unread rows have a bold name. Row height 72 px, whole row is the link.

## Conversation

- **Header:** back link (icon, labelled), up to two overlapping avatars, names, state badge, close
  button for participants. Under it a one-line staff-access notice.
- **Log:** `role="log"`, focusable, opens at the newest message, follows new messages while the reader
  is near the bottom, keeps the position when older messages load. Day separators ("Hoy", "Ayer",
  date). Messages of one author within five minutes form a group: name and avatar once, one time
  stamp under the last bubble.
- **Bubbles:** own messages right in `action` (white text, 6.4:1), others left on `surface` with a
  `line` border. Deleted: italic note. Edited: tag next to the time. Images as rounded thumbnails
  that open the original, files as underlined links with an icon.
- **Edit / delete:** icon buttons with labels. On hover devices they appear on hover or focus;
  on touch they are always shown.
- **Composer:** attach (round button), auto-growing textarea (`field-sizing: content`, up to 9 rem),
  send. Enter sends, Shift+Enter adds a line (hint shown from 768 px, linked with `aria-describedby`).
  Attachment chips with remove buttons. Closed or read-only conversations show a note instead.

## Not done (needs structure agent)

Two-pane layout on desktop (a parent `pages/mensajes.vue` holding the list and `<NuxtPage/>`);
last-message preview in `ConversationSummary`; avatars in conversation participants; read receipts.
