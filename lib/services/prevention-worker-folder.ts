/**
 * Ficha preventiva de la persona (plan Prevención normativa, PER-11 y PER-12).
 *
 * Reúne lo que ya registran los demás módulos para poder acreditar, persona
 * por persona, que recibió la información de riesgos, el curso, la capacitación
 * de EPP y los EPP (art. 13, 15, 16 y 72 DS 44). NO duplica datos: cada bloque
 * se lee del servicio dueño y se omite —con «Sin acceso»— cuando quien mira no
 * tiene el permiso de ese bloque.
 *
 * La carpeta de habilitación sólo enlaza lo que existe fuera de Prevención: la
 * licencia de conducir vive en Flota (`/flota/conductores`). De la salud lee
 * únicamente tipo, vigencia y estado apto (`prevention_health_records`) y la
 * fecha de los controles de vigilancia (`prevention_surveillance_enrollments`),
 * con `prevention:health:view_restrictions` y la faena en el alcance; el
 * diagnóstico y el payload clínico nunca salen de su módulo.
 */
import { and, desc, eq, isNull } from "drizzle-orm"
import type { Session } from "next-auth"
import { db } from "@/db"
import { deliveries, deliveryItems, eppProductFamilies, products, workers, worksites } from "@/db/schema"
import { can } from "@/lib/auth/can"
import { resolveWorksiteScope } from "@/lib/auth/scope"
import { COURSE_KIND_LABELS, formatMinutes, type CourseKind } from "@/lib/prevention/courses"
import { EPP_GAP_TYPE_LABELS, eppEnforcementLabel, type EppCoverageGap } from "@/lib/prevention/epp"
import { RISK_INFO_MEDIUM_LABELS, RISK_INFO_REASON_LABELS, RISK_INFO_STATUS_LABELS, type RiskInfoMedium, type RiskInfoReason, type RiskInfoStatus } from "@/lib/prevention/risk-information"
import { SIGNATURE_METHOD_LABELS, type SignatureMethod } from "@/lib/prevention/signatures"
import { buildPreventiveStrip, type StripItem } from "@/lib/prevention/worker-file"
import { DRIVER_STATUS_LABEL } from "@/lib/validation/driver-licenses"
import { getDriverRosterRow } from "@/lib/services/driver-licenses"
import { listEppCoverageGaps } from "@/lib/services/prevention-epp"
import { getWorkerHealthHabilitation, HEALTH_FITNESS_LABELS, HEALTH_RECORD_TYPE_LABELS, HEALTH_VALIDITY_LABELS, type HealthHabilitationAuditAction, type WorkerHealthHabilitation } from "@/lib/services/prevention-health"
import { getWorkerTrainingStatus, type WorkerTrainingStatus } from "@/lib/services/prevention-courses"
import { listSignaturesBySubject } from "@/lib/services/prevention-signatures"
import { listRiskInformationForWorker, type RiskInformationListItem } from "@/lib/services/prevention-risk-information"
import type { DriverRosterRow } from "@/lib/services/driver-licenses-contract"
import { formatDate, todayInChile } from "@/lib/utils"

export interface WorkerEppDeliveryLine {
  deliveryId: string
  code: string
  deliveredAt: string
  initialLoad: boolean
  productName: string
  quantity: number
  brand: string | null
  model: string | null
  certification: string | null
  /** Método de la firma vigente de la persona; `null` si no hay (entregas anteriores a la firma). */
  signatureMethod: SignatureMethod | null
}

export interface WorkerPreventiveFile {
  worker: { id: string; name: string; rut: string | null; position: string | null; worksiteId: string; worksiteName: string }
  strip: StripItem[]
  riskInformation: RiskInformationListItem[] | null
  training: WorkerTrainingStatus | null
  gaps: EppCoverageGap[] | null
  deliveries: WorkerEppDeliveryLine[] | null
  /** `null` = sin permiso para ver licencias. */
  license: DriverRosterRow | null
  /** PER-12: aptitud y exámenes (tipo, vigencia, estado apto; sin diagnóstico). `null` = sin permiso de salud. */
  health: WorkerHealthHabilitation | null
}

function eppAccess(session: Session) {
  return { userId: session.user.id, userEmail: session.user.email ?? undefined, scope: resolveWorksiteScope(session), permissions: session.user.permissions ?? [] }
}

function scopeAllows(session: Session, worksiteId: string): boolean {
  const scope = resolveWorksiteScope(session)
  return scope.mode === "all" || (scope.mode === "some" && scope.ids.includes(worksiteId))
}

