/**
 * lib/services/prevention-department.ts
 *
 * Departamento de Prevención de la empresa (arts. 50-55 DS 44): el experto en
 * prevención con su inscripción en la SEREMI, el perfil preventivo (organismo
 * administrador, cotización adicional, representante legal, dotación declarada)
 * y la lectura de qué estructura exige la dotación.
 *
 * Las reglas de umbrales y categoría viven en `lib/prevention/department.ts`.
 * Este archivo sólo consulta, autoriza y escribe.
 *
 * El experto vigente lo lee `getActiveExpert` (`prevention-experts.ts`), que
 * también usa el informe mensual del programa: acá se garantiza que no haya dos
 * vigentes cerrando la designación anterior al registrar la nueva.
 */

import { and, desc, eq, gte, inArray, isNull, or, sql } from "drizzle-orm"
import { z } from "zod"
import { db } from "@/db"
import { preventionEvidenceUploads, preventionExperts, workers, worksites, type PreventionExpert } from "@/db/schema"
import { recordAudit } from "@/lib/audit"
import { nanoid } from "@/lib/id"
import { validateRut } from "@/lib/rut"
import {
  CPHS_MIN_HEADCOUNT_EXCLUSIVE,
  DEPARTMENT_MIN_HEADCOUNT_EXCLUSIVE,
  buildStructure,
  dayBefore,
  expertCategoryMeets,
  isHeadcountLoaded,
  parseContributionRate,
  resolveCompanyHeadcount,
  suggestExpertCategory,
  type ExpertCategorySuggestion,
  type HeadcountSource,
  type StructureRow,
} from "@/lib/prevention/department"
import { getActiveExpert } from "@/lib/services/prevention-experts"
import {
  ADMIN_ORGANIZATIONS,
  getCompanyProfile,
  getPreventionCompanyProfile,
  setPreventionCompanyProfile,
  type PreventionCompanyProfile,
} from "@/lib/services/system-settings"
import { chileDateParts, todayInChile } from "@/lib/utils"
import { getSignedPdtpEvaluationForYear } from "@/lib/services/pdtp/annual-evaluation"
import { getPdtpClosureCalendarData } from "@/lib/services/pdtp/closure-calendar"
import { getActivePdtpProgram } from "@/lib/services/pdtp/lifecycle"
import { listPdtpPeriodClosures } from "@/lib/services/pdtp/period-closures"
import { listPdtpProgramOperatingWorksiteIds } from "@/lib/services/pdtp/worksites"
import type { WorksiteScope } from "@/lib/services/pdtp/helpers"

export const DEPARTMENT_MANAGE_PERMISSION = "prevention:department:manage"
export const DEPARTMENT_VIEW_PERMISSIONS = ["prevention:cphs:view", DEPARTMENT_MANAGE_PERMISSION] as const
export const DEPARTMENT_FORBIDDEN = "No tienes permiso para esta operación."

export interface DepartmentAccess {
  userId: string
  userEmail?: string
  permissions: readonly string[]
}

export class DepartmentError extends Error {
  constructor(message: string) {
    super(message)
    this.name = "DepartmentError"
  }
}

function requireManage(access: DepartmentAccess) {
  if (!access.permissions.includes(DEPARTMENT_MANAGE_PERMISSION)) throw new DepartmentError(DEPARTMENT_FORBIDDEN)
}

function requireView(access: DepartmentAccess) {
  if (!DEPARTMENT_VIEW_PERMISSIONS.some((permission) => access.permissions.includes(permission))) {
    throw new DepartmentError(DEPARTMENT_FORBIDDEN)
  }
}

/* ── Lectura ──────────────────────────────────────────────────────────────── */

