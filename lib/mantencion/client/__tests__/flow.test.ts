import { describe, expect, it } from "vitest"
import { buildRows } from "../fleet-view"
import { flowReducer, type FlowAction } from "../flow"
import { buildFlowEnv, reconcileDraft } from "../flow-env"
import { buildRecord, draftFromRejected } from "../flow-record"
import { newDraft, normalizeDraft, STEPS_VERSION, stepsFor, type FlowDraft } from "../flow-types"
import { analyzeLecture, checklistCounts, faltaText, validateAll, validateStep, type FlowCtx } from "../flow-validate"
import { SCHEDULE, UUID, equipment, recordItem, storedCatalog } from "./fixtures"

const TODAY = "2026-10-28"

function ctxFor(overrides: Parameters<typeof equipment>[0] = {}): FlowCtx {
  const row = buildRows(storedCatalog("u-1", [equipment(overrides)]), [])[0] ?? null
  return { row, today: TODAY }
}

function run(draft: FlowDraft, ctx: FlowCtx, ...actions: FlowAction[]): FlowDraft {
  return actions.reduce((state, action) => flowReducer(state, action), draft)
}

// Desde 2026-12 todo registro parte de una OT asignada (Trinorma): el borrador de prueba ya la trae.
const start = (ctx: FlowCtx, kind: "P" | "C" = "P") => newDraft({ userId: "u-1", kind, vehicleId: ctx.row?.eq.id ?? null, schedule: ctx.row?.schedule ?? null, workOrderId: "ot-1", now: new Date("2026-10-28T15:00:00Z") })
/** Un borrador SIN OT (de antes de la regla de 2026-12): sólo para lo que decide la pregunta «¿queda en taller?» cuando no hay OT. */
const startNoOt = (ctx: FlowCtx, kind: "P" | "C" = "P") => ({ ...start(ctx, kind), workOrderId: null })

/** Lleva un borrador preventivo hasta Revisar, con todo marcado «Realizado». */
function preventiveAtReview(ctx: FlowCtx): FlowDraft {
  const env = buildFlowEnv(ctx)
  let draft = start(ctx)
  draft = run(draft, ctx, { type: "patch", patch: { readingText: "40312" } }, { type: "next", env })
  expect(stepsFor("P")[draft.step]).toBe("pauta")
  const groups = Array.from({ length: 2 }, (_, i) => i)
  for (const group of groups) draft = run(draft, ctx, { type: "markGroup", group })
  draft = run(draft, ctx, { type: "next", env })
  expect(stepsFor("P")[draft.step]).toBe("fotos")
  draft = run(draft, ctx, { type: "photo", slot: "filtros", id: UUID(11) }, { type: "photo", slot: "sticker", id: UUID(12) }, { type: "patch", patch: { notes: "sin novedad" } }, { type: "next", env })
  expect(stepsFor("P")[draft.step]).toBe("revisar")
  return draft
}

