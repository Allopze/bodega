/**
 * lib/services/prevention-legal-folder-export.ts
 *
 * Carpeta para fiscalización o mandante (GOB-05): arma, para una faena, la
 * lista de exigencias que pide un fiscalizador (FUF, DS 44) o el mandante, con
 * su estado y su respaldo, y la baja como ZIP (índice en Excel más los archivos
 * vigentes).
 *
 * Reglas de fondo:
 *  - Sólo se afirma lo que la plataforma ya lleva. Lo demás sale «Fuera de la
 *    plataforma»; nunca se supone cumplido ni incumplido.
 *  - Cada módulo se lee con los permisos de la persona: quien no puede ver
 *    Capacitación no ve en la carpeta el resumen de Capacitación («Sin acceso»).
 *  - El ZIP lleva sólo documentos del registro documental (el que gobierna
 *    `prevention:docs:view`), respeta la confidencialidad de cada uno y deja
 *    afuera lo sensible por construcción: no arma archivos de salud, casos
 *    reservados, alcohol ni firmas.
 */
import { and, asc, desc, eq, inArray, sql } from "drizzle-orm"
import { db } from "@/db"
import {
  preventionCommittees,
  preventionEmergencyDrills,
  preventionEmergencyPlans,
  preventionEppRequirements,
  preventionRiohsFilings,
  preventionRiskMatrices,
  preventionRiskPrograms,
  safetyIndicatorPeriods,
  sstDocuments,
  sstDocumentTypes,
  sstDocumentVersions,
  workers,
  worksites,
} from "@/db/schema"
import type { WorksiteScope } from "@/lib/auth/scope"
import {
  assessLegalFolder,
  folderStatusFromItemState,
  FOLDER_MANDANTES,
  FOLDER_STATUS_LABEL,
  FOLDER_ORIGIN_LABEL,
  FOLDER_ZIP_MAX_BYTES,
  FOLDER_ZIP_MAX_FILES,
  MANDANTE_OFF_PLATFORM,
  summarizeFolder,
  type FolderDocumentRef,
  type FolderExigency,
  type FolderMandante,
  type FolderStatus,
} from "@/lib/prevention/legal-folder"
import { resolveCompanyHeadcount } from "@/lib/prevention/department"
import { logger } from "@/lib/logger"
import { getPreventionCompanyProfile } from "@/lib/services/system-settings"
import { getActiveExpert } from "@/lib/services/prevention-experts"
import { listCourseGaps } from "@/lib/services/prevention-courses"
import { listEppCoverageGaps } from "@/lib/services/prevention-epp"
import { listWorkersWithoutRiskInformation, RISK_INFO_VIEW_PERMISSION } from "@/lib/services/prevention-risk-information"
import { loadWorksiteOrganizationRows } from "@/lib/services/prevention-cphs-organization-read"
import { canReadDocumentConfidentiality } from "@/lib/services/prevention-documents/utils"
import { readSstDocument, statSstDocument } from "@/lib/storage/sst-backend"
import { formatDate, todayInChile } from "@/lib/utils"
import { loadLegalFolderCandidates } from "@/lib/services/pdtp-adapters/legal-folder-connector"

export type LegalFolderAccess = {
  userId: string
  scope: WorksiteScope
  permissions: readonly string[]
}

export type LegalFolderResult = {
  worksite: { id: string; name: string }
  mandante: FolderMandante | null
  generatedOn: string
  exigencies: FolderExigency[]
  /** Aviso para un mandante cuyas exigencias propias no están verificadas. */
  mandanteNotice: string | null
}

export class LegalFolderError extends Error {}

function scopeAllows(scope: WorksiteScope, worksiteId: string): boolean {
  return scope.mode === "all" || (scope.mode === "some" && scope.ids.includes(worksiteId))
}

/** Un mes se considera «al día» en el art. 73 si el último cierre es el del mes anterior o posterior. */
function previousMonth(today: string): { year: number; month: number } {
  const year = Number(today.slice(0, 4))
  const month = Number(today.slice(5, 7))
  return month === 1 ? { year: year - 1, month: 12 } : { year, month: month - 1 }
}

