import { describe, expect, it } from "vitest"
import { MANT_EQUIPMENT_FEATURES } from "../../features"
import { groupChecklist } from "../../schedule"
import type { MantScheduleSnapshot } from "../../types"
import { buildRows } from "../fleet-view"
import { flowReducer, type FlowAction } from "../flow"
import { buildFlowEnv } from "../flow-env"
import { buildRecord, draftFromRejected } from "../flow-record"
import { newDraft, type FlowDraft } from "../flow-types"
import type { QueueRecordItem } from "../types"
import { UUID, equipment, storedCatalog } from "./fixtures"

/**
 * Características congeladas en el teléfono (matrices de pautas, 2026-12): el borrador fija las características con que armó el
 * checklist al salir de «Lectura», y el registro las manda. Lo que jefatura cambie después no mueve un borrador ya armado.
 */

/** Pauta con un punto de ampliroll (con detalle) y un punto de gas, además de uno sin condición. */
const FEATURED: MantScheduleSnapshot = {
  id: "sch-km",
  name: "Camiones y tractos",
  unit: "km",
  version: 4,
  intervals: [10_000, 20_000],
  groups: [
    { name: "Equipo ampliroll", items: [
      { key: "amp", name: "Revisar cadena del ampliroll", applies: [true, true], requires: ["ampliroll", "pluma"], detail: "Subchasis y bastidor del equipo" },
    ] },
    { name: "Motor", items: [
      { key: "gas", name: "Filtro de combustible a gas", applies: [true, true], requires: ["gas"] },
      { key: "general", name: "Inspección general", applies: [true, true] },
    ] },
  ],
  brandRules: [],
}

function rowWith(features: string[] | undefined) {
  const eq = equipment({ scheduleId: FEATURED.id, ...(features === undefined ? {} : { features: features as never }) })
  const stored = storedCatalog("u-1", [eq])
  stored.catalog.schedules = [FEATURED]
  return buildRows(stored, [])[0]!
}

const run = (draft: FlowDraft, ...actions: FlowAction[]) => actions.reduce((state, action) => flowReducer(state, action), draft)
const input = (row: NonNullable<ReturnType<typeof rowWith>>) => ({ row, deviceId: UUID(900), appVersion: "1.0", offlineSince: null, now: new Date("2026-10-28T15:30:00Z") })

/** Preventiva en «Pauta» lista para firmar, con el checklist que armó el teléfono con `row`. */
function readyPreventive(row: NonNullable<ReturnType<typeof rowWith>>): FlowDraft {
  const env = buildFlowEnv({ row, today: "2026-10-28" })
  let draft = run(newDraft({ userId: "u-1", kind: "P", vehicleId: "veh-1", schedule: FEATURED, workOrderId: "ot-1", now: new Date("2026-10-28T15:00:00Z") }),
    { type: "patch", patch: { readingText: "40312" } }, { type: "next", env })
  for (let group = 0; group < groupChecklist(draft.checklist).length; group += 1) draft = run(draft, { type: "markGroup", group })
  return run(draft, { type: "next", env }, { type: "photo", slot: "filtros", id: UUID(11) },
    { type: "photo", slot: "sticker", id: UUID(12) }, { type: "patch", patch: { notes: "sin novedad" } })
}

describe("características congeladas al salir de «Lectura»", () => {
  it("el borrador fija las características del equipo y el checklist sale de ellas", () => {
    const row = rowWith(["ampliroll"])
    const env = buildFlowEnv({ row, today: "2026-10-28" })
    const draft = run(newDraft({ userId: "u-1", kind: "P", vehicleId: "veh-1", schedule: FEATURED, workOrderId: "ot-1", now: new Date("2026-10-28T15:00:00Z") }),
      { type: "patch", patch: { readingText: "40312" } }, { type: "next", env })
    expect(draft.features).toEqual(["ampliroll"])
    expect(draft.checklist.map((item) => item.key)).toEqual(["amp", "general"])
  })

  it("el registro manda esas características; el checklist firmado es el mismo que se vio", () => {
    const row = rowWith(["ampliroll"])
    const built = buildRecord(readyPreventive(row), input(row))
    expect(built.ok).toBe(true)
    if (!built.ok || built.payload.kind !== "P") return
    expect(built.payload.features).toEqual(["ampliroll"])
    expect(built.payload.items.map((item) => item.itemKey)).toEqual(["amp", "general"])
  })

  it("si jefatura cambia las características después, el borrador ya armado conserva las suyas", () => {
    const seen = readyPreventive(rowWith(["ampliroll"]))
    // El catálogo nuevo ya no tiene ampliroll: el borrador sigue firmando lo que se vio.
    const built = buildRecord(seen, input(rowWith([])))
    expect(built.ok).toBe(true)
    if (!built.ok || built.payload.kind !== "P") return
    expect(built.payload.features).toEqual(["ampliroll"])
    expect(built.payload.items.map((item) => item.itemKey)).toEqual(["amp", "general"])
  })

  it("un borrador anterior a este campo (sin características) firma sin mandarlas: el servidor arma el checklist con todas", () => {
    const row = rowWith(["ampliroll"])
    const legacy = { ...readyPreventive(row), features: undefined } as unknown as FlowDraft
    const built = buildRecord(legacy, input(row))
    expect(built.ok).toBe(true)
    if (!built.ok || built.payload.kind !== "P") return
    expect("features" in built.payload).toBe(false)
  })

  it("un equipo sin características en el catálogo usa TODAS: el checklist trae todos los puntos de la pauta que aplican", () => {
    const row = rowWith(undefined)
    const env = buildFlowEnv({ row, today: "2026-10-28" })
    const draft = run(newDraft({ userId: "u-1", kind: "P", vehicleId: "veh-1", schedule: FEATURED, workOrderId: "ot-1", now: new Date("2026-10-28T15:00:00Z") }),
      { type: "patch", patch: { readingText: "40312" } }, { type: "next", env })
    expect(draft.features).toEqual([...MANT_EQUIPMENT_FEATURES])
    expect(draft.checklist.map((item) => item.key)).toEqual(["amp", "gas", "general"])
  })

  it("un registro rechazado sin características se reabre sin mandarlas y con el checklist de todas", () => {
    const sent = buildRecord(readyPreventive(rowWith(["ampliroll"])), input(rowWith(["ampliroll"])))
    if (!sent.ok || sent.payload.kind !== "P") throw new Error("el registro de prueba debe armarse")
    // Un registro que la app anterior mandó: el mismo payload sin el campo `features`.
    const rejected = {
      id: UUID(7), type: "record", payload: { ...sent.payload, features: undefined }, summary: sent.summary, photoIds: sent.photoIds,
      folio: null, receivedAt: null, warnings: [], rejection: { message: "Rechazado de prueba", field: null },
    } as unknown as QueueRecordItem
    const draft = draftFromRejected(rejected, rowWith(["ampliroll"]), new Date("2026-10-28T15:30:00Z"))
    expect(draft.features).toBeNull()
    expect(draft.checklist.map((item) => item.key)).toEqual(["amp", "gas", "general"])
    const again = buildRecord(draft, input(rowWith(["ampliroll"])))
    expect(again.ok).toBe(true)
    if (!again.ok || again.payload.kind !== "P") return
    expect("features" in again.payload).toBe(false)
  })
})