describe("reductor del flujo: «Cambiar» desde Revisar", () => {
  it("cambiar la fecha vuelve directo a Revisar (no invalida nada intermedio)", () => {
    const ctx = ctxFor()
    const env = buildFlowEnv(ctx)
    let draft = preventiveAtReview(ctx)
    draft = run(draft, ctx, { type: "goStep", step: 1, backToReview: true })
    expect(draft.step).toBe(1)
    expect(draft.ret).toBe(4)
    draft = run(draft, ctx, { type: "patch", patch: { workDate: "2026-10-27" } }, { type: "next", env })
    expect(stepsFor("P")[draft.step]).toBe("revisar")
    expect(draft.ret).toBeNull()
  })

  it("cambiar la lectura a otra pauta con ítems nuevos invalida la pauta y se detiene ahí", () => {
    // Sin lecturas previas: ningún aviso de salto ni de orden interfiere. Sin mantención anterior (ancla) la lectura sugiere el intervalo.
    const ctx = ctxFor({ readings: [], initialReading: null, lastPreventive: null, milestone: { covered: null, unresolved: false } })
    const env = buildFlowEnv(ctx)
    let draft = start(ctx)
    draft = run(draft, ctx, { type: "patch", patch: { readingText: "20200" } }, { type: "next", env })
    expect(draft.intervalValue).toBe(20_000)
    expect(draft.checklist).toHaveLength(3)
    for (const group of [0, 1]) draft = run(draft, ctx, { type: "markGroup", group })
    draft = run(draft, ctx, { type: "next", env }, { type: "photo", slot: "filtros", id: UUID(11) }, { type: "photo", slot: "sticker", id: UUID(12) }, { type: "patch", patch: { notes: "sin novedad" } }, { type: "next", env })
    expect(stepsFor("P")[draft.step]).toBe("revisar")

    // La pauta de 40.000 km trae un ítem más («Cambio líquido»): el mecánico debe marcarlo.
    draft = run(draft, ctx, { type: "goStep", step: 1, backToReview: true }, { type: "patch", patch: { readingText: "40312" } }, { type: "next", env })
    expect(draft.intervalValue).toBe(40_000)
    expect(stepsFor("P")[draft.step]).toBe("pauta")
    expect(draft.ret).toBe(4)
    expect(draft.marks.m1).toBe("R")
    draft = run(draft, ctx, { type: "markGroup", group: 1 }, { type: "next", env })
    expect(stepsFor("P")[draft.step]).toBe("revisar")
    expect(draft.ret).toBeNull()
  })

  it("cambiar la lectura dentro de la misma pauta vuelve directo a Revisar", () => {
    const ctx = ctxFor({ readings: [], initialReading: null })
    const env = buildFlowEnv(ctx)
    let draft = preventiveAtReview(ctx)
    draft = run(draft, ctx, { type: "goStep", step: 1, backToReview: true }, { type: "patch", patch: { readingText: "40900" } }, { type: "next", env })
    expect(stepsFor("P")[draft.step]).toBe("revisar")
  })

  it("cambiar el equipo invalida lectura y pauta: se detiene en la lectura", () => {
    const ctx = ctxFor()
    const env = buildFlowEnv(ctx)
    // Sin OT el equipo se puede cambiar; con OT queda fijo (ver `pickEquipment`).
    let draft: FlowDraft = { ...preventiveAtReview(ctx), workOrderId: null }
    draft = run(draft, ctx, { type: "goStep", step: 0, backToReview: true })
    draft = run(draft, ctx, { type: "pickEquipment", vehicleId: "veh-2", schedule: ctx.row!.schedule })
    expect(draft.readingText).toBe("")
    expect(draft.marks).toEqual({})
    expect(draft.checklist).toEqual([])
    const ctx2 = ctxFor({ id: "veh-2", code: "KA-141" })
    draft = run(draft, ctx2, { type: "next", env: buildFlowEnv(ctx2) })
    expect(stepsFor("P")[draft.step]).toBe("lectura")
    expect(draft.ret).toBe(4)
    void env
  })

  it("«Atrás» abandona el modo «volver a Revisar»", () => {
    const ctx = ctxFor()
    let draft = preventiveAtReview(ctx)
    draft = run(draft, ctx, { type: "goStep", step: 2, backToReview: true }, { type: "back" })
    expect(draft.step).toBe(1)
    expect(draft.ret).toBeNull()
  })

  it("no avanza con errores y los deja a la vista", () => {
    const ctx = ctxFor()
    const env = buildFlowEnv(ctx)
    const draft = run(start(ctx), ctx, { type: "next", env })
    expect(stepsFor("P")[draft.step]).toBe("lectura")
    expect(draft.errors.reading).toMatch(/odómetro/)
  })
})