export interface DepartmentSummary {
  company: { name: string; rut: string }
  profile: PreventionCompanyProfile
  activeExpert: PreventionExpert | null
  /** Designaciones que no son la vigente, de la más reciente a la más antigua. */
  history: PreventionExpert[]
  worksiteHeadcounts: Array<{ worksiteId: string; name: string; headcount: number }>
  headcount: { value: number; source: HeadcountSource } | null
  structure: StructureRow[]
  categorySuggestion: ExpertCategorySuggestion
  expertCategoryMeetsSuggestion: boolean
  /** Con más de 100 personas y sin experto vigente. */
  missingExpert: boolean
}

async function loadWorksiteHeadcounts() {
  const rows = await db.select({
    worksiteId: worksites.id,
    name: worksites.name,
    headcount: sql<number>`(select count(*)::int from ${workers} w where w.worksite_id = ${worksites.id} and w.is_active = true)`,
  })
    .from(worksites)
    .where(eq(worksites.isActive, true))
    .orderBy(worksites.name)
  return rows
}

export async function getDepartmentSummary(access: DepartmentAccess): Promise<DepartmentSummary> {
  requireView(access)
  const [company, profile, activeExpert, experts, worksiteHeadcounts] = await Promise.all([
    getCompanyProfile(),
    getPreventionCompanyProfile(),
    getActiveExpert(db),
    db.select().from(preventionExperts).orderBy(desc(preventionExperts.validFrom), desc(preventionExperts.createdAt)),
    loadWorksiteHeadcounts(),
  ])
  const worksiteSum = worksiteHeadcounts.reduce((sum, row) => sum + row.headcount, 0)
  const headcount = resolveCompanyHeadcount({ declared: profile.headcountDeclared, worksiteSum })
  const loadedWorksites = worksiteHeadcounts.some((row) => isHeadcountLoaded(row.headcount))
  const worksitesOverCphs = loadedWorksites
    ? worksiteHeadcounts.filter((row) => row.headcount > CPHS_MIN_HEADCOUNT_EXCLUSIVE).length
    : null
  const categorySuggestion = suggestExpertCategory(headcount?.value, profile.additionalContributionRate)
  return {
    company: { name: company.name, rut: company.rut },
    profile,
    activeExpert,
    history: experts.filter((expert) => expert.id !== activeExpert?.id),
    worksiteHeadcounts,
    headcount,
    structure: buildStructure({ headcount: headcount?.value, worksitesOverCphs, worksitesTotal: worksiteHeadcounts.length }),
    categorySuggestion,
    expertCategoryMeetsSuggestion: activeExpert
      ? expertCategoryMeets(activeExpert.category as "tecnico" | "profesional", categorySuggestion)
      : true,
    missingExpert: Boolean(headcount && headcount.value > DEPARTMENT_MIN_HEADCOUNT_EXCLUSIVE && !activeExpert),
  }
}

export interface DepartmentBrief {
  /** true corresponde, false no corresponde, null: sin dotación para evaluar. */
  applies: boolean | null
  expert: { fullName: string; validFrom: string } | null
}

/** Lo mínimo para la ficha de faena: ¿corresponde Departamento? y quién es el experto vigente. */
export async function getDepartmentBrief(access: DepartmentAccess): Promise<DepartmentBrief> {
  requireView(access)
  const [profile, expert, worksiteHeadcounts] = await Promise.all([
    getPreventionCompanyProfile(),
    getActiveExpert(db),
    loadWorksiteHeadcounts(),
  ])
  const headcount = resolveCompanyHeadcount({
    declared: profile.headcountDeclared,
    worksiteSum: worksiteHeadcounts.reduce((sum, row) => sum + row.headcount, 0),
  })
  return {
    applies: headcount ? headcount.value > DEPARTMENT_MIN_HEADCOUNT_EXCLUSIVE : null,
    expert: expert ? { fullName: expert.fullName, validFrom: expert.validFrom } : null,
  }
}

/* ── Perfil preventivo ────────────────────────────────────────────────────── */

const optionalText = (max: number) => z.string().trim().max(max).optional().default("")

