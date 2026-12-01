import { describe, expect, it } from "vitest"
import {
  candidateMilestones, classifyRegistration, lateness, MIN_JUMP_REASON, nextMilestone, pendingMilestone, pickNearest, serviceOfMilestone,
} from "../milestones"
import { legacyPointForReading } from "../schedule"

const CICLICA = [40_000, 80_000, 120_000]
const BASE = 40_000
const MOTIVO = "Se adelantó por la parada del contrato"

/** Lo que decide la app al registrar: lo pendiente, el atraso y cómo se clasifica lo elegido. */
function registrar(covered: number | null, reading: number, chosen?: number, opts: { canJump?: boolean; reason?: string } = {}) {
  const pending = pendingMilestone({ intervals: CICLICA, covered })
  const late = lateness(pending, reading, BASE)
  const result = classifyRegistration({ base: BASE, pending, chosen: chosen ?? pending, maxCovered: covered, canJump: opts.canJump ?? false, reason: opts.reason })
  return { pending, late, result }
}

describe("hitos de la preventiva · tabla 1.3 de UI-PAN-6 (pauta cíclica 40/80/120 mil km)", () => {
  it("caso 1: a tiempo, el 80.000 hecho a los 80.200", () => {
    const { pending, late, result } = registrar(40_000, 80_200)
    expect(pending).toBe(80_000)
    expect(late).toEqual({ kind: "a_tiempo", amount: 0 })
    expect(result).toEqual({ ok: true, basis: "pendiente", covered: 80_000, due: 80_000 })
    expect(nextMilestone(BASE, 80_000)).toBe(120_000)
  })

  it("caso 2: atraso menor que medio intervalo, 80.000 hecha a los 95.000", () => {
    const { pending, late, result } = registrar(40_000, 95_000)
    expect([pending, late]).toEqual([80_000, { kind: "atrasada", amount: 15_000 }])
    expect(result).toMatchObject({ ok: true, basis: "pendiente", covered: 80_000 })
  })

  it("caso 3: atraso mayor que medio intervalo, 80.000 hecha a los 101.000: sigue siendo la de 80.000, atrasada 21.000", () => {
    const { pending, late, result } = registrar(40_000, 101_000)
    expect([pending, late]).toEqual([80_000, { kind: "atrasada", amount: 21_000 }])
    expect(result).toMatchObject({ ok: true, basis: "pendiente", covered: 80_000, due: 80_000 })
    // La regla vieja sugería 120.000 aquí: ése es el defecto que se corrige.
    expect(legacyPointForReading(CICLICA, 101_000, true)).toMatchObject({ point: 120_000, intervalValue: 120_000 })
  })

  it("caso 4: atraso mayor que un intervalo, 80.000 hecha a los 125.000: atrasada 45.000", () => {
    const { pending, late } = registrar(40_000, 125_000)
    expect([pending, late]).toEqual([80_000, { kind: "atrasada", amount: 45_000 }])
  })

  it("caso 5: adelanto menor que medio intervalo, 80.000 a los 70.000", () => {
    expect(registrar(40_000, 70_000).late).toEqual({ kind: "adelantada", amount: 10_000 })
  })

  it("caso 6: adelanto mayor que medio intervalo, 80.000 a los 55.000: sigue siendo la de 80.000 (antes sugería 40.000)", () => {
    const { pending, late, result } = registrar(40_000, 55_000)
    expect([pending, late]).toEqual([80_000, { kind: "adelantada", amount: 25_000 }])
    expect(result).toMatchObject({ ok: true, basis: "pendiente", covered: 80_000 })
    expect(legacyPointForReading(CICLICA, 55_000, true)).toMatchObject({ point: 40_000 })
  })

  it("caso 7: cierre del ciclo, pendiente 120.000: siempre la de 120.000 y la que sigue vuelve al primer servicio", () => {
    for (const reading of [121_000, 141_000]) {
      const { pending, result } = registrar(80_000, reading)
      expect(pending).toBe(120_000)
      expect(result).toMatchObject({ ok: true, basis: "pendiente", covered: 120_000 })
    }
    expect(registrar(80_000, 141_000).late).toEqual({ kind: "atrasada", amount: 21_000 })
    expect(serviceOfMilestone(CICLICA, true, nextMilestone(BASE, 120_000))).toBe(40_000)
  })

  it("caso 8: la pendiente (80.000) hecha a los 115.000 por el mecánico no es «a mano»: es la sugerida", () => {
    const { pending, late, result } = registrar(40_000, 115_000)
    expect([pending, late]).toEqual([80_000, { kind: "atrasada", amount: 35_000 }])
    expect(result).toMatchObject({ ok: true, basis: "pendiente" })
  })

  it("caso 9: el salto (120.000 con 80.000 pendiente) sólo con permiso y motivo, y deja lo que tocaba", () => {
    expect(registrar(40_000, 115_000, 120_000)).toMatchObject({
      result: { ok: false, code: "jump_forbidden", message: expect.stringContaining("jefatura") },
    })
    expect(registrar(40_000, 115_000, 120_000, { canJump: true, reason: "corto" }).result).toMatchObject({ ok: false, code: "jump_reason" })
    expect(registrar(40_000, 115_000, 120_000, { canJump: true, reason: "x".repeat(MIN_JUMP_REASON - 1) }).result).toMatchObject({ ok: false, code: "jump_reason" })
    expect(registrar(40_000, 115_000, 120_000, { canJump: true, reason: MOTIVO }).result).toEqual({ ok: true, basis: "salto", covered: 120_000, due: 80_000 })
  })

  it("caso 10: sin permiso no hay «otro intervalo»: ni el siguiente ni uno más lejano", () => {
    expect(registrar(40_000, 90_000, 160_000, { canJump: true, reason: MOTIVO }).result).toMatchObject({ ok: false, code: "chosen_ahead" })
    expect(registrar(40_000, 90_000, 160_000).result).toMatchObject({ ok: false, code: "chosen_ahead" })
    expect(registrar(40_000, 90_000, 85_000).result).toMatchObject({ ok: false, code: "chosen_invalid" })
  })

  it("caso 12: declarada 414.394 km con servicio 40.000: el hito 400.000 calza y se fija solo", () => {
    const candidates = candidateMilestones(CICLICA, true, 40_000, 414_394)
    expect(candidates[0]).toBe(400_000)
    expect(pickNearest(candidates, 414_394, BASE / 2)).toBe(400_000)
  })

  it("caso 13: declarada 101.000 km con servicio 80.000: el 80.000 queda a 21.000 (> base/2): por confirmar, nunca se adivina", () => {
    const candidates = candidateMilestones(CICLICA, true, 80_000, 101_000)
    expect(candidates[0]).toBe(80_000)
    expect(pickNearest(candidates, 101_000, BASE / 2)).toBeNull()
    expect(registrar(80_000, 101_000).pending).toBe(120_000)
  })

  it("caso 14: sin preventiva anterior ni declarada el pendiente es la base (ancla: la sugerencia por lectura es sólo orientativa)", () => {
    expect(pendingMilestone({ intervals: CICLICA, covered: null })).toBe(40_000)
    expect(legacyPointForReading(CICLICA, 101_000, true).intervalValue).toBe(120_000)
  })

  it("caso 15: al anular la última, el máximo cubierto vuelve al anterior y la pendiente es el hito de la anulada", () => {
    expect(pendingMilestone({ intervals: CICLICA, covered: 80_000 })).toBe(120_000)
    expect(pendingMilestone({ intervals: CICLICA, covered: 40_000 })).toBe(80_000)
  })

  it("caso 16: un hito es una lectura absoluta: con la base nueva el siguiente a 70.000 es 80.000", () => {
    expect(pendingMilestone({ intervals: CICLICA, covered: 70_000 })).toBe(80_000)
    expect(nextMilestone(10_000, 70_000)).toBe(80_000)
  })
})