describe("pauta", () => {
  it("«Todo realizado» marca sólo lo que falta y respeta lo ya marcado", () => {
    const ctx = ctxFor()
    const env = buildFlowEnv(ctx)
    let draft = run(start(ctx), ctx, { type: "patch", patch: { readingText: "40312" } }, { type: "next", env })
    draft = run(draft, ctx, { type: "mark", key: "m1", value: "NA" }, { type: "markGroup", group: 0 })
    expect(draft.marks).toMatchObject({ m1: "NA", m2: "R" })
  })

  it("«Todo realizado» abre el siguiente sistema pendiente, como ya hace marcar ítem por ítem (SIM-APP-1)", () => {
    const ctx = ctxFor()
    const env = buildFlowEnv(ctx)
    let draft = run(start(ctx), ctx, { type: "patch", patch: { readingText: "40312" } }, { type: "next", env })
    expect(draft.openGroup).toBe(0)
    draft = run(draft, ctx, { type: "markGroup", group: 0 })
    expect(draft.openGroup).toBe(1)
    // El último sistema completo se cierra: no queda otro pendiente que abrir.
    draft = run(draft, ctx, { type: "markGroup", group: 1 })
    expect(draft.openGroup).toBe(-1)
    expect(checklistCounts(draft).done).toBe(draft.checklist.length)
  })

  it("un sistema con «No realizado» sin motivo no se cierra al marcar todo: la corrección queda a la vista", () => {
    const ctx = ctxFor()
    const env = buildFlowEnv(ctx)
    let draft = run(start(ctx), ctx, { type: "patch", patch: { readingText: "40312" } }, { type: "next", env })
    // «No realizado» sin motivo en m1 y el resto sin marcar: marcar todo completa m2 pero el sistema sigue incompleto.
    draft = run(draft, ctx, { type: "mark", key: "m1", value: "NR" }, { type: "markGroup", group: 0 })
    expect(draft.marks).toMatchObject({ m1: "NR", m2: "R" })
    expect(draft.openGroup).toBe(0)
    // Con el motivo escrito el sistema queda completo, y recién ahí «Todo realizado» abriría el siguiente.
    draft = run(draft, ctx, { type: "reason", key: "m1", text: "Falta repuesto" }, { type: "markGroup", group: 0 })
    expect(draft.openGroup).toBe(1)
  })

  it("«Todo realizado» no mueve la sección abierta si se toca sobre otra que no es la abierta", () => {
    const ctx = ctxFor()
    const env = buildFlowEnv(ctx)
    let draft = run(start(ctx), ctx, { type: "patch", patch: { readingText: "40312" } }, { type: "next", env })
    draft = run(draft, ctx, { type: "markGroup", group: 1 })
    expect(draft.openGroup).toBe(0)
  })

  it("la validación para avanzar no cambia: con «No realizado» sin motivo sigue bloqueando", () => {
    const ctx = ctxFor()
    const env = buildFlowEnv(ctx)
    let draft = run(start(ctx), ctx, { type: "patch", patch: { readingText: "40312" } }, { type: "next", env })
    draft = run(draft, ctx, { type: "mark", key: "m1", value: "NR" }, { type: "markGroup", group: 0 }, { type: "markGroup", group: 1 }, { type: "next", env })
    expect(stepsFor("P")[draft.step]).toBe("pauta")
    expect(draft.errors.pauta).toBe("Falta el motivo de 1 ítem no realizado.")
  })

  it("un «No realizado» sin motivo bloquea; con motivo pasa", () => {
    const ctx = ctxFor()
    const env = buildFlowEnv(ctx)
    let draft = run(start(ctx), ctx, { type: "patch", patch: { readingText: "40312" } }, { type: "next", env })
    for (const group of [0, 1]) draft = run(draft, ctx, { type: "markGroup", group })
    draft = run(draft, ctx, { type: "mark", key: "f1", value: "NR" })
    expect(checklistCounts(draft).missingReason).toBe(1)
    draft = run(draft, ctx, { type: "next", env })
    expect(draft.errors.pauta).toBeTruthy()
    draft = run(draft, ctx, { type: "reason", key: "f1", text: "Falta repuesto" }, { type: "next", env })
    expect(stepsFor("P")[draft.step]).toBe("fotos")
  })

  it("«Continuar» con ítems sin marcar dice cuántos faltan, abre el primer sistema pendiente y el aviso se va al marcar", () => {
    const ctx = ctxFor()
    const env = buildFlowEnv(ctx)
    let draft = run(start(ctx), ctx, { type: "patch", patch: { readingText: "40312" } }, { type: "next", env })
    const total = draft.checklist.length
    // Sistema 0 completo, el 1 sin tocar; el 0 está abierto.
    draft = run(draft, ctx, { type: "markGroup", group: 0 }, { type: "openGroup", group: 0 }, { type: "next", env })
    expect(stepsFor("P")[draft.step]).toBe("pauta")
    expect(draft.errors.pauta).toBe(`${faltaText(total - 2, "ítem", "ítems")} por marcar.`)
    expect(draft.openGroup).toBe(1)
    // Marcar algo corrige el aviso: el contador del pie sigue diciendo cuántos faltan.
    draft = run(draft, ctx, { type: "mark", key: "f1", value: "R" })
    expect(draft.errors.pauta).toBeUndefined()
  })

  it("un «No realizado» sin motivo se avisa con su propio texto", () => {
    const ctx = ctxFor()
    const env = buildFlowEnv(ctx)
    let draft = run(start(ctx), ctx, { type: "patch", patch: { readingText: "40312" } }, { type: "next", env })
    for (const group of [0, 1]) draft = run(draft, ctx, { type: "markGroup", group })
    draft = run(draft, ctx, { type: "mark", key: "f1", value: "NR" }, { type: "next", env })
    expect(draft.errors.pauta).toBe("Falta el motivo de 1 ítem no realizado.")
  })

  it("el verbo concuerda con la cantidad", () => {
    expect(faltaText(1, "ítem", "ítems")).toBe("Falta 1 ítem")
    expect(faltaText(17, "ítem", "ítems")).toBe("Faltan 17 ítems")
  })

  it("las notas de la preventiva son obligatorias y el mensaje apunta al atajo «Sin novedad»", () => {
    const ctx = ctxFor()
    const errors = validateStep({ ...start(ctx), photos: { filtros: UUID(11), sticker: UUID(12), correctiva: [] }, notes: "  " }, "fotos", ctx)
    expect(errors.notes).toMatch(/Sin novedad/)
    expect(validateStep({ ...start(ctx), photos: { filtros: UUID(11), sticker: UUID(12), correctiva: [] }, notes: "Sin novedad" }, "fotos", ctx)).toEqual({})
  })

  it("editar un campo con otro aviso a la vista no cambia los avisos (no se vuelve a desplazar la pantalla)", () => {
    const ctx = ctxFor()
    const env = buildFlowEnv(ctx)
    let draft = run(start(ctx, "C"), ctx, { type: "patch", patch: { readingText: "40400" } }, { type: "next", env }, { type: "next", env })
    const before = draft.errors
    expect(before.workTypes).toBeTruthy()
    // La fecha del taller no tiene ningún aviso que limpiar.
    draft = run(draft, ctx, { type: "patch", patch: { workOrder: "OT-1" } })
    expect(draft.errors).toBe(before)
  })

  it("al completar el sistema abierto se abre el siguiente pendiente", () => {
    const ctx = ctxFor()
    const env = buildFlowEnv(ctx)
    let draft = run(start(ctx), ctx, { type: "patch", patch: { readingText: "40312" } }, { type: "next", env })
    expect(draft.openGroup).toBe(0)
    draft = run(draft, ctx, { type: "mark", key: "m1", value: "R" }, { type: "mark", key: "m2", value: "R" })
    expect(draft.openGroup).toBe(1)
  })

  it("la regla de marca X oculta el ítem y W lo avisa", () => {
    const ctx = ctxFor()
    const analysis = analyzeLecture({ ...start(ctx), readingText: "40312" }, ctx.row)
    expect(analysis.items.find((item) => item.key === "m1")?.manufacturerWarning).toBe(true)
    expect(analysis.items).toHaveLength(4)
  })
})

