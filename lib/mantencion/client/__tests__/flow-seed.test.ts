import { describe, expect, it } from "vitest"
import type { CorrectionSeed } from "../../contracts"
import { buildRows } from "../fleet-view"
import { flowReducer, type FlowAction } from "../flow"
import { buildRecord, draftFromRejected, draftFromSeed } from "../flow-record"
import { stepsFor, type FlowDraft } from "../flow-types"
import { validateAll, validateStep, type FlowCtx } from "../flow-validate"
import { pendingCorrectionSeeds } from "../home-model"
import { newRecordItem } from "../queue"
import { UUID, catalog, correctivePayload, equipment, preventivePayload, storedCatalog } from "./fixtures"

/*
 * «Crear registro corregido» (MEC-COR-3, D28): el borrador que parte de los datos del registro anulado. Lo que se prueba: que lleva TODO
 * lo declarado (lectura, pauta y resultado de cada ítem, o trabajos, repuestos, aceite y detalle), la misma OT y el registro que
 * corrige; que NO lleva fotos (cada una tiene el sello del momento en que se sacó) y por eso no se firma hasta sacarlas de nuevo; y que es
 * el mismo borrador que arma «Corregir y reenviar» cuando los datos son los mismos.
 */

const ctx: FlowCtx = { row: buildRows(storedCatalog("u-1", [equipment()]), [])[0] ?? null, today: "2026-10-28" }
const input = { row: ctx.row!, deviceId: UUID(900), appVersion: "1.0", offlineSince: null, now: new Date("2026-10-28T15:30:00Z") }
const run = (draft: FlowDraft, ...actions: FlowAction[]) => actions.reduce((state, action) => flowReducer(state, action), draft)

const VOIDED = UUID(40)
const OT = UUID(77)

const preventiveSeed = (overrides: Partial<CorrectionSeed> = {}): CorrectionSeed => ({
  recordId: VOIDED, folio: "MP-BIO-0007", kind: "P", vehicleId: "veh-1", workOrderId: OT, voidedAt: "2026-10-28T13:00:00.000Z",
  voidReason: "Se marcó «realizado» un cambio de líquido que no se hizo", reading: 40_312, workDate: "2026-10-27",
  preventive: {
    scheduleId: "sch-km", scheduleVersion: 3, intervalValue: 40_000, suggestedIntervalValue: 40_000, manualScheduleReason: null,
    milestone: 40_000, dueMilestone: 40_000, features: null,
    items: [
      { itemKey: "m1", value: "R", reason: null }, { itemKey: "m2", value: "R", reason: null },
      { itemKey: "f1", value: "R", reason: null }, { itemKey: "f2", value: "NR", reason: "Sin el líquido en bodega" },
    ],
    notes: "Sin novedad",
  },
  corrective: null,
  ...overrides,
})

const correctiveSeed = (overrides: Partial<CorrectionSeed> = {}): CorrectionSeed => ({
  recordId: VOIDED, folio: "MC-BIO-0003", kind: "C", vehicleId: "veh-1", workOrderId: OT, voidedAt: "2026-10-28T13:00:00.000Z",
  voidReason: "Las horas del trabajo no calzan con la OT", reading: 40_400, workDate: "2026-10-27", preventive: null,
  corrective: {
    jobs: [{
      workTypeId: "t-1", hours: 3.5, noParts: false,
      parts: [
        { quantity: 2, description: "Filtro de aceite", source: "stock", productId: "p-1", allocationId: "al-1" },
        { quantity: 1.5, description: "Abrazadera" },
      ],
    }],
    oilChanges: [{ oilId: "o-1", liters: 12.5 }],
    executor: { kind: "otro_mecanico", userId: "u-2" },
    description: "Cambio de manguera de freno y filtro de aceite",
    inWorkshop: false, workshopEntryDate: null, workshopReason: null, workOrder: null,
  },
  ...overrides,
})

