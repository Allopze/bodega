import { beforeEach, describe, expect, it, vi } from "vitest"

const loadEstimatedDeliveryByNote = vi.hoisted(() => vi.fn())
vi.mock("./parts-notes/overview", () => ({ loadEstimatedDeliveryByNote }))
vi.mock("@/lib/logger", () => ({ logger: { warn: vi.fn(), error: vi.fn(), info: vi.fn() } }))

const { withNoteDelivery } = await import("./work-queue-delivery")

/** 18-12-2026 a mediodía (Chile): «hoy» de la prueba. */
const NOW = Date.parse("2026-12-18T15:00:00.000Z")

const followUp = (sourceId: string, status: string, subtitle = "OT OT-BIO-0001 · equipo detenido · En compra desde hace 4 días") =>
  ({ sourceType: "mant_parts_note", sourceId, actionKey: "follow_up", status, subtitle })

beforeEach(() => {
  loadEstimatedDeliveryByNote.mockReset()
})

describe("withNoteDelivery: cuándo llega, en la fila de seguimiento de la nota (M13)", () => {
  it("con la fecha de la OC dice «Llega el dd-mm-aaaa»; sin fecha, «Sin fecha de llegada todavía»", async () => {
    loadEstimatedDeliveryByNote.mockResolvedValue(new Map([["np-1", "2026-12-24"]]))
    const rows = await withNoteDelivery([followUp("np-1", "en_compra"), followUp("np-2", "recibida_parcial")], NOW)
    expect(rows.map((row) => row.subtitle)).toEqual([
      "OT OT-BIO-0001 · equipo detenido · En compra desde hace 4 días · Llega el 24-12-2026",
      "OT OT-BIO-0001 · equipo detenido · En compra desde hace 4 días · Sin fecha de llegada todavía",
    ])
    expect(loadEstimatedDeliveryByNote).toHaveBeenCalledTimes(1)
    expect([...loadEstimatedDeliveryByNote.mock.calls[0]![0]].sort()).toEqual(["np-1", "np-2"])
  })

  it("una fecha que ya pasó dice «Se esperaba el…» y la de hoy, «Llega hoy», como la app del mecánico", async () => {
    loadEstimatedDeliveryByNote.mockResolvedValue(new Map([["np-1", "2026-12-10"], ["np-2", "2026-12-18"]]))
    const rows = await withNoteDelivery([followUp("np-1", "en_compra", "A"), followUp("np-2", "en_compra", "B")], NOW)
    expect(rows.map((row) => row.subtitle)).toEqual(["A · Se esperaba el 10-12-2026", "B · Llega hoy"])
  })

  it("sólo toca las filas de seguimiento de notas: las demás filas y fuentes quedan igual, y sin seguimiento no lee nada", async () => {
    const others = [
      { sourceType: "mant_parts_note", sourceId: "np-3", actionKey: "resolve", status: "en_gestion", subtitle: "sin OT · 2 por resolver" },
      { sourceType: "mant_work_order", sourceId: "ot-1", actionKey: "follow_up", status: "en_ejecucion", subtitle: "OT" },
    ]
    expect(await withNoteDelivery(others, NOW)).toEqual(others)
    expect(loadEstimatedDeliveryByNote).not.toHaveBeenCalled()
  })

  it("si no se pueden leer las fechas, la fila sale como estaba: un dato de más no tumba la cola", async () => {
    loadEstimatedDeliveryByNote.mockRejectedValue(new Error("base caída"))
    const rows = [followUp("np-1", "en_compra")]
    expect(await withNoteDelivery(rows, NOW)).toEqual(rows)
  })
})
