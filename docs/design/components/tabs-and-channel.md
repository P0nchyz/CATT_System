# Tabs and the tracking channel (Classroom style)

## UiTabs

`components/ui/UiTabs.vue`. Props `tabs: {id,label}[]`, `label`. Panels are named slots (`<template #id>`).
Tab pattern with roving tabindex; arrows, Home and End move; the active tab lives in `?tab=` so links and
reloads keep it. Underline in `brand` on the active tab; 48 px tall.

## Channel page (`/canal/:id`)

- **Banner:** teal card with the protocolo title (linked), public id, stage, group dates, the viewer's
  roles, a state badge and a white "Abrir el chat" button. A closed channel adds an info alert.
- **Tablón:** collapsed composer card ("Publicar algo en el canal", native `<details>`); kind chosen with
  chips (Anuncio, Reunión, Tarea); feed of post cards; sidebar "Próximo" with open assignments and meetings
  (above the feed on phones, sticky at 1024 px+).
- **Post card:** avatar, author, role badge, date, kind pill; title, text, file chips; meeting and
  assignment blocks (their components) in a subtle inner card; footer with edit/delete, "Quién lo ve"
  (audience, collapsible) and comments with an inline "Agregar un comentario" row.
- **Trabajo de clase:** list only: icon, title (links to the post), due or meeting date, state badge
  (Sin entregar, Entregada, tarde).
- **Calificaciones:** `CanalResultados` as a panel.
- **Personas:** `CanalPersonas`, grouped by role. Needs `participants` in the `canal` payload.

Helpers: `utils/canal.ts` (`upcomingItems`).