describe("lectura", () => {
  it("pide confirmar un salto de lectura y no lo pregunta dos veces", () => {
    const ctx = ctxFor({ readings: [{ value: 10_000, date: "2026-10-01", source: "MP-BIO-0001" }] })
    const env = buildFlowEnv(ctx)
    let draft = run(start(ctx), ctx, { type: "patch", patch: { readingText: "50000" } }, { type: "next", env })
    expect(draft.errors.jump).toMatch(/40\.000 km más que la última vez/)
    expect(stepsFor("P")[draft.step]).toBe("lectura")
    draft = run(draft, ctx, { type: "patch", patch: { ackJump: { reading: 50_000, workDate: draft.workDate } } })
    expect(draft.errors.jump).toBeUndefined()
    draft = run(draft, ctx, { type: "next", env })
    expect(stepsFor("P")[draft.step]).toBe("pauta")
  })

  it("avisa una preventiva repetida con la anterior y permite continuar", () => {
    const ctx = ctxFor({ recentPreventives: [{ id: "prev-1", folio: "MP-BIO-0001", reading: 40_000, date: "2026-10-25", intervalValue: 40_000 }] })
    const env = buildFlowEnv(ctx)
    let draft = run(start(ctx), ctx, { type: "patch", patch: { readingText: "40312" } }, { type: "next", env })
    expect(draft.errors.duplicate).toBeTruthy()
    expect(analyzeLecture(draft, ctx.row).duplicate?.folio).toBe("MP-BIO-0001")
    draft = run(draft, ctx, { type: "patch", patch: { ackDuplicate: "prev-1" } }, { type: "next", env })
    expect(stepsFor("P")[draft.step]).toBe("pauta")
  })

  it("una lectura menor que la anterior dice cuál choca", () => {
    const ctx = ctxFor()
    const env = buildFlowEnv(ctx)
    const draft = run(start(ctx), ctx, { type: "patch", patch: { readingText: "39000" } }, { type: "next", env })
    expect(draft.errors.reading).toMatch(/Es menor que la lectura de 40\.312 km del 01-10-2026/)
  })

  it("en el ancla (sin mantención anterior) elegir otro intervalo exige motivo; la fecha no puede ser futura", () => {
    const ctx = ctxFor({ lastPreventive: null, milestone: { covered: null, unresolved: false } })
    const env = buildFlowEnv(ctx)
    let draft = run(start(ctx), ctx, { type: "patch", patch: { readingText: "40312", intervalIndex: 1 } }, { type: "next", env })
    expect(draft.errors.ivReason).toBe("Explica por qué eliges otra mantención.")
    draft = run(draft, ctx, { type: "patch", patch: { intervalReason: "la anterior quedó incompleta", workDate: "2026-12-01" } }, { type: "next", env })
    expect(draft.errors.workDate).toMatch(/futura/)
  })
})

