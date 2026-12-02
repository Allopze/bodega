import { and, asc, eq, inArray, isNotNull, or } from "drizzle-orm"
import { db } from "@/db"
import { fuelVehicles, worksites } from "@/db/schema"
import type { WorksiteScope } from "@/lib/auth/scope"

/**
 * Faenas del selector «Faena» de /flota: las activas del alcance y, además, las que todavía tienen equipos.
 * Una faena cerrada con equipos sin mover sigue en la flota y tiene que poder filtrarse. Una faena inactiva
 * sin equipos no aparece. Sólo cuentan las faenas del alcance de quien mira.
 */
export async function listFleetWorksiteOptions(scope: WorksiteScope): Promise<Array<{ id: string; name: string }>> {
  if (scope.mode === "none" || (scope.mode === "some" && scope.ids.length === 0)) return []
  return db.selectDistinct({ id: worksites.id, name: worksites.name })
    .from(worksites)
    .leftJoin(fuelVehicles, eq(fuelVehicles.worksiteId, worksites.id))
    .where(and(
      scope.mode === "all" ? undefined : inArray(worksites.id, scope.ids),
      or(eq(worksites.isActive, true), isNotNull(fuelVehicles.id)),
    ))
    .orderBy(asc(worksites.name))
}
