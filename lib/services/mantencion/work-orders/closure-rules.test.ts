import { describe, expect, it } from "vitest"
import {
  CLOSURE_RULES_VERSION, closureRulesApply, correctiveClosureBlockers, preventiveRecordBlockers, scheduleChoiceOf,
} from "./closure-rules"

/** Reglas de cierre Trinorma (2026-12): las funciones puras. Las pruebas con base están en trinorma-ot-pglite. */

describe("qué OT están sujetas a las reglas de cierre", () => {
  it("una OT anterior (sin versión) no se rige por ellas, aunque sea correctiva", () => {
    expect(closureRulesApply({ closureRulesVersion: null, actionType: "correctiva", repair: true, maintenance: false })).toBe(false)
  })

  it("una OT nueva con tipo preventiva o correctiva sí; la predictiva y la sin clasificar no", () => {
    expect(CLOSURE_RULES_VERSION).toBe(1)
    expect(closureRulesApply({ closureRulesVersion: 1, actionType: "preventiva", repair: false, maintenance: true })).toBe(true)
    expect(closureRulesApply({ closureRulesVersion: 1, actionType: "correctiva", repair: true, maintenance: false })).toBe(true)
    expect(closureRulesApply({ closureRulesVersion: 1, actionType: "predictiva", repair: true, maintenance: false })).toBe(false)
    // Sin tipo declarado y las dos casillas: no se adivina, no se bloquea.
    expect(closureRulesApply({ closureRulesVersion: 1, actionType: null, repair: true, maintenance: true })).toBe(false)
  })

  it("sin tipo declarado, una sola casilla da el tipo del papel (solo reparación = correctiva)", () => {
    expect(closureRulesApply({ closureRulesVersion: 1, actionType: null, repair: true, maintenance: false })).toBe(true)
  })
})

describe("lo que falta para cerrar una correctiva", () => {
  it("sin falla, diagnóstico ni trabajo realizado, pide las tres cosas", () => {
    expect(correctiveClosureBlockers({ repairDescription: "", diagnosis: null, workPerformed: " " })).toEqual([
      "Falta la falla reportada.", "Falta el diagnóstico de la falla.", "Falta el trabajo realizado.",
    ])
  })

  it("un diagnóstico de menos de cinco caracteres no cuenta", () => {
    expect(correctiveClosureBlockers({ repairDescription: "Fuga de aceite", diagnosis: "roto", workPerformed: "Cambio" })).toEqual([
      "Falta el diagnóstico de la falla.",
    ])
  })

  it("con las tres cosas, no falta nada", () => {
    expect(correctiveClosureBlockers({ repairDescription: "Fuga de aceite", diagnosis: "Manguera rota", workPerformed: "Cambio de manguera" })).toEqual([])
  })
})

describe("lo que falta en el registro de una preventiva", () => {
  it("sin checklist y sin fotos, pide ambos", () => {
    expect(preventiveRecordBlockers({ itemCount: 0, photoKinds: [] })).toHaveLength(2)
  })

  it("sin sticker no basta con la foto de los filtros: la regla 8 exige las dos", () => {
    const blockers = preventiveRecordBlockers({ itemCount: 2, photoKinds: ["filtros"] })
    expect(blockers).toEqual(["Al registro de la preventiva le faltan las fotos del filtro usado y del sticker de mantención."])
  })

  it("con checklist y las dos fotos, está completo", () => {
    expect(preventiveRecordBlockers({ itemCount: 2, photoKinds: ["sticker", "filtros"] })).toEqual([])
  })
})

describe("pauta y servicio elegidos contra los sugeridos", () => {
  const base = { scheduleId: "sch-km", intervalValue: 10_000, suggestedIntervalValue: 10_000, manualScheduleReason: null }

  it("lo que se hizo es lo sugerido: no hace falta motivo y la OT no guarda desviación", () => {
    expect(scheduleChoiceOf(base, "sch-km")).toEqual({
      ok: true,
      value: { scheduleId: "sch-km", scheduleInterval: 10_000, suggestedScheduleId: "sch-km", suggestedInterval: 10_000, deviationReason: null },
    })
  })

  it("un servicio distinto del sugerido sin motivo no bloquea el término: la desviación queda sin motivo", () => {
    const result = scheduleChoiceOf({ ...base, suggestedIntervalValue: 20_000 }, "sch-km")
    expect(result).toEqual({
      ok: true,
      value: { scheduleId: "sch-km", scheduleInterval: 10_000, suggestedScheduleId: "sch-km", suggestedInterval: 20_000, deviationReason: null },
    })
  })

  it("una pauta distinta de la del equipo sin motivo se acepta (Trinorma 2026-12: el motivo es opcional)", () => {
    const result = scheduleChoiceOf(base, "sch-otra")
    expect(result).toEqual({
      ok: true,
      value: { scheduleId: "sch-km", scheduleInterval: 10_000, suggestedScheduleId: "sch-otra", suggestedInterval: 10_000, deviationReason: null },
    })
  })

  it("un motivo hecho sólo de espacios no cuenta como motivo", () => {
    const result = scheduleChoiceOf({ ...base, manualScheduleReason: "   " }, "sch-otra")
    expect(result.ok ? result.value.deviationReason : "rechazado").toBeNull()
  })

  it("con motivo, la desviación queda guardada con el motivo recortado", () => {
    const result = scheduleChoiceOf({ ...base, suggestedIntervalValue: 20_000, manualScheduleReason: "  Pedido de jefatura  " }, "sch-km")
    expect(result).toEqual({
      ok: true,
      value: { scheduleId: "sch-km", scheduleInterval: 10_000, suggestedScheduleId: "sch-km", suggestedInterval: 20_000, deviationReason: "Pedido de jefatura" },
    })
  })
})
