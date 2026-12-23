"use server"

import type { Workbook } from "exceljs"
import type { Session } from "next-auth"
import { z } from "zod"
import type { ExportActionResult } from "@/components/ui/export-button"
import { recordAudit } from "@/lib/audit"
import { can, guardPermission } from "@/lib/auth/can"
import { serviceWorksiteScope } from "@/lib/auth/scope"
import { groupBy, pick, type CostData } from "@/lib/fleet/tolls/cost-view"
import { monthCosts } from "@/lib/fleet/tolls/costs"
import { isMonth, monthRange } from "@/lib/fleet/tolls/months"
import { filterSchema, report, summary, type Filters } from "@/lib/fleet/tolls/report"
import { nanoid } from "@/lib/id"
import { xlsxToBase64 } from "@/lib/reports/export-module/excel-builder"
import { addExportMetadataSheet } from "@/lib/reports/export-metadata"
import { isRouteOperational } from "@/lib/services/module-toggles"

async function guardExport(path: string): Promise<{ session: Session; error: null } | { session: null; error: ExportActionResult }> {
  const { session, error } = await guardPermission("peajes:export", path)
  if (error) return { session: null, error }
  if (!can(session, "peajes:view") || !(await isRouteOperational(path)))
    return { session: null, error: { ok: false, message: "No puedes exportar los peajes." } }
  return { session, error: null }
}

type Cell = string | number | null
/** Los rótulos que terminan en CLP llevan formato de pesos. */
function addSheet(book: Workbook, name: string, headers: string[], rows: Cell[][]) {
  const sheet = book.addWorksheet(name)
  sheet.columns = headers.map((header) => ({ header, width: 23, ...(header.endsWith("CLP") && { style: { numFmt: '"$"#,##0' } }) }))
  sheet.addRows(rows)
  sheet.getRow(1).font = { bold: true }
  sheet.views = [{ state: "frozen", ySplit: 1 }]
  sheet.autoFilter = { from: { row: 1, column: 1 }, to: { row: 1, column: headers.length } }
}

async function finish(book: Workbook, session: Session, filename: string, entityType: string, context: { filters: object; rowCount: number; from: string; to: string; notes?: string[] }): Promise<ExportActionResult> {
  await addExportMetadataSheet(book, session, context)
  const base64 = await xlsxToBase64(book)
  await recordAudit({
    userId: session.user.id,
    action: "export",
    entityType,
    entityId: nanoid(),
    newState: { filters: context.filters, rowCount: context.rowCount },
  })
  return { ok: true, data: { base64, filename } }
}

const costSchema = z.object({ month: z.string().refine(isMonth), faena: z.string() })

/** El Panel en Excel: las mismas filas de la pantalla, de todas las faenas visibles o de la elegida. */
export async function exportCosts(filters: { month: string; faena: string }): Promise<ExportActionResult> {
  const { session, error } = await guardExport("/peajes")
  if (error) return error
  const parsed = costSchema.safeParse(filters)
  if (!parsed.success) return { ok: false, message: "Selecciona un mes." }
  const { month, faena } = parsed.data
  const { data, notes } = await monthCosts(serviceWorksiteScope(session), month)
  const site = faena ? data.sites.findIndex((s) => s.id === faena) : -1
  if (faena && site < 0) return { ok: false, message: "Esa faena no tiene cobros en el mes elegido." }
  const rows = pick(data, site < 0 ? null : site)
  if (!rows.length) return { ok: false, message: "No hay cobros que exportar en ese mes." }

  const Excel = await import("exceljs")
  const book = new Excel.Workbook()
  const day = (n: number) => `${month}-${String(n).padStart(2, "0")}`
  const operator = (row: CostData["rows"][number]) => data.plazas[row[2]]!.operator
  const operators = groupBy(rows, operator).map((g) => g.key)
  const matrix = new Map(groupBy(rows, (row) => row[0] * data.operators.length + operator(row)).map((g) => [g.key, g.amount]))
  addSheet(book, "Faenas", ["Faena", ...operators.map((key) => data.operators[key]! + " CLP"), "Pasadas", "Total CLP"],
    groupBy(rows, (row) => row[0]).map((g) => [
      data.sites[g.key]!.name,
      ...operators.map((key) => matrix.get(g.key * data.operators.length + key) ?? 0),
      g.passes,
      g.amount,
    ]))
  addSheet(book, "Vehículos", ["Patente", "Código", "Vehículo", "Pasadas", "Gasto CLP"],
    groupBy(rows, (row) => row[1]).map((g) => {
      const v = data.vehicles[g.key]!
      return [v.plate, v.code, v.detail, g.passes, g.amount]
    }))
  addSheet(book, "Plazas", ["Plaza", "Autopista", "Pasadas", "Gasto CLP"],
    groupBy(rows, (row) => row[2]).map((g) => [data.plazas[g.key]!.name, data.operators[data.plazas[g.key]!.operator]!, g.passes, g.amount]))
  addSheet(book, "Días", ["Fecha", "Pasadas", "Gasto CLP"],
    groupBy(rows, (row) => row[3]).sort((a, b) => a.key - b.key).map((g) => [day(g.key), g.passes, g.amount]))
  addSheet(book, "Detalle", ["Fecha", "Faena", "Patente", "Código", "Autopista", "Plaza", "Pasadas", "Gasto CLP"],
    [...rows].sort((a, b) => a[3] - b[3] || a[0] - b[0]).map((row) => {
      const v = data.vehicles[row[1]]!
      return [day(row[3]), data.sites[row[0]]!.name, v.plate, v.code, data.operators[operator(row)]!, data.plazas[row[2]]!.name, row[4], row[5]]
    }))
  return finish(book, session, `costo-peajes_${month}.xlsx`, "fleet_toll_costs_export", {
    filters: { mes: month, faena: site < 0 ? "Todas" : data.sites[site]!.name },
    rowCount: rows.length,
    ...monthRange(month),
    notes: notes.map((note) => `${note.title}: ${note.body}`),
  })
}

