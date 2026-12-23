import { asc, inArray, isNotNull, and, sql } from "drizzle-orm"
import { db } from "@/db"
import { fuelVehicles, tollCharges as charges, tollProfiles } from "@/db/schema"
import { nameKey } from "@/lib/mantencion/normalize"
import { addDaysToPlainDate, todayInChile } from "@/lib/utils"
import { activeLots } from "./lots"
import { misreadPlates } from "./misread-plates"
import type { categories } from "./options"

type Category = (typeof categories)[number]

/**
 * Cómo escribe cada portal las categorías del tarifario. Quedan fuera a propósito las de Puente
 * Industrial «Buses y Camiones» y «Camiones con remolque»: agrupan varias categorías de las demás
 * concesiones y no dicen cuántos ejes tiene el equipo.
 */
const billed: Record<string, Category> = {
  "motos y motonetas": "Moto",
  "autos y camionetas": "Liviano",
  "automoviles y camionetas": "Liviano",
  "autos y camionetas, c/s remolque": "Liviano",
  "autos o camionetas con remolque": "Liviano con remolque",
  "bus de 2 ejes": "Bus 2 ejes",
  "buses de 2 ejes": "Bus 2 ejes",
  "buses mas de 2 ejes": "Bus más de 2 ejes",
  "buses > 2 ejes": "Bus más de 2 ejes",
  "camion de 2 ejes": "Camión 2 ejes",
  "camiones de 2 ejes": "Camión 2 ejes",
  "camiones dos ejes y maquinarias": "Camión 2 ejes",
  "camiones mas de 2 ejes": "Camión más de 2 ejes",
  "camiones mas de dos ejes": "Camión más de 2 ejes",
  "camiones > 2 ejes": "Camión más de 2 ejes",
}
export const billedCategory = (label: string): Category | null => billed[nameKey(label)] ?? null

const MIN_CHARGES = 5
const MIN_SHARE = 0.9

export type ProfileSuggestion = {
  vehicleId: string
  plate: string
  category: Category
  matches: number
  total: number
  since: string
  /** Cobrado casi siempre igual: se puede registrar sin mirar caso a caso. */
  clear: boolean
  breakdown: { category: Category; count: number }[]
}

/** Agrupa cobros por equipo y propone la categoría más cobrada. Función pura para probar el umbral. */
export function suggestFrom(
  rows: { vehicleId: string; plate: string; label: string; count: number; since: string }[],
): ProfileSuggestion[] {
  const suggestions: ProfileSuggestion[] = []
  for (const [vehicleId, own] of Map.groupBy(rows, (r) => r.vehicleId)) {
    const counts = new Map<Category, number>()
    for (const r of own) {
      const category = billedCategory(r.label)
      if (category) counts.set(category, (counts.get(category) ?? 0) + r.count)
    }
    const breakdown = [...counts].map(([category, count]) => ({ category, count })).sort((a, b) => b.count - a.count)
    const [top] = breakdown
    if (!top) continue
    const total = breakdown.reduce((s, b) => s + b.count, 0)
    suggestions.push({
      vehicleId,
      plate: own[0]!.plate,
      category: top.category,
      matches: top.count,
      total,
      since: own.map((r) => r.since).sort()[0]!,
      clear: total >= MIN_CHARGES && top.count / total >= MIN_SHARE,
      breakdown,
    })
  }
  return suggestions.sort((a, b) => a.plate.localeCompare(b.plate))
}

/** Equipos sin perfil tarifario, con la categoría en que los cobraron durante los últimos 12 meses. */
export async function suggestProfiles(today = todayInChile()): Promise<ProfileSuggestion[]> {
  const active = await activeLots(addDaysToPlainDate(today, -365).slice(0, 7), today.slice(0, 7))
  const lots = new Set([...active].map(([key, lot]) => lot.revision + "/" + key.slice(7)))
  if (!lots.size) return []
  const [rows, vehicles, profiled] = await Promise.all([
    db
      .select({
        revision: charges.revision,
        account: charges.account,
        plate: charges.plate,
        label: sql<string>`${charges.category}`,
        count: sql<number>`count(*)::int`,
        since: sql<string>`min(${charges.day})`,
      })
      .from(charges)
      .where(
        and(
          isNotNull(charges.category),
          inArray(charges.revision, [...new Set([...active.values()].map((l) => l.revision))]),
        ),
      )
      .groupBy(charges.revision, charges.account, charges.plate, charges.category),
    db.select({ id: fuelVehicles.id, plate: fuelVehicles.plate }).from(fuelVehicles).orderBy(asc(fuelVehicles.plate)),
    db.selectDistinct({ vehicleId: tollProfiles.vehicleId }).from(tollProfiles),
  ])
  const known = new Set(profiled.map((p) => p.vehicleId))
  const byPlate = Map.groupBy(vehicles, (v) => v.plate.toUpperCase().replace(/[^A-Z0-9]/g, ""))
  return suggestFrom(
    rows.flatMap((r) => {
      const [vehicle, ...others] = byPlate.get(r.plate) ?? byPlate.get(misreadPlates[r.plate] ?? "") ?? []
      if (!vehicle || others.length || known.has(vehicle.id) || !lots.has(r.revision + "/" + r.account)) return []
      return [{ vehicleId: vehicle.id, plate: vehicle.plate, label: r.label, count: r.count, since: r.since }]
    }),
  )
}