describe("hitos · detalles de la regla", () => {
  it("serviceOfMilestone cíclico y no cíclico", () => {
    expect(serviceOfMilestone(CICLICA, true, 160_000)).toBe(40_000)
    expect(serviceOfMilestone(CICLICA, true, 240_000)).toBe(120_000)
    expect(serviceOfMilestone(CICLICA, true, 120_000)).toBe(120_000)
    expect(serviceOfMilestone([300, 600, 900, 1_200], false, 5_400)).toBe(900)
    expect(serviceOfMilestone([300, 600, 900, 1_200], true, 1_800)).toBe(600)
  })

  it("un ciclo de un solo intervalo: todos los hitos tienen el mismo servicio", () => {
    for (const milestone of [10_000, 20_000, 70_000]) expect(serviceOfMilestone([10_000], true, milestone)).toBe(10_000)
    expect(pendingMilestone({ intervals: [10_000], covered: 20_000 })).toBe(30_000)
  })

  it("nextMilestone con una lectura que no es múltiplo de la base cubre el primer múltiplo mayor", () => {
    expect(nextMilestone(40_000, 80_000)).toBe(120_000)
    expect(nextMilestone(40_000, 80_001)).toBe(120_000)
    expect(nextMilestone(300, 0)).toBe(300)
  })

  it("pendingMilestone usa la base de la pauta vigente aunque la lista venga desordenada", () => {
    expect(pendingMilestone({ intervals: [120_000, 40_000, 80_000], covered: null })).toBe(40_000)
  })

  it("classifyRegistration: repetida cuando el hito ya estaba cubierto", () => {
    const result = classifyRegistration({ base: BASE, pending: 120_000, chosen: 80_000, maxCovered: 80_000, canJump: false })
    expect(result).toEqual({ ok: true, basis: "repetida", covered: 80_000, due: 120_000 })
  })

  it("classifyRegistration: un hito mayor a cero y entero, múltiplo de la base", () => {
    expect(classifyRegistration({ base: BASE, pending: 80_000, chosen: 0, maxCovered: 40_000, canJump: true, reason: MOTIVO })).toMatchObject({ ok: false, code: "chosen_invalid" })
    expect(classifyRegistration({ base: BASE, pending: 80_000, chosen: 80_000.5, maxCovered: 40_000, canJump: true, reason: MOTIVO })).toMatchObject({ ok: false, code: "chosen_invalid" })
  })

  it("el motivo del salto se recorta antes de contarlo", () => {
    const spaced = classifyRegistration({ base: BASE, pending: 80_000, chosen: 120_000, maxCovered: 40_000, canJump: true, reason: "   corto    " })
    expect(spaced).toMatchObject({ ok: false, code: "jump_reason" })
  })

  it("candidateMilestones ordena por cercanía y, a igual distancia, el menor primero", () => {
    // Servicio 300 en 300/600/900/1.200 cíclico: 300, 1.500, 2.700… A 900 h equidistan 300 y 1.500.
    const ties = candidateMilestones([300, 600, 900, 1_200], true, 300, 900, 3)
    expect(ties).toEqual([300, 1_500, 2_700])
    expect(pickNearest(ties, 900, 600)).toBeNull()
    const near = candidateMilestones(CICLICA, true, 80_000, 330_000)
    expect(near[0]).toBe(320_000)
    expect(near.every((m) => serviceOfMilestone(CICLICA, true, m) === 80_000)).toBe(true)
  })

  it("pickNearest: sin candidatos, demasiado lejos o con empate exacto devuelve null", () => {
    expect(pickNearest([], 100, 20)).toBeNull()
    expect(pickNearest([100], 130, 20)).toBeNull()
    expect(pickNearest([100], 120, 20)).toBe(100)
    // A mitad exacta entre dos hitos del mismo servicio no se adivina.
    expect(pickNearest([100, 140], 120, 40)).toBeNull()
  })

  it("lateness: el 1 % de la base cuenta como a tiempo, en las dos direcciones", () => {
    expect(lateness(80_000, 80_400, BASE).kind).toBe("a_tiempo")
    expect(lateness(80_000, 79_600, BASE).kind).toBe("a_tiempo")
    expect(lateness(80_000, 80_401, BASE).kind).toBe("atrasada")
    expect(lateness(80_000, 79_599, BASE)).toEqual({ kind: "adelantada", amount: 401 })
  })
})
