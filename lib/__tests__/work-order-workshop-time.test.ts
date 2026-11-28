import { describe, expect, it } from "vitest"
import {
  closedWorkshopHours, workshopDays, workshopHoursWithin, workshopSpells, type WorkshopEventRow,
} from "@/lib/services/mantencion/work-orders/workshop-time"

/**
 * OT-2: el tiempo en taller son TRAMOS (ingreso → salida, y de cada devolución a la salida siguiente). Lo que el equipo
 * opera entre una salida y el rechazo que la devuelve no es taller. Antes se restaba la última salida del ingreso original.
 */

const ENTRY = "2026-11-20T08:00:00.000Z"
const FIRST_EXIT = "2026-11-21T10:00:00.000Z"
const REJECTED_AT = "2026-11-25T10:00:00.000Z"
const SECOND_EXIT = "2026-11-25T11:00:00.000Z"

const events: WorkshopEventRow[] = [
  { type: "started", createdAt: "2026-11-20T08:05:00Z", changeSet: { workshopEntryAt: ENTRY } },
  { type: "finished", createdAt: "2026-11-21T10:05:00Z", changeSet: { exitAt: FIRST_EXIT } },
  { type: "rejected", createdAt: REJECTED_AT, changeSet: { stage: "recepcion" } },
  { type: "finished", createdAt: "2026-11-25T11:05:00Z", changeSet: { exitAt: SECOND_EXIT } },
]
const closedOt = { status: "trabajo_terminado", workshopEntryAt: ENTRY, workshopExitAt: SECOND_EXIT }

describe("tramos en taller (OT-2)", () => {
  it("ingreso → salida → rechazo → salida: sólo cuentan los dos tramos reales", () => {
    const spells = workshopSpells(events, closedOt)
    expect(spells).toHaveLength(2)
    // 26 h del primer tramo y 1 h del segundo. Restar la última salida del ingreso daría 123 h.
    expect(closedWorkshopHours(spells)).toBeCloseTo(27, 5)
    // Días calendario de Chile: 20 → 21 (1 día) y 25 → 25 (0 días). Antes, 20 → 25 eran 5 días.
    expect(workshopDays(spells, "2026-11-28")).toBe(1)
  })

  it("una OT rechazada que sigue en taller cuenta el tramo abierto hasta hoy", () => {
    const reopenedEvents = events.slice(0, 3)
    const spells = workshopSpells(reopenedEvents, { status: "en_ejecucion", workshopEntryAt: ENTRY, workshopExitAt: null })
    expect(spells).toHaveLength(2)
    expect(spells[1]?.endAt).toBeNull()
    expect(workshopDays(spells, "2026-11-28")).toBe(1 + 3)
  })

  it("el recorte del período sólo suma lo que cae dentro, y el tramo abierto cuenta hasta la hora que se pide", () => {
    const spells = workshopSpells(events.slice(0, 3), { status: "en_ejecucion", workshopEntryAt: ENTRY, workshopExitAt: null })
    const period = { start: new Date("2026-11-20T00:00:00Z"), end: new Date("2026-11-22T00:00:00Z") }
    // Dentro del período: sólo el primer tramo, de 08:00 a 10:00 del 21 (26 h); el abierto de la devolución cae fuera.
    expect(workshopHoursWithin(spells, period, new Date("2026-11-28T00:00:00Z"))).toBeCloseTo(26, 5)
    const wide = { start: new Date("2026-11-20T00:00:00Z"), end: new Date("2026-11-30T00:00:00Z") }
    // Con el período completo, el tramo abierto cuenta desde el rechazo (25 10:00) hasta la hora pedida (26 12:00).
    expect(workshopHoursWithin(spells, wide, new Date("2026-11-26T12:00:00Z"))).toBeCloseTo(26 + 26, 5)
  })

  it("una corrección del ingreso (entry_updated) cambia el comienzo del tramo abierto", () => {
    const corrected: WorkshopEventRow[] = [
      { type: "started", createdAt: "2026-11-20T08:05:00Z", changeSet: { workshopEntryAt: ENTRY } },
      { type: "entry_updated", createdAt: "2026-11-20T09:00:00Z", changeSet: { before: {}, after: { workshopEntryAt: "2026-11-20T07:00:00.000Z" } } },
    ]
    const [spell] = workshopSpells(corrected, { status: "en_ejecucion", workshopEntryAt: "2026-11-20T07:00:00.000Z", workshopExitAt: null })
    expect(spell?.startAt.toISOString()).toBe("2026-11-20T07:00:00.000Z")
  })

  it("sin eventos (OT anteriores al historial) queda un tramo con las columnas de la OT, como antes", () => {
    const spells = workshopSpells([], { status: "trabajo_terminado", workshopEntryAt: ENTRY, workshopExitAt: FIRST_EXIT })
    expect(spells).toHaveLength(1)
    expect(workshopDays(spells)).toBe(1)
  })

  it("una OT que nunca entró no tiene días en taller", () => {
    expect(workshopSpells([], { status: "asignada", workshopEntryAt: null, workshopExitAt: null })).toEqual([])
    expect(workshopDays([])).toBeNull()
  })
})
