import { describe, expect, it } from "vitest"
import { DEFAULT_RE20_SLA_POLICY } from "@/lib/prevention/incidents"
import { normalizeRe20Data } from "../../workspace-data"
import {
  LEVEL_HINTS, applyFollowupToData, defaultVerifierId, emptyFollowupForm, followupBlockers, followupKind, followupPayload, levelFromFlags, measureLevel, nextFollowupDue,
  parseMeetingNotes, serializeMeetingNotes, verifierRuleHint, withFollowupDate, type FollowupForm, type FollowupRecord,
} from "./model"

const base = normalizeRe20Data({
  measures: [
    { id: "M1", rootCauseId: "H2", description: "Instalar drenaje", responsibleUserId: "resp", controlType: "" },
    { id: "M2", description: "Capacitar al turno", responsibleUserId: "resp" },
  ],
})
const m1 = base.measures[0]!
const m2 = base.measures[1]!

function form(patch: Partial<FollowupForm>): FollowupForm {
  // Las dos fechas parten vacías: estas pruebas miran qué exige cada estado, no la precarga (F54, más abajo).
  return { ...emptyFollowupForm(m1), followupDate: "2026-10-20", implementedAt: "", verifiedAt: "", note: "Se revisó en terreno el avance", ...patch }
}

describe("seguimiento quincenal de medidas", () => {
  it("elige RE-20-09 sólo para daño material o ambiental", () => {
    expect(followupKind("material_damage")).toBe("damage")
    expect(followupKind("environmental_spill")).toBe("damage")
    expect(followupKind("work_accident")).toBe("accident")
    expect(followupKind("dangerous_incident")).toBe("accident")
  })

  it("el estado triple es acumulativo: no hay combinaciones inválidas", () => {
    expect(levelFromFlags({})).toBe("pending")
    expect(levelFromFlags({ implementedAt: "2026-10-01" })).toBe("implemented")
    expect(levelFromFlags({ implementedAt: "2026-10-01", verified: true })).toBe("verified")
    expect(levelFromFlags({ verified: true, effective: true })).toBe("effective")
    const payload = followupPayload(form({ level: "effective", implementedAt: "2026-10-10", verifierUserId: "v1", verifiedAt: "2026-10-19", residualRisk: "Bajo" }), m1, "accident")
    expect(payload).toMatchObject({ verified: true, effective: true, implementedAt: "2026-10-10", verifierUserId: "v1", residualRisk: "Bajo", measureId: "M1", rootCauseId: "H2" })
  })

  it("verificar exige fecha de implementación, verificador distinto del responsable, fecha y riesgo residual", () => {
    expect(followupBlockers(form({ level: "pending" }), m1)).toEqual([])
    expect(followupBlockers(form({ level: "implemented" }), m1).map((b) => b.fieldId)).toEqual(["re20-seguimiento-form-implementedAt"])
    const verified = form({ level: "verified", implementedAt: "2026-10-10", verifierUserId: "resp", verifiedAt: "2026-10-19" })
    expect(followupBlockers(verified, m1).map((b) => b.label)).toEqual([expect.stringContaining("distinto del responsable"), "Elige el riesgo residual: Bajo, Medio o Alto."])
    expect(followupBlockers({ ...verified, verifierUserId: "v1", residualRisk: "Bajo" }, m1)).toEqual([])
  })

  it("cada faltante dice qué hacer junto al campo y no sólo su nombre (F54, F108)", () => {
    const worst = form({ level: "effective", followupDate: "", note: "", implementedAt: "", verifierUserId: "", verifiedAt: "", residualRisk: "", lostDays: "tres" })
    expect(followupBlockers(worst, m1).map((b) => b.label)).toEqual([
      "Elige la fecha del seguimiento.",
      "Escribe qué se constató en este seguimiento (al menos 5 letras).",
      "Elige la fecha en que se implementó la medida.",
      "Elige quién verificó la medida.",
      "Elige la fecha de la verificación.",
      "Elige el riesgo residual: Bajo, Medio o Alto.",
      "Escribe los días perdidos como un número entero entre 0 y 10.000.",
    ])
    expect(followupBlockers({ ...worst, verifierUserId: "resp" }, m1).map((b) => b.label)).toContain("El verificador debe ser distinto del responsable de la medida: elige a otra persona.")
  })

  it("valida la nota y los días perdidos", () => {
    expect(followupBlockers(form({ note: "ok" }), m1)).toHaveLength(1)
    expect(followupBlockers(form({ lostDays: "tres" }), m1).map((b) => b.fieldId)).toEqual(["re20-seguimiento-form-lostDays"])
    expect(followupPayload(form({ lostDays: "3", lossDescription: "x" }), m1, "accident")).toMatchObject({ lostDays: 3 })
    expect(followupPayload(form({ lostDays: "3", lossDescription: "Defensa" }), m1, "damage")).toMatchObject({ lossDescription: "Defensa" })
  })

  it("el último seguimiento manda sobre el estado de la medida", () => {
    const records: FollowupRecord[] = [
      { id: "a", kind: "accident", followupDate: "2026-10-05", note: "x", measureId: "M1", implementedAt: "2026-10-05", verified: false, effective: false },
      { id: "b", kind: "accident", followupDate: "2026-10-19", note: "y", measureId: "M1", implementedAt: "2026-10-05", verified: true, effective: true },
    ]
    expect(measureLevel(m1, records)).toBe("effective")
    expect(measureLevel(m2, records)).toBe("pending")
  })

  it("el próximo vencimiento cuenta 14 días desde el último seguimiento", () => {
    const records: FollowupRecord[] = [{ id: "a", kind: "accident", followupDate: "2026-10-05", note: "x", measureId: "M1", verified: false, effective: false }]
    expect(nextFollowupDue(records, DEFAULT_RE20_SLA_POLICY, "2026-10-01T00:00:00.000Z")).toBe("2026-10-19T12:00:00.000Z")
    expect(nextFollowupDue([], DEFAULT_RE20_SLA_POLICY, "2026-10-01T00:00:00.000Z")).toBe("2026-10-01T00:00:00.000Z")
  })

  it("la verificación pasa a la medida y cierra las tareas cuando todas están verificadas", () => {
    const first = applyFollowupToData(base, { measureId: "M1", level: "effective", verifierUserId: "v1", verifiedAt: "2026-10-19", residualRisk: "Bajo" })
    expect(first.measures[0]).toMatchObject({ verifierUserId: "v1", effectiveness: { result: "Eficaz", residualRisk: "Bajo" } })
    expect(first.tasks.find((t) => t.id === "accident_followup")?.status).toBe("in_progress")
    expect(first.tasks.find((t) => t.id === "effectiveness_verification")).toBeUndefined()
    const justVerified = applyFollowupToData(base, { measureId: "M1", level: "verified", verifierUserId: "v1", verifiedAt: "2026-10-19", residualRisk: "Bajo" })
    expect(justVerified.measures[0]?.effectiveness?.result).toBeUndefined()
    const second = applyFollowupToData(first, { measureId: "M2", level: "effective", verifierUserId: "v1", verifiedAt: "2026-10-20", residualRisk: "Medio" })
    expect(second.tasks.find((t) => t.id === "effectiveness_verification")?.status).toBe("completed")
    expect(second.tasks.find((t) => t.id === "accident_followup")?.status).toBe("completed")
  })
})