describe("hito de la preventiva (UI-PAN-6)", () => {
  // Lo último cubierto fue el 30.000: toca el 40.000 (servicio de 40.000 km).
  const pendiente = (permit = false) => ({ ...ctxFor(), canAdjustMilestone: permit })

  it("con mantención anterior la pendiente se hace siempre: la lectura no cambia el intervalo, sólo el atraso", () => {
    const ctx = pendiente()
    for (const [reading, kind, amount] of [["40010", "a_tiempo", 0], ["55000", "atrasada", 15_000], ["29000", "adelantada", 11_000]] as const) {
      const analysis = analyzeLecture({ ...start(ctx), readingText: reading }, ctx.row)
      expect(analysis.intervalValue).toBe(40_000)
      expect(analysis.milestone).toMatchObject({ mode: "pendiente", pending: 40_000, covered: 40_000, due: 40_000, skipTo: 50_000 })
      expect(analysis.milestone?.lateness).toEqual({ kind, amount })
      expect(analysis.manual).toBe(false)
    }
  })

  it("al salir de «Lectura» el hito y lo que tocaba quedan congelados en el borrador y viajan en el registro", () => {
    const ctx = pendiente()
    const draft = preventiveAtReview(ctx)
    expect(draft.milestone).toBe(40_000)
    expect(draft.dueMilestone).toBe(40_000)
    const built = buildRecord(draft, { row: ctx.row!, deviceId: UUID(900), appVersion: "1.0", offlineSince: null, now: new Date("2026-10-28T15:30:00Z") })
    expect(built.ok).toBe(true)
    if (!built.ok || built.payload.kind !== "P") return
    expect(built.payload).toMatchObject({ milestone: 40_000, dueMilestone: 40_000, intervalValue: 40_000, manualScheduleReason: null })
    expect(built.summary.milestone).toBe(40_000)
  })

  it("el salto exige permiso y un motivo de 10 caracteres; sin el permiso el servidor igual lo rechaza", () => {
    const denied = pendiente(false)
    const env = buildFlowEnv(denied)
    let draft = run(start(denied), denied, { type: "patch", patch: { readingText: "41000", skipNext: true, intervalReason: "Se adelantó por el contrato" } }, { type: "next", env })
    expect(draft.errors.ivReason).toBe("Sólo jefatura puede hacer el hito siguiente al que toca.")

    const allowed = pendiente(true)
    const envAllowed = buildFlowEnv(allowed)
    draft = run(start(allowed), allowed, { type: "patch", patch: { readingText: "41000", skipNext: true, intervalReason: "corto" } }, { type: "next", env: envAllowed })
    expect(draft.errors.ivReason).toMatch(/mínimo 10 caracteres/)
    draft = run(draft, allowed, { type: "patch", patch: { intervalReason: "Se adelantó por el contrato" } }, { type: "next", env: envAllowed })
    expect(stepsFor("P")[draft.step]).toBe("pauta")
    // Pendiente 40.000 (servicio de 40.000 km); el salto cubre el 50.000, que en esta pauta es un servicio de 10.000 km.
    expect(draft).toMatchObject({ milestone: 50_000, dueMilestone: 40_000, intervalValue: 10_000, suggestedIntervalValue: 40_000 })
    const signed = { ...draft, photos: { filtros: UUID(11), sticker: UUID(12), correctiva: [] }, notes: "sin novedad" }
    const built = buildRecord(signed, { row: allowed.row!, deviceId: UUID(900), appVersion: "1.0", offlineSince: null, now: new Date("2026-10-28T15:30:00Z") })
    expect(built.ok).toBe(true)
    expect(built.ok && built.payload.kind === "P" ? built.payload : null).toMatchObject({ milestone: 50_000, dueMilestone: 40_000, intervalValue: 10_000, manualScheduleReason: "Se adelantó por el contrato" })
  })

  it("sin mantención anterior (ancla) el hito de arranque es el más cercano a la lectura con el servicio elegido", () => {
    const ctx = ctxFor({ lastPreventive: null, milestone: { covered: null, unresolved: false } })
    const analysis = analyzeLecture({ ...start(ctx), readingText: "40312" }, ctx.row)
    expect(analysis.milestone).toMatchObject({ mode: "ancla", pending: null, covered: 40_000, due: 40_000 })
    // Con otro intervalo elegido (20.000) el hito es el más cercano a la lectura que tiene ese servicio (60.000: el 20.000 y el 60.000 son de 20.000 km).
    const other = analyzeLecture({ ...start(ctx), readingText: "40312", intervalIndex: 1 }, ctx.row)
    expect(other).toMatchObject({ intervalValue: 20_000, manual: true })
    expect(other.milestone?.covered).toBe(60_000)
  })

  it("con la cadena sin resolver no se propone nada nuevo: la lectura sólo orienta y el registro viaja con ese hito para que el servidor lo deje por confirmar", () => {
    const ctx = ctxFor({ milestone: { covered: null, unresolved: true } })
    const analysis = analyzeLecture({ ...start(ctx), readingText: "40312" }, ctx.row)
    expect(analysis.milestone).toMatchObject({ mode: "sin_resolver", due: null, covered: 40_000 })
    const noChips = analyzeLecture({ ...start(ctx), readingText: "40312", intervalIndex: 0 }, ctx.row)
    expect(noChips.manual).toBe(false)
  })

  it("un catálogo anterior a los hitos (sin `milestone`) con una preventiva que manda queda sin resolver", () => {
    const ctx = ctxFor({ milestone: undefined })
    expect(ctx.row?.chain).toEqual({ covered: null, unresolved: true })
    expect(ctx.row?.status.milestoneUnresolved).toBe(true)
  })

  it("un registro encolado con hito avanza la cadena local; uno de la app anterior (sin hito) la deja sin resolver", () => {
    const ctx = ctxFor()
    const queued = recordItem(UUID(1), "u-1", [UUID(11), UUID(12)])
    const summary = { ...queued.summary, workDate: "2026-10-27", reading: 40_100 }
    const withMilestone = buildRows(storedCatalog("u-1", [equipment()]), [{ ...queued, summary: { ...summary, milestone: 40_000 } }])[0]
    expect(withMilestone?.chain).toEqual({ covered: 40_000, unresolved: false })
    expect(withMilestone?.status).toMatchObject({ nextReading: 50_000, milestoneUnresolved: false })
    const legacy = buildRows(storedCatalog("u-1", [equipment()]), [{ ...queued, summary }])[0]
    expect(legacy?.chain.unresolved).toBe(true)
    expect(ctx.row?.chain).toEqual({ covered: 30_000, unresolved: false })
  })
})

