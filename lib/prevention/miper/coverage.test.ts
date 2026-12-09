import { describe, expect, it } from "vitest"
import { CHOME_BASELINE, baselineTemplate, suggestTemplateForPositionName, templateForFactor } from "./chome-baseline"
import {
  ART7_FACTORS, FACTOR_ART7_REFERENCE, baselineWithoutTasks, clocksDescription, computeMiperCoverage, daysUntil,
  factorsWithoutRows, incidentsWithoutUpdate, positionsWithoutRisks, templateIsCovered,
} from "./coverage"

const CATALOG = ART7_FACTORS.map((factor) => ({ id: `f-${factor.code}`, code: factor.code, isActive: true }))
const ALL_FACTOR_IDS = new Set(CATALOG.map((factor) => factor.id))
/** Una fila por cada plantilla de puesto: así la referencia [BP] queda cubierta. */
const FULL_ENTRIES = CHOME_BASELINE.filter((template) => template.scope === "puesto").map((template) => ({ activity: template.activity, task: template.task, position: template.position }))

describe("plantillas de Chome", () => {
  it("cada plantilla tiene código estable, peligros y una referencia", () => {
    const codes = CHOME_BASELINE.map((template) => template.code)
    expect(new Set(codes).size).toBe(codes.length)
    for (const template of CHOME_BASELINE) {
      expect(template.code).toMatch(/^CHB-[A-Z]+$/)
      expect(template.hazards.length).toBeGreaterThan(0)
      expect(template.reference.length).toBeGreaterThan(5)
    }
  })

  it("cada factor del art. 7 distinguido en el catálogo tiene su plantilla transversal", () => {
    for (const factor of ART7_FACTORS) expect(templateForFactor(factor.code), factor.code).toBeDefined()
    expect(baselineTemplate("CHB-CALOR")?.hazards[0]).toMatch(/calor/i)
  })

  it("sugiere la plantilla de un cargo por palabra clave", () => {
    expect(suggestTemplateForPositionName("Operador de Grúa Móvil 25 t")?.code).toBe("CHB-GRUA")
    expect(suggestTemplateForPositionName("Chofer ampliroll")?.code).toBe("CHB-AMPLIROLL")
    expect(suggestTemplateForPositionName("Secretaria")).toBeUndefined()
  })
})

describe("(a) puestos de la nómina sin riesgos", () => {
  const roster = [
    { workerPositionId: "p1", name: "Operador de grúa", headcount: 3 },
    { workerPositionId: "p2", name: "Soldador", headcount: 1 },
    { workerPositionId: "p3", name: "Cargo sin personas", headcount: 0 },
  ]
  it("lista los cargos con personas que ningún puesto de la MIPER representa", () => {
    expect(positionsWithoutRisks(roster, new Set(["p1"])).map((position) => position.workerPositionId)).toEqual(["p2"])
  })
  it("un cargo sin personas activas no cuenta", () => {
    expect(positionsWithoutRisks(roster, new Set(["p1", "p2"]))).toEqual([])
  })
})

describe("(b) factores del art. 7 sin ninguna fila", () => {
  it("señala los que no tienen fila y respeta lo desactivado", () => {
    const rows = new Set(["f-ergonomico", "f-psicosocial"])
    expect(factorsWithoutRows(CATALOG, rows).map((item) => item.factor.code)).toEqual(["violencia_acoso", "fisico_calor", "fisico_uv"])
    const withoutUv = CATALOG.map((factor) => (factor.code === "fisico_uv" ? { ...factor, isActive: false } : factor))
    expect(factorsWithoutRows(withoutUv, rows).map((item) => item.factor.code)).toEqual(["violencia_acoso", "fisico_calor"])
  })
  it("un catálogo que aún no trae el factor no inventa el faltante", () => {
    expect(factorsWithoutRows([], new Set())).toEqual([])
  })
  it("el catálogo de factores cita el art. 7", () => {
    expect(FACTOR_ART7_REFERENCE.fisico_calor).toMatch(/98 bis/)
  })
})

describe("(c) actividades de Chome sin tarea", () => {
  it("una MIPER sin izaje, alzahombre, lodos ni horquilla los reporta", () => {
    const mininco = [
      { activity: "Conducción", task: "Chofer ampliroll en carretera", position: "Chofer" },
      { activity: "Taller", task: "Soldadura y corte", position: "Soldador" },
      { activity: "Administración", task: "Visitas a la faena", position: "Supervisor" },
    ]
    const codes = baselineWithoutTasks(mininco).map((template) => template.code)
    expect(codes).toEqual(expect.arrayContaining(["CHB-GRUA", "CHB-HORQUILLA", "CHB-ALZAHOMBRE", "CHB-LODOS", "CHB-SUSPEL", "CHB-PLANTA"]))
    expect(codes).not.toContain("CHB-AMPLIROLL")
    expect(codes).not.toContain("CHB-TALLER")
  })
  it("la tarea copiada de una plantilla se reconoce por su nombre aunque se edite el puesto", () => {
    const template = baselineTemplate("CHB-GRUA")!
    expect(templateIsCovered(template, [{ activity: template.activity.toUpperCase(), task: null, position: "Otro" }])).toBe(true)
  })
  it("las plantillas transversales no cuentan como actividades faltantes", () => {
    expect(baselineWithoutTasks([]).every((template) => template.scope === "puesto")).toBe(true)
  })
})

