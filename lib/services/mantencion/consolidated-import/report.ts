/** Informe en Markdown de la importación del consolidado. */

import { todayInChile } from "@/lib/utils"
import { CONSOLIDATED_SHEETS } from "../consolidated-workbook"
import { type ConsolidatedReport } from "./types"

/* ── Informe ─────────────────────────────────────────────────────────────── */

const SHEET_LABELS: Record<keyof ConsolidatedReport["sheets"], string> = {
  maintenance: CONSOLIDATED_SHEETS.maintenance, inspections: CONSOLIDATED_SHEETS.inspections,
  findings: CONSOLIDATED_SHEETS.findings, scheduleChecks: CONSOLIDATED_SHEETS.scheduleChecks,
}

const LIST_LIMIT = 200

const cell = (value: string | number | null) => String(value ?? "").replace(/\|/g, "/").replace(/\s+/g, " ").trim()

function list(lines: string[], rows: string[], empty: string): void {
  if (!rows.length) { lines.push(empty, ""); return }
  lines.push(...rows.slice(0, LIST_LIMIT).map((row) => `- ${row}`))
  if (rows.length > LIST_LIMIT) lines.push(`- … y ${rows.length - LIST_LIMIT} más (${rows.length} en total).`)
  lines.push("")
}

/** Informe en Markdown. Sin correos ni nombres de personas: sólo hojas, filas, IDs del consolidado, códigos y patentes. */
export function formatConsolidatedReport(report: ConsolidatedReport): string {
  const lines: string[] = []
  lines.push(`# Informe de importación del consolidado`, "")
  lines.push(`- Archivo: ${cell(report.fileName)}`)
  lines.push(`- Modo: ${report.applied ? "**aplicado** (los cambios quedaron guardados)" : "**simulación** (no se guardó nada: la transacción se deshizo)"}`)
  lines.push(`- Fecha del informe: ${todayInChile()}`)
  lines.push(`- Filas de prueba: ${report.excludeTestRows ? "se excluyen (parámetro activo)" : "se importan marcadas como prueba"}`, "")

  lines.push("## Conteos por hoja", "")
  lines.push("| Hoja | Filas | Nuevas | Completadas | Sin cambios | Con diferencia | Rechazadas | De prueba | Prueba excluida |")
  lines.push("|---|---:|---:|---:|---:|---:|---:|---:|---:|")
  for (const key of Object.keys(SHEET_LABELS) as Array<keyof typeof SHEET_LABELS>) {
    const c = report.sheets[key]
    lines.push(`| ${SHEET_LABELS[key]} | ${c.total} | ${c.created} | ${c.completed} | ${c.unchanged} | ${c.withDifference} | ${c.rejected} | ${c.test} | ${c.testExcluded} |`)
  }
  lines.push("", "«Completadas» son filas que ya existían y recibieron una columna nueva o un vínculo vacío; «Con diferencia» se informan abajo y no se cambian.", "")

  const items = report.scheduleItems
  lines.push("## Detalle por ítem de las pautas", "")
  lines.push(`- Ítems leídos: ${items.read}`)
  lines.push(`- Insertados en pautas sin detalle previo: ${items.created}`)
  lines.push(`- Reemplazados (pauta con detalle previo distinto): ${items.replaced}`)
  lines.push(`- Sin cambios: ${items.unchanged}`)
  lines.push(`- Quitados porque ya no vienen en el archivo: ${items.removed}`)
  lines.push(`- Omitidos porque su pauta no se importó: ${items.skipped}`, "")

  lines.push("## Equipo y faena", "")
  lines.push("| Hoja | Con equipo vinculado | Sin equipo | Código y patente en conflicto | Sin faena |")
  lines.push("|---|---:|---:|---:|---:|")
  for (const key of ["maintenance", "inspections", "scheduleChecks"] as const) {
    const c = report.sheets[key]
    lines.push(`| ${SHEET_LABELS[key]} | ${c.linked} | ${c.unmatched} | ${c.conflicts} | ${c.withoutWorksite} |`)
  }
  lines.push("")

  lines.push("## Sin faena, por texto de origen", "")
  list(lines, report.withoutWorksite.map((row) => `${row.sheet}: «${cell(row.text)}» (${row.count})`), "Todas las filas resolvieron su faena.")
  lines.push("## Sin equipo, por código o patente", "")
  list(lines, report.unmatchedEquipment.map((row) => `${row.sheet}: ${cell(row.text)} (${row.count})`), "Todas las filas resolvieron su equipo o están en conflicto.")
  lines.push("## Código y patente en conflicto", "")
  list(lines, report.conflicts.map((row) => `${row.sheet}, fila ${row.rowNumber}${row.recordId ? ` (${row.recordId})` : ""}: ${cell(row.detail)}`), "Ninguna fila en conflicto.")

  lines.push(`## Conflictos resueltos por el consolidado (${report.resolvedConflicts.length})`, "")
  list(lines, report.resolvedConflicts.map((row) => `${row.sheet}, fila ${row.rowNumber}${row.recordId ? ` (${row.recordId})` : ""}: ${cell(row.detail)}`), "Ninguna.")

  lines.push("## Equipos del consolidado que no están en la flota", "")
  list(lines, report.fleetMissing.map((row) => `${cell(row.code) || "sin código"} · ${row.plate ? `patente ${cell(row.plate)}` : "sin patente"}${row.type ? ` · ${cell(row.type)}` : ""}`), "Todos los equipos del consolidado están en la flota.")
  lines.push("## Diferencias de patente", "")
  list(lines, report.plateDifferences.map((row) => `${cell(row.code)}: consolidado ${cell(row.filePlate) || "sin patente"}${row.fleetPlate ? `, flota ${cell(row.fleetPlate)}` : ""} (${cell(row.detail)})`), "Ninguna diferencia de patente.")

  const rejected = report.notImported.filter((row) => row.kind === "rejected")
  const tests = report.notImported.filter((row) => row.kind === "test")
  lines.push(`## Filas rechazadas (${rejected.length})`, "")
  list(lines, rejected.map((row) => `${row.sheet}, fila ${row.rowNumber}${row.recordId ? ` (${row.recordId})` : ""}: ${cell(row.reason)}`), "Ninguna fila rechazada.")
  lines.push(`## Filas de prueba que no se importaron (${tests.length})`, "")
  list(lines, tests.map((row) => `${row.sheet}, fila ${row.rowNumber}${row.recordId ? ` (${row.recordId})` : ""}: ${cell(row.reason)}`), "Ninguna.")

  lines.push(`## Filas con diferencias respecto de lo ya cargado (${report.differences.length})`, "")
  list(lines, report.differences.map((row) => `${row.sheet}, fila ${row.rowNumber}${row.recordId ? ` (${row.recordId})` : ""}: ${cell(row.detail)}`), "Ninguna: lo que ya estaba cargado coincide con el archivo.")
  lines.push(`## Avisos de lectura (${report.warnings.length})`, "")
  list(lines, report.warnings.map((row) => `${row.sheet}, fila ${row.rowNumber}${row.recordId ? ` (${row.recordId})` : ""}: ${cell(row.detail)}`), "Sin avisos.")
  if (report.notes.length) { lines.push("## Notas", ""); list(lines, report.notes.map(cell), "") }

  lines.push("## Resumen de CALIDAD_DATOS", "")
  list(lines, report.quality.map((row) => `${cell(row.source)}: ${cell(row.problem)}${row.count !== null ? ` (${row.count})` : ""}`), "El archivo no trae la hoja CALIDAD_DATOS.")
  return lines.join("\n")
}
