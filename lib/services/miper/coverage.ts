import { and, asc, eq, inArray, isNull, or } from "drizzle-orm"
import { db } from "@/db"
import {
  preventionIncidentInvestigations, preventionIncidents, preventionPdtpUpdateObligations, preventionRiskEntries, preventionRiskFactors,
  preventionRiskMatrices, preventionRiskPositions, preventionRiskProcesses, preventionRiskReviewTriggers, preventionRiskTasks,
} from "@/db/schema"
import {
  computeMiperCoverage, type CoverageEntry, type MiperClocks, type MiperCoverage, type OpenIncident,
} from "@/lib/prevention/miper/coverage"
import { INCIDENT_EVENT_LABELS } from "@/lib/prevention/incidents"
import { addDaysToPlainDate } from "@/lib/utils"
import { RiskLegalDomainError } from "@/lib/services/prevention-risk-legal-errors"
import { getMiperPositions, type MiperPositionsView } from "./positions"
import { type MiperAccess, requireAccess, scopeAllows } from "./shared"

const VIEW = "prevention:risk:view"
/** Quien puede abrir el incidente puede ver su código y su tipo; los demás sólo ven cuántos hay. */
const INCIDENT_VIEW = "prevention:incidents:view"

export type MiperCoverageData = {
  coverage: MiperCoverage
  /** Los puestos y la nómina de la faena: alimentan la vista «Por puesto». */
  positions: MiperPositionsView
  clocks: MiperClocks
  /** Catálogo de factores (id y código): la plantilla de «Nueva tarea» trae su factor por código. */
  factors: Array<{ id: string; code: string }>
  /** El detalle de los incidentes se omitió porque la persona no tiene `prevention:incidents:view`. */
  incidentDetailHidden: boolean
}

/**
 * Cobertura de una MIPER respecto de su faena (RIE-01, RIE-02) y sus relojes
 * (RIE-09). Autoriza solo —permiso de lectura y alcance de la faena— y sólo lee:
 * el cierre del reloj de 30 días del programa es de la línea del PDTP.
 */
export async function getMiperCoverageData(matrixId: string, access: MiperAccess): Promise<MiperCoverageData> {
  requireAccess(access, VIEW)
  const [matrix] = await db.select().from(preventionRiskMatrices).where(eq(preventionRiskMatrices.id, matrixId)).limit(1)
  if (!matrix || !scopeAllows(access.scope, matrix.worksiteId)) throw new RiskLegalDomainError("MIPER no encontrada o fuera de alcance.")
  const canSeeIncidents = access.permissions.includes(INCIDENT_VIEW)

  const [positions, entries, catalog, incidents, obligations, triggers] = await Promise.all([
    getMiperPositions(matrix.id, access),
    db.select({ activity: preventionRiskProcesses.name, task: preventionRiskTasks.name, position: preventionRiskPositions.name, factorId: preventionRiskEntries.riskFactorId })
      .from(preventionRiskEntries)
      .leftJoin(preventionRiskProcesses, eq(preventionRiskProcesses.id, preventionRiskEntries.processId))
      .leftJoin(preventionRiskTasks, eq(preventionRiskTasks.id, preventionRiskEntries.taskId))
      .leftJoin(preventionRiskPositions, eq(preventionRiskPositions.id, preventionRiskEntries.positionId))
      .where(eq(preventionRiskEntries.matrixId, matrix.id)),
    db.select({ id: preventionRiskFactors.id, code: preventionRiskFactors.code, isActive: preventionRiskFactors.isActive }).from(preventionRiskFactors),
    // Una MIPER legacy no tiene filas RE-04: el seguimiento de incidentes sigue valiendo para la faena.
    db.select({ id: preventionIncidents.id, code: preventionIncidents.code, eventType: preventionIncidents.eventType, occurredAt: preventionIncidents.occurredAt })
      .from(preventionIncidentInvestigations)
      .innerJoin(preventionIncidents, eq(preventionIncidents.id, preventionIncidentInvestigations.incidentId))
      .where(and(eq(preventionIncidents.worksiteId, matrix.worksiteId), eq(preventionIncidentInvestigations.miperUpdateRequired, true), isNull(preventionIncidentInvestigations.miperUpdatedAt)))
      .orderBy(asc(preventionIncidents.occurredAt)),
    db.select({ dueAt: preventionPdtpUpdateObligations.dueAt }).from(preventionPdtpUpdateObligations)
      .where(and(eq(preventionPdtpUpdateObligations.sourceType, "risk_matrix"), eq(preventionPdtpUpdateObligations.sourceId, matrix.id), inArray(preventionPdtpUpdateObligations.status, ["pending", "overdue"])))
      .orderBy(asc(preventionPdtpUpdateObligations.dueAt)),
    db.select({ id: preventionRiskReviewTriggers.id, type: preventionRiskReviewTriggers.triggerType, description: preventionRiskReviewTriggers.description, dueAt: preventionRiskReviewTriggers.dueAt, status: preventionRiskReviewTriggers.status })
      .from(preventionRiskReviewTriggers)
      .where(and(
        eq(preventionRiskReviewTriggers.worksiteId, matrix.worksiteId), inArray(preventionRiskReviewTriggers.status, ["pending", "in_progress"]),
        or(eq(preventionRiskReviewTriggers.matrixId, matrix.id), isNull(preventionRiskReviewTriggers.matrixId)),
      )).orderBy(asc(preventionRiskReviewTriggers.dueAt)),
  ])

  const coverageEntries: CoverageEntry[] = entries.map((entry) => ({ activity: entry.activity, task: entry.task, position: entry.position }))
  const openIncidents: OpenIncident[] = incidents.map((incident) => ({ id: incident.id, code: incident.code, eventType: incident.eventType, occurredAt: incident.occurredAt }))
  const coverage = computeMiperCoverage({
    roster: positions.roster, coveredPositionIds: new Set(positions.coveredPositionIds), catalog,
    factorIdsWithRows: new Set(entries.flatMap((entry) => (entry.factorId ? [entry.factorId] : []))),
    entries: coverageEntries, incidents: openIncidents, period: matrix.period,
    eventLabel: (eventType) => INCIDENT_EVENT_LABELS[eventType] ?? "Evento",
  })
  if (!canSeeIncidents) {
    // La cifra se conserva (es del documento); el código y el tipo del evento, no.
    const row = coverage.rows.find((item) => item.key === "incidents")
    if (row) row.items = []
  }
  /* Vigencia: sólo una MIPER vigente la tiene. `review_due_at` se fija al sellar la
   * primera versión; el respaldo a +365 días es el mismo que usa `workflow.ts`. */
  const reviewDueAt = matrix.status === "published" ? matrix.reviewDueAt ?? (matrix.effectiveFrom ? addDaysToPlainDate(matrix.effectiveFrom, 365) : null) : null
  return {
    coverage, positions, incidentDetailHidden: !canSeeIncidents, factors: catalog.map((factor) => ({ id: factor.id, code: factor.code })),
    clocks: {
      reviewDueAt, programDueAt: obligations[0]?.dueAt ?? null,
      triggers: triggers.map((trigger) => ({ id: trigger.id, type: trigger.type, description: trigger.description, dueAt: trigger.dueAt, status: trigger.status })),
    },
  }
}
