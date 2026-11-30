/**
 * Cumplimiento de las pautas importadas de los formularios (R5): sólo las anteriores al corte. Lo rotula el Panel con su
 * último día contado (`FORMS_LAST_COUNTED_DATE`, UI-PAN-21). No es el semáforo nativo del equipo.
 */
import { and, eq, sql } from "drizzle-orm"
import { db } from "@/db"
import { mantHistoricalScheduleChecks } from "@/db/schema"
import { worksiteScopeSqlFor } from "@/lib/auth/scope"
import { FORMS_CUTOVER_DATE, FORMS_LAST_COUNTED_DATE } from "@/lib/mantencion/forms-cutover"
import { equipmentScope, type MantViewer } from "../access"
import type { MaintenanceWorkQuery } from "./common"

export interface ScheduleComplianceStats {
  /** Pautas importadas del período (sin las de prueba y desde el corte, no). */
  checks: number
  /** De ellas, las que traen % de cumplimiento. */
  withCompliance: number
  /** Promedio de `compliance`, 0–100; `null` sin pautas con cumplimiento. */
  averagePercent: number | null
  /**
   * Último día que cuentan los formularios (`FORMS_LAST_COUNTED_DATE`), sólo si el período llega al corte. Así la cifra
   * se rotula «sólo formularios, hasta el …» (UI-PAN-21). `null` si el período termina antes del corte.
   */
  countedUntil: string | null
}

const SCHEDULE_DATE = sql<string>`coalesce(${mantHistoricalScheduleChecks.performedOn}, left(${mantHistoricalScheduleChecks.submittedAt}, 10))`

/**
 * Promedio de `compliance` de las pautas preventivas importadas (checklist de los formularios), sin las filas
 * de prueba. NO es el semáforo nativo del equipo (ese sale de lecturas y pautas de la plataforma): el Panel
 * rotula cada uno con su origen.
 *
 * Aplica el mismo corte que la pestaña Preventivo (`looker/preventive-checks.ts`): desde el 01-12-2026 las pautas
 * de formularios ya no cuentan, así que «Hoy» y «Preventivo» no dan dos cifras distintas (UI-PAN-21).
 */
export async function loadScheduleCompliance(viewer: MantViewer, query: MaintenanceWorkQuery): Promise<ScheduleComplianceStats> {
  const [row] = await db.select({
    checks: sql<number>`count(*)::int`,
    withCompliance: sql<number>`(count(${mantHistoricalScheduleChecks.compliance}))::int`,
    average: sql<number | null>`avg(${mantHistoricalScheduleChecks.compliance})::float8`,
  })
    .from(mantHistoricalScheduleChecks)
    .where(and(
      eq(mantHistoricalScheduleChecks.isTest, false),
      sql`${SCHEDULE_DATE} >= ${query.from} AND ${SCHEDULE_DATE} <= ${query.to}`,
      sql`${SCHEDULE_DATE} < ${FORMS_CUTOVER_DATE}`,
      worksiteScopeSqlFor(equipmentScope(viewer), mantHistoricalScheduleChecks.worksiteId, query.worksiteId),
      query.vehicleId ? eq(mantHistoricalScheduleChecks.vehicleId, query.vehicleId) : undefined,
    ))
  const average = row?.average
  return {
    checks: Number(row?.checks ?? 0),
    withCompliance: Number(row?.withCompliance ?? 0),
    averagePercent: average === null || average === undefined ? null : Math.round(Number(average) * 1000) / 10,
    // Sólo si el período llega al corte: así la cifra sale rotulada «sólo formularios, hasta el …». Sin corte no hay rótulo.
    countedUntil: query.to >= FORMS_CUTOVER_DATE ? FORMS_LAST_COUNTED_DATE : null,
  }
}
