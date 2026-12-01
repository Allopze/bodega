import { describe, expect, it } from "vitest"
import { buildRows } from "../fleet-view"
import { newDraft } from "../flow-types"
import { analyzeLecture } from "../flow-validate"
import { milestoneView } from "../milestone-view"
import { equipment, storedCatalog } from "./fixtures"

/** Lo que la lectura dice de lo que toca, con una preventiva de KA-140 y la lectura dada. */
function viewFor(reading: string, overrides: Parameters<typeof equipment>[0] = {}) {
  const row = buildRows(storedCatalog("u-1", [equipment(overrides)]), [])[0]!
  const draft = { ...newDraft({ userId: "u-1", kind: "P", vehicleId: row.eq.id, schedule: row.schedule, now: new Date("2026-10-28T15:00:00Z") }), readingText: reading, workDate: "2026-10-28" }
  const view = milestoneView(analyzeLecture(draft, row), row)
  if (!view) throw new Error("sin vista")
  return view
}

// La app del mecánico dice lo que toca en una línea y deja el resto tras «Ver detalle» (crítica 2026-12-01, R3), sin jerga
// de planificación. Los campos de la jefatura (`headline`, `hint`, `previous`) no cambian: la web los sigue usando.
const JARGON = /\b(hito|intervalo|base)\b/i

describe("milestoneView: lo que toca, en lenguaje del taller", () => {
  it("con la anterior conocida: «Toca la de 40.000 km · 4 ítems» y el atraso, la anterior y la pauta en el detalle", () => {
    const view = viewFor("55000")
    expect(view.mode).toBe("pendiente")
    expect(view.summary).toBe("Toca la de 40.000 km · 4 ítems")
    expect(view.confirm).toBeNull()
    expect(view.details).toEqual([
      "Va atrasada 15.000 km.",
      "La anterior fue la de 10.000 km, el 12-09-2026.",
      "Pauta: Camiones y tractos.",
    ])
    expect(view.headline).toBe("Toca la de 40.000 km · atrasada 15.000 km")
    for (const line of [view.summary, ...view.details]) expect(line).not.toMatch(JARGON)
  })

  it("a tiempo lo dice así en el detalle", () => {
    expect(viewFor("40000").details[0]).toBe("Va a tiempo.")
  })

  it("con la anterior por confirmar: la línea dice cuál se hará y el detalle, que jefatura la revisa", () => {
    const view = viewFor("40312", { milestone: { covered: 30_000, unresolved: true } })
    expect(view.mode).toBe("sin_resolver")
    expect(view.summary).toMatch(/^Toca la de [\d.]+ km · \d+ ítems$/)
    expect(view.details[0]).toBe("Jefatura está revisando la mantención anterior: este registro queda por confirmar.")
    expect(view.details).toContain("Pauta: Camiones y tractos.")
    // La web sigue con su texto de siempre.
    expect(view.headline).toBe("Falta confirmar la mantención anterior; jefatura la está revisando.")
    for (const line of [view.summary, ...view.details]) expect(line).not.toMatch(JARGON)
  })

  it("la primera del equipo pide revisar cuál toca, visible bajo la línea", () => {
    const view = viewFor("40312", { lastPreventive: null, milestone: { covered: null, unresolved: false } })
    expect(view.mode).toBe("ancla")
    expect(view.summary).toMatch(/^Toca la de [\d.]+ km · \d+ ítems$/)
    expect(view.confirm).toBe("Es la primera de este equipo en la app: revisa que sea la que toca.")
    expect(view.details[0]).toMatch(/^No hay mantención anterior registrada\. Por la lectura 40\.312 km correspondería la de/)
    for (const line of [view.summary, view.confirm ?? "", ...view.details]) expect(line).not.toMatch(JARGON)
  })
})