const profileSchema = z.object({
  adminOrganization: z.enum(ADMIN_ORGANIZATIONS).nullable(),
  additionalContributionRate: optionalText(10).refine(
    (value) => value === "" || (parseContributionRate(value) !== null && (parseContributionRate(value) as number) <= 3.4),
    "La cotización adicional debe ser un porcentaje entre 0 y 3,4 (por ejemplo 0,85).",
  ),
  legalRepresentativeName: optionalText(200),
  legalRepresentativeRut: optionalText(20).refine(
    (value) => value === "" || validateRut(value),
    "El RUT del representante legal no es válido.",
  ),
  headcountDeclared: z.number().int("La dotación debe ser un número entero.").min(0).max(100_000).nullable(),
  preventionPhone: optionalText(20).refine(
    (value) => value === "" || /^[+()\d][\d ()+-]{5,19}$/.test(value),
    "El teléfono de Prevención sólo admite números, espacios, «+», guiones y paréntesis (por ejemplo +56 9 1234 5678).",
  ),
})

export async function savePreventionProfile(input: unknown, access: DepartmentAccess): Promise<PreventionCompanyProfile> {
  requireManage(access)
  const data = profileSchema.parse(input)
  return setPreventionCompanyProfile(data, { userId: access.userId, userEmail: access.userEmail })
}

/* ── Experto en prevención ────────────────────────────────────────────────── */

const datePlain = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Ingresa una fecha válida.")

const registerExpertSchema = z.object({
  fullName: z.string().trim().min(3, "Indica el nombre completo.").max(200),
  rut: z.string().trim().max(20).optional().default("").refine((v) => v === "" || validateRut(v), "El RUT no es válido."),
  seremiRegistration: z.string().trim().min(2, "Indica el N° de inscripción en la SEREMI.").max(100),
  seremiRegistrationPath: z.string().trim().max(500).nullable().optional(),
  category: z.enum(["tecnico", "profesional"]),
  weeklyHours: z.number().int().min(1, "Las horas semanales van de 1 a 60.").max(60, "Las horas semanales van de 1 a 60.").nullable().optional(),
  contractKind: z.enum(["planta", "honorarios", "externo"]),
  transitoryArt1: z.boolean().default(false),
  validFrom: datePlain,
  workerId: z.string().trim().min(1).nullable().optional(),
  userId: z.string().trim().min(1).nullable().optional(),
})

/**
 * El archivo de la inscripción tiene que haberse subido a la plataforma en el
 * dominio `expert` por quien lo registra y no respaldar a otro experto. La
 * inscripción es de la empresa y no de una faena, así que no se usa
 * `claimPreventionEvidenceUpload` (liga a una faena, y la tabla exige
 * `worksite_id` junto con `claimed_at`).
 */
async function claimExpertEvidence(tx: Parameters<Parameters<typeof db.transaction>[0]>[0], path: string, userId: string) {
  const [row] = await tx.select().from(preventionEvidenceUploads)
    .where(eq(preventionEvidenceUploads.path, path)).for("update").limit(1)
  if (!row || row.domain !== "expert") {
    throw new DepartmentError("La inscripción debe ser un archivo subido a la plataforma desde este formulario.")
  }
  if (row.uploadedByUserId !== userId) {
    throw new DepartmentError("Sólo quien subió el archivo puede vincularlo.")
  }
  const [used] = await tx.select({ id: preventionExperts.id }).from(preventionExperts)
    .where(eq(preventionExperts.seremiRegistrationPath, path)).limit(1)
  if (used) throw new DepartmentError("Ese archivo ya respalda la inscripción de otro experto.")
}

/**
 * Registra un experto. La designación vigente anterior se cierra el día previo
 * al inicio de la nueva, de modo que `getActiveExpert` nunca ve dos.
 */
