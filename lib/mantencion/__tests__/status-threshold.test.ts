/**
 * El umbral de «Próxima» es un ajuste de negocio (`mant.next_threshold_pct`), no un 15 % fijo.
 *
 * `equipmentStatus` recibe la fracción como argumento con el valor por defecto de `NEXT_THRESHOLD`: estas pruebas
 * fijan el mismo equipo y mueven sólo el umbral (10 %, 15 %, 20 %) para que el borde quede clavado y nadie pueda
 * volver a hardcodear el número en el semáforo.
 */
import { describe, expect, it } from "vitest"
import { equipmentStatus, NEXT_THRESHOLD, type StatusInput } from "../status"
import type { MantReading } from "../types"

/** Pauta de 10.000 km con preventiva en el hito 20.000: la próxima es el 30.000. */
const KM = [10_000, 40_000]
const reading = (value: number, date = "2026-06-01"): MantReading => ({ value, date, source: "MP-BIO-0001" })
const lastPreventive = { reading: 20_000, date: "2026-05-01", intervalValue: 20_000 }

function input(currentReading: number): StatusInput {
  return {
    retired: false,
    intervals: KM,
    readings: [reading(currentReading)],
    initial: null,
    lastPreventive,
    coveredMilestone: 20_000,
    milestoneUnresolved: false,
  }
}

/** Falta lo que diga `remaining` para llegar al 30.000. */
const at = (remaining: number) => input(30_000 - remaining)

describe("umbral de «Próxima» configurable", () => {
  it("sin opciones usa el 15 % de siempre (NEXT_THRESHOLD)", () => {
    expect(NEXT_THRESHOLD).toBe(0.15)
    // 15 % de 10.000 = 1.500: justo en el borde es «Próxima»; un km más, «Al día».
    expect(equipmentStatus(at(1_500)).state).toBe("proxima")
    expect(equipmentStatus(at(1_501)).state).toBe("al_dia")
    expect(equipmentStatus(at(1_500), { nextThreshold: 0.15 }).state).toBe("proxima")
  })

  it("con 10 % (1.000 km) un equipo a 1.200 km deja de estar «Próxima»", () => {
    expect(equipmentStatus(at(1_200)).state).toBe("proxima")
    expect(equipmentStatus(at(1_200), { nextThreshold: 0.1 }).state).toBe("al_dia")
    expect(equipmentStatus(at(1_000), { nextThreshold: 0.1 }).state).toBe("proxima")
    expect(equipmentStatus(at(1_001), { nextThreshold: 0.1 }).state).toBe("al_dia")
  })

  it("con 20 % (2.000 km) un equipo a 1.800 km pasa a «Próxima»", () => {
    expect(equipmentStatus(at(1_800)).state).toBe("al_dia")
    expect(equipmentStatus(at(1_800), { nextThreshold: 0.2 }).state).toBe("proxima")
    expect(equipmentStatus(at(2_000), { nextThreshold: 0.2 }).state).toBe("proxima")
    expect(equipmentStatus(at(2_001), { nextThreshold: 0.2 }).state).toBe("al_dia")
  })

  it("los tres valores dan estados distintos sobre el MISMO equipo a 1.800 km del hito", () => {
    const row = at(1_800)
    expect([
      equipmentStatus(row, { nextThreshold: 0.1 }).state,
      equipmentStatus(row, { nextThreshold: 0.15 }).state,
      equipmentStatus(row, { nextThreshold: 0.2 }).state,
    ]).toEqual(["al_dia", "al_dia", "proxima"])
  })

  it("el umbral no mueve la próxima ni lo que falta: sólo el estado", () => {
    const strict = equipmentStatus(at(1_800), { nextThreshold: 0.2 })
    const loose = equipmentStatus(at(1_800), { nextThreshold: 0.1 })
    expect(strict.nextReading).toBe(30_000)
    expect(loose.nextReading).toBe(30_000)
    expect(strict.remaining).toBe(1_800)
    expect(loose.remaining).toBe(1_800)
  })

  it("el borde de arriba sigue en cero: lo vencido lo es con cualquier umbral", () => {
    for (const nextThreshold of [0.1, 0.15, 0.2]) {
      expect(equipmentStatus(at(0), { nextThreshold }).state).toBe("vencida")
      expect(equipmentStatus(at(-1), { nextThreshold }).state).toBe("vencida")
      expect(equipmentStatus(at(1), { nextThreshold }).state).toBe("proxima")
    }
  })
})
