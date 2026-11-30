/** Orquestación: una transacción con candado, simulación con rollback y recordAudit. */

import { sql } from "drizzle-orm"
import { db } from "@/db"
import { fuelVehicles, worksiteAliases, worksites } from "@/db/schema"
import { recordAudit } from "@/lib/audit"
import { nanoid } from "@/lib/id"
import { matchVehicle, plateKey, type IdentifiedVehicle } from "@/lib/mantencion/equipment-identity"
import { nameKey } from "@/lib/mantencion/normalize"
import { getOperationalSettings } from "@/lib/services/system-settings"
import type { MantActor } from "../equipment-history"
import { CONSOLIDATED_SHEETS, parseConsolidatedWorkbook, type ConsolidatedData } from "../consolidated-workbook"
import type { MantActionResult } from "../result"
import { type Context } from "./context"
import { importFindings, importInspections } from "./inspections"
import { importMaintenance } from "./maintenance"
import { importScheduleChecks, importScheduleItems } from "./schedules"
import { type ConsolidatedImportOptions, type ConsolidatedReport } from "./types"

const LOCK = sql`select pg_advisory_xact_lock(hashtext('mant-historical-import'))`

export const IMPORT_ENTITY_TYPE = "mant_historical_import"

/* ── Orquestación ────────────────────────────────────────────────────────── */

class SimulationRollback extends Error {
  constructor(readonly report: ConsolidatedReport) { super("simulación: transacción deshecha") }
}

const sourceFileName = (fileName: string) => fileName.split(/[\\/]/).pop()?.slice(0, 150) || "consolidado.xlsx"

/** Equipos del consolidado que no están en la flota y patentes que no coinciden. Sólo se informa: la flota no se toca. */
function compareFleet(data: ConsolidatedData, vehicles: Array<IdentifiedVehicle>) {
  const fleetMissing: ConsolidatedReport["fleetMissing"] = []
  const plateDifferences: ConsolidatedReport["plateDifferences"] = []
  const byId = new Map(vehicles.map((vehicle) => [vehicle.id, vehicle]))
  for (const row of data.equipment) {
    if (row.notEquipment || (!row.code && !row.plate)) continue
    const match = matchVehicle({ code: row.code, plate: row.plate }, vehicles)
    if (match.state === "unmatched") fleetMissing.push({ code: row.code, plate: row.plate, type: row.type })
    else if (match.state === "conflict") plateDifferences.push({ code: row.code, filePlate: row.plate, fleetPlate: null, detail: match.reason })
    else {
      const vehicle = byId.get(match.vehicleId)
      if (vehicle && plateKey(row.plate) && plateKey(vehicle.plate) && plateKey(row.plate) !== plateKey(vehicle.plate)) {
        plateDifferences.push({ code: row.code, filePlate: row.plate, fleetPlate: vehicle.plate, detail: "La patente del consolidado no es la de la flota." })
      }
    }
  }
  return { fleetMissing, plateDifferences }
}

/**
 * Importa el consolidado. Devuelve el informe; con `apply: false` no deja nada escrito. Un archivo que
 * no es el consolidado (hoja o columna obligatoria ausente) aborta antes de abrir la transacción.
 */
export async function importConsolidated(
  actor: MantActor,
  buffer: ArrayBuffer | Uint8Array,
  fileName: string,
  options: ConsolidatedImportOptions,
): Promise<MantActionResult<ConsolidatedReport>> {
  const parsed = await parseConsolidatedWorkbook(buffer)
  if (!parsed.ok) return parsed
  const data = parsed.data
  const file = sourceFileName(fileName)
  const rejectedIn = (sheet: string) => data.rejected.filter((row) => row.sheet === sheet).length
  try {
    const report = await db.transaction(async (tx) => {
      await tx.execute(LOCK)
      const [vehicles, sites, aliases, settings] = await Promise.all([
        tx.select({ id: fuelVehicles.id, code: fuelVehicles.code, plate: fuelVehicles.plate }).from(fuelVehicles),
        tx.select({ id: worksites.id, name: worksites.name }).from(worksites),
        tx.select({ worksiteId: worksiteAliases.worksiteId, aliasKey: worksiteAliases.aliasKey }).from(worksiteAliases),
        getOperationalSettings(tx),
      ])
      const excludeTests = options.excludeTestRows ?? settings.mantencionExcludeTestRows === 1
      const ctx: Context = {
        fileName: file, vehicles, sites, aliases, excludeTests, userId: actor.userId,
        notEquipment: new Set(data.equipment.filter((row) => row.notEquipment && row.code).map((row) => nameKey(row.code))),
        notImported: data.rejected.map((row) => ({ ...row, kind: "rejected" as const })),
        differences: [], conflicts: [], resolvedConflicts: [], warnings: [], withoutWorksite: new Map(), unmatched: new Map(),
      }
      // Las inspecciones van antes que sus hallazgos (clave foránea).
      const maintenance = await importMaintenance(tx, ctx, data, rejectedIn(CONSOLIDATED_SHEETS.maintenance))
      const inspections = await importInspections(tx, ctx, data, rejectedIn(CONSOLIDATED_SHEETS.inspections))
      const findings = await importFindings(tx, ctx, data, rejectedIn(CONSOLIDATED_SHEETS.findings))
      const scheduleChecks = await importScheduleChecks(tx, ctx, data, rejectedIn(CONSOLIDATED_SHEETS.scheduleChecks))
      await maintenance.write()
      await inspections.write()
      await findings.write()
      await scheduleChecks.write()
      const scheduleItemCounts = await importScheduleItems(tx, data)

      const sheetCounts = { maintenance: maintenance.counts, inspections: inspections.counts, findings: findings.counts, scheduleChecks: scheduleChecks.counts }
      const changed = Object.values(sheetCounts).some((counts) => counts.created || counts.completed)
        || scheduleItemCounts.created > 0 || scheduleItemCounts.replaced > 0
      const fleet = compareFleet(data, vehicles)
      const result: ConsolidatedReport = {
        fileName: file, applied: options.apply, excludeTestRows: excludeTests, sheets: sheetCounts, scheduleItems: scheduleItemCounts,
        notImported: ctx.notImported, differences: ctx.differences, conflicts: ctx.conflicts, resolvedConflicts: ctx.resolvedConflicts, warnings: ctx.warnings,
        withoutWorksite: [...ctx.withoutWorksite.values()].sort((a, b) => b.count - a.count || a.text.localeCompare(b.text)),
        unmatchedEquipment: [...ctx.unmatched.values()].sort((a, b) => b.count - a.count || a.text.localeCompare(b.text)),
        fleetMissing: fleet.fleetMissing, plateDifferences: fleet.plateDifferences, quality: data.quality, notes: data.notes,
      }
      if (changed) {
        await recordAudit({
          userId: actor.userId, userEmail: actor.email ?? undefined, action: "create", entityType: IMPORT_ENTITY_TYPE, entityId: nanoid(),
          newState: { source: "consolidado", fileName: file, simulation: !options.apply, sheets: sheetCounts },
        }, tx)
      }
      if (!options.apply) throw new SimulationRollback(result)
      return result
    })
    return { ok: true, data: report }
  } catch (error) {
    if (error instanceof SimulationRollback) return { ok: true, data: error.report }
    throw error
  }
}