export async function registerExpert(input: unknown, access: DepartmentAccess): Promise<PreventionExpert> {
  requireManage(access)
  const data = registerExpertSchema.parse(input)

  return db.transaction(async (tx) => {
    const open = await tx.select().from(preventionExperts)
      .where(and(
        eq(preventionExperts.isActive, true),
        or(isNull(preventionExperts.validTo), gte(preventionExperts.validTo, data.validFrom)),
      ))
      .for("update")
    for (const previous of open) {
      if (previous.validFrom >= data.validFrom) {
        throw new DepartmentError("Ya hay un experto designado desde esa fecha o después. Termina esa designación antes de registrar otra.")
      }
    }
    for (const previous of open) {
      await tx.update(preventionExperts)
        .set({ validTo: dayBefore(data.validFrom), updatedAt: new Date().toISOString() })
        .where(eq(preventionExperts.id, previous.id))
      await recordAudit({
        userId: access.userId, userEmail: access.userEmail, action: "update", entityType: "prevention_expert",
        entityId: previous.id, oldState: { validTo: previous.validTo }, newState: { validTo: dayBefore(data.validFrom) },
        reason: "Cierre por el registro de un nuevo experto",
      }, tx)
    }

    const path = data.seremiRegistrationPath?.trim() || null
    if (path) await claimExpertEvidence(tx, path, access.userId)

    const [created] = await tx.insert(preventionExperts).values({
      id: `pexp-${nanoid()}`,
      userId: data.userId ?? null,
      workerId: data.workerId ?? null,
      fullName: data.fullName,
      rut: data.rut || null,
      seremiRegistration: data.seremiRegistration,
      seremiRegistrationPath: path,
      category: data.category,
      weeklyHours: data.weeklyHours ?? null,
      contractKind: data.contractKind,
      transitoryArt1: data.transitoryArt1,
      validFrom: data.validFrom,
      validTo: null,
      isActive: true,
      createdByUserId: access.userId,
    }).returning()
    if (!created) throw new DepartmentError("No se pudo registrar al experto.")
    await recordAudit({
      userId: access.userId, userEmail: access.userEmail, action: "create", entityType: "prevention_expert",
      entityId: created.id, newState: { ...created },
    }, tx)
    return created
  })
}

const endExpertSchema = z.object({
  expertId: z.string().min(1),
  endedOn: datePlain,
  reason: z.string().trim().min(5, "Indica el motivo (mínimo 5 caracteres).").max(500),
})

/** Termina la designación: fija el último día de vigencia. El registro queda en el historial. */
export async function endExpert(input: unknown, access: DepartmentAccess): Promise<PreventionExpert> {
  requireManage(access)
  const data = endExpertSchema.parse(input)
  return db.transaction(async (tx) => {
    const [current] = await tx.select().from(preventionExperts).where(eq(preventionExperts.id, data.expertId)).for("update").limit(1)
    if (!current || !current.isActive) throw new DepartmentError("La designación no existe o ya está dada de baja.")
    if (current.validTo && current.validTo < todayInChile()) {
      throw new DepartmentError("Esta designación ya terminó.")
    }
    if (data.endedOn < current.validFrom) throw new DepartmentError("El término no puede ser anterior al inicio de la designación.")
    const [updated] = await tx.update(preventionExperts)
      .set({ validTo: data.endedOn, updatedAt: new Date().toISOString() })
      .where(eq(preventionExperts.id, current.id)).returning()
    if (!updated) throw new DepartmentError("No se pudo terminar la designación.")
    await recordAudit({
      userId: access.userId, userEmail: access.userEmail, action: "update", entityType: "prevention_expert",
      entityId: current.id, oldState: { validTo: current.validTo }, newState: { validTo: data.endedOn }, reason: data.reason,
    }, tx)
    return updated
  })
}

const deactivateExpertSchema = z.object({
  expertId: z.string().min(1),
  reason: z.string().trim().min(5, "Indica el motivo (mínimo 5 caracteres).").max(500),
})

