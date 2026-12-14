import { PERSON_SEX_LABELS, isPersonSex } from "@/lib/person-sex"
import { asc, inArray } from "drizzle-orm"
import { db } from "@/db"
import {
  preventionCapaActions,
  preventionIncidentEvidence,
  preventionIncidentHistory,
  preventionIncidentInvestigations,
  preventionIncidentNotifications,
  preventionIncidentPeople,
  users,
} from "@/db/schema"
import { recordAudit } from "@/lib/audit"
import {
  INCIDENT_EVENT_LABELS,
  INCIDENT_SEVERITY_LABELS,
  INCIDENT_STATUS_LABELS,
  incidentChangeLabel,
  incidentRelationshipLabel,
  incidentStatusLabel,
  isImmediateNoticeType,
  notificationLaneLabel,
  notificationStatusLabel,
} from "@/lib/prevention/incidents"
import type { ReportCell, ReportData, ReportSheet } from "@/lib/reports/export"
import { sanitizeCell as safeCell } from "@/lib/reports/export-module/excel-builder"
import {
  getPreventionIncidentDetail,
  listPreventionIncidents,
  type IncidentAccess,
  type IncidentStatus,
} from "@/lib/services/prevention-incidents"
import { EXCEL_DATE_FORMAT, excelDateTime, excelPlainDate } from "@/lib/reports/excel-dates"
import { todayInChile } from "@/lib/utils"

/** El sexo con su nombre; «Sin sexo registrado» cuando falta, para que no parezca una celda en blanco por descuido. */
function sexLabel(sex: string | null): string {
  return isPersonSex(sex) ? PERSON_SEX_LABELS[sex] : "Sin sexo registrado"
}

/** INC-22: los avisos a la IT y a la SEREMI son inmediatos y no tienen hora límite; la DIAT y la DIEP sí. */
function lanePlazo(lane: { notificationType: string; deadlineAt: string | null }): ReportCell {
  if (lane.deadlineAt) return excelDateTime(lane.deadlineAt)
  return isImmediateNoticeType(lane.notificationType) ? "Inmediato" : null
}

function sheet(
  worksheetName: string,
  headers: string[],
  rows: ReportCell[][],
  columnFormats?: Record<number, string>,
): ReportSheet {
  return columnFormats ? { worksheetName, headers, rows, columnFormats } : { worksheetName, headers, rows }
}

