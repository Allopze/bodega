import { describe, expect, it, vi } from "vitest"

vi.mock("@/db", () => ({ db: {} }))

import {
  derivePdtpActivityLinkState,
  type DerivePdtpActivityLinkStateInput,
  type PdtpLinkStateLinkInput,
} from "./link-state"
import type { PdtpInstrumentSummary } from "./instrument-links-contract"

const COURSE_REF = { sourceType: "capacitacion_ocurrencia", sourceId: "course-1", eventType: "close" as const }
const CATALOG = "pdtp-catalog-x"
const WS_A = { id: "ws-a", name: "Faena Alfa" }
const WS_B = { id: "ws-b", name: "Faena Beta" }

function summary(overrides: Partial<PdtpInstrumentSummary> = {}): PdtpInstrumentSummary {
  return {
    ref: COURSE_REF, connectorKey: "training", kindLabel: "Curso", eventLabel: "al cerrar una sesión",
    code: "CUR-001", name: "Manejo defensivo", versionLabel: null,
    status: "usable", statusLabel: "Activo", enablementHint: null,
    worksiteNames: null, activeLinkCount: 1, href: null,
    ...overrides,
  }
}

function link(overrides: Partial<PdtpLinkStateLinkInput> = {}): PdtpLinkStateLinkInput {
  return {
    linkId: "link-1", worksiteId: null, bindingActive: true, bindingCatalogActivityId: CATALOG,
    instrument: COURSE_REF, summary: summary(),
    ...overrides,
  }
}

function derive(overrides: Partial<DerivePdtpActivityLinkStateInput> = {}) {
  return derivePdtpActivityLinkState({
    activityId: "act-1", catalogActivityId: CATALOG, mechanism: "enganche",
    accreditationMode: "instrument", completionEventKey: null, connectorKey: "training",
    worksites: [WS_A, WS_B], links: [],
    ...overrides,
  })
}

