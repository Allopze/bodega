import { and, asc, eq, inArray, isNull, sql } from "drizzle-orm"
import { db } from "@/db"
import { preventionIncidentPeople, workerPositions, workers } from "@/db/schema"

/** Una persona del padrón tal como la ofrece el selector del reporte de incidentes (INC-05). */
export interface IncidentRosterWorker {
  id: string
  worksiteId: string
  name: string
  rut: string | null
  /** Sexo del padrón (`workers.sex`); `null` = sin registrar. */
  sex: string | null
  /** Cargo vigente del padrón. */
  position: string | null
}

/**
 * Dotación activa de las faenas dadas, para el selector de «personas
 * involucradas». El padrón no guarda fecha de ingreso, así que la antigüedad no
 * se puede copiar al incidente.
 */
export async function listIncidentRoster(worksiteIds: readonly string[]): Promise<IncidentRosterWorker[]> {
  if (worksiteIds.length === 0) return []
  const rows = await db.select({
    id: workers.id,
    worksiteId: workers.worksiteId,
    firstName: workers.firstName,
    lastName: workers.lastName,
    rut: workers.rut,
    sex: workers.sex,
    positionName: workerPositions.name,
    legacyPosition: workers.position,
  }).from(workers)
    .leftJoin(workerPositions, eq(workerPositions.id, workers.positionId))
    .where(and(inArray(workers.worksiteId, [...worksiteIds]), eq(workers.isActive, true)))
    .orderBy(asc(workers.lastName), asc(workers.firstName))
  return rows.map((row) => ({
    id: row.id,
    worksiteId: row.worksiteId,
    name: `${row.firstName} ${row.lastName}`.trim(),
    rut: row.rut,
    sex: row.sex,
    position: row.positionName ?? row.legacyPosition,
  }))
}

/**
 * Personas de cada incidente sin sexo registrado (arts. 73-74 DS 44): el
 * pendiente «Registrar sexo» de la bandeja. Un incidente sin personas no cuenta
 * aquí: lo suyo es «sin persona registrada», otra cosa.
 */
export async function countIncidentPeopleWithoutSex(incidentIds: readonly string[]): Promise<Map<string, number>> {
  const result = new Map<string, number>()
  if (incidentIds.length === 0) return result
  const rows = await db.select({
    incidentId: preventionIncidentPeople.incidentId,
    missing: sql<number>`count(*)::int`,
  }).from(preventionIncidentPeople)
    .where(and(inArray(preventionIncidentPeople.incidentId, [...incidentIds]), isNull(preventionIncidentPeople.sex)))
    .groupBy(preventionIncidentPeople.incidentId)
  for (const row of rows) result.set(row.incidentId, row.missing)
  return result
}
