/**
 * lib/services/pdtp/own-date-cells.ts
 *
 * Lo planificado de una actividad con fecha o frecuencia propia, llevado a las
 * celdas mes/semana de la planilla y del RE-36.
 *
 * Esas actividades no tienen filas en `pdtp_activity_schedule`: su plan son las
 * ocurrencias (`pdtp_scheduled_instances`) que nacen al activar el programa.
 * El indicador ya las suma (`compliance.ts`); la planilla, los Excel, el avance
 * por eje, el reporte de gestión y los objetivos del cierre sólo leían la
 * grilla y las mostraban sin plan. Acá se aplican las MISMAS reglas que el
 * indicador, para que las cifras coincidan:
 *
 * - «no aplica» y «cancelada» no cuentan;
 * - lo exigible va desde el día chileno de la activación —o de la incorporación
 *   de la faena, si fue después— hasta el día en que se activó la sucesora;
 * - una ocurrencia aporta lo ejecutado con `pdtpScheduledInstanceCountsAsExecuted`;
 * - una meta de cobertura es todo o nada: la fecha está cumplida cuando el
 *   indicador da la meta por cumplida, no cuando asistió la primera persona.
 *   Acá se cuentan fechas, como en la grilla; el indicador la pesa además por
 *   el tamaño del padrón, así que ahí las dos cifras no son iguales.
 *
 * Lo histórico es el plan completo, como en la grilla: suma las fechas que
 * nunca nacieron como ocurrencia (las anteriores a la activación y todas las de
 * un borrador), que se calculan desde la propia definición.
 */
import { and, eq, inArray } from "drizzle-orm"
import { db } from "@/db"
import { pdtpActivities, pdtpActivitySchedule, pdtpExecutions, pdtpPrograms, pdtpScheduledInstances } from "@/db/schema"
import { hasPdtpOwnCalendar } from "./activities"
// Ciclo a sabiendas: `compliance.ts` usa este módulo en el avance por eje. Los
// dos se llaman sólo dentro de funciones, nunca al cargar.
import { effectiveApprovedExecutionsByCell, loadPdtpCoverageGoals, pdtpChileDay, type PdtpCoverageGoal } from "./compliance"
import { pdtpPeriodFromChileDate } from "./period"
import { isPdtpActivityEffectiveAt } from "./retirement"
import { expandPdtpScheduleDefinition, type PdtpScheduleDefinition } from "./schedule-definition"
import { pdtpScheduledInstanceCountsAsExecuted } from "./scheduled-compliance"
import { programRange } from "./scheduled-instances"

/** Una celda con la forma de la grilla, más lo que sus ocurrencias ya cumplieron. */
export type PdtpOwnDateCell = typeof pdtpActivitySchedule.$inferSelect & { executedQuantity: number }

export type PdtpOwnDateCells = {
  /** El plan completo, para lo histórico. */
  full: PdtpOwnDateCell[]
  /** Lo que cuenta el indicador. */
  effective: PdtpOwnDateCell[]
  /** Sólo en metas de personas: cuántas cuentan y cuántas exige la meta. */
  people: PdtpCoverageGoal["people"]
}

type OwnDateProgram = Pick<typeof pdtpPrograms.$inferSelect, "id" | "year" | "periodStart" | "periodEnd" | "status" | "activatedAt">
type OwnDateActivity = Pick<typeof pdtpActivities.$inferSelect, "id" | "status" | "retiredEffectiveFrom" | "indicatorMode"> & {
  scheduleDefinition: unknown
}
type OwnDateInstance = { scheduledFor: string; status: string; plannedQuantity: number; linkedExecutionStatus: string | null }

/** La definición fija fechas. Las de evento y a demanda también son calendario propio, pero no las traen. */
function hasOwnDates(definition: unknown): boolean {
  const kind = hasPdtpOwnCalendar(definition) ? (definition as { kind?: unknown }).kind : null
  return kind === "one_time" || kind === "recurring"
}