function addMonthsIso(date: string, months: number): string {
  const [y, m, d] = date.split("-").map(Number) as [number, number, number]
  const total = y * 12 + (m - 1) + months
  const year = Math.floor(total / 12)
  const month = (total % 12) + 1
  const lastDay = new Date(Date.UTC(year, month, 0)).getUTCDate()
  return `${year}-${String(month).padStart(2, "0")}-${String(Math.min(d, lastDay)).padStart(2, "0")}`
}

function sinAcceso(partial: Pick<FolderExigency, "key" | "label" | "basis" | "origin">): FolderExigency {
  return { ...partial, status: "sin_acceso", detail: "Tu rol no ve este módulo; pide la carpeta a quien lo administra.", document: null, href: null }
}


function documentRef(item: ReturnType<typeof assessLegalFolder>["items"][number]["document"]): FolderDocumentRef | null {
  if (!item) return null
  return {
    documentId: item.documentId,
    title: item.title,
    version: item.version,
    effectiveDate: item.effectiveDate,
    expiresAt: item.expiresAt,
    versionId: item.versionId,
  }
}

/**
 * Arma la carpeta de una faena. Lanza `LegalFolderError` si la faena no existe
 * o queda fuera del alcance de la persona.
 */
export async function loadLegalFolder(input: {
  worksiteId: string
  mandante?: FolderMandante | null
  access: LegalFolderAccess
  today?: string
}): Promise<LegalFolderResult> {
  const today = input.today ?? todayInChile()
  const { access, worksiteId } = input
  if (!scopeAllows(access.scope, worksiteId)) throw new LegalFolderError("La faena no existe o no está en tu alcance.")
  const [worksite] = await db.select({ id: worksites.id, name: worksites.name }).from(worksites).where(eq(worksites.id, worksiteId)).limit(1)
  if (!worksite) throw new LegalFolderError("La faena no existe o no está en tu alcance.")

  const has = (permission: string) => access.permissions.includes(permission)
  const moduleAccess = { userId: access.userId, scope: access.scope, permissions: access.permissions }
  const year = Number(today.slice(0, 4))

  // ── Documentos por tipo (RIOHS, PTS, política) ────────────────────────────
  const types = await db.select({ id: sstDocumentTypes.id, code: sstDocumentTypes.code })
    .from(sstDocumentTypes).where(inArray(sstDocumentTypes.code, ["RIOHS", "PTS", "POL-SST"]))
  const typeId = (code: string) => types.find((type) => type.code === code)?.id ?? null
  const candidates = await loadLegalFolderCandidates(types.map((type) => type.id), worksiteId)
  const documentExigency = (code: string, scope: "faena" | "corporativo", name: string) => {
    const id = typeId(code)
    if (!id) return { status: "falta" as FolderStatus, detail: "El tipo documental no está configurado", document: null as FolderDocumentRef | null }
    const assessment = assessLegalFolder({
      requirements: [{ documentTypeId: id, documentTypeName: name, scope, mustFollowDocumentTypeId: null }],
      candidates,
      worksiteId,
      today,
    })
    const item = assessment.items[0]!
    const mapped = folderStatusFromItemState(item.state)
    return { status: mapped.status, detail: mapped.detail, document: documentRef(item.document) }
  }

  const exigencies: FolderExigency[] = []

  // ── MIPER y programa ──────────────────────────────────────────────────────
  const miperMeta = { key: "miper", label: "Matriz de riesgos (MIPER) vigente", basis: "Art. 7 DS 44; FUF 2-6", origin: "ambos" as const }
  const programaMeta = { key: "programa", label: "Programa preventivo vigente", basis: "Art. 8 DS 44; FUF 8-11", origin: "ambos" as const }
  if (!has("prevention:risk:view")) {
    exigencies.push(sinAcceso(miperMeta), sinAcceso(programaMeta))
  } else {
    const [matrix] = await db.select({
      id: preventionRiskMatrices.id, title: preventionRiskMatrices.title, matrixVersion: preventionRiskMatrices.matrixVersion,
      effectiveFrom: preventionRiskMatrices.effectiveFrom, reviewDueAt: preventionRiskMatrices.reviewDueAt, publishedAt: preventionRiskMatrices.publishedAt,
    }).from(preventionRiskMatrices)
      .where(and(eq(preventionRiskMatrices.worksiteId, worksiteId), eq(preventionRiskMatrices.status, "published")))
      .limit(1)
    if (!matrix) {
      exigencies.push({ ...miperMeta, status: "falta", detail: "La faena no tiene una matriz publicada", document: null, href: "/prevencion/miper" })
      exigencies.push({ ...programaMeta, status: "falta", detail: "Sin matriz vigente no hay programa", document: null, href: "/prevencion/miper" })
    } else {
      const overdue = Boolean(matrix.reviewDueAt && matrix.reviewDueAt < today)
      exigencies.push({
        ...miperMeta,
        status: overdue ? "vencida" : "vigente",
        detail: overdue ? `La revisión venció el ${formatDate(matrix.reviewDueAt!)}` : matrix.reviewDueAt ? `Próxima revisión: ${formatDate(matrix.reviewDueAt)}` : null,
        document: {
          documentId: matrix.id, title: matrix.title, version: matrix.matrixVersion,
          effectiveDate: matrix.effectiveFrom ?? (matrix.publishedAt ? todayInChile(matrix.publishedAt) : null),
          expiresAt: matrix.reviewDueAt, versionId: null,
        },
        href: `/prevencion/miper/${matrix.id}?tab=resumen`,
      })
      const [program] = await db.select({ id: preventionRiskPrograms.id, period: preventionRiskPrograms.period, elaboratedOn: preventionRiskPrograms.elaboratedOn })
        .from(preventionRiskPrograms).where(eq(preventionRiskPrograms.matrixId, matrix.id)).limit(1)
      exigencies.push(!program
        ? { ...programaMeta, status: "falta", detail: "La matriz vigente no tiene programa", document: null, href: `/prevencion/miper/${matrix.id}?tab=programa` }
        : {
          ...programaMeta,
          status: program.period < year ? "vencida" : "vigente",
          detail: program.period < year ? `Es el programa del ${program.period}` : `Programa ${program.period}`,
          document: { documentId: program.id, title: `Programa preventivo ${program.period}`, version: null, effectiveDate: program.elaboratedOn, expiresAt: null, versionId: null },
          href: `/prevencion/miper/${matrix.id}?tab=programa`,
        })
    }
  }

  // ── RIOHS y su ingreso a la DT ────────────────────────────────────────────
  const riohs = documentExigency("RIOHS", "corporativo", "Reglamento Interno de Higiene y Seguridad")
  exigencies.push({
    key: "riohs", label: "Reglamento Interno (RIOHS) vigente", basis: "Arts. 56-57 DS 44; FUF 49", origin: "ambos",
    status: riohs.status, detail: riohs.detail, document: riohs.document,
    href: riohs.document ? `/prevencion/documentacion/${riohs.document.documentId}` : "/prevencion/documentacion",
  })
  const riohsDtMeta = { key: "riohs_dt", label: "RIOHS ingresado en la Dirección del Trabajo", basis: "Art. 57 DS 44; FUF 49", origin: "fiscalizacion" as const }
  if (!riohs.document?.versionId) {
    exigencies.push({ ...riohsDtMeta, status: "falta", detail: "No hay una versión vigente del reglamento que ingresar", document: null, href: "/prevencion/documentacion" })
  } else {
    const [filing] = await db.select({ dtFiledOn: preventionRiohsFilings.dtFiledOn, dtFilingReference: preventionRiohsFilings.dtFilingReference })
      .from(preventionRiohsFilings)
      .where(and(eq(preventionRiohsFilings.documentId, riohs.document.documentId), eq(preventionRiohsFilings.versionId, riohs.document.versionId)))
      .limit(1)
    exigencies.push({
      ...riohsDtMeta,
      status: filing?.dtFiledOn ? "vigente" : "falta",
      detail: filing?.dtFiledOn ? `Ingresado el ${formatDate(filing.dtFiledOn)} (${filing.dtFilingReference})` : "Sin ingreso a la DT registrado para la versión vigente",
      document: null,
      href: `/prevencion/documentacion/${riohs.document.documentId}`,
    })
  }

  // ── Información de riesgos (art. 15) y curso (art. 16) ────────────────────
  const infoMeta = { key: "info_riesgos", label: "Información de riesgos laborales por persona", basis: "Art. 15 DS 44; FUF 21", origin: "ambos" as const }
  if (!has(RISK_INFO_VIEW_PERMISSION)) exigencies.push(sinAcceso(infoMeta))
  else {
    const [{ total = 0 } = { total: 0 }] = await db.select({ total: sql<number>`count(*)::int` }).from(workers)
      .where(and(eq(workers.worksiteId, worksiteId), eq(workers.isActive, true)))
    const missing = (await listWorkersWithoutRiskInformation(moduleAccess, { worksiteId })).length
    exigencies.push({
      ...infoMeta,
      status: total === 0 ? "falta" : missing === 0 ? "vigente" : "falta",
      detail: total === 0 ? "La faena no tiene dotación activa cargada" : missing === 0 ? `${total} de ${total} personas con información firmada` : `${total - missing} de ${total} personas con información firmada`,
      document: null, href: `/prevencion/informacion-riesgos?faena=${worksiteId}`,
    })
  }
  const cursoMeta = { key: "curso_art16", label: "Curso de capacitación de 8 horas por persona", basis: "Art. 16 DS 44; FUF 23", origin: "ambos" as const }
  if (!has("prevention:training:view")) exigencies.push(sinAcceso(cursoMeta))
  else {
    const gaps = await listCourseGaps(moduleAccess, { worksiteId })
    const total = Object.values(gaps.counts).reduce((sum, count) => sum + count, 0)
    const withCourse = gaps.counts.vigente + gaps.counts.por_vencer
    const expired = gaps.counts.vencido
    exigencies.push({
      ...cursoMeta,
      status: total === 0 ? "falta" : gaps.total === 0 ? "vigente" : expired > 0 && expired === gaps.total ? "vencida" : "falta",
      detail: total === 0 ? "La faena no tiene dotación activa cargada" : `${withCourse} de ${total} personas con curso vigente`,
      document: null, href: `/prevencion/capacitacion?faena=${worksiteId}`,
    })
  }

  // ── EPP ───────────────────────────────────────────────────────────────────
  const eppMeta = { key: "epp", label: "Entregas de EPP registradas", basis: "Art. 13 DS 44; FUF 14-16", origin: "ambos" as const }
  if (!has("prevention:epp:view")) exigencies.push(sinAcceso(eppMeta))
  else {
    const [{ requirements = 0 } = { requirements: 0 }] = await db.select({ requirements: sql<number>`count(*)::int` })
      .from(preventionEppRequirements).where(eq(preventionEppRequirements.isActive, true))
    const gaps = (await listEppCoverageGaps(moduleAccess)).filter((gap) => gap.worksiteId === worksiteId)
    const people = new Set(gaps.map((gap) => gap.workerId)).size
    const anyMissing = gaps.some((gap) => gap.gapType === "missing")
    exigencies.push({
      ...eppMeta,
      status: requirements === 0 ? "falta" : gaps.length === 0 ? "vigente" : anyMissing ? "falta" : "vencida",
      detail: requirements === 0 ? "No hay requisitos de EPP declarados" : gaps.length === 0 ? "Todas las personas tienen su EPP exigido al día" : `${people} ${people === 1 ? "persona" : "personas"} con EPP exigido sin entregar o vencido`,
      document: null, href: `/prevencion/epp-preventivo?faena=${worksiteId}`,
    })
  }

  // ── CPHS o Delegado ───────────────────────────────────────────────────────
  const cphsMeta = { key: "cphs", label: "Comité Paritario o Delegado de SST (acta y registro en la DT)", basis: "Arts. 23 y 66 DS 44", origin: "ambos" as const }
  if (!has("prevention:cphs:view")) exigencies.push(sinAcceso(cphsMeta))
  else {
    const [organization] = await loadWorksiteOrganizationRows(eq(worksites.id, worksiteId))
    if (organization && organization.compliance.required !== "none") {
      if (organization.compliance.required === "cphs" || organization.committeeId) {
        const [committee] = organization.committeeId
          ? await db.select({ id: preventionCommittees.id, dtRegisteredOn: preventionCommittees.dtRegisteredOn, mandateEndsOn: preventionCommittees.mandateEndsOn, constitutedOn: preventionCommittees.constitutedOn, name: preventionCommittees.name })
            .from(preventionCommittees).where(eq(preventionCommittees.id, organization.committeeId)).limit(1)
          : []
        if (!committee) exigencies.push({ ...cphsMeta, status: "falta", detail: organization.compliance.detail, document: null, href: "/prevencion/cphs" })
        else {
          const expired = committee.mandateEndsOn < today
          exigencies.push({
            ...cphsMeta,
            status: expired ? "vencida" : committee.dtRegisteredOn ? "vigente" : "falta",
            detail: expired ? `El mandato terminó el ${formatDate(committee.mandateEndsOn)}` : committee.dtRegisteredOn ? `Registrado en la DT el ${formatDate(committee.dtRegisteredOn)}` : "Sin registro en la DT",
            document: { documentId: committee.id, title: committee.name, version: null, effectiveDate: committee.constitutedOn, expiresAt: committee.mandateEndsOn, versionId: null },
            href: `/prevencion/cphs/${committee.id}`,
          })
        }
      } else {
        exigencies.push({
          ...cphsMeta, label: "Delegado de Seguridad y Salud en el Trabajo", basis: "Art. 66 DS 44",
          status: organization.compliance.compliant ? "vigente" : "falta",
          detail: organization.compliance.detail, document: null, href: "/prevencion/cphs",
        })
      }
    }
  }

  // ── Plan de emergencia y simulacro ────────────────────────────────────────
  const planMeta = { key: "plan_emergencia", label: "Plan de emergencia aprobado", basis: "Art. 19 DS 44; FUF 22", origin: "ambos" as const }
  const simulacroMeta = { key: "simulacro", label: "Simulacro del plan en los últimos 12 meses", basis: "Art. 19 DS 44", origin: "ambos" as const }
  if (!has("prevention:emergency:view")) exigencies.push(sinAcceso(planMeta), sinAcceso(simulacroMeta))
  else {
    const [plan] = await db.select({ id: preventionEmergencyPlans.id, title: preventionEmergencyPlans.title, status: preventionEmergencyPlans.status, approvedAt: preventionEmergencyPlans.approvedAt })
      .from(preventionEmergencyPlans)
      .where(and(eq(preventionEmergencyPlans.worksiteId, worksiteId), sql`${preventionEmergencyPlans.status} <> 'archived'`)).limit(1)
    exigencies.push(!plan || plan.status !== "approved"
      ? { ...planMeta, status: "falta", detail: plan ? "El plan está en borrador" : "La faena no tiene plan de emergencia", document: null, href: plan ? `/prevencion/emergencias/${plan.id}` : "/prevencion/emergencias" }
      : { ...planMeta, status: "vigente", detail: null, document: { documentId: plan.id, title: plan.title, version: null, effectiveDate: plan.approvedAt ? todayInChile(plan.approvedAt) : null, expiresAt: null, versionId: null }, href: `/prevencion/emergencias/${plan.id}` })
    const [drill] = await db.select({ executedAt: preventionEmergencyDrills.executedAt, planId: preventionEmergencyDrills.planId })
      .from(preventionEmergencyDrills)
      .where(and(eq(preventionEmergencyDrills.worksiteId, worksiteId), eq(preventionEmergencyDrills.status, "completed")))
      .orderBy(desc(preventionEmergencyDrills.executedAt)).limit(1)
    const executedOn = drill?.executedAt ? todayInChile(drill.executedAt) : null
    const dueOn = executedOn ? addMonthsIso(executedOn, 12) : null
    exigencies.push({
      ...simulacroMeta,
      status: !executedOn ? "falta" : dueOn! < today ? "vencida" : "vigente",
      detail: !executedOn ? "Sin simulacros completados" : dueOn! < today ? `El último fue el ${formatDate(executedOn)}` : `Último simulacro: ${formatDate(executedOn)}`,
      document: executedOn ? { documentId: drill!.planId, title: "Simulacro del plan de emergencia", version: null, effectiveDate: executedOn, expiresAt: dueOn, versionId: null } : null,
      href: drill ? `/prevencion/emergencias/${drill.planId}` : "/prevencion/emergencias",
    })
  }

  // ── PTS y política de SST ─────────────────────────────────────────────────
  const pts = documentExigency("PTS", "faena", "Procedimiento de trabajo seguro")
  exigencies.push({
    key: "pts", label: "Procedimientos de trabajo seguro (PTS)", basis: "Arts. 10 y 15 DS 44", origin: "ambos",
    status: pts.status, detail: pts.detail, document: pts.document,
    href: pts.document ? `/prevencion/documentacion/${pts.document.documentId}` : "/prevencion/documentacion",
  })
  const politica = documentExigency("POL-SST", "corporativo", "Política de Seguridad y Salud en el Trabajo")
  exigencies.push({
    key: "politica", label: "Política de Seguridad y Salud en el Trabajo", basis: "Arts. 22 y 64 N°1 DS 44", origin: "ambos",
    status: politica.status, detail: politica.detail, document: politica.document,
    href: politica.document ? `/prevencion/documentacion/${politica.document.documentId}` : "/prevencion/documentacion",
  })

  // ── Estadísticas (art. 73) ────────────────────────────────────────────────
  const statsMeta = { key: "estadisticas", label: "Registros y estadísticas de siniestralidad", basis: "Art. 73 DS 44; FUF 46", origin: "fiscalizacion" as const }
  if (!has("prevention:indicadores:view")) exigencies.push(sinAcceso(statsMeta))
  else {
    const [last] = await db.select({ year: safetyIndicatorPeriods.year, month: safetyIndicatorPeriods.month })
      .from(safetyIndicatorPeriods)
      .where(and(eq(safetyIndicatorPeriods.worksiteId, worksiteId), eq(safetyIndicatorPeriods.status, "closed")))
      .orderBy(desc(safetyIndicatorPeriods.year), desc(safetyIndicatorPeriods.month)).limit(1)
    const expected = previousMonth(today)
    const upToDate = last ? last.year * 12 + last.month >= expected.year * 12 + expected.month : false
    exigencies.push({
      ...statsMeta,
      status: !last ? "falta" : upToDate ? "vigente" : "vencida",
      // El corte «mes anterior cerrado» es un criterio de la plataforma, no un plazo del art. 73.
      detail: !last ? "No hay ningún mes cerrado" : `Último mes cerrado: ${String(last.month).padStart(2, "0")}/${last.year}`,
      document: null, href: `/prevencion/indicadores?faena=${worksiteId}`,
    })
  }

  // ── Experto / Departamento (sólo si la dotación lo exige) ─────────────────
  if (has("prevention:cphs:view") || has("prevention:department:manage")) {
    const profile = await getPreventionCompanyProfile()
    const [{ sum = 0 } = { sum: 0 }] = await db.select({ sum: sql<number>`count(*)::int` }).from(workers).where(eq(workers.isActive, true))
    const headcount = resolveCompanyHeadcount({ declared: profile.headcountDeclared, worksiteSum: sum })
    if (headcount && headcount.value > 100) {
      const expert = await getActiveExpert(db, today)
      exigencies.push({
        key: "experto", label: "Experto en prevención inscrito en la SEREMI", basis: "Arts. 50 y 55 DS 44", origin: "ambos",
        status: expert?.seremiRegistration ? "vigente" : "falta",
        detail: expert ? (expert.seremiRegistration ? `${expert.fullName}, inscripción ${expert.seremiRegistration}` : `${expert.fullName}: falta la inscripción en la SEREMI`) : `Con ${headcount.value} personas corresponde Departamento de Prevención y no hay experto vigente`,
        document: null, href: "/prevencion/departamento",
      })
    }
  }

  // ── Lo que el mandante pide y la plataforma no lleva ──────────────────────
  const mandante = input.mandante ?? null
  let mandanteNotice: string | null = null
  if (mandante) {
    for (const item of MANDANTE_OFF_PLATFORM) {
      exigencies.push({ ...item, origin: "mandante", status: "fuera_plataforma", detail: "La plataforma no lo lleva: se reúne fuera y se agrega a la carpeta.", document: null, href: null })
    }
    const entry = FOLDER_MANDANTES.find((candidate) => candidate.value === mandante)
    if (entry && !entry.verified) {
      mandanteNotice = `Las exigencias propias de ${entry.label} no están verificadas: pide su documento vigente. La lista de abajo es la de Arauco y la de la fiscalización.`
    }
  }

  return { worksite, mandante, generatedOn: today, exigencies, mandanteNotice }
}