export async function buildIncidentRegisterExport(access: IncidentAccess): Promise<ReportData> {
  if (!access.permissions.includes("prevention:incidents:export")) throw new Error("Registro de incidentes no encontrado o fuera de alcance.")
  const incidents = await listPreventionIncidents({ access, limit: 2000 })
  const ids = incidents.map((incident) => incident.id)
  const empty = ids.length === 0
  const [people, notifications, investigations, evidence, capa, history] = empty ? [[], [], [], [], [], []] : await Promise.all([
    db.select().from(preventionIncidentPeople).where(inArray(preventionIncidentPeople.incidentId, ids)).orderBy(asc(preventionIncidentPeople.createdAt)),
    db.select().from(preventionIncidentNotifications).where(inArray(preventionIncidentNotifications.incidentId, ids)).orderBy(asc(preventionIncidentNotifications.deadlineAt)),
    db.select().from(preventionIncidentInvestigations).where(inArray(preventionIncidentInvestigations.incidentId, ids)).orderBy(asc(preventionIncidentInvestigations.startedAt)),
    db.select().from(preventionIncidentEvidence).where(inArray(preventionIncidentEvidence.incidentId, ids)).orderBy(asc(preventionIncidentEvidence.createdAt)),
    db.select().from(preventionCapaActions).where(inArray(preventionCapaActions.sourceId, ids)).orderBy(asc(preventionCapaActions.createdAt)),
    db.select().from(preventionIncidentHistory).where(inArray(preventionIncidentHistory.incidentId, ids)).orderBy(asc(preventionIncidentHistory.createdAt)),
  ])
  const incidentMap = new Map(incidents.map((incident) => [incident.id, incident]))
  const actorIds = [...new Set(history.map((item) => item.actorUserId))]
  const actorNames = new Map(actorIds.length === 0 ? [] : (await db.select({ id: users.id, name: users.name }).from(users).where(inArray(users.id, actorIds))).map((row) => [row.id, row.name]))
  const sheets: ReportSheet[] = [
    sheet("Registro legal", ["Código", "Tipo", "Estado", "Faena", "Empresa", "Ocurrencia", "Conocimiento", "Lugar", "Gravedad real", "Gravedad potencial", "Fatal/grave", "Origen", "Versión"], incidents.map((incident) => [
      safeCell(incident.code), safeCell(INCIDENT_EVENT_LABELS[incident.eventType] ?? incident.eventType), safeCell(INCIDENT_STATUS_LABELS[incident.status as IncidentStatus] ?? incident.status), safeCell(incident.worksiteName), safeCell(incident.companyName), excelDateTime(incident.occurredAt), excelDateTime(incident.knownAt), safeCell(incident.location), safeCell(INCIDENT_SEVERITY_LABELS[incident.actualSeverity] ?? incident.actualSeverity), safeCell(INCIDENT_SEVERITY_LABELS[incident.potentialSeverity] ?? incident.potentialSeverity), incident.isFatalOrSerious ? "Sí" : "No", incident.source, incident.version,
    ])),
    sheet("Personas minimizadas", ["Incidente", "Referencia", "Empleador", "Relación", "Sexo", "Ausencia jornada", "Días ausencia", "Días cargo", "Calificación administrador", "Clasificación"], people.map((person) => [safeCell(incidentMap.get(person.incidentId)?.code), safeCell(person.displayLabel), safeCell(person.employerName), incidentRelationshipLabel(person.relationshipType), sexLabel(person.sex), person.absenceAtLeastNormalShift ? "Sí" : "No", person.absenceDays, person.chargeDays, safeCell(person.administratorQualification), "personal_minimizado"])),
    sheet("Denuncias y plazos", ["Incidente", "Tipo", "Estado", "Plazo", "Responsable ID", "Organismo", "Enviada", "Evidencia", "Checksum", "Escalada", "Reinicio autorizado"], notifications.map((lane) => [safeCell(incidentMap.get(lane.incidentId)?.code), notificationLaneLabel(lane.notificationType), safeCell(notificationStatusLabel(lane.status)), lanePlazo(lane), safeCell(lane.responsibleUserId), safeCell(lane.administratorName), excelDateTime(lane.sentAt), safeCell(lane.evidenceReference), safeCell(lane.evidenceChecksumSha256), excelDateTime(lane.escalatedAt), excelDateTime(lane.restartAuthorizedAt)])),
    sheet("Investigaciones", ["Incidente", "Estado", "Metodología", "Equipo", "Causas inmediatas", "Causas básicas", "Causas organizacionales", "Controles fallidos", "Conclusiones", "MIPER requerido", "MIPER actualizado", "Procedimiento requerido", "Procedimiento actualizado", "Capacitación requerida", "Capacitación completada", "Inicio", "Cierre"], investigations.map((item) => [safeCell(incidentMap.get(item.incidentId)?.code), item.status, safeCell(item.methodology), safeCell(item.team), safeCell(item.immediateCauses), safeCell(item.basicCauses), safeCell(item.organizationalCauses), safeCell(item.failedControls), safeCell(item.conclusions), item.miperUpdateRequired ? "Sí" : "No", excelDateTime(item.miperUpdatedAt), item.procedureUpdateRequired ? "Sí" : "No", excelDateTime(item.procedureUpdatedAt), item.trainingRequired ? "Sí" : "No", excelDateTime(item.trainingCompletedAt), excelDateTime(item.startedAt), excelDateTime(item.completedAt)])),
    sheet("Evidencia operacional", ["Incidente", "Tipo", "Referencia", "Descripción", "Checksum", "Captura", "Creación", "Clasificación"], evidence.filter((item) => !item.isSensitive).map((item) => [safeCell(incidentMap.get(item.incidentId)?.code), item.kind, safeCell(item.reference), safeCell(item.description), safeCell(item.checksumSha256), excelDateTime(item.capturedAt), excelDateTime(item.createdAt), "operacional"])),
    sheet("CAPA", ["Incidente", "Código CAPA", "Estado", "Hallazgo", "Acción", "Prioridad", "Responsable", "Plazo", "Eficacia", "Verificada", "Cerrada"], capa.filter((action) => action.sourceType === "incident" && incidentMap.has(action.sourceId)).map((action) => [safeCell(incidentMap.get(action.sourceId)?.code), action.code, action.status, safeCell(action.finding), safeCell(action.actionDescription), action.priority, safeCell(action.responsibleSnapshot ?? action.responsibleUserId), excelPlainDate(action.targetDate) ?? action.targetDate, action.effectivenessStatus, excelDateTime(action.verifiedAt), excelDateTime(action.closedAt)]), { 7: EXCEL_DATE_FORMAT }),
    sheet("Historial", ["Incidente", "Fecha", "Cambio", "Desde", "Hacia", "Quién", "Motivo", "Detalle"], history.map((item) => [safeCell(incidentMap.get(item.incidentId)?.code), excelDateTime(item.createdAt), incidentChangeLabel(item.changeType), item.fromStatus ? incidentStatusLabel(item.fromStatus) : null, item.toStatus ? incidentStatusLabel(item.toStatus) : null, safeCell(actorNames.get(item.actorUserId) ?? item.actorUserId), safeCell(item.reason), safeCell(item.changeSet)])),
  ]
  await recordAudit({
    userId: access.ctx.userId,
    action: "export",
    entityType: "prevention_incident_register",
    entityId: "scope",
    newState: { incidentCount: incidents.length, includesSensitive: false, sheetCount: sheets.length },
    reason: "Exportación Excel del registro canónico dentro del alcance autorizado",
    ipAddress: access.ctx.ip,
  })
  return {
    filenameBase: `registro-incidentes-${todayInChile()}`,
    worksheetName: sheets[0]!.worksheetName,
    /* Vacías a propósito: `sheets` son hojas ADICIONALES a la primaria, no un
     * reemplazo. Copiar acá la primera de `sheets` venía de cuando el builder
     * descartaba la primaria si el reporte traía `sheets`; corregido aquel
     * contrato, la duplicación se volvió visible y el libro salía con la
     * primera hoja dos veces ("Expediente" y "Expediente (2)"). */
    headers: [],
    rows: [],
    sheets,
    rowLimitApplied: incidents.length >= 2000,
  }
}

