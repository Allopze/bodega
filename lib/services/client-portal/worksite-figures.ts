import { and, count, eq, gte, inArray, isNotNull, lt, lte, ne, sql } from "drizzle-orm"
import { db } from "@/db"
import { preventionCourseAttendees, preventionCourseSessions, preventionInspectionRuns, workers } from "@/db/schema"
import type { PortalBlock } from "@/lib/client-portal/blocks"
import { COURSE_STATUS_LABELS, type CourseStatus } from "@/lib/prevention/courses"
import { countDriverLicenses, type LicenseCounts } from "@/lib/services/driver-licenses"
import { listCourseGaps } from "@/lib/services/prevention-courses"
import { getCanonicalSafetyIndicatorYear } from "@/lib/services/prevention-indicadores"
import { addDaysToPlainDate, chileDayStartInstant, todayInChile } from "@/lib/utils"
import { listClientContracts, sharedWorksites, type ClientScope } from "./scope"

/**
 * Seguridad y personal, que la plataforma lleva por faena y no por contrato. De aquí salen sólo cantidades: ningún nombre,
 * RUT, folio ni relato. Una faena donde también trabaja otro mandante se omite (`shared`): la cifra mezclaría a los dos.
 */
async function ownWorksites(scope: ClientScope, range?: { from: string; to: string }) {
  const contracts = await listClientContracts(scope, { currentOnly: true })
  const shared = await sharedWorksites(contracts, range)
  const all = new Map(contracts.flatMap((row) => (row.worksiteId ? [[row.worksiteId, row.worksiteName ?? "Faena"] as const] : [])))
  return {
    own: [...all].filter(([id]) => !shared.has(id)).map(([id, name]) => ({ id, name })),
    shared: [...all].filter(([id]) => shared.has(id)).map(([, name]) => name),
  }
}

export interface AccidentFigures {
  /** Nulo = hay casos en revisión: todavía no se sabe. */
  confirmed: { accidents: number; lostDays: number } | null
  /** Nulas = faltan horas trabajadas o dotación aprobadas de algún mes ya terminado. */
  rates: { accidentability: number; frequency: number; severity: number } | null
}
export interface WorksiteSafety {
  worksiteId: string
  worksiteName: string
  accidents: AccidentFigures | null
  trainings: { sessions: number; attendances: number } | null
  inspections: number | null
}
/** `shared` = faenas suyas sin cifras, porque las comparte. Al mandante no se le dice con quién. */
export interface ByWorksite<T> { rows: T[]; shared: string[] }

/** El año que se abre solo: en enero, el que acaba de terminar. */
export const defaultSafetyYear = (today: string) => Number(today.slice(0, 4)) - (today.slice(5, 7) === "01" ? 1 : 0)
export const safetyYears = (today: string) => [Number(today.slice(0, 4)), Number(today.slice(0, 4)) - 1]

export async function loadClientSafety(scope: ClientScope, year: number, blocks: readonly PortalBlock[], today = todayInChile()): Promise<ByWorksite<WorksiteSafety>> {
  const from = `${year}-01-01`
  const to = `${year}-12-31`
  const { own, shared } = await ownWorksites(scope, { from, to: to < today ? to : today })
  if (own.length === 0) return { rows: [], shared }
  const ids = own.map(({ id }) => id)
  const closedMonths = Number(today.slice(0, 4)) > year ? 12 : Number(today.slice(5, 7)) - 1
  const [indicators, trainings, inspections] = await Promise.all([
    blocks.includes("accidentes") ? getCanonicalSafetyIndicatorYear(year, { mode: "some", ids }) : null,
    blocks.includes("capacitaciones")
      ? db.select({
          worksiteId: preventionCourseSessions.worksiteId,
          sessions: sql<number>`count(distinct ${preventionCourseSessions.id})::int`,
          attendances: sql<number>`(count(${preventionCourseAttendees.id}) filter (where ${preventionCourseAttendees.attended}))::int`,
        }).from(preventionCourseSessions)
          .leftJoin(preventionCourseAttendees, eq(preventionCourseAttendees.sessionId, preventionCourseSessions.id))
          .where(and(
            inArray(preventionCourseSessions.worksiteId, ids), eq(preventionCourseSessions.status, "cerrada"), eq(preventionCourseSessions.isPriorRecord, false),
            gte(preventionCourseSessions.startsOn, from), lte(preventionCourseSessions.startsOn, to),
          )).groupBy(preventionCourseSessions.worksiteId)
      : null,
    blocks.includes("inspecciones")
      ? db.select({ worksiteId: preventionInspectionRuns.worksiteId, total: count() }).from(preventionInspectionRuns)
          .where(and(
            inArray(preventionInspectionRuns.worksiteId, ids), ne(preventionInspectionRuns.status, "cancelled"), isNotNull(preventionInspectionRuns.executedAt),
            gte(preventionInspectionRuns.executedAt, chileDayStartInstant(from)), lt(preventionInspectionRuns.executedAt, chileDayStartInstant(addDaysToPlainDate(to, 1))),
          )).groupBy(preventionInspectionRuns.worksiteId)
      : null,
  ])
  return {
    shared,
    rows: own.map(({ id, name }) => {
      const group = indicators?.groups.find((item) => item.worksiteId === id)
      const training = trainings?.find((row) => row.worksiteId === id)
      return {
        worksiteId: id,
        worksiteName: name,
        accidents: indicators && accidentFigures(group, closedMonths),
        trainings: trainings && { sessions: training?.sessions ?? 0, attendances: training?.attendances ?? 0 },
        inspections: inspections && (inspections.find((row) => row.worksiteId === id)?.total ?? 0),
      }
    }),
  }
}