async function listWorkerEppDeliveries(workerId: string, limit = 200): Promise<WorkerEppDeliveryLine[]> {
  const rows = await db.select({
    deliveryId: deliveries.id,
    code: deliveries.code,
    deliveredAt: deliveries.deliveredAt,
    initialLoad: deliveries.initialLoad,
    productName: products.name,
    quantity: deliveryItems.quantity,
    brand: eppProductFamilies.brand,
    model: eppProductFamilies.model,
    certification: eppProductFamilies.certification,
  })
    .from(deliveryItems)
    .innerJoin(deliveries, eq(deliveryItems.deliveryId, deliveries.id))
    .innerJoin(products, eq(deliveryItems.productId, products.id))
    .leftJoin(eppProductFamilies, eq(products.familyId, eppProductFamilies.id))
    .where(and(eq(deliveries.workerId, workerId), eq(deliveries.destinationType, "worker"), isNull(deliveries.voidedAt), eq(products.isEpp, true)))
    .orderBy(desc(deliveries.deliveredAt))
    .limit(limit)
  const signatures = await listSignaturesBySubject("epp_delivery", [...new Set(rows.map((row) => row.deliveryId))])
  return rows.map((row) => {
    const own = signatures.get(row.deliveryId)?.find((signature) => signature.role === "trabajador")
    return { ...row, signatureMethod: (own?.method as SignatureMethod | undefined) ?? null }
  })
}

/**
 * La ficha de una persona, con los bloques que la sesión puede ver. `null` si la
 * persona no existe o su faena queda fuera del alcance.
 *
 * `healthAuditAction` es cómo se audita la lectura de salud: `export` cuando la
 * ficha sale en el Excel de «Exportar carpeta» (por omisión, una consulta de
 * pantalla).
 */
export async function getWorkerPreventiveFile(
  session: Session,
  workerId: string,
  options: { healthAuditAction?: HealthHabilitationAuditAction } = {},
): Promise<WorkerPreventiveFile | null> {
  const [row] = await db.select({
    id: workers.id, firstName: workers.firstName, lastName: workers.lastName, rut: workers.rut, position: workers.position,
    worksiteId: workers.worksiteId, worksiteName: worksites.name,
  }).from(workers).innerJoin(worksites, eq(workers.worksiteId, worksites.id)).where(eq(workers.id, workerId)).limit(1)
  if (!row || !scopeAllows(session, row.worksiteId)) return null

  const access = eppAccess(session)
  const canRisk = can(session, "prevention:risk_information:view")
  const canTraining = can(session, "prevention:training:view")
  const canEpp = can(session, "prevention:epp:view")
  const canDeliveries = canEpp || can(session, "deliveries:view")
  const canLicenses = can(session, "flota:manage_licenses")

  const canHealth = can(session, "prevention:health:view_restrictions")
  const [riskInformation, training, gaps, eppDeliveries, license, health] = await Promise.all([
    canRisk ? listRiskInformationForWorker(workerId, access) : Promise.resolve(null),
    canTraining ? getWorkerTrainingStatus(workerId, access, { recentLimit: 200 }) : Promise.resolve(null),
    canEpp ? listEppCoverageGaps(access, { workerId }) : Promise.resolve(null),
    canDeliveries ? listWorkerEppDeliveries(workerId) : Promise.resolve(null),
    canLicenses ? getDriverRosterRow(session, workerId) : Promise.resolve(null),
    canHealth
      ? getWorkerHealthHabilitation(
        workerId,
        { ctx: { userId: session.user.id, userEmail: session.user.email ?? undefined }, scope: resolveWorksiteScope(session), permissions: session.user.permissions ?? [] },
        { auditAction: options.healthAuditAction },
      )
      : Promise.resolve(null),
  ])

  const strip = buildPreventiveStrip({
    riskInformation: riskInformation ? riskInformation.map((record) => ({ status: record.status, informedAt: record.informedAt })) : null,
    art16: training?.art16 ?? null,
    eppTraining: training?.epp ?? null,
    eppGaps: gaps ? { total: gaps.length, requireRegularizing: gaps.filter((gap) => gap.enforcement === "blocking").length } : null,
    license: canLicenses
      ? {
        requiresLicense: license?.requiresLicense ?? false,
        hasLicense: Boolean(license?.license),
        status: license?.status ?? "sin_fecha",
        expiresOn: license?.license?.expiresAt ?? null,
      }
      : null,
    formatDate,
  })

  return {
    worker: { id: row.id, name: `${row.firstName} ${row.lastName}`.trim(), rut: row.rut, position: row.position, worksiteId: row.worksiteId, worksiteName: row.worksiteName },
    strip,
    riskInformation,
    training,
    gaps,
    deliveries: eppDeliveries,
    license,
    health,
  }
}

/** Filas de la hoja «Habilitación» para salud: sólo tipo, estado apto y vigencia. */
function healthHabilitationRows(health: WorkerHealthHabilitation | null): string[][] {
  const where = "Vigilancia de la salud (acceso restringido)"
  if (!health) return [["Exámenes ocupacionales y aptitud", "Sin acceso: son datos de salud reservados", "", where]]
  const rows = [
    ...health.records.map((record) => [
      HEALTH_RECORD_TYPE_LABELS[record.recordType],
      `${HEALTH_FITNESS_LABELS[record.fitnessStatus] ?? record.fitnessStatus} · ${HEALTH_VALIDITY_LABELS[record.validity]}`,
      record.validUntil ? formatDate(record.validUntil) : "",
      where,
    ]),
    ...health.surveillance.map((control) => [
      "Control de vigilancia pendiente",
      HEALTH_VALIDITY_LABELS[control.validity],
      formatDate(control.dueOn),
      where,
    ]),
  ]
  return rows.length > 0 ? rows : [["Exámenes ocupacionales y aptitud", "Sin registros", "", where]]
}

