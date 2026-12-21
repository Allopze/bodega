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
      expect(result.reason).toContain("Capacitación")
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
      expect(result.byWorksite[1]!.reason).toContain("Falta vincular")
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
      expect(derive({ worksites: Array.from({ length: 7 }, (_, index) => ({ id: `ws-${index}`, name: `Faena ${index}` })) }).reason).toContain("Falta vincular un instrumento")
      expect(derive({ worksites: [WS_A] }).reason).toContain("Falta vincular un instrumento")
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
      expect(result.byWorksite[0]!.nextAction).toMatchObject({ kind: "manual" })
    })

    it("una actividad histórica de mecanismo constancia es manual", () => {
      expect(derive({ accreditationMode: null, mechanism: "constancia" }).state).toBe("manual")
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
