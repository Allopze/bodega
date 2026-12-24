/**
 * Lectura de la última corrida de OnWay, fuera de `onway-sync.ts`.
 *
 * Existe para que `onway-client.ts` pueda consultar la cuarentena sin importar
 * `onway-sync.ts`: ese módulo ya importa al cliente, así que la dependencia
 * inversa sería un ciclo de módulos.
 *
 * Devuelve la forma mínima que consumen las reglas puras de
 * `onway-auth-cooldown.ts`: una fila, sin estado en memoria que un reinicio
 * pueda perder.
 */

import { and, desc, eq, inArray, sql } from "drizzle-orm"
import { db } from "@/db"
import { fleetGpsSyncRuns } from "@/db/schema"
import type { OnwayRunAttempt } from "./onway-auth-cooldown"

/** Última corrida de OnWay. `undefined` si nunca corrió. */
export async function readLatestOnwayRunAttempt(): Promise<OnwayRunAttempt | undefined> {
  const [latest] = await db.select({
    startedAt: fleetGpsSyncRuns.startedAt,
    status: fleetGpsSyncRuns.status,
    errorCode: fleetGpsSyncRuns.errorCode,
  })
    .from(fleetGpsSyncRuns)
    .where(eq(fleetGpsSyncRuns.provider, "onway"))
    .orderBy(desc(fleetGpsSyncRuns.startedAt))
    .limit(1)
  return latest
}

/**
 * Corridas del cron que fallaron con alguno de estos códigos desde la última
 * lectura buena, de cualquier origen: una lectura en vivo que trajo equipos
 * también prueba que la cuenta sirve. Las fallas en vivo no suman, porque con la
 * página abierta son una por minuto y harían pasar un minuto malo por una racha.
 */
export async function countOnwayCronFailuresSinceSuccess(errorCodes: readonly string[]): Promise<number> {
  const [row] = await db.select({ count: sql<number>`count(*)::int` })
    .from(fleetGpsSyncRuns)
    .where(and(
      eq(fleetGpsSyncRuns.provider, "onway"),
      eq(fleetGpsSyncRuns.trigger, "cron"),
      eq(fleetGpsSyncRuns.status, "failed"),
      inArray(fleetGpsSyncRuns.errorCode, [...errorCodes]),
      sql`${fleetGpsSyncRuns.startedAt} > coalesce((
        select max(ok.started_at) from fleet_gps_sync_runs ok
        where ok.provider = 'onway' and ok.status in ('success', 'partial')
      ), '-infinity'::timestamptz)`,
    ))
  return row?.count ?? 0
}
