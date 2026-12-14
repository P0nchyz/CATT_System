import type { AuthUser } from "@CATT_System/contracts";

export type Role = AuthUser["type"];

/** One link. `label` is an i18n key. */
export interface NavItem {
  to: string;
  label: string;
}

/** A primary entry with its secondary items. `label` is an i18n key. */
export interface NavSection {
  id: string;
  label: string;
  items: NavItem[];
}

export interface NavContext {
  role: Role;
  /** The demo clock page exists only when the server enables it. */
  demoClock: boolean;
}

/**
 * The whole navigation, by role. One place for the structure (see docs/sitemap.md): sections are
 * the primary tier, their items the secondary tier. A section with one item is a direct link.
 */
export function buildNavigation({ role, demoClock }: NavContext): NavSection[] {
  const staff = role === "personal_catt";
  const alumno = role === "alumno";
  const profesor = role === "profesor";

  const protocolos: NavItem[] = [
    ...(alumno ? [{ to: "/protocolo", label: "nav.protocolo" }] : []),
    ...(profesor || role === "director_externo"
      ? [{ to: "/protocolos", label: "nav.protocolos" }]
      : []),
    ...(staff ? [{ to: "/protocolos", label: "nav.todosProtocolos" }] : []),
    ...(profesor ? [{ to: "/sinodales", label: "nav.sinodales" }] : []),
    ...(role !== "director_externo" ? [{ to: "/propuestas", label: "nav.propuestas" }] : []),
    ...(alumno ? [{ to: "/propuestas/consultas", label: "nav.consultas" }] : []),
  ];

  const seguimiento: NavItem[] = staff
    ? [{ to: "/admin/grupos", label: "nav.grupos" }]
    : [
        ...(profesor ? [{ to: "/grupos", label: "nav.misGrupos" }] : []),
        { to: "/canal", label: "nav.canal" },
        { to: "/agenda", label: "nav.agenda" },
      ];

  const admin: NavItem[] = [
    { to: "/admin/solicitudes", label: "nav.registrations" },
    { to: "/admin/alumnos", label: "nav.alumnos" },
    { to: "/admin/profesores", label: "nav.profesores" },
    { to: "/admin/avisos", label: "nav.manageAvisos" },
    ...(demoClock ? [{ to: "/admin/reloj", label: "nav.clock" }] : []),
  ];

  const sections: NavSection[] = [
    {
      id: "home",
      label: "nav.section.home",
      items: [
        { to: "/", label: "nav.section.home" },
        { to: "/avisos", label: "nav.avisos" },
      ],
    },
    { id: "protocolos", label: "nav.section.protocolos", items: protocolos },
    { id: "seguimiento", label: "nav.section.seguimiento", items: seguimiento },
    {
      id: "mensajes",
      label: "nav.section.mensajes",
      items: [{ to: "/mensajes", label: "nav.section.mensajes" }],
    },
    {
      id: "escuela",
      label: "nav.section.escuela",
      items: [
        { to: "/calendario", label: "nav.calendar" },
        { to: "/academias", label: "nav.academias" },
      ],
    },
    ...(staff ? [{ id: "admin", label: "nav.section.admin", items: admin }] : []),
  ];
  return sections;
}

/** The account pages, a secondary tier of their own (utility). */
export function accountItems(role: Role): NavItem[] {
  return [
    { to: "/perfil", label: "nav.profile" },
    { to: "/cuenta/contrasena", label: "nav.password" },
    ...(role !== "alumno" ? [{ to: "/cuenta/usuario", label: "nav.username" }] : []),
    { to: "/cuenta/sesiones", label: "nav.sessions" },
  ];
}

/** Where a section lands: its first item. */
export const landing = (s: NavSection) => s.items[0]!.to;

/** Does the path belong to the item? Exact, or below it (`/canal` owns `/canal/123`). */
const belongs = (path: string, to: string) =>
  to === "/" ? path === "/" : path === to || path.startsWith(`${to}/`);

export interface NavLocation {
  section: NavSection | null;
  item: NavItem | null;
  /** Inside the account pages. */
  account: boolean;
}

/** Which section and item the path is in (the longest matching item wins). */
export function locate(sections: NavSection[], account: NavItem[], path: string): NavLocation {
  if (account.some((i) => belongs(path, i.to))) return { section: null, item: null, account: true };
  let best: { section: NavSection; item: NavItem } | null = null;
  for (const section of sections) {
    for (const item of section.items) {
      if (belongs(path, item.to) && (!best || item.to.length > best.item.to.length)) {
        best = { section, item };
      }
    }
  }
  return { section: best?.section ?? null, item: best?.item ?? null, account: false };
}
