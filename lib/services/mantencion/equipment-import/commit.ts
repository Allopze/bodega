/** Confirmación: vuelve a validar el archivo y escribe las filas válidas en una sola transacción. */

import { sql } from "drizzle-orm"
import { db } from "@/db"
import { recordAudit } from "@/lib/audit"
import { nanoid } from "@/lib/id"
import { cleanName } from "@/lib/mantencion/normalize"
import type { MantActionResult } from "../result"
import { actorEquipmentScope } from "../access"
import { applyCreate, applyUpdate } from "../equipment"
import { type MantActor } from "../equipment-history"
import { loadEquipmentCatalogs, loadEquipmentCurrents } from "../equipment-resolve"
import { ensureCatalogEntry } from "../catalogs"
import { resolveOrCreateWorksite } from "../worksites"
import { parseEquipmentWorkbook } from "./parse"
import { planImport, summarize } from "./plan"
import { type ImportSummary } from "./types"

// Candado de la confirmación, con clave propia (no la de la importación histórica): dos confirmaciones de la
// planilla se serializan y la segunda lee lo que escribió la primera. Se toma al inicio de la transacción.
const LOCK = sql`select pg_advisory_xact_lock(hashtext('mant-equipment-import'))`

/** Confirma la importación: vuelve a validar el archivo y escribe las filas válidas en una sola transacción. */
export interface CommitImportOptions {
  /** La persona marcó «Crear estas faenas» en la vista previa. */
  allowNewWorksites?: boolean
  /** La persona marcó «Crear estas marcas» en la vista previa. */
  allowNewBrands?: boolean
}

export async function commitEquipmentImport(
  actor: MantActor,
  buffer: ArrayBuffer,
  fileName: string,
  options: CommitImportOptions = {},
): Promise<MantActionResult<ImportSummary>> {
  const parsed = await parseEquipmentWorkbook(buffer)
  if (!parsed.ok) return { ok: false, message: parsed.message }
  const scope = actorEquipmentScope(actor)
  return db.transaction(async (tx) => {
    await tx.execute(LOCK)
    const catalogs = await loadEquipmentCatalogs(tx)
    const currents = new Map((await loadEquipmentCurrents(tx)).map((item) => [item.vehicleId, item]))
    const createdWorksites: string[] = []
    const createdBrands: string[] = []
    // Sólo quien ve todas las faenas puede crear faenas o marcas, y sólo si marcó la casilla.
    const canCreate = scope === "all"
    const plan = await planImport(tx, parsed.rows, {
      catalogs, currents, scope,
      newWorksites: canCreate && options.allowNewWorksites ? "create" : "forbid",
      newBrands: canCreate && options.allowNewBrands ? "create" : "forbid",
      createWorksite: async (name) => {
        const worksite = await resolveOrCreateWorksite(tx, { typedName: name, actor: { userId: actor.userId, email: actor.email } })
        if (worksite.created) createdWorksites.push(worksite.name)
        return worksite
      },
      createBrand: async (name) => {
        const brand = await ensureCatalogEntry(tx, "brands", name)
        if (brand.created) createdBrands.push(cleanName(name))
        return { id: brand.id, name: cleanName(name) }
      },
    })
    for (const item of plan) {
      if (item.kind === "create" || item.kind === "incorporate") await applyCreate(tx, actor, item.resolved, item.incorporate, "import")
      else if (item.kind === "update") await applyUpdate(tx, actor, item.current, item.resolved, "import")
    }
    const summary = summarize(plan)
    // Las faenas se crearon durante la validación: se informan las creadas, ya no las pendientes.
    summary.newWorksites = createdWorksites
    summary.newBrands = createdBrands
    summary.errorRows = plan.filter((item) => item.kind === "error").map((item) => item.result)
    const written = summary.created + summary.incorporated + summary.updated
    if (written > 0) {
      await recordAudit({
        userId: actor.userId, userEmail: actor.email ?? undefined, action: "create",
        entityType: "mant_equipment_import", entityId: nanoid(),
        newState: { fileName: cleanName(fileName).slice(0, 120), ...summary, errorRows: undefined },
      }, tx)
    }
    const parts = [
      summary.created ? `${summary.created} ${summary.created === 1 ? "equipo creado" : "equipos creados"}` : "",
      summary.incorporated ? `${summary.incorporated} incorporados desde la flota` : "",
      summary.updated ? `${summary.updated} ${summary.updated === 1 ? "actualizado" : "actualizados"}` : "",
      summary.unchanged ? `${summary.unchanged} sin cambios` : "",
      summary.skipped ? `${summary.skipped} no aplican` : "",
      summary.errors ? `${summary.errors} con error (no se importaron)` : "",
    ].filter(Boolean)
    return { ok: true as const, data: summary, message: parts.length ? parts.join(" · ") : "No había filas para importar." }
  })
}