type IncidentCaseBundle = NonNullable<Awaited<ReturnType<typeof getPreventionIncidentDetail>>>

export async function buildIncidentCaseExport(args: {
  incidentId: string
  includeSensitive: boolean
  purpose?: string
  access: IncidentAccess
}): Promise<ReportData | null> {
  if (!args.access.permissions.includes("prevention:incidents:export")) throw new Error("Incidente no encontrado o fuera de alcance.")
  const bundle = await getPreventionIncidentDetail({
    incidentId: args.incidentId,
    access: args.access,
    includeSensitive: args.includeSensitive,
    purpose: args.purpose,
  })
  if (!bundle) return null
  const report = incidentCaseReport(bundle, { includeSensitive: args.includeSensitive, purpose: args.purpose })
  await recordAudit({
    userId: args.access.ctx.userId,
    action: "export",
    entityType: "prevention_incident",
    entityId: bundle.incident.id,
    entityCode: bundle.incident.code,
    newState: { includesSensitive: args.includeSensitive, sheetCount: report.sheets?.length ?? 0 },
    reason: args.includeSensitive ? `Expediente Excel reservado: ${args.purpose}` : "Expediente Excel operacional",
    ipAddress: args.access.ctx.ip,
  })
  return report
}

/**
 * El expediente de un incidente cerrado para el archivado en Cloudreve, sin la
 * hoja «Datos reservados» (decisión del 2026-09-24): el archivo va a una
 * carpeta compartida donde no rigen los permisos de la plataforma. Corre sin
 * sesión y solo lee; el acceso total queda acotado a esta función.
 */
export async function buildIncidentCaseArchive(incidentId: string): Promise<ReportData | null> {
  const bundle = await getPreventionIncidentDetail({
    incidentId,
    access: {
      ctx: { userId: "system:generated-documents" },
      scope: { mode: "all", ids: [] },
      permissions: ["prevention:incidents:view"],
    },
    includeSensitive: false,
  })
  return bundle ? incidentCaseReport(bundle, { includeSensitive: false }) : null
}

