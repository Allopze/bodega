/**
 * Tanda 3 (CTL-14, CTL-15, CTL-17): tipos de Chome, controles mínimos, categorías
 * que exigen vínculo con la MIPER, AST precargado y competencia de la cuadrilla.
 */
import { describe, expect, it } from "vitest"
import {
  applyExtensionReasonPreset,
  assessCrewCompetence,
  closeWorkDescription,
  assessPermitActivation,
  buildJsaStepsFromRisks,
  CHOME_PERMIT_TYPES,
  mergePermitControls,
  PERMIT_CATEGORIES,
  permitCategoryRequiresRiskLink,
  PERMIT_CONTROLS_BATCH_DECLARATION,
  permitControlsBatchMissing,
  PERMIT_EXTENSION_REASON_PRESETS,
  permitTransitionReasonRule,
  stopWorkDescription,
  SUSPENDED_RESUMED_BY_PREVENTION,
} from "./permits"

describe("tipos de permiso de Chome", () => {
  it("son los cinco pedidos, con código único y categoría válida", () => {
    expect(CHOME_PERMIT_TYPES.map((item) => item.code)).toEqual(["ALT", "CAL", "ECF", "LOTO", "IZA"])
    expect(new Set(CHOME_PERMIT_TYPES.map((item) => item.code)).size).toBe(CHOME_PERMIT_TYPES.length)
    for (const item of CHOME_PERMIT_TYPES) expect(PERMIT_CATEGORIES).toContain(item.category)
    expect(CHOME_PERMIT_TYPES.find((item) => item.code === "IZA")?.category).toBe("izaje")
  })

  it("cada uno trae de 4 a 8 controles mínimos y una base legal que cita el deber de fondo", () => {
    for (const item of CHOME_PERMIT_TYPES) {
      expect(item.minimumControls.length, item.code).toBeGreaterThanOrEqual(4)
      expect(item.minimumControls.length, item.code).toBeLessThanOrEqual(8)
      expect(item.legalBasis, item.code).toMatch(/Art\. 184 CT; arts\. 9-10 DS 44/)
      expect(item.legalBasis, item.code).not.toMatch(/DS 40\b/)
    }
  })

  it("las exigencias del tipo siguen a su naturaleza: medición en confinado, aislamiento en bloqueo", () => {
    const byCode = Object.fromEntries(CHOME_PERMIT_TYPES.map((item) => [item.code, item]))
    expect(byCode.ECF!.requiresMeasurement).toBe(true)
    expect(byCode.ECF!.measurementValidityMinutes).toBeGreaterThan(0)
    expect(byCode.LOTO!.requiresIsolation).toBe(true)
    // El CHECK de la base: medición exige vigencia; sin medición no se declara.
    for (const item of CHOME_PERMIT_TYPES) {
      if (item.requiresMeasurement) expect(item.measurementValidityMinutes, item.code).toBeGreaterThan(0)
    }
  })

  it("altura, caliente y confinado traen los controles que pide la ficha CTL-15", () => {
    const controls = (code: string) => CHOME_PERMIT_TYPES.find((item) => item.code === code)!.minimumControls.join(" | ").toLowerCase()
    expect(controls("ALT")).toMatch(/anclaje/)
    expect(controls("ALT")).toMatch(/arnés/)
    expect(controls("ALT")).toMatch(/línea de vida/)
    expect(controls("ALT")).toMatch(/rescate/)
    expect(controls("CAL")).toMatch(/extintor/)
    expect(controls("CAL")).toMatch(/vigía/)
    expect(controls("CAL")).toMatch(/despejada/)
    expect(controls("ECF")).toMatch(/medición atmosférica/)
    expect(controls("ECF")).toMatch(/vigía/)
    expect(controls("ECF")).toMatch(/rescate/)
  })
})

describe("categorías y vínculo con la MIPER", () => {
  it("todas exigen peligro de la MIPER salvo «otro»", () => {
    for (const category of PERMIT_CATEGORIES) {
      expect(permitCategoryRequiresRiskLink(category), category).toBe(category !== "otro")
    }
  })
})