export async function exportTolls(filters: Filters): Promise<ExportActionResult> {
  const { session, error } = await guardExport("/peajes/conciliacion")
  if (error) return error
  const parsed = filterSchema.safeParse(filters)
  if (!parsed.success) return { ok: false, message: "Revisa el período: no puede superar los 366 días." }
  const f = parsed.data
  const { lines, coverage } = await report(serviceWorksiteScope(session), f)
  if (lines.length > 50000) return { ok: false, message: "Acota el período a menos de 50.000 filas." }
  const Excel = await import("exceljs")
  const book = new Excel.Workbook()
  for (const [key, title] of [
    ["site", "Faena"],
    ["plate", "Patente"],
    ["operator", "Concesionaria"],
  ] as const)
    addSheet(
      book,
      title,
      [title, "Pasadas GPS", "Estimado CLP", "Cobros CLP", "Diferencia conciliada CLP", "Pendientes"],
      summary(lines, key).map((g) => [g.name, g.passes, g.estimate, g.charge, g.difference, g.pending]),
    )
  for (const title of ["Pasadas", "Conciliación", "Pendientes"]) {
    const items = lines.filter((l) =>
      title === "Pasadas" ? l.provider : title === "Pendientes" ? l.status === "Pendiente" : true,
    )
    addSheet(
      book,
      title,
      [
        "Día Chile",
        "Hora GPS Chile",
        "Hora del cobro",
        "Faena",
        "Patente",
        "Concesionaria",
        "Punto",
        "Sentido",
        "Categoría",
        "Proveedor",
        "Confianza",
        "Categoría cobrada",
        "Tarifa",
        "Estimado CLP",
        "Cobro CLP",
        "Estado",
        "Lote",
        "Revisión",
        "Fuente",
      ],
      items.map((l) => [
        l.day,
        l.provider ? l.time : "",
        l.chargeTime === "" ? "Sin hora" : (l.chargeTime ?? ""),
        l.site,
        l.plate,
        l.operator,
        l.point,
        l.direction,
        l.category,
        l.provider,
        l.confidence,
        l.billedCategory ?? "",
        l.rule,
        l.estimate,
        l.charge,
        l.status,
        l.revision ? (l.official ? "Definitivo" : "Preliminar") : "",
        l.revision,
        l.source,
      ]),
    )
  }
  addSheet(
    book,
    "Cobertura",
    ["Mes", "Cuenta", "Estado", "Lote"],
    coverage
      .filter((c) => !f.cuenta || c.account === f.cuenta)
      .map((c) => [c.month, c.account, c.state, c.official ? "Definitivo" : "Preliminar"]),
  )
  return finish(book, session, `peajes_${f.from}_${f.to}.xlsx`, "fleet_tolls_export", { filters: f, rowCount: lines.length, from: f.from, to: f.to })
}