describe("draftFromSeed · preventiva", () => {
  it("arma el borrador en Revisar con lo declarado, el mismo registro corregido y la misma OT, y sin fotos", () => {
    const draft = draftFromSeed(preventiveSeed(), "u-1", ctx.row!, new Date("2026-10-28T15:00:00Z"))!
    expect(draft).toMatchObject({
      userId: "u-1", kind: "P", vehicleId: "veh-1", readingText: "40312", workDate: "2026-10-27", correctsRecordId: VOIDED, workOrderId: OT,
      replacesQueueId: null, intervalValue: 40_000, suggestedIntervalValue: 40_000, notes: "Sin novedad", ackJump: null, ackDuplicate: null,
    })
    expect(stepsFor("P")[draft.step]).toBe("revisar")
    expect(draft.id).not.toBe(VOIDED)
    expect(draft.marks).toEqual({ m1: "R", m2: "R", f1: "R", f2: "NR" })
    expect(draft.reasons).toEqual({ f2: "Sin el líquido en bodega" })
    expect(draft.checklist.map((item) => item.key)).toEqual(["m1", "m2", "f1", "f2"])
    // D28: las fotos llevan el sello del momento en que se sacaron; las del anulado no pasan al registro nuevo.
    expect(draft.photos).toEqual({ filtros: null, sticker: null, correctiva: [] })
  })

  it("no se firma hasta sacar las fotos de nuevo: ahí pide el paso de fotos y después firma con el registro que corrige y la OT", () => {
    const draft = draftFromSeed(preventiveSeed(), "u-1", ctx.row!, new Date("2026-10-28T15:00:00Z"))!
    expect(buildRecord(draft, input).ok).toBe(false)
    expect(validateAll(draft, stepsFor("P"), ctx)?.step).toBe("fotos")

    const withPhotos = run(draft, { type: "photo", slot: "filtros", id: UUID(11) }, { type: "photo", slot: "sticker", id: UUID(12) })
    expect(validateAll(withPhotos, stepsFor("P"), ctx)).toBeNull()
    const built = buildRecord(withPhotos, input)
    expect(built.ok).toBe(true)
    if (!built.ok || built.payload.kind !== "P") return
    expect(built.payload).toMatchObject({ correctsRecordId: VOIDED, workOrderId: OT, reading: 40_312, workDate: "2026-10-27", notes: "Sin novedad" })
    expect(built.payload.items).toEqual([
      { itemKey: "m1", value: "R", reason: null }, { itemKey: "m2", value: "R", reason: null },
      { itemKey: "f1", value: "R", reason: null }, { itemKey: "f2", value: "NR", reason: "Sin el líquido en bodega" },
    ])
    expect(built.photoIds).toEqual([UUID(11), UUID(12)])
  })

  it("el seed trae la misma pauta y características que usó el anulado, y un ítem que ya no está en la pauta se descarta", () => {
    const seed = preventiveSeed()
    const draft = draftFromSeed({ ...seed, preventive: { ...seed.preventive!, features: ["tracto"], items: [...seed.preventive!.items, { itemKey: "ya-no-existe", value: "R", reason: null }] } }, "u-1", ctx.row!)!
    expect(draft.features).toEqual(["tracto"])
    expect(Object.keys(draft.marks)).not.toContain("ya-no-existe")
  })

  it("es el mismo borrador que «Corregir y reenviar» arma con los mismos datos (salvo la cola y las fotos)", () => {
    const seed = preventiveSeed()
    const payload = preventivePayload(UUID(1), [UUID(11), UUID(12)], {
      correctsRecordId: VOIDED, workOrderId: OT, reading: 40_312, workDate: "2026-10-27", milestone: 40_000, dueMilestone: 40_000,
      items: seed.preventive!.items, notes: "Sin novedad",
    })
    const rejected = newRecordItem({
      authorUserId: "u-1", payload, photoIds: [UUID(11), UUID(12)],
      summary: { kind: "P", vehicleId: "veh-1", equipmentCode: "KA-140", equipmentPlate: "SGCP-84", unit: "km", intervalValue: 40_000, workDate: "2026-10-27", reading: 40_312, inWorkshop: false, workshopEntryDate: null },
    })
    const now = new Date("2026-10-28T15:00:00Z")
    const fromRejected = draftFromRejected(rejected, ctx.row!, now)
    const fromSeed = draftFromSeed(seed, "u-1", ctx.row!, now)!
    const { id: _a, replacesQueueId: _b, photos: _c, ...rejectedRest } = fromRejected
    const { id: _d, replacesQueueId: _e, photos: _f, ...seedRest } = fromSeed
    expect(seedRest).toEqual(rejectedRest)
  })

  it("un anulado sin el bloque de su tipo (sin pauta) no arma borrador: la corrección parte en blanco, como siempre", () => {
    expect(draftFromSeed(preventiveSeed({ preventive: null }), "u-1", ctx.row!)).toBeNull()
  })
})