function incidentCaseReport(bundle: IncidentCaseBundle, args: { includeSensitive: boolean; purpose?: string }): ReportData {
  const incident = bundle.incident
  const sheets: ReportSheet[] = [
    sheet("Expediente", ["Campo", "Valor", "Clasificación"], [
      ["Código", safeCell(incident.code), "operacional"],
      ["Tipo", safeCell(INCIDENT_EVENT_LABELS[incident.eventType] ?? incident.eventType), "operacional"],
      ["Estado", safeCell(INCIDENT_STATUS_LABELS[incident.status as IncidentStatus] ?? incident.status), "operacional"],
      ["Faena", safeCell(bundle.worksiteName), "operacional"],
      ["Empresa", safeCell(incident.companyName), "operacional"],
      ["Ocurrencia", excelDateTime(incident.occurredAt), "operacional"],
      ["Conocimiento", excelDateTime(incident.knownAt), "operacional"],
      ["Lugar", safeCell(incident.location), "operacional"],
      ["Relato", safeCell(incident.initialNarrative), "operacional"],
      ["Medidas inmediatas", safeCell(incident.immediateMeasures), "operacional"],
      ["Gravedad real", safeCell(INCIDENT_SEVERITY_LABELS[incident.actualSeverity] ?? incident.actualSeverity), "operacional"],
      ["Gravedad potencial", safeCell(INCIDENT_SEVERITY_LABELS[incident.potentialSeverity] ?? incident.potentialSeverity), "operacional"],
      ["Fatal/grave", incident.isFatalOrSerious ? "Sí" : "No", "operacional"],
      ["Fuente", incident.source, "trazabilidad"],
      ["Versión", incident.version, "trazabilidad"],
    ]),
    sheet("Personas minimizadas", ["Persona ID", "Referencia", "Trabajador ID", "Empleador", "Relación", "Sexo", "Ausencia jornada", "Días ausencia", "Días cargo", "Calificación", "Clasificación"], bundle.people.map((person) => [person.id, safeCell(person.displayLabel), safeCell(person.workerId), safeCell(person.employerName), incidentRelationshipLabel(person.relationshipType), sexLabel(person.sex), person.absenceAtLeastNormalShift ? "Sí" : "No", person.absenceDays, person.chargeDays, safeCell(person.administratorQualification), "personal_minimizado"])),
    sheet("Denuncias y plazos", ["Tipo", "Estado", "Plazo", "Responsable", "Organismo", "Enviada", "Evidencia", "Checksum", "Observaciones", "Escalada", "Reinicio autorizado", "Fundamento reinicio"], bundle.notifications.map((lane) => [notificationLaneLabel(lane.notificationType), notificationStatusLabel(lane.status), lanePlazo(lane), safeCell(lane.responsibleUserId), safeCell(lane.administratorName), excelDateTime(lane.sentAt), safeCell(lane.evidenceReference), safeCell(lane.evidenceChecksumSha256), safeCell(lane.observations), excelDateTime(lane.escalatedAt), excelDateTime(lane.restartAuthorizedAt), safeCell(lane.restartAuthorizationReason)])),
    sheet("Investigación", ["Estado", "Metodología", "Equipo", "Resumen evidencia", "Causas inmediatas", "Causas básicas", "Causas organizacionales", "Controles fallidos", "Conclusiones", "Inicio", "Completada"], bundle.investigation ? [[bundle.investigation.status, safeCell(bundle.investigation.methodology), safeCell(bundle.investigation.team), safeCell(bundle.investigation.evidenceSummary), safeCell(bundle.investigation.immediateCauses), safeCell(bundle.investigation.basicCauses), safeCell(bundle.investigation.organizationalCauses), safeCell(bundle.investigation.failedControls), safeCell(bundle.investigation.conclusions), excelDateTime(bundle.investigation.startedAt), excelDateTime(bundle.investigation.completedAt)]] : []),
    sheet("Evidencia", ["ID", "Tipo", "Referencia", "Descripción", "Checksum", "Sensible", "Captura", "Creación"], bundle.evidence.map((item) => [item.id, item.kind, safeCell(item.reference), safeCell(item.description), safeCell(item.checksumSha256), item.isSensitive ? "Sí" : "No", excelDateTime(item.capturedAt), excelDateTime(item.createdAt)])),
    sheet("CAPA", ["Código", "Estado", "Hallazgo", "Medida", "Causa raíz", "Acción", "Prioridad", "Plazo", "Eficacia", "Verificada", "Cerrada"], bundle.capa.map((action) => [action.code, action.status, safeCell(action.finding), safeCell(action.immediateMeasure), safeCell(action.rootCause), safeCell(action.actionDescription), action.priority, excelPlainDate(action.targetDate) ?? action.targetDate, action.effectivenessStatus, excelDateTime(action.verifiedAt), excelDateTime(action.closedAt)]), { 7: EXCEL_DATE_FORMAT }),
    sheet("Historial", ["Fecha", "Cambio", "Desde", "Hacia", "Quién", "Motivo", "Detalle"], bundle.history.map((item) => [excelDateTime(item.createdAt), incidentChangeLabel(item.changeType), item.fromStatus ? incidentStatusLabel(item.fromStatus) : null, item.toStatus ? incidentStatusLabel(item.toStatus) : null, safeCell(item.actorName ?? item.actorUserId), safeCell(item.reason), safeCell(item.changeSet)])),
  ]
  if (args.includeSensitive) {
    sheets.push(sheet("Datos reservados", ["Persona ID", "Payload", "Clasificación", "Propósito"], bundle.sensitivePeople.map((entry) => [entry.personId, safeCell(entry.payload), "sensible_salud", safeCell(args.purpose)])))
  }
  return {
    filenameBase: `expediente-${incident.code}`,
    worksheetName: sheets[0]!.worksheetName,
    /* Vacías a propósito: `sheets` son hojas ADICIONALES a la primaria, no un
     * reemplazo. Copiar acá la primera de `sheets` venía de cuando el builder
     * descartaba la primaria si el reporte traía `sheets`; corregido aquel
     * contrato, la duplicación se volvió visible y el libro salía con la
     * primera hoja dos veces ("Expediente" y "Expediente (2)"). */
    headers: [],
    rows: [],
    sheets,
  }
}