/* ── Índice en Excel y ZIP ──────────────────────────────────────────────── */

const SENSITIVE_NAME = /[\\/:*?"<>|]+/g

function zipSegment(value: string): string {
  return value.normalize("NFD").replace(/[̀-ͯ]/g, "").replace(SENSITIVE_NAME, "-").replace(/\s+/g, " ").trim().slice(0, 100) || "documento"
}

export async function buildLegalFolderIndexWorkbook(folder: LegalFolderResult, filesByDocument: ReadonlyMap<string, string>): Promise<Buffer> {
  const ExcelJS = await import("exceljs")
  const workbook = new ExcelJS.Workbook()
  workbook.creator = "Plataforma Chome"
  workbook.created = new Date()
  const summary = summarizeFolder(folder.exigencies)

  const cover = workbook.addWorksheet("Portada")
  const mandanteLabel = FOLDER_MANDANTES.find((candidate) => candidate.value === folder.mandante)?.label ?? "Sin mandante (fiscalización)"
  const coverRows: Array<[string, string]> = [
    ["Carpeta para fiscalización o mandante", ""],
    ["Faena", folder.worksite.name],
    ["Mandante", mandanteLabel],
    ["Generada el", formatDate(folder.generatedOn)],
    ["Exigencias vigentes", `${summary.vigente} de ${summary.verifiable} verificadas`],
    ["Vencidas", String(summary.vencida)],
    ["Faltan", String(summary.falta)],
    ["Fuera de la plataforma", String(summary.fuera_plataforma)],
    ["Sin acceso para quien descargó", String(summary.sin_acceso)],
    ["Nota", "El estado es el de la plataforma al momento de la descarga. No incluye fichas de salud ni casos reservados."],
  ]
  if (folder.mandanteNotice) coverRows.push(["Aviso", folder.mandanteNotice])
  coverRows.forEach((row) => cover.addRow(row))
  cover.getRow(1).font = { bold: true, size: 14 }
  cover.getColumn(1).width = 34
  cover.getColumn(2).width = 90

  const sheet = workbook.addWorksheet("Exigencias")
  sheet.addRow(["Exigencia", "Fuente", "La pide", "Estado", "Detalle", "Documento", "Versión", "Vigente desde", "Vence", "Archivo en el ZIP"])
  for (const item of folder.exigencies) {
    sheet.addRow([
      cell(item.label), cell(item.basis), FOLDER_ORIGIN_LABEL[item.origin], FOLDER_STATUS_LABEL[item.status], cell(item.detail ?? ""),
      cell(item.document?.title ?? ""), item.document?.version ?? "",
      item.document?.effectiveDate ? formatDate(item.document.effectiveDate) : "",
      item.document?.expiresAt ? formatDate(item.document.expiresAt) : "",
      item.document ? (filesByDocument.get(item.document.documentId) ?? "") : "",
    ])
  }
  sheet.getRow(1).font = { bold: true, color: { argb: "FFFFFFFF" } }
  sheet.getRow(1).fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FF2563EB" } }
  const widths = [52, 24, 22, 22, 56, 40, 9, 14, 14, 44]
  widths.forEach((width, index) => { sheet.getColumn(index + 1).width = width })
  const bytes = await workbook.xlsx.writeBuffer()
  return Buffer.from(bytes as ArrayBuffer)
}

/** Neutraliza fórmulas: el índice lo abre un tercero (fiscalizador, mandante). */
function cell(value: string): string {
  return /^[=+\-@\t\r]/.test(value) ? `'${value}` : value
}

export type LegalFolderZip = {
  bytes: Buffer
  fileName: string
  included: Array<{ documentId: string; versionId: string; entry: string }>
  skipped: Array<{ documentId: string; reason: string }>
}

/**
 * ZIP de la carpeta: índice en Excel (con portada) y los archivos vigentes que
 * la persona puede leer. Acotado en cantidad y en bytes (se arma en memoria).
 */
export async function buildLegalFolderZip(folder: LegalFolderResult, access: LegalFolderAccess): Promise<LegalFolderZip> {
  const JSZip = (await import("jszip")).default
  const zip = new JSZip()

  const wanted = new Map<string, { versionId: string; title: string }>()
  for (const item of folder.exigencies) {
    const doc = item.document
    if (item.status === "sin_acceso" || !doc?.versionId) continue
    if (!wanted.has(doc.documentId)) wanted.set(doc.documentId, { versionId: doc.versionId, title: doc.title })
  }

  const rows = wanted.size === 0 ? [] : await db.select({
    documentId: sstDocuments.id,
    worksiteId: sstDocuments.worksiteId,
    status: sstDocuments.status,
    confidentiality: sstDocuments.confidentiality,
    versionId: sstDocumentVersions.id,
    versionStatus: sstDocumentVersions.status,
    fileName: sstDocumentVersions.fileName,
    filePath: sstDocumentVersions.filePath,
  }).from(sstDocuments)
    .innerJoin(sstDocumentVersions, eq(sstDocumentVersions.id, sstDocuments.currentVersionId))
    .where(inArray(sstDocuments.id, [...wanted.keys()]))
    .orderBy(asc(sstDocuments.title))

  const included: LegalFolderZip["included"] = []
  const skipped: LegalFolderZip["skipped"] = []
  const filesByDocument = new Map<string, string>()
  const usedNames = new Set<string>()
  let bytes = 0
  let counter = 0
  for (const row of rows) {
    const reason = (() => {
      if (row.status !== "vigente" || row.versionStatus !== "vigente") return "El documento ya no está vigente"
      if (row.worksiteId && !scopeAllows(access.scope, row.worksiteId)) return "Fuera de tu alcance"
      if (!canReadDocumentConfidentiality(row.confidentiality, access.permissions)) return "Confidencialidad: tu rol no lo lee"
      if (included.length >= FOLDER_ZIP_MAX_FILES) return "Se alcanzó el máximo de archivos del ZIP"
      return null
    })()
    if (reason) { skipped.push({ documentId: row.documentId, reason }); continue }
    let size: number | null
    try { size = (await statSstDocument(row.filePath))?.size ?? null }
    catch (error) { logger.warn("[carpeta] no se pudo medir el archivo", { documentId: row.documentId, error }); size = null }
    if (size === null) { skipped.push({ documentId: row.documentId, reason: "El archivo no está disponible" }); continue }
    if (bytes + size > FOLDER_ZIP_MAX_BYTES) { skipped.push({ documentId: row.documentId, reason: "Se alcanzó el tamaño máximo del ZIP" }); continue }
    let data: Buffer
    try { data = await readSstDocument(row.filePath) }
    catch (error) { logger.warn("[carpeta] no se pudo leer el archivo", { documentId: row.documentId, error }); skipped.push({ documentId: row.documentId, reason: "El archivo no está disponible" }); continue }
    const extension = /\.[A-Za-z0-9]{1,8}$/.exec(row.fileName)?.[0] ?? ""
    counter += 1
    let entry = `documentos/${String(counter).padStart(2, "0")}_${zipSegment(wanted.get(row.documentId)!.title)}${extension}`
    while (usedNames.has(entry)) entry = entry.replace(/(\.[A-Za-z0-9]{1,8})?$/, "_b$1")
    usedNames.add(entry)
    zip.file(entry, data)
    bytes += data.length
    filesByDocument.set(row.documentId, entry)
    included.push({ documentId: row.documentId, versionId: row.versionId, entry })
  }

  zip.file("Indice_carpeta.xlsx", await buildLegalFolderIndexWorkbook(folder, filesByDocument))
  const out = await zip.generateAsync({ type: "nodebuffer", compression: "DEFLATE" })
  return { bytes: out, fileName: `carpeta_${zipSegment(folder.worksite.name).replace(/\s+/g, "_")}_${folder.generatedOn}.zip`, included, skipped }
}
