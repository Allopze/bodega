import { and, eq, exists, isNull, lt, or, sql } from "drizzle-orm"
import { db } from "@/db"
import { fleetGpsAlerts, fleetGpsDeviceLinks, fleetGpsLatestPositions, fleetGpsPositionHistory, fleetGpsTrips } from "@/db/schema"

export interface OnwayRetentionResult {
  deletedPoints: number
  /** Últimas posiciones (con sus coordenadas) de equipos que dejaron de reportar o fueron excluidos. */
  deletedLatestPositions: number
  purgedAlertCoordinates: number
  deletedAlerts: number
  deletedTrips: number
}

function cutoffMonths(now: Date, months: number) {
  const value = new Date(now)
  value.setUTCMonth(value.getUTCMonth() - months)
  return value.toISOString()
}

/**
 * Retención explícita: puntos y coordenadas detalladas (incluida la última
 * posición de cada dispositivo) no permanecen más de 30 días; los resúmenes y alertas existen a lo sumo 24 meses.
 */
export async function purgeOnwayRetention(now = new Date()): Promise<OnwayRetentionResult> {
  const pointCutoff = new Date(now.getTime() - 30 * 86_400_000).toISOString()
  const summaryCutoff = cutoffMonths(now, 24)
  const purgedAt = now.toISOString()
  return await db.transaction(async (tx) => {
    const deletedPoints = await tx.delete(fleetGpsPositionHistory)
      .where(lt(fleetGpsPositionHistory.occurredAt, pointCutoff)).returning({ id: fleetGpsPositionHistory.id })
    const purgedCoordinates = await tx.update(fleetGpsAlerts).set({
      latitude: null,
      longitude: null,
      coordinatesPurgedAt: purgedAt,
      updatedAt: purgedAt,
    }).where(and(
      lt(fleetGpsAlerts.occurredAt, pointCutoff),
      isNull(fleetGpsAlerts.coordinatesPurgedAt),
    )).returning({ id: fleetGpsAlerts.id })
    // FLO-2: la última posición de cada dispositivo guarda su latitud y longitud y nada la
    // purgaba: un equipo retirado de OnWay, una unidad de prueba o un dispositivo excluido
    // conservaba su última ubicación para siempre, contra la política de 30 días. Las
    // coordenadas son NOT NULL, así que se borra la fila. Lo que sigue reportando se reescribe
    // en el siguiente ciclo del sync; la lista de excluidos sale de los vínculos, no de aquí.
    const deletedLatest = await tx.delete(fleetGpsLatestPositions).where(and(
      eq(fleetGpsLatestPositions.provider, "onway"),
      or(
        lt(sql`coalesce(${fleetGpsLatestPositions.gpsReportedAt}, ${fleetGpsLatestPositions.observedAt})`, pointCutoff),
        exists(tx.select({ one: sql`1` }).from(fleetGpsDeviceLinks).where(and(
          eq(fleetGpsDeviceLinks.provider, fleetGpsLatestPositions.provider),
          eq(fleetGpsDeviceLinks.externalDeviceId, fleetGpsLatestPositions.externalDeviceId),
          eq(fleetGpsDeviceLinks.status, "excluded"),
        ))),
      ),
    )).returning({ id: fleetGpsLatestPositions.id })
    const deletedAlerts = await tx.delete(fleetGpsAlerts)
      .where(lt(fleetGpsAlerts.occurredAt, summaryCutoff)).returning({ id: fleetGpsAlerts.id })
    const deletedTrips = await tx.delete(fleetGpsTrips)
      .where(lt(fleetGpsTrips.endedAt, summaryCutoff)).returning({ id: fleetGpsTrips.id })
    return {
      deletedPoints: deletedPoints.length,
      deletedLatestPositions: deletedLatest.length,
      purgedAlertCoordinates: purgedCoordinates.length,
      deletedAlerts: deletedAlerts.length,
      deletedTrips: deletedTrips.length,
    }
  })
}
