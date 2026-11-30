/** PAUTAS_PREVENTIVAS: mant_historical_schedule_checks y su detalle por ítem. */

import { eq, inArray } from "drizzle-orm"
import { mantHistoricalScheduleChecks, mantHistoricalScheduleItems } from "@/db/schema"
import { CONSOLIDATED_SHEETS, type ConsolidatedData } from "../consolidated-workbook"
import { resolveHistoricalWorksite } from "../historical-workbook"
import { type Context, addDifference, batches, emptyCounts, noteResolvedConflict, resolveEquipment, sameNumber, tallyLinks } from "./context"
import { type Client, type ScheduleItemCounts } from "./types"

type StoredSchedule = Pick<typeof mantHistoricalScheduleChecks.$inferSelect, "sourceKey" | "vehicleId" | "worksiteId" | "equipmentMatch" | "performedOn" | "compliance" | "doneCount" | "notDoneCount" | "isTest" | "mechanic" | "observations" | "itemsNotDone" | "filtersPhotoUrl" | "stickerPhotoUrl">

/* ── PAUTAS_PREVENTIVAS ──────────────────────────────────────────────────── */

export async function importScheduleChecks(tx: Client, ctx: Context, data: ConsolidatedData, parserRejected: number) {
  const sheet = CONSOLIDATED_SHEETS.scheduleChecks
  const counts = emptyCounts()
  counts.total = data.scheduleChecks.length + parserRejected
  counts.rejected = parserRejected
  const columns = {
    sourceKey: mantHistoricalScheduleChecks.sourceKey, vehicleId: mantHistoricalScheduleChecks.vehicleId, worksiteId: mantHistoricalScheduleChecks.worksiteId,
    equipmentMatch: mantHistoricalScheduleChecks.equipmentMatch, performedOn: mantHistoricalScheduleChecks.performedOn, compliance: mantHistoricalScheduleChecks.compliance,
    doneCount: mantHistoricalScheduleChecks.doneCount, notDoneCount: mantHistoricalScheduleChecks.notDoneCount, isTest: mantHistoricalScheduleChecks.isTest,
    mechanic: mantHistoricalScheduleChecks.mechanic, observations: mantHistoricalScheduleChecks.observations,
    itemsNotDone: mantHistoricalScheduleChecks.itemsNotDone, filtersPhotoUrl: mantHistoricalScheduleChecks.filtersPhotoUrl,
    stickerPhotoUrl: mantHistoricalScheduleChecks.stickerPhotoUrl,
  }
  const stored = new Map<string, StoredSchedule>()
  for (const batch of batches(data.scheduleChecks)) {
    for (const record of await tx.select(columns).from(mantHistoricalScheduleChecks).where(inArray(mantHistoricalScheduleChecks.sourceKey, batch.map((row) => row.sourceKey)))) stored.set(record.sourceKey, record)
  }
  const inserts: Array<typeof mantHistoricalScheduleChecks.$inferInsert> = []
  const updates: Array<{ sourceKey: string; set: Partial<typeof mantHistoricalScheduleChecks.$inferInsert> }> = []
  for (const row of data.scheduleChecks) {
    for (const warning of row.warnings) ctx.warnings.push({ sheet, rowNumber: row.rowNumber, recordId: null, detail: warning })
    if (row.keyCollision) ctx.warnings.push({ sheet, rowNumber: row.rowNumber, recordId: null, detail: "Otra pauta tiene la misma marca temporal, patente y pauta: se le agregó un número de orden a la clave." })
    const current = stored.get(row.sourceKey)
    if (row.isTest) counts.test++
    if (!current && row.isTest && ctx.excludeTests) {
      counts.testExcluded++
      ctx.notImported.push({ sheet, rowNumber: row.rowNumber, recordId: null, reason: "Pauta de prueba (ES_PRUEBA): no se importó porque «Excluir filas de prueba» está activo en los parámetros de Mantención.", kind: "test" })
      continue
    }
    const match = resolveEquipment(row.code, row.plate, "", ctx.vehicles)
    const worksiteId = resolveHistoricalWorksite(row.worksiteText, ctx.sites, ctx.aliases)
    if (!current) {
      counts.created++
      tallyLinks(counts, ctx, sheet, row, null, match, worksiteId, row, row.worksiteText)
      inserts.push({
        sourceKey: row.sourceKey, fingerprint: row.fingerprint, sourceFile: ctx.fileName, sourceSheet: row.sheet, sourceRow: row.rowNumber,
        submittedAt: row.submittedAt, performedOn: row.performedOn, formKind: row.formKind, scheduleLabel: row.scheduleLabel, equipmentText: row.equipmentText,
        vehicleId: match.vehicleId, equipmentMatch: match.state, worksiteText: row.worksiteText, worksiteId, reading: row.reading,
        doneCount: row.doneCount, notDoneCount: row.notDoneCount, notApplicableCount: row.notApplicableCount, compliance: row.compliance,
        mechanic: row.mechanic, observations: row.observations, itemsNotDone: row.itemsNotDone.length ? row.itemsNotDone : null,
        filtersPhotoUrl: row.filtersPhotoUrl, stickerPhotoUrl: row.stickerPhotoUrl,
        isTest: row.isTest, fields: row.fields, importedBy: ctx.userId,
      })
      continue
    }
    const set: Partial<typeof mantHistoricalScheduleChecks.$inferInsert> = {}
    const differences: string[] = []
    if (current.compliance !== null && row.compliance !== null && !sameNumber(current.compliance, row.compliance)) differences.push(`cumplimiento: guardado ${current.compliance}, el archivo trae ${row.compliance}`)
    if (current.doneCount !== row.doneCount) differences.push(`ítems realizados: guardado ${current.doneCount}, el archivo trae ${row.doneCount}`)
    if (current.notDoneCount !== row.notDoneCount) differences.push(`ítems no realizados: guardado ${current.notDoneCount}, el archivo trae ${row.notDoneCount}`)
    if (current.isTest !== row.isTest) differences.push(`prueba: guardada como ${current.isTest ? "prueba" : "pauta real"}, el archivo la trae como ${row.isTest ? "prueba" : "pauta real"}`)
    if (current.performedOn && row.performedOn && current.performedOn !== row.performedOn) differences.push(`fecha de la pauta: guardada ${current.performedOn}, el archivo trae ${row.performedOn}`)
    // Columnas nuevas (2026-11-23): se COMPLETAN si estaban vacías; si ya había un valor distinto,
    // se informa y se conserva el guardado, como el resto de la importación.
    if (!current.mechanic && row.mechanic) set.mechanic = row.mechanic
    else if (current.mechanic && row.mechanic && current.mechanic !== row.mechanic) differences.push(`mecánico: guardado «${current.mechanic}», el archivo trae «${row.mechanic}»`)
    if (!current.observations && row.observations) set.observations = row.observations
    else if (current.observations && row.observations && current.observations !== row.observations) differences.push("observaciones: el archivo trae otro texto (se conserva el guardado)")
    const storedItems = current.itemsNotDone ?? []
    if (storedItems.length === 0 && row.itemsNotDone.length > 0) set.itemsNotDone = row.itemsNotDone
    else if (storedItems.length > 0 && row.itemsNotDone.length > 0 && storedItems.join("|") !== row.itemsNotDone.join("|")) differences.push("ítems no realizados: el archivo trae otra lista (se conserva la guardada)")
    if (!current.filtersPhotoUrl && row.filtersPhotoUrl) set.filtersPhotoUrl = row.filtersPhotoUrl
    else if (current.filtersPhotoUrl && row.filtersPhotoUrl && current.filtersPhotoUrl !== row.filtersPhotoUrl) differences.push("foto de filtros: el archivo trae otro enlace (se conserva el guardado)")
    if (!current.stickerPhotoUrl && row.stickerPhotoUrl) set.stickerPhotoUrl = row.stickerPhotoUrl
    else if (current.stickerPhotoUrl && row.stickerPhotoUrl && current.stickerPhotoUrl !== row.stickerPhotoUrl) differences.push("foto del sticker: el archivo trae otro enlace (se conserva el guardado)")
    let vehicleId = current.vehicleId
    noteResolvedConflict(ctx, sheet, row.rowNumber, null, current, match)
    if (!current.vehicleId && match.vehicleId) { set.vehicleId = match.vehicleId; set.equipmentMatch = "linked"; vehicleId = match.vehicleId }
    else if (current.vehicleId && match.vehicleId && current.vehicleId !== match.vehicleId) differences.push("equipo: el vínculo guardado es otro equipo que el que resuelve el archivo (se conserva el guardado)")
    let finalWorksite = current.worksiteId
    if (!current.worksiteId && worksiteId) { set.worksiteId = worksiteId; finalWorksite = worksiteId }
    else if (current.worksiteId && worksiteId && current.worksiteId !== worksiteId) differences.push("faena: el vínculo guardado es otra faena que la que resuelve el archivo (se conserva la guardada)")
    tallyLinks(counts, ctx, sheet, row, null, { vehicleId, state: vehicleId ? "linked" : current.equipmentMatch === "conflict" ? "conflict" : "unmatched", reason: match.reason }, finalWorksite, row, row.worksiteText)
    addDifference(ctx, sheet, row.rowNumber, null, differences, counts)
    if (Object.keys(set).length) { counts.completed++; updates.push({ sourceKey: row.sourceKey, set }) } else counts.unchanged++
  }
  return {
    counts,
    write: async () => {
      for (const batch of batches(inserts)) await tx.insert(mantHistoricalScheduleChecks).values(batch)
      for (const { sourceKey, set } of updates) await tx.update(mantHistoricalScheduleChecks).set(set).where(eq(mantHistoricalScheduleChecks.sourceKey, sourceKey))
    },
  }
}