/** Baja del registro (se cargó por error). Deja de contar como experto; no se borra. */
export async function deactivateExpert(input: unknown, access: DepartmentAccess): Promise<PreventionExpert> {
  requireManage(access)
  const data = deactivateExpertSchema.parse(input)
  return db.transaction(async (tx) => {
    const [current] = await tx.select().from(preventionExperts).where(eq(preventionExperts.id, data.expertId)).for("update").limit(1)
    if (!current || !current.isActive) throw new DepartmentError("La designación no existe o ya está dada de baja.")
    const [updated] = await tx.update(preventionExperts)
      .set({ isActive: false, updatedAt: new Date().toISOString() })
      .where(eq(preventionExperts.id, current.id)).returning()
    if (!updated) throw new DepartmentError("No se pudo dar de baja el registro.")
    await recordAudit({
      userId: access.userId, userEmail: access.userEmail, action: "update", entityType: "prevention_expert",
      entityId: current.id, oldState: { isActive: true }, newState: { isActive: false }, reason: data.reason,
    }, tx)
    return updated
  })
}


/* ── Informes del experto (GOB-04) ────────────────────────────────────────── */

/**
 * Estado de un informe mensual de una faena:
 * - `signed`: el mes está cerrado y el experto lo firmó.
 * - `unsigned`: el mes está cerrado y falta la firma del experto.
 * - `pending`: el mes ya terminó y la faena no lo ha cerrado.
 * - `upcoming`: el mes en curso o futuro; todavía no corresponde cerrarlo.
 * - `not_applicable`: el programa aún no le exigía el mes a esa faena (anterior a la
 *   activación del programa o a la incorporación de la faena, o posterior a su baja) y no
 *   tiene cierre: no es deuda ni cuenta en «N de M». Si el mes se cerró igual, manda el cierre.
 */
export type ExpertReportWorksiteState = "signed" | "unsigned" | "pending" | "upcoming" | "not_applicable"

export interface ExpertReportWorksiteRow {
  worksiteId: string
  worksiteName: string
  state: ExpertReportWorksiteState
  closureId: string | null
  signedAt: string | null
  expertName: string | null
  deliveredToCphsAt: string | null
}

export interface ExpertReportMonthRow {
  month: number
  /** Faenas con el informe del mes firmado por el experto. */
  signed: number
  /** Faenas a las que el programa les exige el mes (dentro del alcance de quien consulta). */
  total: number
  worksites: ExpertReportWorksiteRow[]
}

export interface ExpertAnnualReport {
  /** Evaluación anual del programa del año (art. 14 DS 44), firmada. `null` si aún no. */
  evaluationId: string | null
  programId: string | null
  signedAt: string | null
  expertName: string | null
}

export interface ExpertReports {
  year: number
  programId: string | null
  programVersion: number | null
  months: ExpertReportMonthRow[]
  annual: ExpertAnnualReport
}

/**
 * Informes del experto del año: una fila por mes (1 a 12) del programa
 * vigente con «N de M faenas firmadas», el detalle por faena y el informe
 * anual (la evaluación anual firmada del año). Reutiliza
 * `listPdtpPeriodClosures`, así que el cierre, la firma y la entrega al CPHS
 * salen de la misma fuente que la pantalla de cierres del programa.
 *
 * `scope` acota las faenas contadas: una persona con alcance parcial ve «N de
 * M» sólo de sus faenas. Sin programa vigente en el año, los meses vienen
 * vacíos y `programId` es `null`.
 */
/**
 * Un cierre por (mes, faena). Aunque el índice único del programa lo impide, la selección no
 * puede depender del orden en que llegan las filas: construir el mapa con `new Map(entries)`
 * deja la ÚLTIMA fila, y como el listado viene del más reciente al más antiguo se quedaba con
 * el más antiguo. Gana el actualizado más recientemente y, a igualdad, la versión mayor.
 */