describe("registro firmado", () => {
  const input = (ctx: FlowCtx) => ({ row: ctx.row!, deviceId: UUID(900), appVersion: "1.0", offlineSince: null, now: new Date("2026-10-28T15:30:00Z") })

  it("una preventiva completa se convierte en un registro válido para el servidor", () => {
    const ctx = ctxFor()
    const built = buildRecord(preventiveAtReview(ctx), input(ctx))
    expect(built.ok).toBe(true)
    if (!built.ok || built.payload.kind !== "P") return
    expect(built.payload.scheduleVersion).toBe(3)
    expect(built.payload.items).toHaveLength(4)
    expect(built.payload.photos.map((photo) => photo.kind)).toEqual(["filtros", "sticker"])
    expect(built.summary.intervalValue).toBe(40_000)
    expect(validateAll(preventiveAtReview(ctx), stepsFor("P"), ctx)).toBeNull()
  })

  it("guarda la pauta con la versión del borrador aunque el catálogo cambie", () => {
    const ctx = ctxFor()
    const draft = preventiveAtReview(ctx)
    const newer = { ...ctx.row!, schedule: { ...SCHEDULE, version: 4 } }
    const built = buildRecord(draft, { ...input(ctx), row: newer })
    expect(built.ok && built.payload.kind === "P" && built.payload.scheduleVersion).toBe(3)
  })

  it("una correctiva incompleta muestra el primer problema; completa, se valida (las fotos van en su propio paso)", () => {
    const ctx = ctxFor()
    const env = buildFlowEnv(ctx)
    let draft = run(startNoOt(ctx, "C"), ctx, { type: "patch", patch: { readingText: "40400" } }, { type: "next", env })
    expect(stepsFor("C")[draft.step]).toBe("trabajo")
    draft = run(draft, ctx, { type: "next", env })
    // «Trabajo» ya no exige fotos: eso se pide en «Fotos».
    expect(Object.keys(draft.errors).sort()).toEqual(["description", "oil", "workTypes", "workshop"])
    draft = run(draft, ctx,
      { type: "jobAdd", workTypeId: "t-1" }, { type: "jobNoParts", workTypeId: "t-1", noParts: true }, { type: "noOilChange" },
      { type: "patch", patch: { description: "Cambio de manguera", inWorkshop: true, workshopReason: "Espera un repuesto" } },
      { type: "toggleId", field: "driverIds", id: "d-1" }, { type: "jobHours", workTypeId: "t-1", hours: 3 })
    expect(draft.errors).toEqual({})
    draft = run(draft, ctx, { type: "next", env })
    expect(stepsFor("C")[draft.step]).toBe("fotos")
    draft = run(draft, ctx, { type: "next", env })
    expect(draft.errors).toEqual({ photos: "Falta al menos una foto." })
    draft = run(draft, ctx, { type: "photoAdd", id: UUID(21) })
    expect(draft.errors).toEqual({})
    draft = run(draft, ctx, { type: "next", env })
    expect(stepsFor("C")[draft.step]).toBe("revisar")
    expect(validateAll(draft, stepsFor("C"), ctx)).toBeNull()
    // Sin OT no se firma (2026-12): la misma correctiva, enlazada a su OT, es la que llega al servidor.
    expect(buildRecord(draft, input(ctx))).toEqual({ ok: false, message: "Para registrar un trabajo necesitas una OT asignada. Pídela a tu jefatura." })
    const built = buildRecord({ ...draft, workOrderId: "ot-1" }, input(ctx))
    expect(built.ok && built.payload.kind === "C" && built.payload.jobs[0]?.hours).toBe(3)
    // Con OT la OT manda sobre el taller: el motivo de «sigue en taller» no viaja con el registro.
    expect(built.ok && built.payload.kind === "C" && built.payload.workshopReason).toBeNull()
  })

  it("la correctiva no da por completo el borrador mientras falten las fotos, aunque el trabajo esté listo", () => {
    const ctx = ctxFor()
    let draft = start(ctx, "C")
    draft = run(draft, ctx, { type: "patch", patch: { readingText: "40400", description: "Cambio de manguera", inWorkshop: false } },
      { type: "jobAdd", workTypeId: "t-1" }, { type: "jobNoParts", workTypeId: "t-1", noParts: true }, { type: "noOilChange" }, { type: "toggleId", field: "driverIds", id: "d-1" })
    expect(validateAll(draft, stepsFor("C"), ctx)?.step).toBe("fotos")
  })

  it("trabajos: un tipo no se repite, repuestos o «sin repuestos» por trabajo, y el motivo de taller es obligatorio con «Sí»", () => {
    const ctx = ctxFor()
    const env = buildFlowEnv(ctx)
    let draft = run(startNoOt(ctx, "C"), ctx, { type: "patch", patch: { readingText: "40400" } }, { type: "next", env },
      { type: "jobAdd", workTypeId: "t-1" }, { type: "jobAdd", workTypeId: "t-1" }, { type: "jobAdd", workTypeId: "t-2" })
    expect(draft.jobs.map((job) => job.workTypeId)).toEqual(["t-1", "t-2"])
    draft = run(draft, ctx, { type: "noOilChange" }, { type: "patch", patch: { description: "Cambio de manguera", inWorkshop: true } },
      { type: "toggleId", field: "driverIds", id: "d-1" }, { type: "photoAdd", id: UUID(21) },
      { type: "jobPart", workTypeId: "t-1", index: 0, field: "description", text: "Manguera" }, { type: "jobNoParts", workTypeId: "t-2", noParts: true },
      { type: "next", env })
    expect(Object.keys(draft.errors)).toEqual(["workshopReason"])
    draft = run(draft, ctx, { type: "jobNoParts", workTypeId: "t-2", noParts: false }, { type: "patch", patch: { workshopReason: "Espera repuesto" } }, { type: "next", env })
    expect(Object.keys(draft.errors)).toEqual(["job:t-2"])
    draft = run(draft, ctx, { type: "jobRemove", workTypeId: "t-2" }, { type: "next", env })
    expect(draft.errors).toEqual({})
  })

  it("un borrador con el formato anterior se normaliza sin perder lo escrito", () => {
    const ctx = ctxFor()
    const { jobs: _jobs, workshopReason: _reason, ...base } = start(ctx, "C")
    const old = { ...base, workTypeIds: ["t-1", "t-2"], hours: 4.5, noParts: false, parts: [{ quantity: "2", description: "Manguera" }] } as unknown as FlowDraft
    const draft = normalizeDraft(old)
    expect(draft.jobs.map((job) => [job.workTypeId, job.hours])).toEqual([["t-1", 4.5], ["t-2", 1]])
    expect(draft.jobs[0]?.parts).toEqual([{ quantity: "2", description: "Manguera" }])
    expect(draft.workshopReason).toBe("")
    expect("workTypeIds" in draft).toBe(false)
  })

  it("un borrador correctivo guardado con los pasos viejos se abre en el paso que corresponde", () => {
    // Versión 1: equipo, lectura, trabajo, revisar. «Revisar» era el 3 y ahora es el 4; el 3 pasó a ser «Fotos».
    const ctx = ctxFor()
    const current = start(ctx, "C")
    const { stepsVersion: _version, ...legacy } = current
    const old = (patch: Partial<FlowDraft>) => ({ ...legacy, ...patch }) as unknown as FlowDraft
    expect(stepsFor("C")).toHaveLength(5)

    const atReview = normalizeDraft(old({ step: 3 }))
    expect(stepsFor("C")[atReview.step]).toBe("revisar")
    expect(atReview.stepsVersion).toBe(STEPS_VERSION)

    // Los pasos que no se movieron se quedan donde estaban.
    expect(normalizeDraft(old({ step: 2 })).step).toBe(2)
    expect(normalizeDraft(old({ step: 0 })).step).toBe(0)

    // Un «Cambiar» a medias desde Revisar sigue apuntando a Revisar.
    const changing = normalizeDraft(old({ step: 1, ret: 3 }))
    expect(changing.step).toBe(1)
    expect(stepsFor("C")[changing.ret ?? -1]).toBe("revisar")

    // Normalizar dos veces no vuelve a mover nada.
    expect(normalizeDraft(atReview)).toEqual(atReview)
  })

  it("la preventiva guardada antes de existir la versión de pasos no se mueve", () => {
    const ctx = ctxFor()
    const { stepsVersion: _version, ...legacy } = start(ctx, "P")
    const old = { ...legacy, step: 3, ret: 4 } as unknown as FlowDraft
    const draft = normalizeDraft(old)
    expect([draft.step, draft.ret]).toEqual([3, 4])
  })

  it("un índice fuera de rango se acota: el borrador siempre abre", () => {
    const ctx = ctxFor()
    const base = start(ctx, "C")
    expect(normalizeDraft({ ...base, step: 99, ret: 99 }).step).toBe(stepsFor("C").length - 1)
    expect(normalizeDraft({ ...base, step: 99, ret: 99 }).ret).toBe(stepsFor("C").length - 1)
    expect(normalizeDraft({ ...base, step: -4, ret: null }).step).toBe(0)
    expect(normalizeDraft({ ...base, step: Number.NaN, ret: undefined } as unknown as FlowDraft).step).toBe(0)
  })

  it("«No se cambió aceite» y los aceites se excluyen", () => {
    const ctx = ctxFor()
    let draft = start(ctx, "C")
    draft = run(draft, ctx, { type: "toggleId", field: "oilIds", id: "o-1" }, { type: "noOilChange" })
    expect(draft.oilIds).toEqual([])
    expect(draft.noOilChange).toBe(true)
  })

  it("«Corregir y reenviar» arma un borrador nuevo en Revisar con las mismas fotos", () => {
    const ctx = ctxFor()
    const item = recordItem(UUID(1), "u-1", [UUID(11), UUID(12)])
    const draft = draftFromRejected(item, ctx.row!, new Date("2026-10-29T09:00:00Z"))
    expect(draft.id).not.toBe(UUID(1))
    expect(draft.replacesQueueId).toBe(UUID(1))
    expect(stepsFor("P")[draft.step]).toBe("revisar")
    expect(draft.photos).toMatchObject({ filtros: UUID(11), sticker: UUID(12) })
    expect(draft.marks.m1).toBe("R")
  })

  it("una línea de repuesto sin cantidad se avisa con el nombre del repuesto y no llega al esquema del servidor", () => {
    const ctx = ctxFor()
    const draft = run(start(ctx, "C"), ctx,
      { type: "patch", patch: { readingText: "40400" } },
      { type: "jobAdd", workTypeId: "t-1" },
      { type: "jobPart", workTypeId: "t-1", index: 0, field: "description", text: "Manguera" },
      { type: "jobPart", workTypeId: "t-1", index: 0, field: "quantity", text: "" })
    // El paso dice qué línea falta, en vez del «Too small: expected number to be >0» del contrato.
    expect(validateStep(draft, "trabajo", ctx)["job:t-1"]).toBe("Escribe la cantidad de «Manguera» o bórralo.")
    expect(buildRecord(draft, input(ctx))).toEqual({ ok: false, message: "Escribe la cantidad de «Manguera» o bórralo." })

    // Con la cantidad puesta deja de avisar y se firma como siempre.
    const fixed = run(draft, ctx, { type: "jobPart", workTypeId: "t-1", index: 0, field: "quantity", text: "2" })
    expect(validateStep(fixed, "trabajo", ctx)["job:t-1"]).toBeUndefined()
  })
})

