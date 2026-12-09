/**
 * lib/services/prevention-substances.ts
 *
 * Contrato compartido de la Tanda 3 del plan normativo (Paso 0). Lo completa la
 * línea 3-E (sustancias peligrosas y lodos). `listSubstancesForPosition` arma el
 * bloque N°4 del registro de información de riesgos (art. 15 inc. 3 N°4 DS 44:
 * productos y sustancias según la HDS y el etiquetado).
 */

import { and, asc, eq } from "drizzle-orm"
import { db, type DB, type Tx } from "@/db"
import { preventionHazardousSubstances, preventionSubstancePositions } from "@/db/schema"

type Client = DB | Tx

export interface SubstanceForPosition {
  id: string
  name: string
  sdsPath: string | null
  sdsIssuedOn: string | null
  sdsVersion: string | null
  hazardClasses: string[]
  unNumber: string | null
  storage: string | null
}

/** Sustancias vigentes que usa el puesto (`worker_positions.id`), por nombre. */
export async function listSubstancesForPosition(positionId: string, client: Client = db): Promise<SubstanceForPosition[]> {
  return client
    .select({
      id:            preventionHazardousSubstances.id,
      name:          preventionHazardousSubstances.name,
      sdsPath:       preventionHazardousSubstances.sdsPath,
      sdsIssuedOn:   preventionHazardousSubstances.sdsIssuedOn,
      sdsVersion:    preventionHazardousSubstances.sdsVersion,
      hazardClasses: preventionHazardousSubstances.hazardClasses,
      unNumber:      preventionHazardousSubstances.unNumber,
      storage:       preventionHazardousSubstances.storage,
    })
    .from(preventionSubstancePositions)
    .innerJoin(preventionHazardousSubstances, eq(preventionHazardousSubstances.id, preventionSubstancePositions.substanceId))
    .where(and(
      eq(preventionSubstancePositions.workerPositionId, positionId),
      eq(preventionHazardousSubstances.status, "vigente"),
    ))
    .orderBy(asc(preventionHazardousSubstances.name))
}