const NO_ACCESS_ROW = [["Sin acceso", "Tu perfil no ve este registro."]]

/** Una hoja por bloque, para la fiscalización o el mandante (art. 72 DS 44). */
export function workerFolderSheets(file: WorkerPreventiveFile) {
  const asOf = todayInChile()
  const sheets = [
    {
      worksheetName: "Resumen",
      headers: ["Dato", "Valor"],
      rows: [
        ["Persona", file.worker.name],
        ["RUT", file.worker.rut ?? ""],
        ["Cargo", file.worker.position ?? ""],
        ["Faena", file.worker.worksiteName],
        ["Carpeta al", formatDate(asOf)],
        ...file.strip.map((item) => [item.label, `${item.statusLabel}${item.detail ? ` — ${item.detail}` : ""}`]),
      ],
    },
    {
      worksheetName: "Información de riesgos",
      headers: file.riskInformation ? ["Motivo", "Estado", "Fecha en que se informó", "Quien informó", "Medio"] : ["Estado", "Detalle"],
      rows: file.riskInformation
        ? file.riskInformation.filter((record) => record.status !== "anulado").map((record) => [
          RISK_INFO_REASON_LABELS[record.reason as RiskInfoReason] ?? record.reason,
          RISK_INFO_STATUS_LABELS[record.status as RiskInfoStatus] ?? record.status,
          record.informedAt ? formatDate(record.informedAt) : "",
          record.informerName ?? "",
          record.medium ? (RISK_INFO_MEDIUM_LABELS[record.medium as RiskInfoMedium] ?? record.medium) : "",
        ])
        : NO_ACCESS_ROW,
    },
    {
      worksheetName: "Capacitación",
      headers: file.training ? ["Sesión", "Tipo", "Fecha", "Duración", "Asistió", "Resultado"] : ["Estado", "Detalle"],
      rows: file.training
        ? file.training.recent.map((item) => [
          item.title,
          COURSE_KIND_LABELS[item.kind as CourseKind] ?? item.kind,
          formatDate(item.startsOn),
          formatMinutes(item.minutes ?? item.durationMinutes),
          item.attended ? "Sí" : "No",
          item.evaluationResult ?? "",
        ])
        : NO_ACCESS_ROW,
    },
    {
      worksheetName: "EPP entregado",
      headers: file.deliveries ? ["Entrega", "Fecha", "EPP", "Cantidad", "Marca", "Modelo", "Certificación", "Firma de la persona", "Carga inicial"] : ["Estado", "Detalle"],
      rows: file.deliveries
        ? file.deliveries.map((line) => [
          line.code,
          formatDate(line.deliveredAt),
          line.productName,
          line.quantity,
          line.brand ?? "",
          line.model ?? "",
          line.certification?.trim() || "Sin certificación registrada",
          line.signatureMethod ? SIGNATURE_METHOD_LABELS[line.signatureMethod] : line.initialLoad ? "No aplica (carga inicial)" : "Sin firma registrada",
          line.initialLoad ? "Sí" : "No",
        ])
        : NO_ACCESS_ROW,
    },
    {
      worksheetName: "Brechas de EPP",
      headers: file.gaps ? ["EPP exigido", "Tipo de brecha", "Exigibilidad", "Última entrega", "Fundamento"] : ["Estado", "Detalle"],
      rows: file.gaps
        ? file.gaps.map((gap) => [
          gap.eppTypeLabel,
          EPP_GAP_TYPE_LABELS[gap.gapType],
          eppEnforcementLabel(gap.enforcement),
          gap.lastDeliveredAt ? formatDate(gap.lastDeliveredAt) : "Nunca entregado",
          gap.reason,
        ])
        : NO_ACCESS_ROW,
    },
    {
      worksheetName: "Habilitación",
      headers: ["Documento", "Estado", "Vigencia", "Dónde se mantiene"],
      rows: [
        file.license
          ? [
            "Licencia de conducir",
            DRIVER_STATUS_LABEL[file.license.status],
            file.license.license?.expiresAt ? formatDate(file.license.license.expiresAt) : "",
            "Flota › Conductores",
          ]
          : ["Licencia de conducir", "Sin acceso o sin licencia registrada", "", "Flota › Conductores"],
        ...healthHabilitationRows(file.health),
        ["Documentos de ingreso (contrato, examen preocupacional, certificación de competencias)", "Se acreditan hoy como Cumple / No cumple en el acta de ingreso, sin adjuntos ni vigencia", "", "Prevención › Evaluaciones"],
      ],
    },
  ]
  return sheets
}
