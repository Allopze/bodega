import "server-only"

import { and, asc, eq, isNotNull } from "drizzle-orm"
import { db } from "@/db"
import { products, worksites } from "@/db/schema"
import { equipmentKindOptions, type EquipmentKindOption } from "./catalog-contract"

/**
 * Lo que necesita el formulario de equipos para ofrecer listas: las faenas
 * activas y los tipos posibles (los conocidos, los que ya tienen los equipos
 * registrados y los que declaran los servicios del catálogo).
 */
export async function loadEquipmentFormOptions(registeredKinds: Iterable<string>): Promise<{
  worksites: { id: string; name: string }[]
  kindOptions: EquipmentKindOption[]
}> {
  const [activeWorksites, serviceKinds] = await Promise.all([
    db.select({ id: worksites.id, name: worksites.name })
      .from(worksites)
      .where(eq(worksites.isActive, true))
      .orderBy(asc(worksites.name)),
    db.selectDistinct({ kind: products.equipmentKind })
      .from(products)
      .where(and(eq(products.isService, true), isNotNull(products.equipmentKind))),
  ])
  return {
    worksites: activeWorksites,
    kindOptions: equipmentKindOptions(registeredKinds, serviceKinds.map((row) => row.kind)),
  }
}