describe("mergePermitControls", () => {
  it("los del tipo van primero, obligatorios, y no se repiten con los del solicitante", () => {
    const merged = mergePermitControls(
      ["Extintor vigente", "  Vigía designado "],
      [
        { description: "extintor  VIGENTE", isMandatory: false },
        { description: "Revisar el cableado", isMandatory: false },
      ],
    )
    expect(merged).toEqual([
      { description: "Extintor vigente", isMandatory: true },
      { description: "Vigía designado", isMandatory: true },
      { description: "Revisar el cableado", isMandatory: false },
    ])
  })
})

describe("buildJsaStepsFromRisks", () => {
  it("un paso por peligro con sus controles, numerado, con riesgo residual según la clasificación", () => {
    const steps = buildJsaStepsFromRisks([
      { id: "r1", hazard: "Caída de altura", risk: "Fractura", level: "intolerable", controls: ["Arnés certificado", "Línea de vida", "Arnés certificado"] },
      { id: "r2", hazard: "Contacto eléctrico", risk: null, level: "moderate", controls: ["Distancia de seguridad"] },
    ])
    expect(steps).toHaveLength(2)
    expect(steps[0]).toMatchObject({ stepOrder: 1, residualRisk: "critical", controls: ["Arnés certificado", "Línea de vida"] })
    expect(steps[0]!.hazards[0]).toBe("Caída de altura: Fractura")
    expect(steps[1]).toMatchObject({ stepOrder: 2, residualRisk: "medium", hazards: ["Contacto eléctrico"] })
  })

  it("un peligro sin controles registrados no genera paso: no se inventa un control", () => {
    expect(buildJsaStepsFromRisks([{ id: "r1", hazard: "Ruido", risk: null, level: null, controls: [] }])).toEqual([])
  })
})

describe("assessCrewCompetence", () => {
  const TODAY = "2026-12-09"
  const vigente = { classes: ["D"], expiresOn: "2027-06-01" }
  const members = [
    { workerId: "w1", label: "Pérez, Ana", art16Status: "vigente", art16ExpiresOn: "2027-01-01", license: vigente },
    { workerId: "w2", label: "Soto, Luis", art16Status: "vencido", art16ExpiresOn: "2025-01-01", license: null },
    { workerId: "w3", label: "Rojas, Eva", art16Status: null, art16ExpiresOn: null, license: { classes: ["B"], expiresOn: "2026-01-01" } },
  ]

  it("sin licencia exigida, un curso vencido es advertencia y nunca bloquea", () => {
    const result = assessCrewCompetence({ members, category: "altura", today: TODAY })
    expect(result.blockers).toEqual([])
    expect(result.rows[0]!.art16.tone).toBe("ok")
    expect(result.rows[1]!.art16).toEqual({ label: "Curso vencido", tone: "warning" })
    expect(result.rows[1]!.warnings[0]).toMatch(/Soto, Luis.*curso vencido/)
    expect(result.rows.every((row) => row.license === null)).toBe(true)
  })

  it("sin permiso para ver capacitación no se afirma nada del curso", () => {
    const result = assessCrewCompetence({ members, category: "altura", today: TODAY })
    expect(result.rows[2]!.art16.tone).toBe("unknown")
    expect(result.rows[2]!.warnings).toEqual([])
  })

  it("en izaje muestra la licencia de cada integrante como advertencia", () => {
    const result = assessCrewCompetence({ members, category: "izaje", today: TODAY })
    expect(result.rows[0]!.license).toEqual({ label: "Licencia D vigente", tone: "ok" })
    expect(result.rows[1]!.license).toEqual({ label: "Sin licencia registrada", tone: "warning" })
    expect(result.rows[2]!.license).toEqual({ label: "Licencia B vencida", tone: "warning" })
  })

  it("el operador del izaje sin licencia vigente bloquea; con licencia vigente no", () => {
    const sin = assessCrewCompetence({ members, category: "izaje", operator: { label: "Soto, Luis", license: null }, today: TODAY })
    expect(sin.blockers).toHaveLength(1)
    expect(sin.blockers[0]).toMatchObject({ kind: "lifting_operator_license" })
    const vencida = assessCrewCompetence({ members, category: "izaje", operator: { label: "Rojas, Eva", license: { classes: ["B"], expiresOn: "2026-12-08" } }, today: TODAY })
    expect(vencida.blockers).toHaveLength(1)
    const ok = assessCrewCompetence({ members, category: "izaje", operator: { label: "Pérez, Ana", license: vigente }, today: TODAY })
    expect(ok.blockers).toEqual([])
  })

  it("fuera de izaje el operador no se evalúa", () => {
    const result = assessCrewCompetence({ members, category: "altura", operator: { label: "X", license: null }, today: TODAY })
    expect(result.blockers).toEqual([])
  })
})