describe("reunión post accidente", () => {
  it("guarda y lee las tres partes en la nota de la tarea", () => {
    const note = serializeMeetingNotes({ causes: "Se repasó el árbol", newMeasures: "Barandas nuevas", reinstruction: "Hecha por el comité" })
    expect(note).toBe("Revisión de causas y medidas con la persona: Se repasó el árbol\nNuevas medidas acordadas: Barandas nuevas\nReinstrucción: Hecha por el comité")
    expect(parseMeetingNotes(note)).toEqual({ causes: "Se repasó el árbol", newMeasures: "Barandas nuevas", reinstruction: "Hecha por el comité" })
    expect(serializeMeetingNotes({ causes: "", newMeasures: "", reinstruction: "" })).toBeNull()
  })

  it("conserva una nota anterior sin encabezados", () => {
    expect(parseMeetingNotes("Reunión hecha el lunes")).toEqual({ causes: "Reunión hecha el lunes", newMeasures: "", reinstruction: "" })
  })
})

describe("F54: las fechas de implementación y de verificación parten con la del seguimiento", () => {
  it("se precargan con la fecha del seguimiento (hoy) y se pueden cambiar", () => {
    const empty = emptyFollowupForm(m1, "verified", "me")
    expect(empty.implementedAt).toBe(empty.followupDate)
    expect(empty.verifiedAt).toBe(empty.followupDate)
    expect(empty.followupDate).toMatch(/^\d{4}-\d{2}-\d{2}$/)
    // Con las fechas precargadas, lo único que falta para verificar es lo que la persona debe decidir.
    expect(followupBlockers({ ...empty, note: "Se revisó en terreno el avance", residualRisk: "Bajo" }, m1)).toEqual([])
  })

  it("acompañan al seguimiento mientras nadie las cambió", () => {
    const empty = emptyFollowupForm(m1, "verified", "me")
    const moved = withFollowupDate(empty, "2026-10-01")
    expect(moved).toMatchObject({ followupDate: "2026-10-01", implementedAt: "2026-10-01", verifiedAt: "2026-10-01" })
  })

  it("una fecha que la persona ya eligió no se mueve", () => {
    const edited = { ...emptyFollowupForm(m1, "verified", "me"), implementedAt: "2026-09-15" }
    const moved = withFollowupDate(edited, "2026-10-01")
    expect(moved).toMatchObject({ followupDate: "2026-10-01", implementedAt: "2026-09-15", verifiedAt: "2026-10-01" })
  })

  it("la fecha precargada viaja en el envío solo si el estado la pide", () => {
    const empty = emptyFollowupForm(m1, "pending", "me")
    expect(followupPayload({ ...empty, note: "Se revisó en terreno el avance" }, m1, "accident")).not.toHaveProperty("implementedAt")
    const implemented = followupPayload({ ...empty, level: "implemented", note: "Se revisó en terreno el avance" }, m1, "accident")
    expect(implemented).toMatchObject({ implementedAt: empty.followupDate })
  })
})

