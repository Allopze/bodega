/** Contexto compartido de la importación: conteos, vínculos de equipo y faena, y diferencias por fila. */

import { equipmentCodeKey, matchVehicle, plateKey, type IdentifiedVehicle } from "@/lib/mantencion/equipment-identity"
import { resolveHistoricalEquipment } from "../historical-workbook"
import { type CountedText, type NotImportedRow, type ReportRow, type SheetCounts } from "./types"

const BATCH_SIZE = 200

export const emptyCounts = (): SheetCounts => ({ total: 0, created: 0, completed: 0, unchanged: 0, withDifference: 0, rejected: 0, test: 0, testExcluded: 0, linked: 0, unmatched: 0, conflicts: 0, withoutWorksite: 0 })

/* ── Ayudas ──────────────────────────────────────────────────────────────── */

type MatchState = "linked" | "unmatched" | "conflict"

interface Resolved { vehicleId: string | null; state: MatchState; reason?: string }

export function resolveEquipment(code: string, plate: string, fallbackText: string, vehicles: readonly IdentifiedVehicle[]): Resolved {
  if (equipmentCodeKey(code)) return matchVehicle({ code, plate }, vehicles)
  if (plateKey(plate)) {
    const byPlate = matchVehicle({ plate }, vehicles)
    if (byPlate.state !== "unmatched") return byPlate
  }
  // Sin código: como el importador del formulario, con el texto original del equipo.
  if (fallbackText) {
    const legacy = resolveHistoricalEquipment(fallbackText, vehicles)
    if (legacy.state !== "unmatched") return { ...legacy, reason: legacy.state === "conflict" ? "El texto del equipo requiere revisión." : undefined }
  }
  return { vehicleId: null, state: "unmatched" }
}

export const sameNumber = (a: number, b: number) => Math.abs(a - b) < 1e-6

export const sameList = (a: readonly string[], b: readonly string[]) => a.length === b.length && a.every((value, index) => value === b[index])

export const batches = <T>(items: readonly T[]) => Array.from({ length: Math.ceil(items.length / BATCH_SIZE) }, (_, i) => items.slice(i * BATCH_SIZE, (i + 1) * BATCH_SIZE))

export interface Context {
  fileName: string
  vehicles: IdentifiedVehicle[]
  sites: Array<{ id: string; name: string }>
  aliases: Array<{ worksiteId: string; aliasKey: string }>
  excludeTests: boolean
  notEquipment: Set<string>
  userId: string
  notImported: NotImportedRow[]
  differences: ReportRow[]
  conflicts: ReportRow[]
  resolvedConflicts: ReportRow[]
  warnings: ReportRow[]
  withoutWorksite: Map<string, CountedText>
  unmatched: Map<string, CountedText>
}

function tally(map: Map<string, CountedText>, sheet: string, text: string) {
  const key = `${sheet}\n${text}`
  const entry = map.get(key)
  if (entry) entry.count++
  else map.set(key, { sheet, text, count: 1 })
}

/** Aplica el estado final de una fila a los conteos de su hoja. */
export function tallyLinks(counts: SheetCounts, ctx: Context, sheet: string, row: { rowNumber: number }, recordId: string | null, link: { vehicleId: string | null; state: MatchState; reason?: string }, worksiteId: string | null, ids: { code: string; plate: string }, worksiteText: string) {
  if (link.vehicleId) counts.linked++
  else if (link.state === "conflict") {
    counts.conflicts++
    ctx.conflicts.push({ sheet, rowNumber: row.rowNumber, recordId, detail: `${[ids.code, ids.plate].filter(Boolean).join(" / ") || "sin código ni patente"}: ${(link.reason ?? "el código y la patente no coinciden con un solo equipo").replace(/\.$/, "")}.` })
  } else {
    counts.unmatched++
    tally(ctx.unmatched, sheet, ids.code || ids.plate || "(sin código ni patente)")
  }
  if (!worksiteId) {
    counts.withoutWorksite++
    tally(ctx.withoutWorksite, sheet, worksiteText || "(vacía)")
  }
}

/** Completa un vínculo de equipo vacío; si la fila estaba en conflicto y el archivo lo resuelve, queda dicho en el informe. */
export function noteResolvedConflict(ctx: Context, sheet: string, rowNumber: number, recordId: string | null, current: { vehicleId: string | null; equipmentMatch: string }, match: { vehicleId: string | null }) {
  if (!current.vehicleId && match.vehicleId && current.equipmentMatch === "conflict") {
    ctx.resolvedConflicts.push({ sheet, rowNumber, recordId, detail: "estaba guardada como conflicto de código y patente; el consolidado la resuelve a un solo equipo y se completó el vínculo" })
  }
}

export function addDifference(ctx: Context, sheet: string, rowNumber: number, recordId: string | null, differences: string[], counts: SheetCounts) {
  if (!differences.length) return
  counts.withDifference++
  ctx.differences.push({ sheet, rowNumber, recordId, detail: differences.join("; ") })
}