export function latestClosureByCell<T extends { month: number; worksiteId: string; updatedAt: string; version: number }>(
  closures: readonly T[],
): Map<string, T> {
  const instant = (value: string) => {
    const time = Date.parse(value)
    return Number.isNaN(time) ? Number.NEGATIVE_INFINITY : time
  }
  const byCell = new Map<string, T>()
  for (const closure of closures) {
    const key = `${closure.month}:${closure.worksiteId}`
    const current = byCell.get(key)
    if (!current
      || instant(closure.updatedAt) > instant(current.updatedAt)
      || (instant(closure.updatedAt) === instant(current.updatedAt) && closure.version > current.version)) {
      byCell.set(key, closure)
    }
  }
  return byCell
}

export async function listExpertReports(year: number, scope: WorksiteScope): Promise<ExpertReports> {
  const signedEvaluation = await getSignedPdtpEvaluationForYear(year)
  const annual: ExpertAnnualReport = { evaluationId: null, programId: null, signedAt: null, expertName: null }
  if (signedEvaluation) {
    const [expert] = signedEvaluation.expertId
      ? await db.select({ fullName: preventionExperts.fullName }).from(preventionExperts)
        .where(eq(preventionExperts.id, signedEvaluation.expertId)).limit(1)
      : []
    annual.evaluationId = signedEvaluation.id
    annual.programId = signedEvaluation.programId
    annual.signedAt = signedEvaluation.signedAt
    annual.expertName = expert?.fullName ?? null
  }

  const program = await getActivePdtpProgram(year)
  if (!program) return { year, programId: null, programVersion: null, months: [], annual }

  const operatingIds = await listPdtpProgramOperatingWorksiteIds(program.id)
  const inScope = scope === "all" ? operatingIds : operatingIds.filter((id) => scope.includes(id))
  const names = inScope.length > 0
    ? await db.select({ id: worksites.id, name: worksites.name }).from(worksites)
      .where(inArray(worksites.id, inScope)).orderBy(worksites.name)
    : []
  const closures = (await listPdtpPeriodClosures(program.id, scope))
    .filter((closure) => closure.year === year && closure.status === "closed")
  const closureByKey = latestClosureByCell(closures)
  // Desde cuándo se le exige el cierre a cada faena: la misma regla del calendario de cierres y
  // del cierre anual (activación del programa o incorporación de la faena, lo que ocurra después).
  const calendar = await getPdtpClosureCalendarData(program.id, scope)
  const exigibleRange = new Map((calendar?.worksites ?? []).map((worksite) => [worksite.id, worksite]))

  const now = chileDateParts()
  const months: ExpertReportMonthRow[] = Array.from({ length: 12 }, (_, index) => {
    const month = index + 1
    // Un mes sólo se puede cerrar cuando ya terminó.
    const over = year < now.year || (year === now.year && month < now.month)
    const rows: ExpertReportWorksiteRow[] = names.map((worksite) => {
      const closure = closureByKey.get(`${month}:${worksite.id}`)
      const range = exigibleRange.get(worksite.id)
      // Sin dato de exigibilidad (nunca ocurre con un programa activado) se exige el año completo.
      const exigible = !range || (month >= range.firstMonth && month <= range.lastMonth)
      const state: ExpertReportWorksiteState = closure
        ? (closure.expertSignedAt ? "signed" : "unsigned")
        : !exigible ? "not_applicable"
        : over ? "pending" : "upcoming"
      return {
        worksiteId: worksite.id,
        worksiteName: worksite.name,
        state,
        closureId: closure?.id ?? null,
        signedAt: closure?.expertSignedAt ?? null,
        expertName: closure?.expertName ?? null,
        deliveredToCphsAt: closure?.deliveredToCphsAt ?? null,
      }
    })
    return {
      month,
      signed: rows.filter((row) => row.state === "signed").length,
      total: rows.filter((row) => row.state !== "not_applicable").length,
      worksites: rows,
    }
  })
  return { year, programId: program.id, programVersion: program.version, months, annual }
}