describe("borrador guardado antes de los hitos (UI-PAN-6)", () => {
  // Un borrador viejo: pauta y servicio congelados, sin hito.
  const legacyDraft = (ctx: FlowCtx, patch: Partial<FlowDraft>): FlowDraft => {
    const draft = preventiveAtReview(ctx)
    const raw = { ...draft, milestone: null, dueMilestone: null, skipNext: undefined, ...patch } as unknown as FlowDraft
    return normalizeDraft(raw)
  }

  it("normalizeDraft le pone los campos nuevos", () => {
    const ctx = ctxFor()
    const draft = legacyDraft(ctx, {})
    expect(draft).toMatchObject({ skipNext: false, milestone: null, dueMilestone: null })
  })

  it("si su servicio congelado es el del pendiente, sólo se completa el hito", () => {
    const ctx = ctxFor()
    const fix = reconcileDraft(legacyDraft(ctx, {}), ctx.row)
    expect(fix).toEqual({ patch: { milestone: 40_000, dueMilestone: 40_000, skipNext: false }, notice: null })
  })

  it("si no, vuelve a «Lectura» con el aviso de lo que tocaba y conserva las marcas", () => {
    const ctx = ctxFor()
    const draft = legacyDraft(ctx, { intervalValue: 10_000, suggestedIntervalValue: 10_000, intervalIndex: 0, intervalReason: "antiguo" })
    const fix = reconcileDraft(draft, ctx.row)
    expect(fix?.notice).toBe("Revisa la pauta: tocaba la de 40.000 km.")
    expect(fix?.patch).toMatchObject({ step: 1, milestone: null, intervalValue: null, intervalIndex: null, intervalReason: "", checklist: [] })
    // No toca lo que ya marcó: las marcas se filtran al volver a salir de «Lectura».
    expect(fix?.patch).not.toHaveProperty("marks")
  })

  it("no toca una correctiva, un borrador que ya trae hito ni uno que aún no pasó por «Lectura»", () => {
    const ctx = ctxFor()
    expect(reconcileDraft(start(ctx, "C"), ctx.row)).toBeNull()
    expect(reconcileDraft({ ...legacyDraft(ctx, {}), milestone: 40_000 }, ctx.row)).toBeNull()
    expect(reconcileDraft(start(ctx), ctx.row)).toBeNull()
    expect(reconcileDraft(legacyDraft(ctx, {}), null)).toBeNull()
  })
})
