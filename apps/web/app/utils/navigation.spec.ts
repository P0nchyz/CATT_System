import { describe, expect, it } from "vitest";
import { accountItems, buildNavigation, landing, locate, type Role } from "./navigation";

const nav = (role: Role, demoClock = false) => buildNavigation({ role, demoClock });
const labels = (role: Role) => nav(role).map((s) => s.id);

describe("navigation", () => {
  it("keeps the primary tier at six items or fewer, only personal sees administration", () => {
    for (const role of ["alumno", "profesor", "director_externo"] as const) {
      expect(labels(role)).toEqual(["home", "protocolos", "seguimiento", "mensajes", "escuela"]);
    }
    expect(labels("personal_catt")).toEqual([
      "home",
      "protocolos",
      "seguimiento",
      "mensajes",
      "escuela",
      "admin",
    ]);
  });

  it("every section has somewhere to land and no link repeats inside a role", () => {
    for (const role of ["alumno", "profesor", "director_externo", "personal_catt"] as const) {
      const sections = nav(role, true);
      const links = sections.flatMap((s) => s.items.map((i) => i.to));
      expect(sections.every((s) => s.items.length > 0 && !!landing(s))).toBe(true);
      expect(new Set(links).size).toBe(links.length);
    }
  });

  it("shows each role its own items", () => {
    const items = (role: Role, id: string) =>
      nav(role)
        .find((s) => s.id === id)!
        .items.map((i) => i.to);
    expect(items("alumno", "protocolos")).toEqual([
      "/protocolo",
      "/propuestas",
      "/propuestas/consultas",
    ]);
    expect(items("profesor", "protocolos")).toEqual(["/protocolos", "/sinodales", "/propuestas"]);
    expect(items("director_externo", "protocolos")).toEqual(["/protocolos"]);
    expect(items("personal_catt", "protocolos")).toEqual(["/protocolos", "/propuestas"]);
    expect(items("personal_catt", "seguimiento")).toEqual(["/admin/grupos"]);
    expect(items("profesor", "seguimiento")).toEqual(["/grupos", "/canal", "/agenda"]);
    expect(items("alumno", "seguimiento")).toEqual(["/canal", "/agenda"]);
    expect(items("alumno", "home")).toEqual(["/", "/avisos"]);
    expect(items("personal_catt", "admin")).toContain("/admin/avisos");
    expect(items("profesor", "home")).toEqual(["/", "/avisos"]);
  });

  it("offers the demo clock only when enabled, and the username page not to alumnos", () => {
    const admin = (demo: boolean) =>
      nav("personal_catt", demo)
        .find((s) => s.id === "admin")!
        .items.map((i) => i.to);
    expect(admin(false)).not.toContain("/admin/reloj");
    expect(admin(true)).toContain("/admin/reloj");
    expect(accountItems("alumno").map((i) => i.to)).not.toContain("/cuenta/usuario");
    expect(accountItems("profesor").map((i) => i.to)).toContain("/cuenta/usuario");
  });

  it("locates a path in its section; the longest item wins; account pages are apart", () => {
    const sections = nav("alumno");
    const account = accountItems("alumno");
    expect(locate(sections, account, "/").section?.id).toBe("home");
    expect(locate(sections, account, "/canal/abc").item?.to).toBe("/canal");
    expect(locate(sections, account, "/propuestas/nueva").item?.to).toBe("/propuestas");
    expect(locate(sections, account, "/propuestas/consultas").item?.to).toBe(
      "/propuestas/consultas",
    );
    // `/protocolo` does not own `/protocolos/...`
    expect(locate(sections, account, "/protocolos/x").item).toBeNull();
    expect(locate(sections, account, "/avisos/abc")).toMatchObject({
      section: { id: "home" },
      item: { to: "/avisos" },
    });
    expect(locate(nav("personal_catt"), account, "/admin/avisos/nuevo").item?.to).toBe(
      "/admin/avisos",
    );
    expect(locate(sections, account, "/users/1").section).toBeNull();
    expect(locate(sections, account, "/cuenta/sesiones")).toMatchObject({ account: true });
  });
});
