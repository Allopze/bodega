import { describe, expect, it } from "vitest"
import {
  closeRefusalMessage, closureBlockerItems, closureBlockerLine, NAMED_PENDING_LINES, pendingNoteLineText, pendingNotesCountText, pendingNotesListText,
  PENDING_NOTES_FIX, PENDING_NOTES_OWNER, type PendingNoteLine,
} from "@/lib/mantencion/parts-notes-closure"

const line = (n: number, resolution = "pendiente"): PendingNoteLine => ({ code: `NP-2026-${String(n).padStart(4, "0")}`, description: `Repuesto ${n}`, resolution })

describe("las frases del cierre por notas de pedido (F36)", () => {
  it("una línea se nombra con su nota, su descripción y en qué va", () => {
    expect(pendingNoteLineText(line(3))).toBe("NP-2026-0003 «Repuesto 3», sin resolver")
    expect(pendingNoteLineText(line(3, "en_compra"))).toBe("NP-2026-0003 «Repuesto 3», en compra")
    // Una resolución que no se conoce se dice tal cual: no se inventa.
    expect(pendingNoteLineText(line(3, "otra"))).toBe("NP-2026-0003 «Repuesto 3», otra")
  })

  it("cuenta en singular y plural", () => {
    expect(pendingNotesCountText(1)).toBe("1 línea de nota de pedido sin recibir")
    expect(pendingNotesCountText(3)).toBe("3 líneas de notas de pedido sin recibir")
  })

  it("nombra las primeras líneas y cuenta el resto", () => {
    const many = Array.from({ length: NAMED_PENDING_LINES + 2 }, (_, index) => line(index + 1))
    const text = pendingNotesListText(many)
    expect(text.split("; ")).toHaveLength(NAMED_PENDING_LINES + 1)
    expect(text.endsWith("y 2 más")).toBe(true)
    expect(pendingNotesListText([line(1), line(2)])).toBe("NP-2026-0001 «Repuesto 1», sin resolver; NP-2026-0002 «Repuesto 2», sin resolver")
  })

  it("el rechazo del servidor es exactamente el que ya conocían la pantalla y los e2e", () => {
    expect(closeRefusalMessage("OT-BIO-0007", [line(3)])).toBe(
      "No se puede cerrar la orden OT-BIO-0007: tiene 1 línea de nota de pedido sin recibir (NP-2026-0003 «Repuesto 3», sin resolver). Rechaza esas líneas o anula sus notas, con motivo, y luego cierra la orden.",
    )
    expect(closeRefusalMessage("OT-BIO-0007", [line(3)])).toContain(PENDING_NOTES_FIX)
  })
})

describe("closureBlockerItems: lo que falta y a quién le toca", () => {
  it("lo del trabajo lo resuelve el mecánico de la orden; las líneas de notas, quien las resuelve", () => {
    const items = closureBlockerItems({ work: ["Falta el diagnóstico de la falla.", "Falta el trabajo realizado."], mechanicName: "Javier Roa", notes: [line(3), line(4, "en_compra")] })
    expect(items).toEqual([
      { text: "Falta el diagnóstico de la falla.", owner: "el mecánico Javier Roa" },
      { text: "Falta el trabajo realizado.", owner: "el mecánico Javier Roa" },
      { text: "Tiene 2 líneas de notas de pedido sin recibir: NP-2026-0003 «Repuesto 3», sin resolver; NP-2026-0004 «Repuesto 4», en compra.", owner: PENDING_NOTES_OWNER },
    ])
    expect(closureBlockerLine(items[0]!)).toBe("Falta el diagnóstico de la falla. Lo resuelve el mecánico Javier Roa.")
    expect(closureBlockerLine(items[2]!)).toContain("Lo resuelve el administrador de contrato.")
  })

  it("a quien no ve las notas de pedido se le dice cuántas líneas faltan, sin códigos ni descripciones (S4)", () => {
    const items = closureBlockerItems({ work: [], mechanicName: "Javier Roa", notes: [], notesCount: 2 })
    expect(items).toEqual([{ text: "Tiene 2 líneas de notas de pedido sin recibir.", owner: PENDING_NOTES_OWNER }])
    expect(items[0]!.text).not.toMatch(/NP-|«/)
    // Con el detalle, el detalle manda; la cuenta no lo duplica.
    expect(closureBlockerItems({ work: [], mechanicName: null, notes: [line(3)], notesCount: 1 })[0]!.text).toBe("Tiene 1 línea de nota de pedido sin recibir: NP-2026-0003 «Repuesto 3», sin resolver.")
  })

  it("sin mecánico asignado no inventa un nombre; sin faltantes, no hay nada que decir", () => {
    expect(closureBlockerItems({ work: ["Falta el trabajo realizado."], mechanicName: null, notes: [] })).toEqual([{ text: "Falta el trabajo realizado.", owner: "el mecánico" }])
    expect(closureBlockerItems({ work: [], mechanicName: "Javier Roa", notes: [] })).toEqual([])
  })
})