describe("assessPermitActivation con el plan de izaje", () => {
  const base = {
    type: {
      requiresIsolation: false, requiresMeasurement: false, requiresJsa: false, requiresCrewAcknowledgement: false,
      measurementValidityMinutes: null, measurementCalibrationValidityDays: null, maxDurationHours: 8,
    },
    controls: [], isolations: [], measurements: [], jsaStepCount: 0,
    crew: [{ id: "c1", workerId: "w1", label: "Pérez, Ana", acknowledgedAt: null }],
    plannedEndAt: "2026-12-10T12:00:00.000Z",
    now: "2026-12-09T12:00:00.000Z",
  }

  it("cada brecha del plan bloquea la habilitación", () => {
    const result = assessPermitActivation({ ...base, liftingGaps: ["falta el plan de izaje"] })
    expect(result.allowed).toBe(false)
    expect(result.blockers).toEqual([{ kind: "lifting_plan_incomplete", detail: "Plan de izaje: falta el plan de izaje." }])
  })

  it("sin brechas ni bloqueos de competencia habilita; sin los argumentos nuevos nada cambia", () => {
    expect(assessPermitActivation({ ...base, liftingGaps: [], competenceBlockers: [] }).allowed).toBe(true)
    expect(assessPermitActivation(base).allowed).toBe(true)
  })

  it("el bloqueo de licencia del operador entra en la lista", () => {
    const result = assessPermitActivation({
      ...base,
      competenceBlockers: [{ kind: "lifting_operator_license", detail: "Operador X: sin licencia registrada." }],
    })
    expect(result.allowed).toBe(false)
    expect(result.blockers[0]!.kind).toBe("lifting_operator_license")
  })
})

describe("permitTransitionReasonRule (D21)", () => {
  const rule = (fromStatus: string, toStatus: string, closeNeedsSummary = false) =>
    permitTransitionReasonRule({ fromStatus, toStatus, closeNeedsSummary })

  it("exige motivo al rechazar, detener y cancelar", () => {
    for (const to of ["rejected", "suspended", "cancelled"]) expect(rule("active", to).required).toBe(true)
  })
  it("los pasos positivos no lo exigen y dejan un texto por defecto", () => {
    expect(rule("draft", "pending_approval")).toEqual({ required: false, defaultReason: "Enviado a aprobación" })
    expect(rule("pending_approval", "approved")).toEqual({ required: false, defaultReason: "Aprobado" })
    expect(rule("approved", "active")).toEqual({ required: false, defaultReason: "Habilitado" })
  })
  it("habilitar desde suspendido es «Reanudado»", () => {
    expect(rule("suspended", "active")).toEqual({ required: false, defaultReason: "Reanudado" })
  })
  it("cierra sin motivo salvo que haya novedades", () => {
    expect(rule("active", "closed")).toEqual({ required: false, defaultReason: "Cerrado sin novedades" })
    expect(rule("active", "closed", true).required).toBe(true)
  })
})

