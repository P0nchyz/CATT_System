# Avisos (feed of announcements)

personal_CATT publishes announcements; every role reads them as a feed. Decisions agreed with the user
(2026-12-14); behavior is covered by `apps/backend/test/avisos.e2e-spec.ts`.

## Rules

- **Who publishes:** any personal_CATT account publishes, edits and deletes any post. Nobody else can
  (403).
- **Audience:** empty = every role. Otherwise a subset of `alumno`, `profesor`, `director_externo`.
  personal always sees every post. A reader outside the audience gets 404 for the post and for its files.
- **Content:** title (200), plain text with line breaks (4000), one image, up to 5 PDFs.
- **Image:** the upload is validated as an image (PNG, JPEG, WebP; at most 10 MB). The server keeps the
  original and makes a WebP copy at most 1080 px wide (never enlarged, EXIF rotation applied, input limited
  to 50 megapixels) for the feed (`sharp`). The feed shows the copy; clicking it opens the original.
- **Pin and expiry:** pinned posts come first, then newest. `expiresOn` is the last day readers see it (the
  institution's calendar day, simulated clock included); from the next day only personal sees it (flagged
  `expired`, in the management list).
- **Notify:** a checkbox at publishing. If set, the audience (minus the author) gets an inbox notification and
  push ("Nuevo aviso", link `/avisos/:id`). Editing never notifies; deleting leaves earlier notifications.
- **Edit and delete:** editing sets `editedAt` ("editado"); replaced or removed files are deleted for good.
  Deleting removes the post and its files. Publish, edit and delete are audited (`aviso.*`).
- **No unread marker, no comments, no reactions.**
- **Live:** the topic `avisos` (`data.changed`) refreshes Inicio, the feed and the management list.

## API

| Method and path            | Who      | Notes                                                                                          |
| -------------------------- | -------- | ---------------------------------------------------------------------------------------------- |
| `GET /avisos?limit&offset` | any      | Paged (`nextOffset`); `manage=true` is personal only (includes expired).                       |
| `GET /avisos/:id`          | any      | 404 when not visible.                                                                          |
| `POST /avisos`             | personal | Body in `packages/contracts/src/avisos.ts`; `imageId`/`archivoIds` come from `POST /archivos`. |
| `PATCH /avisos/:id`        | personal | Partial; `archivoIds` is the whole new list; `imageId: null` removes the image.                |
| `DELETE /avisos/:id`       | personal | 204.                                                                                           |

## Web

`/avisos`, `/avisos/:id`, `/admin/avisos`, `/admin/avisos/nuevo`, `/admin/avisos/:id`; Inicio shows the latest
three (`AvisosLatest`). Components: `AvisoPost` (one post), `AvisoForm` (create and edit).

## Assumptions and limits

- Paging by offset: a post published while someone reads page 2 can shift items by one.
- Files uploaded in the form but never saved stay as unattached uploads (as everywhere else).
- A rendition is made when the image is attached; changing the image makes a new one.
- "Instagram style" is a visual brief: the structure (one image-forward card per post, vertical feed) exists;
  the look is a request to the design agent (see `docs/design/CHANGELOG.md`).
- Dependency added: `sharp` (prebuilt binaries; no build step).