describe("draftFromSeed · correctiva", () => {
  it("lleva los trabajos con sus repuestos (los de bodega con su reserva), el aceite con sus litros, quién lo hizo y el detalle", () => {
    const draft = draftFromSeed(correctiveSeed(), "u-1", ctx.row!, new Date("2026-10-28T15:00:00Z"))!
    expect(stepsFor("C")[draft.step]).toBe("revisar")
    expect(draft).toMatchObject({
      kind: "C", readingText: "40400", workDate: "2026-10-27", correctsRecordId: VOIDED, workOrderId: OT, replacesQueueId: null,
      description: "Cambio de manguera de freno y filtro de aceite", executorKind: "otro_mecanico", executorUserId: "u-2",
      oilIds: ["o-1"], noOilChange: false, oilLiters: { "o-1": "12,5" },
      // Con OT manda la OT: no se vuelve a preguntar por el taller.
      inWorkshop: null,
    })
    expect(draft.jobs).toEqual([{
      workTypeId: "t-1", hours: 3.5, noParts: false,
      parts: [
        { quantity: "2", description: "Filtro de aceite", source: "stock", productId: "p-1", allocationId: "al-1" },
        { quantity: "1,5", description: "Abrazadera" },
      ],
    }])
    expect(draft.photos).toEqual({ filtros: null, sticker: null, correctiva: [] })
  })

  it("sin foto no se firma; con una foto nueva firma con el registro que corrige, la OT y el repuesto de bodega intactos", () => {
    const draft = draftFromSeed(correctiveSeed(), "u-1", ctx.row!, new Date("2026-10-28T15:00:00Z"))!
    expect(buildRecord(draft, input).ok).toBe(false)
    expect(validateAll(draft, stepsFor("C"), ctx)?.step).toBe("fotos")

    const withPhoto = run(draft, { type: "photoAdd", id: UUID(21) })
    expect(validateStep(withPhoto, "trabajo", ctx)).toEqual({})
    const built = buildRecord(withPhoto, input)
    expect(built.ok).toBe(true)
    if (!built.ok || built.payload.kind !== "C") return
    expect(built.payload).toMatchObject({
      correctsRecordId: VOIDED, workOrderId: OT, inWorkshop: false, executor: { kind: "otro_mecanico", userId: "u-2" }, oilIds: ["o-1"], oilChanges: [{ oilId: "o-1", liters: 12.5 }],
    })
    expect(built.payload.jobs[0]?.parts).toEqual([
      { quantity: 2, description: "Filtro de aceite", source: "stock", productId: "p-1", allocationId: "al-1" },
      { quantity: 1.5, description: "Abrazadera" },
    ])
  })

  it("un trabajo sin repuestos se rehace sin repuestos; sin aceite cambiado queda «No se cambió»", () => {
    const seed = correctiveSeed()
    const draft = draftFromSeed({ ...seed, corrective: { ...seed.corrective!, jobs: [{ workTypeId: "t-1", hours: 2, noParts: true, parts: [] }], oilChanges: [] } }, "u-1", ctx.row!)!
    expect(draft.jobs).toEqual([{ workTypeId: "t-1", hours: 2, noParts: true, parts: [{ quantity: "1", description: "" }] }])
    expect(draft).toMatchObject({ oilIds: [], noOilChange: true, oilLiters: {} })
  })

  it("un cambio de aceite sin litros (registro de antes de pedirlos) queda con el componente y sin el dato: el paso lo pide", () => {
    const seed = correctiveSeed()
    const draft = draftFromSeed({ ...seed, corrective: { ...seed.corrective!, oilChanges: [{ oilId: "o-1", liters: null }] } }, "u-1", ctx.row!)!
    expect(draft).toMatchObject({ oilIds: ["o-1"], noOilChange: false, oilLiters: {} })
  })

  it("una correctiva en taller externo y sin OT conserva el taller, su fecha y el motivo", () => {
    const seed = correctiveSeed({ workOrderId: null })
    const draft = draftFromSeed({
      ...seed,
      corrective: { ...seed.corrective!, executor: { kind: "externo", workshopId: "w-1" }, inWorkshop: true, workshopEntryDate: "2026-10-26", workshopReason: "Espera un repuesto", workOrder: "32401" },
    }, "u-1", ctx.row!)!
    expect(draft).toMatchObject({ executorKind: "externo", executorWorkshopId: "w-1", inWorkshop: true, workshopEntryDate: "2026-10-26", workshopReason: "Espera un repuesto", workOrder: "32401", workOrderId: null })
  })
})