export function buildPdtpOwnDateCells(input: {
  program: OwnDateProgram
  activity: OwnDateActivity
  /** `null` = el plan de una faena cualquiera, igual que la grilla sin faena. */
  worksiteId: string | null
  instances: readonly OwnDateInstance[]
  activationCutoff: string | null
  successorActivatedAt: string | null
  /** Sólo en actividades de cobertura. */
  goal?: PdtpCoverageGoal | null
}): PdtpOwnDateCells {
  const { program, activity, worksiteId, instances } = input
  const activationDay = input.activationCutoff ? pdtpChileDay(input.activationCutoff) : null
  const successorDay = input.successorActivatedAt ? pdtpChileDay(input.successorActivatedAt) : null
  const isExigible = (day: string) => (!activationDay || day >= activationDay) && (!successorDay || day < successorDay)
  // Con el programa ya activado lo exigible son las ocurrencias que existen,
  // que es lo que cuenta el indicador. En un borrador no hay ninguna todavía.
  const hasInstances = worksiteId !== null && (Boolean(program.activatedAt) || program.status === "active" || program.status === "closed")
  const isCoverage = activity.indicatorMode === "coverage"

  const full = new Map<string, PdtpOwnDateCell>()
  const effective = new Map<string, PdtpOwnDateCell>()
  const add = (cells: Map<string, PdtpOwnDateCell>, day: string, planned: number, executed: number) => {
    const slot = pdtpPeriodFromChileDate(day)
    if (!slot) return
    const key = `${slot.month}:${slot.week}`
    const cell = cells.get(key) ?? {
      id: `own-date:${activity.id}:${worksiteId ?? "plan"}:${slot.month}:${slot.week}`,
      activityId: activity.id,
      year: slot.year,
      month: slot.month,
      week: slot.week,
      plannedQuantity: 0,
      executedQuantity: 0,
      sourceColumn: "schedule_definition",
    }
    cell.plannedQuantity += planned
    cell.executedQuantity += isCoverage ? (input.goal?.metByMonth[slot.month - 1] ? planned : 0) : executed
    cells.set(key, cell)
  }

  for (const instance of instances) {
    if (instance.status === "not_applicable" || instance.status === "cancelled") continue
    const planned = Number(instance.plannedQuantity) || 0
    const executed = pdtpScheduledInstanceCountsAsExecuted(instance.status, instance.linkedExecutionStatus) ? planned : 0
    add(full, instance.scheduledFor, planned, executed)
    if (isExigible(instance.scheduledFor)) add(effective, instance.scheduledFor, planned, executed)
  }
  // Una fecha con ocurrencia ya se decidió arriba, aunque haya sido «no aplica».
  const known = new Set(instances.map((instance) => instance.scheduledFor))
  const plannedDates = hasOwnDates(activity.scheduleDefinition)
    ? expandPdtpScheduleDefinition(activity.scheduleDefinition as PdtpScheduleDefinition, programRange(program))
    : []
  for (const occurrence of plannedDates) {
    if (known.has(occurrence.scheduledFor)) continue
    if (!isPdtpActivityEffectiveAt(activity, occurrence.scheduledFor)) continue
    add(full, occurrence.scheduledFor, occurrence.plannedQuantity, 0)
    if (!hasInstances && isExigible(occurrence.scheduledFor)) add(effective, occurrence.scheduledFor, occurrence.plannedQuantity, 0)
  }
  return { full: [...full.values()], effective: [...effective.values()], people: input.goal?.people ?? null }
}

export type PdtpOwnDateWorksite = {
  worksiteId: string | null
  activationCutoff: string | null
  /** Las que trae `loadProgramScheduleAndExecutions*`: no se consultan de nuevo. */
  excludedActivityIds: ReadonlySet<string>
}

export type PdtpOwnDateLookup = {
  /** `null` si la actividad no tiene fechas propias ni ocurrencias, o está excluida de la faena. */
  get(worksiteId: string | null, activityId: string): PdtpOwnDateCells | null
  /** Las celdas de todas las actividades de una faena. */
  all(worksiteId: string | null, kind: "full" | "effective"): PdtpOwnDateCell[]
}

/**
 * Sin fechas propias: cada vista mide sólo la grilla. Es la regla con la que se
 * firmaron los cierres de `schemaVersion` 1 (`period-closures.ts`).
 */
export const NO_PDTP_OWN_DATES: PdtpOwnDateLookup = { get: () => null, all: () => [] }

/**
 * Lo ejecutado, por celda, de las actividades con fecha propia de UNA faena: lo
 * que cumplieron sus ocurrencias más lo del libro que no es el hecho de una de
 * ellas. En una meta de cobertura las asistencias no son «ejecutado»: cuenta si
 * la meta de cada fecha se cumplió, y eso ya viene en sus celdas.
 */
