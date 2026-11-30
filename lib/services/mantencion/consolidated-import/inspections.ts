/** INSPECCIONES y HALLAZGOS_INSPECCION: mant_historical_inspections y mant_historical_findings. */

import { eq, inArray } from "drizzle-orm"
import { mantHistoricalFindings, mantHistoricalInspections } from "@/db/schema"
import { CONSOLIDATED_SHEETS, type ConsolidatedData } from "../consolidated-workbook"
import { resolveHistoricalWorksite } from "../historical-workbook"
import { type Context, addDifference, batches, emptyCounts, noteResolvedConflict, resolveEquipment, sameNumber, tallyLinks } from "./context"
import { type Client } from "./types"

type StoredInspection = Pick<typeof mantHistoricalInspections.$inferSelect, "sourceKey" | "vehicleId" | "worksiteId" | "equipmentMatch" | "inspectionDate" | "reading" | "goodCount" | "regularCount" | "badCount" | "missingCount" | "notApplicableCount">

/* ── INSPECCIONES y HALLAZGOS ────────────────────────────────────────────── */

export async function importInspections(tx: Client, ctx: Context, data: ConsolidatedData, parserRejected: number) {
  const sheet = CONSOLIDATED_SHEETS.inspections
  const counts = emptyCounts()
  counts.total = data.inspections.length + parserRejected
  counts.rejected = parserRejected
  const columns = {
    sourceKey: mantHistoricalInspections.sourceKey, vehicleId: mantHistoricalInspections.vehicleId, worksiteId: mantHistoricalInspections.worksiteId,
    equipmentMatch: mantHistoricalInspections.equipmentMatch, inspectionDate: mantHistoricalInspections.inspectionDate, reading: mantHistoricalInspections.reading,
    goodCount: mantHistoricalInspections.goodCount, regularCount: mantHistoricalInspections.regularCount, badCount: mantHistoricalInspections.badCount,
    missingCount: mantHistoricalInspections.missingCount, notApplicableCount: mantHistoricalInspections.notApplicableCount,
  }
  const stored = new Map<string, StoredInspection>()
  for (const batch of batches(data.inspections)) {
    for (const record of await tx.select(columns).from(mantHistoricalInspections).where(inArray(mantHistoricalInspections.sourceKey, batch.map((row) => row.sourceKey)))) stored.set(record.sourceKey, record)
  }
  const inserts: Array<typeof mantHistoricalInspections.$inferInsert> = []
  const updates: Array<{ sourceKey: string; set: Partial<typeof mantHistoricalInspections.$inferInsert> }> = []
  for (const row of data.inspections) {
    const recordId = row.sourceRecordId
    for (const warning of row.warnings) ctx.warnings.push({ sheet, rowNumber: row.rowNumber, recordId, detail: warning })
    if (row.keyCollision) ctx.warnings.push({ sheet, rowNumber: row.rowNumber, recordId, detail: "Otra fila tiene la misma marca temporal, formulario, unidad y patente: se le agregó un número de orden a la clave." })
    const match = resolveEquipment(row.code, row.plate, "", ctx.vehicles)
    const worksiteId = resolveHistoricalWorksite(row.worksiteText, ctx.sites, ctx.aliases)
    const current = stored.get(row.sourceKey)
    if (!current) {
      counts.created++
      tallyLinks(counts, ctx, sheet, row, recordId, match, worksiteId, row, row.worksiteText)
      inserts.push({
        sourceKey: row.sourceKey, fingerprint: row.fingerprint, sourceFile: ctx.fileName, sourceSheet: row.sheet, sourceRow: row.rowNumber,
        sourceRecordId: row.sourceRecordId, submittedAt: row.submittedAt, inspectionDate: row.inspectionDate, formKind: row.formKind, unitKind: row.unitKind,
        equipmentText: row.equipmentText, vehicleId: match.vehicleId, equipmentMatch: match.state, worksiteText: row.worksiteText, worksiteId,
        reading: row.reading, goodCount: row.goodCount, regularCount: row.regularCount, badCount: row.badCount, missingCount: row.missingCount,
        notApplicableCount: row.notApplicableCount, fields: row.fields, importedBy: ctx.userId,
      })
      continue
    }
    const set: Partial<typeof mantHistoricalInspections.$inferInsert> = {}
    const differences: string[] = []
    const compare = (label: string, stored: number | string | null, incoming: number | string | null) => {
      if (incoming === null || stored === null) return
      if (typeof stored === "number" && typeof incoming === "number" ? !sameNumber(stored, incoming) : stored !== incoming) differences.push(`${label}: guardado ${stored}, el archivo trae ${incoming}`)
    }
    compare("día inspeccionado", current.inspectionDate, row.inspectionDate)
    compare("kilometraje", current.reading, row.reading)
    compare("ítems en buen estado", current.goodCount, row.goodCount)
    compare("ítems regulares", current.regularCount, row.regularCount)
    compare("ítems en mal estado", current.badCount, row.badCount)
    compare("ítems que no tiene", current.missingCount, row.missingCount)
    compare("ítems que no aplican", current.notApplicableCount, row.notApplicableCount)
    let vehicleId = current.vehicleId
    noteResolvedConflict(ctx, sheet, row.rowNumber, recordId, current, match)
    if (!current.vehicleId && match.vehicleId) { set.vehicleId = match.vehicleId; set.equipmentMatch = "linked"; vehicleId = match.vehicleId }
    else if (current.vehicleId && match.vehicleId && current.vehicleId !== match.vehicleId) differences.push("equipo: el vínculo guardado es otro equipo que el que resuelve el archivo (se conserva el guardado)")
    let finalWorksite = current.worksiteId
    if (!current.worksiteId && worksiteId) { set.worksiteId = worksiteId; finalWorksite = worksiteId }
    else if (current.worksiteId && worksiteId && current.worksiteId !== worksiteId) differences.push("faena: el vínculo guardado es otra faena que la que resuelve el archivo (se conserva la guardada)")
    tallyLinks(counts, ctx, sheet, row, recordId, { vehicleId, state: vehicleId ? "linked" : current.equipmentMatch === "conflict" ? "conflict" : "unmatched", reason: match.reason }, finalWorksite, row, row.worksiteText)
    addDifference(ctx, sheet, row.rowNumber, recordId, differences, counts)
    if (Object.keys(set).length) { counts.completed++; updates.push({ sourceKey: row.sourceKey, set }) } else counts.unchanged++
  }
  return {
    counts,
    write: async () => {
      for (const batch of batches(inserts)) await tx.insert(mantHistoricalInspections).values(batch)
      for (const { sourceKey, set } of updates) await tx.update(mantHistoricalInspections).set(set).where(eq(mantHistoricalInspections.sourceKey, sourceKey))
    },
  }
}