describe("(d) incidentes sin reflejar", () => {
  const incidents = [
    { id: "i1", code: "EV-2026-0001", eventType: "work_accident", occurredAt: "2026-03-02 12:00:00+00" },
    { id: "i2", code: "EV-2025-0009", eventType: "commute_accident", occurredAt: "2025-12-30T10:00:00.000Z" },
  ]
  it("sólo los del período de la MIPER", () => {
    expect(incidentsWithoutUpdate(incidents, 2026).map((incident) => incident.id)).toEqual(["i1"])
  })
  it("sin período, todos los de la faena", () => {
    expect(incidentsWithoutUpdate(incidents, null)).toHaveLength(2)
  })
  it("el año se mide en hora de Chile, no en UTC", () => {
    // 01-01-2026 02:00 UTC = 31-12-2025 23:00 en Chile (verano, -03).
    const lateNight = [{ id: "i3", code: "EV-2025-0010", eventType: "work_accident", occurredAt: "2026-01-01 02:00:00+00" }]
    expect(incidentsWithoutUpdate(lateNight, 2025).map((incident) => incident.id)).toEqual(["i3"])
    expect(incidentsWithoutUpdate(lateNight, 2026)).toHaveLength(0)
  })
})

describe("computeMiperCoverage", () => {
  const base = {
    roster: [{ workerPositionId: "p1", name: "Operador de grúa", headcount: 2 }],
    coveredPositionIds: new Set(["p1"]), catalog: CATALOG, factorIdsWithRows: ALL_FACTOR_IDS, entries: FULL_ENTRIES, incidents: [], period: 2026,
  }

  it("todo cubierto: cero faltantes y sin filas con detalle", () => {
    const coverage = computeMiperCoverage(base)
    expect(coverage.allCovered).toBe(true)
    expect(coverage.totalMissing).toBe(0)
    expect(coverage.rows.map((row) => row.key)).toEqual(["positions", "factors", "baseline", "incidents"])
    expect(coverage.rows.every((row) => row.items.length === 0)).toBe(true)
  })

  it("arma las cuatro filas con su acción para resolverlas", () => {
    const coverage = computeMiperCoverage({
      ...base, coveredPositionIds: new Set(), factorIdsWithRows: new Set(["f-ergonomico"]), entries: [],
      incidents: [{ id: "i1", code: "EV-2026-0001", eventType: "work_accident", occurredAt: "2026-03-02T12:00:00.000Z" }],
      eventLabel: () => "Accidente del trabajo",
    })
    expect(coverage.allCovered).toBe(false)
    const [positions, factors, baseline, incidents] = coverage.rows
    expect(positions!.items[0]).toMatchObject({ label: "Operador de grúa", detail: "2 personas activas", action: { kind: "new-task", templateCode: "CHB-GRUA", position: "Operador de grúa" } })
    expect(factors!.missing).toBe(4)
    expect(factors!.items.find((item) => item.label === "Calor")?.action).toEqual({ kind: "new-task", templateCode: "CHB-CALOR" })
    expect(baseline!.missing).toBe(CHOME_BASELINE.filter((template) => template.scope === "puesto").length)
    expect(baseline!.items[0]!.detail).toMatch(/no aplica/)
    expect(incidents!.items[0]).toEqual({ id: "i1", label: "EV-2026-0001", detail: "Accidente del trabajo", action: { kind: "incident", incidentId: "i1" } })
    expect(coverage.totalMissing).toBe(1 + 4 + baseline!.missing + 1)
  })
})

describe("relojes (RIE-09)", () => {
  const fmt = (value: string) => value.split("-").reverse().join("-")
  it("cuenta días civiles contra hoy", () => {
    expect(daysUntil("2027-01-08", "2026-12-09")).toBe(30)
    expect(daysUntil("2026-12-08", "2026-12-09")).toBe(-1)
    expect(daysUntil("2026-12-09", "2026-12-09")).toBe(0)
  })
  it("describe la vigencia y el programa pendiente", () => {
    expect(clocksDescription({ reviewDueAt: "2027-12-09", programDueAt: "2027-01-08" }, "2026-12-09", fmt))
      .toBe("Vigente hasta 09-12-2027 · Programa por actualizar antes del 08-01-2027 (quedan 30 días)")
  })
  it("un programa vencido lo dice con los días de atraso", () => {
    expect(clocksDescription({ reviewDueAt: null, programDueAt: "2026-12-07" }, "2026-12-09", fmt)).toBe("Programa por actualizar: venció el 07-12-2026 (hace 2 días)")
  })
  it("sin relojes no hay descripción", () => {
    expect(clocksDescription({ reviewDueAt: null, programDueAt: null }, "2026-12-09", fmt)).toBeNull()
  })
})