describe("estado derivado de una actividad frente a sus instrumentos", () => {
  describe("modo instrumento", () => {
    it("sin vínculos queda pendiente de vinculación en cada faena y dice qué vincular", () => {
      const result = derive()
      expect(result.state).toBe("pending_link")
      expect(result.byWorksite.map((entry) => entry.state)).toEqual(["pending_link", "pending_link"])
      expect(result.byWorksite[0]!.nextAction).toEqual({ kind: "link", connectorKey: "training", kindLabel: "Curso" })
      expect(result.reason).toBe("Falta elegir el curso.")
    })

    it("un vínculo a todas las faenas las cubre a todas", () => {
      const result = derive({ links: [link()] })
      expect(result.state).toBe("configured")
      expect(result.byWorksite.every((entry) => entry.state === "configured")).toBe(true)
      expect(result.reason).toContain("«Manejo defensivo»")
    })

    it("un vínculo por faena deja una configurada y la otra pendiente, y el agregado es el peor", () => {
      const result = derive({ links: [link({ worksiteId: WS_A.id })] })
      expect(result.byWorksite.map((entry) => [entry.worksiteName, entry.state])).toEqual([
        ["Faena Alfa", "configured"],
        ["Faena Beta", "pending_link"],
      ])
      expect(result.state).toBe("pending_link")
      // El motivo agregado no contradice el vínculo que ya existe: dice cuántas faenas faltan.
      expect(result.reason).toBe("Vinculada en 1 de 2 faenas: falta en 1.")
      expect(result.byWorksite[1]!.reason).toContain("Falta elegir")
    })

    it("con un vínculo parcial el motivo agregado cuenta las faenas vinculadas y las que faltan", () => {
      const worksites = Array.from({ length: 7 }, (_, index) => ({ id: `ws-${index}`, name: `Faena ${index}` }))
      const result = derive({ worksites, links: [link({ worksiteId: "ws-0" })] })
      expect(result.state).toBe("pending_link")
      expect(result.reason).toBe("Vinculada en 1 de 7 faenas: falta en 6.")
      expect(result.byWorksite.filter((entry) => entry.state === "pending_link")).toHaveLength(6)

      const almost = derive({ worksites, links: worksites.slice(0, 6).map((worksite, index) => link({ linkId: `l${index}`, worksiteId: worksite.id })) })
      expect(almost.reason).toBe("Vinculada en 6 de 7 faenas: falta en 1.")
    })

    it("sin ningún vínculo, o con una sola faena, el motivo sigue siendo el de falta de instrumento", () => {
      expect(derive({ worksites: Array.from({ length: 7 }, (_, index) => ({ id: `ws-${index}`, name: `Faena ${index}` })) }).reason).toBe("Falta elegir el curso.")
      expect(derive({ worksites: [WS_A] }).reason).toBe("Falta elegir el curso.")
    })

    it("un vínculo parcial a un instrumento todavía no vigente cuenta como vinculado en ese motivo", () => {
      const off = summary({ status: "draft", statusLabel: "Borrador", enablementHint: "Aprueba el curso." })
      const result = derive({ links: [link({ worksiteId: WS_A.id, summary: off })] })
      expect(result.state).toBe("pending_link")
      expect(result.reason).toBe("Vinculada en 1 de 2 faenas: falta en 1.")
    })

    it("si ningún instrumento que cubre la faena está vigente queda pendiente de habilitación", () => {
      const draft = summary({ status: "inactive", statusLabel: "Inactivo", enablementHint: "Activa el curso en Capacitación." })
      const result = derive({ links: [link({ summary: draft })] })
      expect(result.state).toBe("pending_enablement")
      expect(result.reason).toBe("«Manejo defensivo» todavía no está vigente: Activa el curso en Capacitación.")
      expect(result.byWorksite[0]!.nextAction).toEqual({ kind: "enable", instrument: draft })
    })

    it("basta un instrumento vigente entre varios para estar configurada", () => {
      const off = summary({ status: "draft", name: "Borrador", ref: { ...COURSE_REF, sourceId: "course-2" } })
      const result = derive({ links: [link({ linkId: "l1", summary: off, instrument: off.ref }), link({ linkId: "l2" })] })
      expect(result.state).toBe("configured")
    })

    it("es inválida si la compatibilidad está desactivada, es de otro catálogo, la clase no se admite o el instrumento ya no existe", () => {
      expect(derive({ links: [link({ bindingActive: false })] }).state).toBe("invalid")
      expect(derive({ links: [link({ bindingCatalogActivityId: "otra" })] }).state).toBe("invalid")
      expect(derive({ links: [link({ instrument: { sourceType: "inspeccion", sourceId: "t", eventType: "execute" } })] }).state).toBe("invalid")
      const missing = derive({ links: [link({ summary: null })] })
      expect(missing.state).toBe("invalid")
      expect(missing.reason).toBe("El instrumento vinculado ya no existe.")
      expect(missing.byWorksite[0]!.nextAction).toMatchObject({ kind: "fix" })
    })

    it("un vínculo con problema invalida sólo las faenas que cubre", () => {
      const result = derive({ links: [link({ worksiteId: WS_A.id, bindingActive: false }), link({ linkId: "l2", worksiteId: WS_B.id })] })
      expect(result.byWorksite.map((entry) => entry.state)).toEqual(["invalid", "configured"])
      expect(result.state).toBe("invalid")
    })

    it("sin destino configurado es inválida y pide configurarlo", () => {
      const result = derive({ connectorKey: null })
      expect(result.state).toBe("invalid")
      expect(result.reason).toContain("destino operativo")
    })

    it("sin faenas visibles evalúa una sola entrada general", () => {
      const result = derive({ worksites: [], links: [link()] })
      expect(result.byWorksite).toHaveLength(1)
      expect(result.byWorksite[0]).toMatchObject({ worksiteId: null, worksiteName: null, state: "configured" })
    })
  })

  describe("evento propio del destino", () => {
    it("está configurada si el evento figura entre los del destino", () => {
      const result = derive({ accreditationMode: "native_event", connectorKey: "documentation", completionEventKey: "documentation:document_published" })
      expect(result.state).toBe("configured")
      expect(result.reason).toContain("Documento publicado")
    })

    it("es inválida si el evento no existe en el destino o es de otro conector", () => {
      expect(derive({ accreditationMode: "native_event", connectorKey: "documentation", completionEventKey: "documentation:no_existe" }).state).toBe("invalid")
      expect(derive({ accreditationMode: "native_event", connectorKey: "documentation", completionEventKey: "inspections:inspection_completed" }).state).toBe("invalid")
      expect(derive({ accreditationMode: "native_event", connectorKey: "documentation", completionEventKey: null }).state).toBe("invalid")
      expect(derive({ accreditationMode: "native_event", connectorKey: null, completionEventKey: "documentation:document_published" }).state).toBe("invalid")
    })
  })

  describe("acreditación manual", () => {
    it("el modo manual no necesita instrumento", () => {
      const result = derive({ accreditationMode: "manual" })
      expect(result.state).toBe("manual")
      // Constancias lee `?actividad=` para llevar a su tarjeta.
      expect(result.byWorksite[0]!.nextAction).toMatchObject({ kind: "manual", href: "/prevencion/constancias?actividad=act-1" })
    })

    it("una actividad histórica de mecanismo constancia es manual", () => {
      expect(derive({ accreditationMode: null, mechanism: "constancia" }).state).toBe("manual")
    })
  })

  describe("diagnóstico de la compuerta en actividades históricas", () => {
    const issue = (status: string, reason = `Motivo de ${status}.`, blocks = false) => ({ status, reason, blocks })
    const historic = (coverageIssues?: DerivePdtpActivityLinkStateInput["coverageIssues"], overrides: Partial<DerivePdtpActivityLinkStateInput> = {}) =>
      derive({ accreditationMode: null, coverageIssues, ...overrides })

    it("un problema que frena el ciclo de vida deja la actividad inválida, con el motivo de la compuerta", () => {
      for (const status of ["code_gap", "destination_not_configured", "permission_gap", "executor_required", "executor_permission_gap"]) {
        const result = historic([issue(status, `Motivo bloqueante de ${status}.`, true)])
        expect(result.state, status).toBe("invalid")
        expect(result.reason, status).toBe(`Motivo bloqueante de ${status}.`)
        expect(result.byWorksite.every((entry) => entry.state === "invalid" && entry.nextAction?.kind === "fix"), status).toBe(true)
      }
    })

    it("link_required y config_required la dejan pendiente de vinculación, con la acción de vincular si hay destino", () => {
      for (const status of ["link_required", "config_required"]) {
        const result = historic([issue(status, "Su número no está declarado en ninguna plantilla.")])
        expect(result.state, status).toBe("pending_link")
        expect(result.reason, status).toBe("Su número no está declarado en ninguna plantilla.")
        expect(result.byWorksite[0]!.nextAction, status).toEqual({ kind: "link", connectorKey: "training", kindLabel: "Curso" })
      }
      expect(historic([issue("config_required")], { connectorKey: null }).byWorksite[0]!.nextAction).toBeNull()
    })

    it("instrument_required la deja pendiente de habilitación; la acción de habilitar sólo si hay un vínculo al instrumento", () => {
      const withoutLink = historic([issue("instrument_required", "El curso existe pero no está publicado.")])
      expect(withoutLink.state).toBe("pending_enablement")
      expect(withoutLink.reason).toBe("El curso existe pero no está publicado.")
      expect(withoutLink.byWorksite[0]!.nextAction).toBeNull()

      const draft = summary({ status: "draft", statusLabel: "Borrador", enablementHint: "Publica el curso." })
      const withLink = historic([issue("instrument_required")], { links: [link({ summary: draft })] })
      expect(withLink.state).toBe("pending_enablement")
      expect(withLink.byWorksite[0]!.nextAction).toEqual({ kind: "enable", instrument: draft })
    })

    it("decision_required sigue configurada, pero con el motivo de la compuerta", () => {
      const result = historic([issue("decision_required", "Necesita el número de personas esperadas por faena.")])
      expect(result.state).toBe("configured")
      expect(result.reason).toBe("Necesita el número de personas esperadas por faena.")
      expect(result.byWorksite[0]!.nextAction).toBeNull()
    })

    it("segregated_valid, ready o un estado desconocido no son problemas", () => {
      for (const status of ["segregated_valid", "ready", "otro"]) {
        const result = historic([issue(status)])
        expect(result.state, status).toBe("configured")
        expect(result.reason, status).toBe("Se acredita por su configuración histórica.")
      }
    })

    it("sin problemas, con una lista vacía o con modo sin destino el comportamiento es el de siempre", () => {
      const baseline = historic(undefined)
      expect(historic([])).toEqual(baseline)
      expect(baseline.state).toBe("configured")
      expect(historic(undefined, { connectorKey: null }).state).toBe("configured")
      // Una historia sin destino pero con un problema no bloqueante lo refleja.
      expect(historic([issue("config_required")], { connectorKey: null }).state).toBe("pending_link")
    })

    it("manda el que frena el ciclo de vida sobre los que no lo frenan", () => {
      const result = historic([issue("link_required"), issue("instrument_required"), issue("executor_required", "Falta el ejecutor.", true)])
      expect(result.state).toBe("invalid")
      expect(result.reason).toBe("Falta el ejecutor.")
      // Entre los no bloqueantes, falta vincular antes que instrumento no vigente y que decisión.
      expect(historic([issue("decision_required"), issue("instrument_required"), issue("link_required", "Falta vincular.")]).reason).toBe("Falta vincular.")
      expect(historic([issue("decision_required"), issue("instrument_required", "Sin publicar.")]).state).toBe("pending_enablement")
    })

    it("un vínculo con problema sigue invalidando, y una constancia sólo cede ante un problema bloqueante", () => {
      expect(historic([issue("config_required")], { links: [link({ bindingActive: false })] }).state).toBe("invalid")
      expect(historic([issue("config_required")], { mechanism: "constancia" }).state).toBe("manual")
      expect(historic([issue("permission_gap", "Sin responsable.", true)], { mechanism: "constancia" }).state).toBe("invalid")
    })

    it("no cambia las actividades con modo explícito", () => {
      const blocking = [issue("destination_not_configured", "Sin destino.", true), issue("config_required")]
      expect(derive({ accreditationMode: "instrument", coverageIssues: blocking, links: [link()] }).state).toBe("configured")
      expect(derive({ accreditationMode: "instrument", coverageIssues: blocking }).state).toBe("pending_link")
      expect(derive({ accreditationMode: "manual", coverageIssues: blocking }).state).toBe("manual")
      expect(derive({ accreditationMode: "native_event", connectorKey: "documentation", completionEventKey: "documentation:document_published", coverageIssues: blocking }).state).toBe("configured")
    })

    it("aplica el diagnóstico a todas las faenas de la actividad", () => {
      const result = historic([issue("link_required")], { worksites: [WS_A, WS_B] })
      expect(result.byWorksite.map((entry) => entry.state)).toEqual(["pending_link", "pending_link"])
    })
  })

  describe("actividad histórica (modo sin definir)", () => {
    it("está configurada con o sin vínculos", () => {
      expect(derive({ accreditationMode: null }).state).toBe("configured")
      expect(derive({ accreditationMode: null, links: [link()] }).state).toBe("configured")
      expect(derive({ accreditationMode: null, connectorKey: null }).state).toBe("configured")
    })

    it("sólo se invalida por vínculos con problema", () => {
      expect(derive({ accreditationMode: null, links: [link({ bindingActive: false })] }).state).toBe("invalid")
    })
  })
})