export async function importFindings(tx: Client, ctx: Context, data: ConsolidatedData, parserRejected: number) {
  const sheet = CONSOLIDATED_SHEETS.findings
  const counts = emptyCounts()
  counts.total = data.findings.length + parserRejected
  counts.rejected = parserRejected
  const stored = new Map<string, { sourceKey: string; inspectionSourceKey: string; foundOn: string; condition: string }>()
  for (const batch of batches(data.findings)) {
    for (const record of await tx.select({ sourceKey: mantHistoricalFindings.sourceKey, inspectionSourceKey: mantHistoricalFindings.inspectionSourceKey, foundOn: mantHistoricalFindings.foundOn, condition: mantHistoricalFindings.condition })
      .from(mantHistoricalFindings).where(inArray(mantHistoricalFindings.sourceKey, batch.map((row) => row.sourceKey)))) stored.set(record.sourceKey, record)
  }
  const inserts: Array<typeof mantHistoricalFindings.$inferInsert> = []
  for (const row of data.findings) {
    if (row.keyCollision) ctx.warnings.push({ sheet, rowNumber: row.rowNumber, recordId: null, detail: "El ítem se repite en la misma inspección: se agregó la fila con un número de orden." })
    const current = stored.get(row.sourceKey)
    if (!current) {
      counts.created++
      inserts.push({ sourceKey: row.sourceKey, inspectionSourceKey: row.inspectionSourceKey, sourceRow: row.rowNumber, foundOn: row.foundOn, section: row.section, item: row.item, condition: row.condition })
      continue
    }
    const differences: string[] = []
    if (current.condition !== row.condition) differences.push(`estado: guardado ${current.condition}, el archivo trae ${row.condition}`)
    if (current.foundOn !== row.foundOn) differences.push(`día: guardado ${current.foundOn}, el archivo trae ${row.foundOn}`)
    if (current.inspectionSourceKey !== row.inspectionSourceKey) differences.push("inspección: la fila guardada pertenece a otra inspección")
    addDifference(ctx, sheet, row.rowNumber, null, differences, counts)
    counts.unchanged++
  }
  return { counts, write: async () => { for (const batch of batches(inserts)) await tx.insert(mantHistoricalFindings).values(batch) } }
}