type IndicatorGroup = Awaited<ReturnType<typeof getCanonicalSafetyIndicatorYear>>["groups"][number]

/** Hacia afuera sale sólo lo confirmado: un caso sin clasificar deja la cifra «en revisión», nunca en cero. */
function accidentFigures(group: IndicatorGroup | undefined, closedMonths: number): AccidentFigures {
  if (!group || group.annual.pendingCaseCount > 0) return { confirmed: null, rates: null }
  const { confirmed } = group.annual
  const complete = closedMonths > 0 && group.monthly.slice(0, closedMonths).every((month) => month.status === "reconciled")
  const { accidentabilityRate, frequencyRate, severityRate } = confirmed
  return {
    confirmed: { accidents: confirmed.accidents, lostDays: confirmed.absenceDays + confirmed.chargeDays },
    rates: complete && accidentabilityRate !== null && frequencyRate !== null && severityRate !== null
      ? { accidentability: accidentabilityRate, frequency: frequencyRate, severity: severityRate } : null,
  }
}

export interface WorksitePeople {
  worksiteId: string
  worksiteName: string
  headcount: number | null
  licenses: LicenseCounts | null
  course: { valid: number; total: number } | null
}

const ALL_COURSE_STATUSES = Object.keys(COURSE_STATUS_LABELS) as CourseStatus[]
const COURSE_VALID: readonly CourseStatus[] = ["vigente", "por_vencer"]

export async function loadClientPeople(scope: ClientScope, blocks: readonly PortalBlock[]): Promise<ByWorksite<WorksitePeople>> {
  const { own, shared } = await ownWorksites(scope)
  if (own.length === 0) return { rows: [], shared }
  const ids = own.map(({ id }) => id)
  const [headcounts, licenses, courses] = await Promise.all([
    blocks.includes("dotacion")
      ? db.select({ worksiteId: workers.worksiteId, total: count() }).from(workers)
          .where(and(inArray(workers.worksiteId, ids), eq(workers.isActive, true))).groupBy(workers.worksiteId)
      : null,
    blocks.includes("licencias") ? countDriverLicenses(ids) : null,
    // El alcance ya lo dieron los contratos; de la lista sale sólo la cuenta.
    blocks.includes("cursos")
      ? listCourseGaps({ userId: "", scope: { mode: "some", ids }, permissions: ["prevention:training:view"] }, { statuses: ALL_COURSE_STATUSES })
      : null,
  ])
  return {
    shared,
    rows: own.map(({ id, name }) => {
      const people = courses?.rows.filter((row) => row.worksiteId === id)
      return {
        worksiteId: id,
        worksiteName: name,
        headcount: headcounts && (headcounts.find((row) => row.worksiteId === id)?.total ?? 0),
        licenses: licenses && (licenses.get(id) ?? { valid: 0, expiring: 0, pending: 0 }),
        course: people ? { valid: people.filter((row) => COURSE_VALID.includes(row.status)).length, total: people.length } : null,
      }
    }),
  }
}