describe("IR-11 (F54): quién verificó viene elegido, sin cambiar la regla del responsable", () => {
  it("sin verificador en el plan, se precarga quien registra", () => {
    expect(defaultVerifierId(m1, "me")).toBe("me")
    expect(emptyFollowupForm(m1, "verified", "me").verifierUserId).toBe("me")
  })

  it("nunca se precarga al responsable de la medida", () => {
    expect(defaultVerifierId(m1, "resp")).toBe("")
    expect(emptyFollowupForm(m1, "verified", "resp").verifierUserId).toBe("")
    expect(emptyFollowupForm(m1).verifierUserId).toBe("")
  })

  it("el verificador que el plan ya nombró manda sobre la sesión, salvo que sea el responsable", () => {
    expect(defaultVerifierId({ ...m1, verifierUserId: "plan" }, "me")).toBe("plan")
    expect(defaultVerifierId({ ...m1, verifierUserId: "resp" }, "me")).toBe("me")
  })

  it("lo precargado sigue sujeto a la regla: el responsable no pasa al guardar", () => {
    const precharged = form({ level: "verified", implementedAt: "2026-10-10", verifiedAt: "2026-10-19", residualRisk: "Bajo", verifierUserId: defaultVerifierId(m1, "me") })
    expect(followupBlockers(precharged, m1)).toEqual([])
    expect(followupBlockers({ ...precharged, verifierUserId: "resp" }, m1).map((b) => b.label)).toEqual([expect.stringContaining("distinto del responsable")])
  })

  it("explica la regla antes de elegir", () => {
    const people = [{ id: "resp", name: "Luis Soto" }]
    expect(verifierRuleHint(m1, people, "me")).toBe("Lo verifica otra persona, no Luis Soto, que tiene la medida a su cargo.")
    expect(verifierRuleHint(m1, people, "resp")).toBe("Esta medida está a tu cargo: la verifica otra persona.")
    expect(verifierRuleHint(m1, [], "me")).toBe("Lo verifica otra persona, no quien tiene la medida a su cargo.")
    expect(verifierRuleHint({ ...m1, responsibleUserId: undefined }, people, "me")).toBeUndefined()
  })

  it("cada estado con trabajo de terreno trae un ejemplo", () => {
    expect(LEVEL_HINTS.implemented).toContain("Ej.:")
    expect(LEVEL_HINTS.verified).toContain("Ej.:")
    expect(LEVEL_HINTS.effective).toContain("Ej.:")
  })
})