export function pdtpOwnDateExecutedCells(input: {
  ownDates: PdtpOwnDateLookup
  worksiteId: string
  /** Ejecuciones aprobadas de la faena, ya recortadas a la ventana; las de otras actividades se ignoran. */
  approvedRows: Parameters<typeof effectiveApprovedExecutionsByCell>[0]
  isCoverage: (activityId: string) => boolean
  /** El corte de exigibilidad de la faena. */
  instanceCutoff: string | null | undefined
}): Array<{ activityId: string; month: number; week: number; executedQuantity: number }> {
  const { ownDates, worksiteId } = input
  return [
    ...ownDates.all(worksiteId, "effective"),
    ...effectiveApprovedExecutionsByCell(
      input.approvedRows.filter((row) => ownDates.get(worksiteId, row.activityId) && !input.isCoverage(row.activityId)),
      { instanceCutoff: input.instanceCutoff },
    ),
  ]
}

/**
 * Las celdas de todas las actividades con fecha propia, para una o varias
 * faenas, con una sola consulta (las metas de cobertura suman la carga del
 * indicador). Sin actividades con fecha propia no consulta nada.
 */
export async function loadPdtpOwnDateCells(input: {
  program: OwnDateProgram
  activities: readonly OwnDateActivity[]
  worksites: readonly PdtpOwnDateWorksite[]
  successorActivatedAt: string | null
}): Promise<PdtpOwnDateLookup> {
  const { program } = input
  const cells = new Map<string | null, Map<string, PdtpOwnDateCells>>()
  const lookup: PdtpOwnDateLookup = {
    get: (worksiteId, activityId) => cells.get(worksiteId)?.get(activityId) ?? null,
    all: (worksiteId, kind) => [...(cells.get(worksiteId)?.values() ?? [])].flatMap((entry) => entry[kind]),
  }
  const candidates = input.activities.filter((activity) => hasPdtpOwnCalendar(activity.scheduleDefinition))
  if (candidates.length === 0 || input.worksites.length === 0) return lookup

  const activityIds = candidates.map((activity) => activity.id)
  const worksiteIds = input.worksites.flatMap((entry) => entry.worksiteId === null ? [] : [entry.worksiteId])
  const coverageIds = candidates
    .filter((activity) => activity.indicatorMode === "coverage" && hasOwnDates(activity.scheduleDefinition))
    .map((activity) => activity.id)
  const [instances, goals] = worksiteIds.length === 0
    ? [[], new Map<string, PdtpCoverageGoal>()] as const
    : await Promise.all([
        // `scheduled_instance_id` es único: el enlace no duplica ocurrencias.
        db.select({
          activityId: pdtpScheduledInstances.activityId,
          worksiteId: pdtpScheduledInstances.worksiteId,
          scheduledFor: pdtpScheduledInstances.scheduledFor,
          status: pdtpScheduledInstances.status,
          plannedQuantity: pdtpScheduledInstances.plannedQuantity,
          linkedExecutionStatus: pdtpExecutions.status,
        }).from(pdtpScheduledInstances)
          .leftJoin(pdtpExecutions, eq(pdtpExecutions.scheduledInstanceId, pdtpScheduledInstances.id))
          .where(and(
            inArray(pdtpScheduledInstances.activityId, activityIds),
            inArray(pdtpScheduledInstances.worksiteId, worksiteIds),
          )),
        loadPdtpCoverageGoals(program.id, worksiteIds, coverageIds),
      ])
  const keyOf = (activityId: string, worksiteId: string | null) => `${activityId}:${worksiteId}`
  const instancesByKey = new Map<string, OwnDateInstance[]>()
  for (const instance of instances) {
    const key = keyOf(instance.activityId, instance.worksiteId)
    const list = instancesByKey.get(key)
    if (list) list.push(instance)
    else instancesByKey.set(key, [instance])
  }
  for (const { worksiteId, activationCutoff, excludedActivityIds } of input.worksites) {
    const byActivity = new Map<string, PdtpOwnDateCells>()
    for (const activity of candidates) {
      const key = keyOf(activity.id, worksiteId)
      if (excludedActivityIds.has(activity.id)) continue
      // Por evento o a demanda y sin ocurrencias: no hay nada que llevar a la grilla.
      if (!hasOwnDates(activity.scheduleDefinition) && !instancesByKey.has(key)) continue
      byActivity.set(activity.id, buildPdtpOwnDateCells({
        program,
        activity,
        worksiteId,
        instances: instancesByKey.get(key) ?? [],
        activationCutoff,
        successorActivatedAt: input.successorActivatedAt,
        goal: goals.get(key) ?? null,
      }))
    }
    cells.set(worksiteId, byActivity)
  }
  return lookup
}
