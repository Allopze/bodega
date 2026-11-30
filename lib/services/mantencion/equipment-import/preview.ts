/** Vista previa: qué se crearía y qué cambiaría. No escribe nada. */

import { db } from "@/db"
import type { MantActionResult } from "../result"
import type { MantWorksiteScope } from "../fleet"
import { loadEquipmentCatalogs, loadEquipmentCurrents } from "../equipment-resolve"
import { parseEquipmentWorkbook } from "./parse"
import { planImport, summarize } from "./plan"
import { similarName } from "./similar"
import { type ImportPreview, type NewEntryMode } from "./types"

/** Vista previa: qué se crearía, qué cambiaría y qué filas traen error. No escribe nada. */
export async function previewEquipmentImport(buffer: ArrayBuffer, scope: MantWorksiteScope = "all"): Promise<MantActionResult<ImportPreview>> {
  const parsed = await parseEquipmentWorkbook(buffer)
  if (!parsed.ok) return { ok: false, message: parsed.message }
  const catalogs = await loadEquipmentCatalogs(db)
  const currents = new Map((await loadEquipmentCurrents(db)).map((item) => [item.vehicleId, item]))
  // Faenas y marcas nuevas: sólo quien ve todas las faenas puede crearlas; a los demás se les informa como error.
  const mode: NewEntryMode = scope === "all" ? "preview" : "forbid"
  const existingBrands = catalogs.brands.filter((brand) => brand.isActive).map((brand) => brand.name)
  const plan = await planImport(db, parsed.rows, { catalogs, currents, scope, newWorksites: mode, newBrands: mode })
  const summary = summarize(plan)
  const hints: Record<string, string> = {}
  for (const name of summary.newBrands) {
    const similar = similarName(name, existingBrands)
    if (similar) hints[name] = similar
  }
  if (Object.keys(hints).length) summary.newBrandHints = hints
  return { ok: true, data: { rows: plan.map((item) => item.result), summary } }
}
