import type { Director, DirectorInput } from "@CATT_System/contracts";

/** A PDF either already stored (`id`) or chosen in the form and not uploaded yet (`file`). */
export interface SlotFile {
  id: string;
  filename: string;
  file: File | null;
}

export interface DirectorSlot {
  kind: "" | "profesor" | "externo" | "solicitud";
  userId: string;
  req: {
    name: string;
    lastName: string;
    secondLastName: string;
    email: string;
    phone: string;
    cedula: string;
    cv: SlotFile;
    cedulaFile: SlotFile;
  };
}

const emptyFile = (): SlotFile => ({ id: "", filename: "", file: null });

export const emptySlot = (): DirectorSlot => ({
  kind: "",
  userId: "",
  req: {
    name: "",
    lastName: "",
    secondLastName: "",
    email: "",
    phone: "",
    cedula: "",
    cv: emptyFile(),
    cedulaFile: emptyFile(),
  },
});

export function slotFrom(d: Director | undefined): DirectorSlot {
  const slot = emptySlot();
  if (!d) return slot;
  slot.kind = d.type;
  slot.userId = d.userId ?? "";
  if (d.solicitud) {
    Object.assign(slot.req, {
      name: d.name,
      lastName: d.lastName,
      secondLastName: d.secondLastName ?? "",
      email: d.solicitud.email,
      phone: d.solicitud.phone,
      cedula: d.solicitud.cedula,
      cv: { id: d.solicitud.cv.id, filename: d.solicitud.cv.filename, file: null },
      cedulaFile: {
        id: d.solicitud.cedulaFile.id,
        filename: d.solicitud.cedulaFile.filename,
        file: null,
      },
    });
  }
  return slot;
}

/** Uploads pending files (through `upload`) and builds the request body entry; null if empty. */
export async function slotToInput(
  slot: DirectorSlot,
  upload: (file: File) => Promise<string | undefined>,
): Promise<DirectorInput | null | undefined> {
  if (!slot.kind) return null;
  if (slot.kind !== "solicitud")
    return slot.userId ? { type: slot.kind, userId: slot.userId } : null;
  const r = slot.req;
  const ids: string[] = [];
  for (const f of [r.cv, r.cedulaFile]) {
    const id = f.file ? await upload(f.file) : f.id;
    if (!id) return undefined;
    ids.push(id);
  }
  return {
    type: "solicitud",
    name: r.name,
    lastName: r.lastName,
    ...(r.secondLastName && { secondLastName: r.secondLastName }),
    email: r.email,
    phone: r.phone,
    cedula: r.cedula,
    cvArchivoId: ids[0]!,
    cedulaArchivoId: ids[1]!,
  };
}
