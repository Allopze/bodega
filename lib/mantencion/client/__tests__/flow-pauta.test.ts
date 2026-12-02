import { describe, expect, it } from "vitest"
import type { MantScheduleSnapshot } from "../../types"
import { buildRows } from "../fleet-view"
import { flowReducer, type FlowAction } from "../flow"
import { buildFlowEnv } from "../flow-env"
import { buildRecord, draftFromRejected } from "../flow-record"
import { newDraft, type FlowDraft } from "../flow-types"
import type { FlowCtx } from "../flow-validate"
import { SCHEDULE, UUID, equipment, recordItem, storedCatalog } from "./fixtures"

/**
 * La pauta elegida por el mecánico (Trinorma 2026-12): sin motivo, la sugerida se preselecciona y cambiarla recalcula el
 * servicio y el checklist. Lo que se firma es la pauta elegida, no la del equipo.
 */

const GEMELA: MantScheduleSnapshot = { ...SCHEDULE, id: "sch-gemela", name: "Camiones gemelos", version: 2 }
const ctx: FlowCtx = { row: buildRows(storedCatalog("u-1", [equipment()]), [])[0] ?? null, today: "2026-10-28" }
const input = { row: ctx.row!, deviceId: UUID(900), appVersion: "1.0", offlineSince: null, now: new Date("2026-10-28T15:30:00Z") }
const run = (draft: FlowDraft, ...actions: FlowAction[]) => actions.reduce((state, action) => flowReducer(state, action), draft)

/** Una preventiva en «Lectura», con lectura y una elección de servicio hecha (para ver que cambiar de pauta la reinicia). */
function preventiveInLectura(): FlowDraft {
  const draft = newDraft({ userId: "u-1", kind: "P", vehicleId: "veh-1", schedule: ctx.row?.schedule ?? null, workOrderId: "ot-1", now: new Date("2026-10-28T15:00:00Z") })
  return run(draft, { type: "patch", patch: { readingText: "40400", intervalIndex: 1, intervalReason: "Pedido de jefatura", ackDuplicate: "rec-x" } })
}

describe("elegir otra pauta del tipo del equipo", () => {
  it("cambiar de pauta reinicia la elección de servicio y el motivo del servicio, pero conserva la lectura", () => {
    const draft = run(preventiveInLectura(), { type: "pickSchedule", schedule: GEMELA })
    expect(draft.schedule?.id).toBe("sch-gemela")
    expect(draft.intervalIndex).toBeNull()
    expect(draft.intervalReason).toBe("")
    expect(draft.ackDuplicate).toBeNull()
    expect(draft.readingText).toBe("40400")
  })

  it("elegir la misma pauta no toca el borrador", () => {
    const draft = preventiveInLectura()
    expect(run(draft, { type: "pickSchedule", schedule: SCHEDULE })).toBe(draft)
  })

  it("al salir de «Lectura» el checklist y la versión que se congelan son los de la pauta elegida", () => {
    const env = buildFlowEnv(ctx)
    const picked = run(preventiveInLectura(), { type: "pickSchedule", schedule: GEMELA })
    const frozen = env.leave(picked, "lectura")
    expect(frozen).not.toBeNull()
    // Todo el checklist marcado como «Realizado»: el registro que sale es el de la pauta elegida.
    const marks = Object.fromEntries((frozen?.checklist ?? []).map((item) => [item.key, "R" as const]))
    const signed = buildRecord({ ...picked, ...frozen, workOrderId: "ot-1", photos: { filtros: UUID(11), sticker: UUID(12), correctiva: [] }, notes: "Sin novedad", marks }, input)
    expect(signed.ok && signed.payload.kind === "P" && signed.payload).toMatchObject({ scheduleId: "sch-gemela", scheduleVersion: 2, manualScheduleReason: null })
  })

  it("una pauta distinta sin motivo no exige motivo en Lectura", () => {
    const env = buildFlowEnv(ctx)
    const picked = run(preventiveInLectura(), { type: "patch", patch: { intervalIndex: null, intervalReason: "" } }, { type: "pickSchedule", schedule: GEMELA })
    expect(env.validate(picked, "lectura").ivReason).toBeUndefined()
  })

  it("reenviar un registro rechazado retoma la pauta con que se firmó, no la propia del equipo", () => {
    const item = recordItem("rec-1", "u-1", [UUID(11), UUID(12)])
    const rejected = { ...item, payload: { ...item.payload, kind: "P" as const, scheduleId: "sch-gemela", scheduleVersion: 2, workOrderId: "ot-1" } } as typeof item
    const draft = draftFromRejected(rejected, ctx.row!, new Date("2026-10-28T15:00:00Z"), [SCHEDULE, GEMELA])
    expect(draft.schedule?.id).toBe("sch-gemela")
  })

  it("sin la lista de pautas, reenviar cae a la pauta propia (catálogo anterior)", () => {
    const item = recordItem("rec-2", "u-1", [UUID(11), UUID(12)])
    const rejected = { ...item, payload: { ...item.payload, kind: "P" as const, scheduleId: "sch-gemela", workOrderId: "ot-1" } } as typeof item
    const draft = draftFromRejected(rejected, ctx.row!, new Date("2026-10-28T15:00:00Z"))
    expect(draft.schedule?.id).toBe("sch-km")
  })

  it("un equipo sin pauta propia no admite preventiva: Lectura lo dice, como antes", () => {
    const noPauta: FlowCtx = { ...ctx, row: { ...ctx.row!, schedule: null } }
    const draft = newDraft({ userId: "u-1", kind: "P", vehicleId: "veh-1", schedule: null, workOrderId: "ot-1", now: new Date("2026-10-28T15:00:00Z") })
    expect(buildFlowEnv(noPauta).validate(run(draft, { type: "patch", patch: { readingText: "40400" } }), "lectura").schedule).toBeTruthy()
  })
})
