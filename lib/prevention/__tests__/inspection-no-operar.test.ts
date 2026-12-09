import { describe, expect, it } from "vitest"
import { CHEQUEO_RAPIDO_PREUSO } from "@/lib/sst/definitions/chequeo-rapido-preuso"
import { checklistDefinitionSchema } from "@/lib/sst/definition-schema"
import { REPORTE_EQUIPOS } from "@/lib/sst/definitions/reporte-equipos"
import {
  QUICK_CHECK_DEFINITION_CODE,
  findVitalFailures,
  isVitalItem,
  noOperarReason,
  templateRequiresVehicle,
} from "@/lib/prevention/inspection-no-operar"
import {
  closingRoleOfSubjectId,
  describeClosingSignatureMethod,
  inspectionCloseSubjectId,
  signatureRoleForClosingRole,
  LEGACY_NAME_SIGNATURE_LABEL,
  type InspectionItemSpec,
} from "@/lib/prevention/inspections"
import { SIGNATURE_ROLES } from "@/lib/prevention/signatures"

function itemsOf(definition: typeof CHEQUEO_RAPIDO_PREUSO): InspectionItemSpec[] {
  return definition.sections.flatMap((section) => section.items.map((item) => ({
    sectionId: section.id, itemId: item.id, label: item.label, required: item.required ?? false,
    countsForCompliance: section.countsForCompliance ?? true, danoPotencial: item.danoPotencial ?? null, kind: item.kind,
  })))
}

describe("Chequeo rápido preuso (definición)", () => {
  const items = CHEQUEO_RAPIDO_PREUSO.sections.flatMap((section) => section.items)

  it("tiene entre 8 y 10 ítems, una sola sección y ids únicos", () => {
    expect(CHEQUEO_RAPIDO_PREUSO.code).toBe(QUICK_CHECK_DEFINITION_CODE)
    expect(CHEQUEO_RAPIDO_PREUSO.sections).toHaveLength(1)
    expect(items.length).toBeGreaterThanOrEqual(8)
    expect(items.length).toBeLessThanOrEqual(10)
    expect(new Set(items.map((item) => item.id)).size).toBe(items.length)
  })

  it("cubre los puntos vitales pedidos y marca como vitales los que detienen el equipo", () => {
    const ids = items.map((item) => item.id)
    for (const id of ["frenos", "direccion", "luces", "alarma_retroceso", "cinturon", "neumaticos", "fugas_hidraulicas", "extintor", "espejos_camara", "cabina"]) {
      expect(ids).toContain(id)
    }
    const vital = items.filter((item) => isVitalItem(item)).map((item) => item.id)
    expect(vital).toEqual(expect.arrayContaining(["frenos", "direccion", "neumaticos", "cinturon", "fugas_hidraulicas", "alarma_retroceso"]))
    expect(vital).not.toContain("extintor")
  })

  it("es binario (Cumple / No cumple), obligatorio y cierra al declararse ejecutado", () => {
    expect(items.every((item) => item.kind === "cumple_nocumple_obs" && item.required === true)).toBe(true)
    expect(CHEQUEO_RAPIDO_PREUSO.closesOnCompletion).toBe(true)
  })

  it("cumple el esquema de definiciones del motor", () => {
    expect(checklistDefinitionSchema.safeParse(CHEQUEO_RAPIDO_PREUSO).success).toBe(true)
  })

  it("sólo se hace sobre un equipo", () => {
    expect(templateRequiresVehicle("chequeo_rapido_preuso")).toBe(true)
    expect(templateRequiresVehicle("reporte_equipos")).toBe(false)
    expect(templateRequiresVehicle(null)).toBe(false)
  })
})

describe("falla vital → «No operar»", () => {
  const specs = itemsOf(CHEQUEO_RAPIDO_PREUSO)
  const answer = (itemId: string, result: string) => ({ sectionId: "chequeo_rapido", itemId, result })

  it("un ítem vital en «No cumple» detiene; uno grave, no", () => {
    expect(findVitalFailures(specs, [answer("frenos", "non_conforming")]).map((f) => f.itemId)).toEqual(["frenos"])
    expect(findVitalFailures(specs, [answer("extintor", "non_conforming")])).toEqual([])
  })

  it("«Cumple», «No aplica» y lo sin responder no detienen", () => {
    expect(findVitalFailures(specs, [answer("frenos", "conforming"), answer("direccion", "not_applicable")])).toEqual([])
    expect(findVitalFailures(specs, [])).toEqual([])
  })

  it("junta todas las fallas vitales y el motivo las nombra", () => {
    const failures = findVitalFailures(specs, [answer("frenos", "non_conforming"), answer("neumaticos", "non_conforming")])
    expect(failures).toHaveLength(2)
    const reason = noOperarReason("INSP-2026-0001", failures)
    expect(reason).toContain("INSP-2026-0001")
    expect(reason).toMatch(/Frenos/)
    expect(reason).toMatch(/Neumáticos/)
    expect(reason.length).toBeGreaterThanOrEqual(5)
  })

  it("el Reporte de Equipos también detiene por frenos y dirección", () => {
    const reporte = itemsOf(REPORTE_EQUIPOS as unknown as typeof CHEQUEO_RAPIDO_PREUSO)
    const frenos = reporte.find((item) => item.itemId === "freno_servicio")!
    expect(findVitalFailures(reporte, [{ sectionId: frenos.sectionId, itemId: frenos.itemId, result: "non_conforming" }])).toHaveLength(1)
  })
})

describe("firmas del acta de cierre", () => {
  it("todo rol del acta de las plantillas cae en un rol que admite la base", () => {
    for (const role of ["prevencionista", "trabajador", "supervisor", "jefe_area", "auditor", "representante_legal", "operador_entrante", "operador_saliente", "supervisor_turno", "rol_nuevo"]) {
      expect(SIGNATURE_ROLES).toContain(signatureRoleForClosingRole(role))
    }
  })

  it("el rol del acta viaja en el subject_id y se recupera", () => {
    const subjectId = inspectionCloseSubjectId("insrun-1", "operador_entrante")
    expect(subjectId).toBe("insrun-1:operador_entrante")
    expect(closingRoleOfSubjectId(subjectId)).toBe("operador_entrante")
    expect(closingRoleOfSubjectId("sin-rol")).toBeNull()
  })

  it("dice cómo se firmó y marca las actas anteriores", () => {
    expect(describeClosingSignatureMethod({ method: "pantalla" })).toBe("Firmada en pantalla")
    expect(describeClosingSignatureMethod({ method: "papel" })).toMatch(/papel/)
    expect(describeClosingSignatureMethod({ method: "no_pudo_firmar", unableReason: "Mano lesionada" })).toBe("No pudo firmar: Mano lesionada")
    expect(describeClosingSignatureMethod({ method: null })).toBe(LEGACY_NAME_SIGNATURE_LABEL)
    expect(LEGACY_NAME_SIGNATURE_LABEL).toBe("Firma registrada como nombre (anterior)")
  })
})
