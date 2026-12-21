/**
 * Datos de prueba de los componentes de vinculación. Sólo los importan los tests: construyen los
 * tipos del contrato (`instrument-links-contract.ts`) con valores razonables y dejan que cada
 * prueba cambie lo que le importa.
 */

import {
  pdtpLinkSetFingerprint,
  type PdtpActivityCandidate,
  type PdtpActivityLinkOverview,
  type PdtpActivityLinkSummary,
  type PdtpInstrumentKind,
  type PdtpInstrumentSummary,
} from "@/lib/services/pdtp/instrument-links-contract"

export const COURSE_KIND: PdtpInstrumentKind = {
  sourceType: "capacitacion_ocurrencia",
  eventType: "close",
  label: "Curso",
  eventLabel: "al cerrar una sesión o capacitación del curso",
}

export const TEMPLATE_KINDS: PdtpInstrumentKind[] = [
  { sourceType: "inspeccion", eventType: "execute", label: "Plantilla de inspección", eventLabel: "al declarar ejecutada una inspección" },
  { sourceType: "inspeccion", eventType: "review", label: "Plantilla de inspección (revisión)", eventLabel: "al revisar y cerrar una inspección" },
]

export function instrument(over: Partial<PdtpInstrumentSummary> = {}): PdtpInstrumentSummary {
  const id = over.ref?.sourceId ?? "course-1"
  return {
    ref: { sourceType: "capacitacion_ocurrencia", sourceId: id, eventType: "close" },
    connectorKey: "training",
    kindLabel: "Curso",
    eventLabel: COURSE_KIND.eventLabel,
    code: "CUR-001",
    name: "Inducción de seguridad",
    versionLabel: "v1",
    status: "usable",
    statusLabel: "Vigente",
    enablementHint: null,
    worksiteNames: null,
    activeLinkCount: 0,
    href: "/prevencion/capacitacion?vista=cursos&curso=course-1",
    ...over,
  }
}

export function link(over: Partial<PdtpActivityLinkSummary> = {}): PdtpActivityLinkSummary {
  return {
    linkId: "link-1",
    bindingId: "binding-1",
    programId: "prog-1",
    programYear: 2026,
    programVersion: 1,
    programStatus: "active",
    activityId: "act-1",
    activityN: 1,
    activityTitle: "Capacitar a conductores",
    catalogActivityId: null,
    instrument: instrument(),
    worksiteId: null,
    worksiteName: null,
    requirementKey: null,
    validFrom: "2026-03-01",
    validUntil: null,
    origin: "manual",
    createdAt: "2026-03-01T12:00:00.000Z",
    createdByName: "Ana Prevención",
    ...over,
  }
}

export function overview(over: Partial<PdtpActivityLinkOverview> = {}): PdtpActivityLinkOverview {
  const links = over.links ?? []
  return {
    activityId: "act-1",
    programId: "prog-1",
    n: 1,
    title: "Capacitar a conductores",
    connectorKey: "training",
    connectorLabel: "Capacitación",
    accreditationMode: "instrument",
    state: "configured",
    reason: "Acredita con el curso CUR-001.",
    byWorksite: [{ activityId: over.activityId ?? "act-1", worksiteId: null, worksiteName: null, state: "configured", reason: "Acredita con el curso CUR-001.", nextAction: null }],
    links,
    catalogBindings: [],
    fingerprint: pdtpLinkSetFingerprint(links.map((item) => item.linkId)),
    responsibleDisplay: "Prevencionista de faena",
    nextDueOn: null,
    ...over,
  }
}

/** Una actividad que todavía no tiene instrumento: el caso que el Centro existe para resolver. */
export function pendingOverview(over: Partial<PdtpActivityLinkOverview> = {}): PdtpActivityLinkOverview {
  const activityId = over.activityId ?? "act-2"
  return overview({
    activityId,
    n: 2,
    title: "Inspeccionar extintores",
    state: "pending_link",
    reason: "Pendiente de vinculación: falta elegir un curso.",
    byWorksite: [{
      activityId,
      worksiteId: null,
      worksiteName: null,
      state: "pending_link",
      reason: "Pendiente de vinculación: falta elegir un curso.",
      nextAction: { kind: "link", connectorKey: "training", kindLabel: "Curso" },
    }],
    ...over,
  })
}

export function candidate(over: Partial<PdtpActivityCandidate> = {}): PdtpActivityCandidate {
  return {
    activityId: "act-1",
    programId: "prog-1",
    programYear: 2026,
    programVersion: 1,
    programStatus: "active",
    n: 1,
    title: "Capacitar a conductores",
    catalogCode: "PDT-CAP-001",
    connectorKey: "training",
    connectorLabel: "Capacitación",
    compatible: true,
    incompatibleReason: null,
    state: "pending_link",
    alreadyLinked: false,
    worksites: null,
    fingerprint: "l0-811c9dc5",
    ...over,
  }
}
