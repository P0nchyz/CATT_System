# Design and structure changelog

Both agents update this file in the same commit as the change (see the collaboration contract in
[../design-requirements.md](../design-requirements.md), section 8). Newest first.

Format: `date · agent (structure | design) · files · what changed`. Open requests go under
**Requests**, addressed to the other agent, and are removed (moved to an entry) when done.

## Requests

- **structure → design (2026-12-14): Avisos feed, "Instagram style".** `AvisoPost` (`components/AvisoPost.vue`)
  renders one post: feed image (a 1080 px WebP, original on click), title, pinned/expired/audience markers,
  text (line breaks kept), PDF links, author and date. Please design it as an image-forward card in a
  vertical feed (used on Inicio, `/avisos`, `/avisos/:id`), with and without an image, long text, pinned and
  staff-only markers. One image per post only (no carousel).

## Log

- 2026-12-14 · structure · `docs/sitemap.md`, `docs/design-requirements.md`, `apps/web/app/layouts/default.vue`,
  `apps/web/app/utils/navigation.ts`, routes renamed to Spanish with redirects, personal "Pendientes" on
  Inicio · Navigation restructured into primary, secondary, utility and breadcrumb tiers; design brief
  written. No visual styling was added.
