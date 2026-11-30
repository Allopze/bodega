/** MANTENCIONES: filas nuevas, completadas y con diferencia en mant_historical_records. */

import { eq, inArray } from "drizzle-orm"
import { mantHistoricalRecords } from "@/db/schema"
import { nameKey } from "@/lib/mantencion/normalize"
import { CONSOLIDATED_SHEETS, type ConsolidatedData } from "../consolidated-workbook"
import { resolveHistoricalWorksite } from "../historical-workbook"
import { type Context, addDifference, batches, emptyCounts, noteResolvedConflict, resolveEquipment, sameList, sameNumber, tallyLinks } from "./context"
import { type Client, type SheetCounts } from "./types"

type StoredRecord = Pick<typeof mantHistoricalRecords.$inferSelect, "sourceKey" | "vehicleId" | "worksiteId" | "equipmentMatch" | "entryDate" | "exitDate" | "sourceRecordId" | "originSource" | "actionType" | "laborHours" | "downtimeDays" | "specialties" | "contractText" | "qualityNotes" | "isTest">

/* ── MANTENCIONES ────────────────────────────────────────────────────────── */

export async function importMaintenance(tx: Client, ctx: Context, data: ConsolidatedData, parserRejected: number): Promise<{ counts: SheetCounts; write: () => Promise<void> }> {
  const sheet = CONSOLIDATED_SHEETS.maintenance
  const counts = emptyCounts()
  counts.total = data.maintenance.length + parserRejected
  counts.rejected = parserRejected
  const stored = new Map<string, StoredRecord>()
  const columns = {
    sourceKey: mantHistoricalRecords.sourceKey, vehicleId: mantHistoricalRecords.vehicleId, worksiteId: mantHistoricalRecords.worksiteId,
    equipmentMatch: mantHistoricalRecords.equipmentMatch, entryDate: mantHistoricalRecords.entryDate, exitDate: mantHistoricalRecords.exitDate,
    sourceRecordId: mantHistoricalRecords.sourceRecordId, originSource: mantHistoricalRecords.originSource, actionType: mantHistoricalRecords.actionType,
    laborHours: mantHistoricalRecords.laborHours, downtimeDays: mantHistoricalRecords.downtimeDays, specialties: mantHistoricalRecords.specialties,
    contractText: mantHistoricalRecords.contractText, qualityNotes: mantHistoricalRecords.qualityNotes, isTest: mantHistoricalRecords.isTest,
  }
  for (const batch of batches(data.maintenance)) {
    const found = await tx.select(columns).from(mantHistoricalRecords).where(inArray(mantHistoricalRecords.sourceKey, batch.map((row) => row.sourceKey)))
    for (const record of found) stored.set(record.sourceKey, record)
  }
  const inserts: Array<typeof mantHistoricalRecords.$inferInsert> = []
  const updates: Array<{ sourceKey: string; set: Partial<typeof mantHistoricalRecords.$inferInsert> }> = []

  for (const row of data.maintenance) {
    const recordId = row.sourceRecordId
    if (row.isTest) counts.test++
    for (const warning of row.warnings) ctx.warnings.push({ sheet, rowNumber: row.rowNumber, recordId, detail: warning })
    const current = stored.get(row.sourceKey)

    if (!current) {
      // Lo que no es un equipo (persona, lugar, genérico) no entra: se rechaza con su motivo, sin copiar el texto.
      if ([row.code, row.originalEquipment].some((value) => value && ctx.notEquipment.has(nameKey(value)))) {
        counts.rejected++
        ctx.notImported.push({ sheet, rowNumber: row.rowNumber, recordId, reason: "No es un equipo (persona, lugar o texto genérico, según la hoja EQUIPOS).", kind: "rejected" })
        continue
      }
      if (row.isTest && ctx.excludeTests) {
        counts.testExcluded++
        ctx.notImported.push({ sheet, rowNumber: row.rowNumber, recordId, reason: "Posible prueba: no se importó porque «Excluir filas de prueba» está activo en los parámetros de Mantención.", kind: "test" })
        continue
      }
    }

    const match = resolveEquipment(row.code, row.plate, row.originalEquipment, ctx.vehicles)
    const worksiteId = resolveHistoricalWorksite(row.worksiteText, ctx.sites, ctx.aliases)

    if (!current) {
      counts.created++
      tallyLinks(counts, ctx, sheet, row, recordId, match, worksiteId, row, row.worksiteText)
      inserts.push({
        sourceKey: row.sourceKey, fingerprint: row.fingerprint, sourceFile: ctx.fileName, sourceSheet: row.sheet, sourceRow: row.rowNumber,
        submittedAt: row.submittedAt, worksiteText: row.worksiteText, worksiteId, equipmentText: row.equipmentText,
        vehicleId: match.vehicleId, equipmentMatch: match.state, orderText: row.orderText, kindText: row.kindText, readingText: row.readingText,
        description: row.description, entryDate: row.entryDate, exitDate: row.exitDate, hoursText: row.hoursText, fields: row.fields, importedBy: ctx.userId,
        sourceRecordId: row.sourceRecordId, originSource: row.originSource, actionType: row.actionType, laborHours: row.laborHours,
        downtimeDays: row.downtimeDays, specialties: row.specialties, contractText: row.contractText, qualityNotes: row.qualityNotes, isTest: row.isTest,
      })
      continue
    }

    // Ya existe: sólo se completa. Lo que no coincide se informa.
    const set: Partial<typeof mantHistoricalRecords.$inferInsert> = {}
    const differences: string[] = []
    const fill = <T,>(key: keyof StoredRecord, label: string, value: T | null, incoming: T | null, same: (a: T, b: T) => boolean, show: (v: T) => string) => {
      if (incoming === null || incoming === undefined) return
      if (value === null || value === undefined) (set as Record<string, unknown>)[key] = incoming
      else if (!same(value, incoming)) differences.push(`${label}: guardado ${show(value)}, el archivo trae ${show(incoming)}`)
    }
    const eq = <T,>(a: T, b: T) => a === b
    const text = (value: unknown) => String(value)
    const other = () => "otro valor"
    fill("sourceRecordId", "ID de registro", current.sourceRecordId, row.sourceRecordId, eq, text)
    fill("originSource", "fuente", current.originSource, row.originSource, eq, other)
    fill("actionType", "tipo de acción", current.actionType, row.actionType, eq, text)
    fill("laborHours", "horas", current.laborHours, row.laborHours, sameNumber, text)
    fill("downtimeDays", "días detenido", current.downtimeDays, row.downtimeDays, sameNumber, text)
    fill("specialties", "especialidades", current.specialties, row.specialties, (a, b) => sameList(a, b), (value) => value.join(", "))
    fill("contractText", "contrato", current.contractText, row.contractText, eq, other)
    fill("qualityNotes", "observaciones de calidad", current.qualityNotes, row.qualityNotes, eq, other)
    if (row.isTest && !current.isTest) set.isTest = true
    else if (!row.isTest && current.isTest) differences.push("posible prueba: guardada como prueba, el archivo no la marca")
    // Fechas de ingreso y salida: columnas de origen; no se corrigen, pero el consolidado trae años corregidos y conviene saberlo.
    for (const [label, stored, incoming] of [["fecha de ingreso", current.entryDate, row.entryDate], ["fecha de salida", current.exitDate, row.exitDate]] as const) {
      if (incoming && stored !== incoming) differences.push(`${label}: guardada ${stored ?? "vacía"}, el archivo trae ${incoming}`)
    }

    let vehicleId = current.vehicleId
    const equipmentMatch = current.equipmentMatch
    noteResolvedConflict(ctx, sheet, row.rowNumber, recordId, current, match)
    if (!current.vehicleId && match.vehicleId) { set.vehicleId = match.vehicleId; set.equipmentMatch = "linked"; vehicleId = match.vehicleId }
    else if (current.vehicleId && match.vehicleId && current.vehicleId !== match.vehicleId) differences.push("equipo: el vínculo guardado es otro equipo que el que resuelve el archivo (se conserva el guardado)")
    let finalWorksite = current.worksiteId
    if (!current.worksiteId && worksiteId) { set.worksiteId = worksiteId; finalWorksite = worksiteId }
    else if (current.worksiteId && worksiteId && current.worksiteId !== worksiteId) differences.push("faena: el vínculo guardado es otra faena que la que resuelve el archivo (se conserva la guardada)")

    tallyLinks(counts, ctx, sheet, row, recordId, { vehicleId, state: vehicleId ? "linked" : equipmentMatch === "conflict" ? "conflict" : "unmatched", reason: match.reason }, finalWorksite, row, row.worksiteText)
    addDifference(ctx, sheet, row.rowNumber, recordId, differences, counts)
    if (Object.keys(set).length) { counts.completed++; updates.push({ sourceKey: row.sourceKey, set }) } else counts.unchanged++
  }

  return {
    counts,
    write: async () => {
      for (const batch of batches(inserts)) await tx.insert(mantHistoricalRecords).values(batch)
      for (const { sourceKey, set } of updates) await tx.update(mantHistoricalRecords).set(set).where(eq(mantHistoricalRecords.sourceKey, sourceKey))
    },
  }
}
