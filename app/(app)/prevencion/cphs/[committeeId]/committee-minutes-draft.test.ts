import { describe, expect, it } from "vitest"
import {
  buildMinutesDraftValues,
  minutesDraftIsEdited,
  readMinutesDraft,
  type MinutesDraftState,
} from "./committee-minutes-draft"

const empty: MinutesDraftState = { heldAt: "2026-12-14T10:00", attendedMemberIds: [], excuses: {}, minutes: "", agreements: [], rulings: [], extras: {} }
const ctx = { memberIds: ["m-1", "m-2"], assigneeIds: ["u-1"] }

describe("borrador del acta del comité", () => {
  it("la hora que se rellena sola no es un borrador: abrir el cuadro no deja nada guardado", () => {
    expect(minutesDraftIsEdited(empty)).toBe(false)
    expect(readMinutesDraft(buildMinutesDraftValues(empty), ctx)).toBeNull()
  })

  it("lo tecleado hace ida y vuelta: acta, asistencia, motivos, acuerdos y pronunciamientos", () => {
    const state: MinutesDraftState = {
      heldAt: "2026-12-14T10:30",
      attendedMemberIds: ["m-1"],
      excuses: { "m-2": "Licencia médica" },
      minutes: "Se revisó el accidente del 10 de diciembre y se acordó reforzar la señalética.",
      agreements: [{ id: "a-1", description: "Reforzar señalética", actionDescription: "Instalar letreros", responsibleUserId: "u-1", priority: "high", targetDate: "2027-01-13" }],
      rulings: [{ id: "r-1", subject: "EV-2026-0003", decision: "no_hubo", note: "Sin antecedentes" }],
      extras: { agenda: "Accidente grave del 10 de diciembre", reason: "accidente_grave" },
    }
    expect(minutesDraftIsEdited(state)).toBe(true)
    const restored = readMinutesDraft(buildMinutesDraftValues(state), ctx)
    expect(restored?.state).toEqual(state)
    expect(restored?.droppedMembers).toBe(0)
    expect(restored?.droppedResponsibles).toBe(0)
  })

  it("el tipo, el motivo y la tabla de una sesión ya realizada también cuentan como lo tecleado", () => {
    expect(minutesDraftIsEdited({ ...empty, extras: { agenda: "   " } })).toBe(false)
    expect(minutesDraftIsEdited({ ...empty, extras: { agenda: "Tabla de la sesión" } })).toBe(true)
  })

  it("el borrador sale como valores guardables y nunca lleva el acta firmada", () => {
    const values = buildMinutesDraftValues({ ...empty, minutes: "x".repeat(30) })
    expect(Object.keys(values).sort()).toEqual(["agreements", "attendedMemberIds", "excuses", "extras", "heldAt", "minutes", "rulings"])
    expect(JSON.stringify(values)).not.toMatch(/storage\//)
  })

  it("un integrante que ya no está se suelta y un responsable ajeno queda sin asignar, y se cuenta para avisar", () => {
    const state: MinutesDraftState = {
      ...empty,
      minutes: "Acta de prueba con más de veinte caracteres.",
      attendedMemberIds: ["m-1", "m-9"],
      excuses: { "m-8": "Viaje" },
      agreements: [{ id: "a-1", description: "Algo", actionDescription: "Hacerlo", responsibleUserId: "u-9", priority: "medium", targetDate: "2027-01-13" }],
    }
    const restored = readMinutesDraft(buildMinutesDraftValues(state), ctx)
    expect(restored?.state.attendedMemberIds).toEqual(["m-1"])
    expect(restored?.state.excuses).toEqual({})
    expect(restored?.state.agreements[0]?.responsibleUserId).toBe("")
    expect(restored?.droppedMembers).toBe(2)
    expect(restored?.droppedResponsibles).toBe(1)
  })

  it("un borrador ilegible o con formas ajenas no rompe: se descarta lo inválido", () => {
    const restored = readMinutesDraft({
      heldAt: "ayer",
      minutes: "Acta suficientemente larga para valer.",
      attendedMemberIds: "no-es-lista",
      excuses: "{",
      agreements: JSON.stringify([null, 3, { description: "Solo texto", priority: "urgente", targetDate: "mañana" }]),
      rulings: JSON.stringify([{ subject: "EV-1", decision: "quizás" }]),
    }, ctx)
    expect(restored?.state.heldAt).toBe("")
    expect(restored?.state.attendedMemberIds).toEqual([])
    expect(restored?.state.agreements).toHaveLength(1)
    expect(restored?.state.agreements[0]).toMatchObject({ priority: "medium", targetDate: "", description: "Solo texto" })
    expect(restored?.state.rulings[0]).toMatchObject({ decision: "pendiente", subject: "EV-1" })
  })
})
