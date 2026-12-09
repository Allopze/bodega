/** Piezas puras de la línea 2-D: control de cambios, hechos sin acreditar y estado del aviso. */
import { describe, expect, it } from "vitest"
import { buildPdtpChangeLogView, groupConsecutiveChangeLog, isPdtpOperationalChangeSection } from "@/lib/services/pdtp/change-log-view"
import { explainUnaccreditedFact, UNACCREDITED_FORBIDDEN_JARGON } from "@/lib/prevention/pdtp-unaccredited-copy"
import { pdtpClosureNoticeState, pdtpClosureSignatureState } from "@/lib/services/pdtp/period-closure-notice"

const entry = (id: string, section: string, note: string, changedAt = "2026-06-01") => ({ id, section, note, changedAt })

describe("control de cambios (PRG-26)", () => {
  it("separa eventos operativos de modificaciones del programa", () => {
    expect(isPdtpOperationalChangeSection("execution:abc")).toBe(true)
    expect(isPdtpOperationalChangeSection("obligation")).toBe(true)
    expect(isPdtpOperationalChangeSection("activity:abc")).toBe(false)
    expect(isPdtpOperationalChangeSection("period_closure")).toBe(false)
  })

  it("agrupa sólo consecutivos iguales y cuenta lo oculto", () => {
    const entries = [
      entry("1", "execution:a", "Trabajo reportado", "2026-06-03"),
      entry("2", "execution:b", "Trabajo reportado", "2026-06-02"),
      entry("3", "activity:a", "Actividad editada", "2026-06-01"),
      entry("4", "execution:c", "Trabajo reportado", "2026-05-30"),
    ]
    const todos = buildPdtpChangeLogView(entries, { includeOperational: true })
    expect(todos.groups.map((g) => g.count)).toEqual([2, 1, 1])
    expect(todos.groups[0]).toMatchObject({ oldestChangedAt: "2026-06-02" })

    const soloPrograma = buildPdtpChangeLogView(entries, { includeOperational: false })
    expect(soloPrograma.groups).toHaveLength(1)
    expect(soloPrograma.hiddenOperational).toBe(3)
    expect(groupConsecutiveChangeLog([])).toEqual([])
  })
})

describe("hechos sin acreditar (PRG-11/19)", () => {
  const ctx = { programId: "p1", programStatus: "active", canManageProgram: true }
  const reasons = [
    "La faena no está en la membresía del programa.",
    "El programa ya fue cerrado formalmente.",
    "El hecho ocurrió en 2025 y el programa es de 2026.",
  ]

  it("explica por qué y qué hacer sin jerga del motor", () => {
    for (const reason of reasons) {
      const out = explainUnaccreditedFact(reason, ctx)
      const text = `${out.why} ${out.action}`.toLowerCase()
      for (const word of UNACCREDITED_FORBIDDEN_JARGON) expect(text).not.toContain(word)
      expect(out.why.length).toBeGreaterThan(10)
      expect(out.action.length).toBeGreaterThan(5)
    }
  })

  it("quien no administra el programa recibe la acción de pedirlo y sin enlace de edición", () => {
    const out = explainUnaccreditedFact(reasons[0]!, { ...ctx, canManageProgram: false })
    expect(out.action).toMatch(/^Pedir/)
    expect(out.href).toBeUndefined()
  })

  it("programa activo: la acción pasa por una revisión v+1", () => {
    expect(explainUnaccreditedFact(reasons[0]!, ctx).action).toMatch(/Crear revisión v\+1/)
  })
})

describe("estado del aviso y de la firma (PRG-06)", () => {
  it("pendiente, enviado y fallido se dicen en palabras", () => {
    expect(pdtpClosureNoticeState({ distributedAt: null, distributionJson: null }).kind).toBe("pending")
    expect(pdtpClosureNoticeState({ distributedAt: "2026-06-30", distributionJson: [{ userId: "u1" }, { userId: "u2" }] }))
      .toMatchObject({ kind: "sent", recipients: 2, detail: "Se avisó a 2 personas." })
    expect(pdtpClosureNoticeState({ distributedAt: null, distributionJson: [{ failed: true }] }).kind).toBe("failed")
    expect(pdtpClosureNoticeState({ distributedAt: "2026-06-30", distributionJson: [] }).kind).toBe("failed")
  })

  it("firma: sin experto, pendiente o firmada", () => {
    expect(pdtpClosureSignatureState({ expertId: null, expertSignedAt: null }).kind).toBe("no_expert")
    expect(pdtpClosureSignatureState({ expertId: "e", expertSignedAt: null }).kind).toBe("pending")
    expect(pdtpClosureSignatureState({ expertId: "e", expertSignedAt: "2026-06-30" }).kind).toBe("signed")
  })
})