describe("F83: quién reanuda un permiso detenido", () => {
  it("el diálogo de detener dice la verdad según el permiso de quien lo mira", () => {
    expect(stopWorkDescription(true)).toMatch(/Lo reanudas tú desde este mismo panel/)
    expect(stopWorkDescription(false)).toMatch(/Lo reanuda Prevención/)
    // Quien no habilita no lee «se reactiva desde este mismo panel»: ahí no tiene el botón.
    expect(stopWorkDescription(false)).not.toMatch(/este mismo panel/)
  })

  it("quien no puede reanudar ve la nota «Detenido. Lo reanuda Prevención.»", () => {
    expect(SUSPENDED_RESUMED_BY_PREVENTION).toBe("Detenido. Lo reanuda Prevención.")
  })
})

describe("F82: lo que dice el diálogo de cierre", () => {
  it("la advertencia de aislamientos sin retirar sólo va si los hay", () => {
    expect(closeWorkDescription(true)).toBe("No se puede cerrar con aislamientos aplicados sin retirar.")
    expect(closeWorkDescription(false)).not.toMatch(/aislamiento/)
  })
})

describe("PT-6 (D23): qué falta para verificar los controles en lote", () => {
  it("la declaración es la frase exacta que se firma", () => {
    expect(PERMIT_CONTROLS_BATCH_DECLARATION).toBe("Verifiqué en terreno estos controles")
  })

  it("sin la declaración no se envía, aunque no haya excepciones", () => {
    expect(permitControlsBatchMissing({ declared: false, exceptionReasons: [] })).toEqual(["la declaración de que los verificaste en terreno"])
    expect(permitControlsBatchMissing({ declared: true, exceptionReasons: [] })).toEqual([])
  })

  it("cada excepción necesita su propio motivo (al menos 3 caracteres, sin contar espacios)", () => {
    expect(permitControlsBatchMissing({ declared: true, exceptionReasons: ["No aplica aquí", "  "] })).toEqual(["el motivo de la excepción"])
    expect(permitControlsBatchMissing({ declared: true, exceptionReasons: ["", "ab", "No hay"] })).toEqual(["el motivo de 2 excepciones"])
    expect(permitControlsBatchMissing({ declared: false, exceptionReasons: [""] })).toEqual([
      "el motivo de la excepción", "la declaración de que los verificaste en terreno",
    ])
  })
})

describe("F82: motivos frecuentes de «Extender»", () => {
  it("son de 3 a 4 y cada uno cumple por sí solo el mínimo de 10 caracteres que exige la base", () => {
    expect(PERMIT_EXTENSION_REASON_PRESETS.length).toBeGreaterThanOrEqual(3)
    expect(PERMIT_EXTENSION_REASON_PRESETS.length).toBeLessThanOrEqual(4)
    for (const preset of PERMIT_EXTENSION_REASON_PRESETS) expect(preset.text.trim().length).toBeGreaterThanOrEqual(10)
    expect(new Set(PERMIT_EXTENSION_REASON_PRESETS.map((preset) => preset.text)).size).toBe(PERMIT_EXTENSION_REASON_PRESETS.length)
  })

  it("con el campo vacío o con otro motivo frecuente, el toque reemplaza el texto", () => {
    const [primero, segundo] = PERMIT_EXTENSION_REASON_PRESETS
    expect(applyExtensionReasonPreset("", primero!.text)).toBe(primero!.text)
    expect(applyExtensionReasonPreset("   ", primero!.text)).toBe(primero!.text)
    expect(applyExtensionReasonPreset(primero!.text, segundo!.text)).toBe(segundo!.text)
  })

  it("con texto propio no lo pierde: suma el motivo a continuación, una sola vez", () => {
    const [primero] = PERMIT_EXTENSION_REASON_PRESETS
    const propio = "Llega la grúa mañana."
    const sumado = applyExtensionReasonPreset(propio, primero!.text)
    expect(sumado).toBe(`${propio} ${primero!.text}`)
    expect(applyExtensionReasonPreset(sumado, primero!.text)).toBe(sumado)
  })
})