/* ── Detalle por ítem ────────────────────────────────────────────────────── */

/**
 * Detalle por ítem de PAUTAS_PREVENTIVAS. El archivo es la fuente del conjunto: si una pauta
 * viene con un detalle distinto al guardado, se reemplaza completo; si coincide, no se toca.
 * Una pauta que no se importó (por ejemplo, de prueba excluida) no recibe ítems: la FK lo
 * impediría y se informa como «omitido».
 */
export async function importScheduleItems(tx: Client, data: ConsolidatedData): Promise<ScheduleItemCounts> {
  const counts: ScheduleItemCounts = { read: data.scheduleItems.length, created: 0, replaced: 0, unchanged: 0, removed: 0, skipped: 0 }
  if (data.scheduleItems.length === 0) return counts

  const byCheck = new Map<string, typeof data.scheduleItems>()
  for (const item of data.scheduleItems) {
    const list = byCheck.get(item.checkSourceKey) ?? []
    list.push(item)
    byCheck.set(item.checkSourceKey, list)
  }
  const keys = [...byCheck.keys()]

  const existingChecks = new Set<string>()
  const storedByCheck = new Map<string, Array<{ itemName: string; result: string; sortOrder: number }>>()
  for (const batch of batches(keys)) {
    const [checks, items] = await Promise.all([
      tx.select({ sourceKey: mantHistoricalScheduleChecks.sourceKey }).from(mantHistoricalScheduleChecks)
        .where(inArray(mantHistoricalScheduleChecks.sourceKey, batch)),
      tx.select({
        checkSourceKey: mantHistoricalScheduleItems.checkSourceKey,
        itemName: mantHistoricalScheduleItems.itemName,
        result: mantHistoricalScheduleItems.result,
        sortOrder: mantHistoricalScheduleItems.sortOrder,
      }).from(mantHistoricalScheduleItems).where(inArray(mantHistoricalScheduleItems.checkSourceKey, batch)),
    ])
    for (const check of checks) existingChecks.add(check.sourceKey)
    for (const item of items) {
      const list = storedByCheck.get(item.checkSourceKey) ?? []
      list.push({ itemName: item.itemName, result: item.result, sortOrder: item.sortOrder })
      storedByCheck.set(item.checkSourceKey, list)
    }
  }

  const replaceKeys: string[] = []
  const inserts: Array<typeof mantHistoricalScheduleItems.$inferInsert> = []
  const byOrder = (a: { itemName: string; sortOrder: number }, b: { itemName: string; sortOrder: number }) =>
    a.sortOrder - b.sortOrder || a.itemName.localeCompare(b.itemName, "es")

  for (const [checkSourceKey, incomingItems] of byCheck) {
    if (!existingChecks.has(checkSourceKey)) { counts.skipped += incomingItems.length; continue }
    const incoming = [...incomingItems].sort(byOrder)
    const stored = [...(storedByCheck.get(checkSourceKey) ?? [])].sort(byOrder)
    const same = stored.length === incoming.length && stored.every((row, index) => {
      const item = incoming[index]!
      return row.itemName === item.itemName && row.result === item.result && row.sortOrder === item.sortOrder
    })
    if (same) { counts.unchanged += incoming.length; continue }
    if (stored.length === 0) counts.created += incoming.length
    else { counts.replaced += incoming.length; counts.removed += stored.length }
    replaceKeys.push(checkSourceKey)
    inserts.push(...incoming.map((item) => ({
      sourceKey: item.sourceKey,
      checkSourceKey,
      itemName: item.itemName,
      result: item.result,
      sortOrder: item.sortOrder,
    })))
  }

  for (const batch of batches(replaceKeys)) {
    await tx.delete(mantHistoricalScheduleItems).where(inArray(mantHistoricalScheduleItems.checkSourceKey, batch))
  }
  for (const batch of batches(inserts)) {
    if (batch.length > 0) await tx.insert(mantHistoricalScheduleItems).values(batch)
  }
  return counts
}
