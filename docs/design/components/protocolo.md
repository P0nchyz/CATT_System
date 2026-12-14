# Protocolos section

Shared parts: `UiStepper`, `UiTimeline`, `UiPersonRow`, `UiTabs` (see `tabs-and-channel.md`), helpers
`utils/protocolo.ts` (phases) and `utils/propuesta.ts` (consulta tones).

- **Phases.** The 14 states map to 7 phases: Borrador, Formato, Sinodales, Evaluación, Inicio, Ejecución,
  Concluido. A canceled protocolo shows the stepper muted with "Protocolo cancelado". Wide screens show
  every step with the current one ringed; phones show "Paso n de 7: …" and a bar.
- **ProtocoloInfo** is the whole read view: banner (public id, state, track, period, propuesta),
  stepper, tabs Resumen, Equipo, Evaluación (when there is data), Historial and Acciones. Pages add
  content through slots: `banner-actions`, `resumen-extra`, `equipo-extra`, `acciones` (the Acciones
  tab exists only when that slot is given).
- **Mi protocolo (alumno):** no protocolo = two panels (invitations, create). With one: edit text and
  formato in Resumen, directores and invitations in Equipo, submit and leave in Acciones; "Enviar
  protocolo" also sits in the banner.
- **Detail (staff, directors, sinodales):** review, sinodal selection, evaluate, dictamen and replace
  director forms are panels in Acciones.
- **Lists:** card grid with title, public id, state, recovery badge, a thin progress bar and member
  avatars. Evaluaciones cards carry slot, academia and status badges with the actions below.
- **Propuestas:** list cards; detail is a banner plus tabs Resumen (description, files) and Consultas
  (my inquiry, new inquiry, all inquiries with decisions).