describe("pendingCorrectionSeeds · lo que el inicio ofrece corregir", () => {
  const withSeeds = (...seeds: CorrectionSeed[]) => ({ ...catalog("u-1"), correctionSeeds: seeds })
  const queued = (correctsRecordId: string | null, status: "pending" | "sending" | "sent" | "rejected" | "needs_login") => ({
    ...newRecordItem({
      authorUserId: "u-1",
      payload: correctivePayload(UUID(60), UUID(61), { correctsRecordId }),
      photoIds: [UUID(61)],
      summary: { kind: "C", vehicleId: "veh-1", equipmentCode: "KA-140", equipmentPlate: "SGCP-84", unit: "km", intervalValue: null, workDate: "2026-10-28", reading: 40_400, inWorkshop: false, workshopEntryDate: null },
    }),
    status,
  })

  it("sin seeds (catálogo sin el campo o vacío) no hay nada que ofrecer", () => {
    expect(pendingCorrectionSeeds(catalog("u-1"), [])).toEqual([])
    expect(pendingCorrectionSeeds(withSeeds(), [])).toEqual([])
    expect(pendingCorrectionSeeds(null, [])).toEqual([])
  })

  it("ofrece los del catálogo en su orden", () => {
    const first = preventiveSeed()
    const second = correctiveSeed({ recordId: UUID(41) })
    expect(pendingCorrectionSeeds(withSeeds(first, second), []).map((seed) => seed.recordId)).toEqual([VOIDED, UUID(41)])
  })

  it("el que ya se corrigió en este teléfono y no se refleja aún en el servidor deja de ofrecerse (pendiente, enviando, enviado, sin sesión)", () => {
    const catalogWith = withSeeds(preventiveSeed())
    for (const status of ["pending", "sending", "sent", "needs_login"] as const) {
      expect(pendingCorrectionSeeds(catalogWith, [queued(VOIDED, status)])).toEqual([])
    }
  })

  it("un envío rechazado no cuenta como corrección (está en «Por corregir» y puede no llegar nunca); tampoco uno que corrige otro registro", () => {
    const catalogWith = withSeeds(preventiveSeed())
    expect(pendingCorrectionSeeds(catalogWith, [queued(VOIDED, "rejected")]).map((seed) => seed.recordId)).toEqual([VOIDED])
    expect(pendingCorrectionSeeds(catalogWith, [queued(UUID(99), "pending"), queued(null, "pending")]).map((seed) => seed.recordId)).toEqual([VOIDED])
  })
})
