/** El Excel del traslado: el último que terminó, con lo que falta resolver, las diferencias y lo que cambió. */
import type { TransferItemView, TransferOverview } from "@/lib/integrations/talana/hr/hr-read"
import type { ReceiptProgress } from "@/lib/integrations/talana/hr/hr-receipts"
import { EXCEL_DATE_FORMAT, excelPlainDate } from "@/lib/reports/excel-dates"
import type { ReportData, ReportSheet } from "@/lib/reports/export-module/types"
import { formatDateTime } from "@/lib/utils"
import { SUMMARY_ROWS } from "./labels"

const identity = (item: TransferItemView) => [item.name, item.rut, item.worksiteName ?? "No está en Chome", item.subject]

const issueSheet = (worksheetName: string, items: TransferItemView[]): ReportSheet => ({
  worksheetName,
  headers: ["Persona", "RUT", "Faena", "Dato", "Qué pasa", "Detalle", "Qué hacer", "Explicación"],
  rows: items.map((item) => [...identity(item), item.label, item.detail, item.help, item.explanation?.text]),
})

export function transferReport({ completed, issues, changes, unavailable }: {
  completed: NonNullable<TransferOverview["completed"]>
  issues: TransferItemView[]
  changes: TransferItemView[]
  unavailable: ReceiptProgress["unavailable"]
}): ReportData {
  return {
    filenameBase: "traslado-rrhh",
    worksheetName: "Resumen",
    headers: ["Dato", "Talana trae", "Pasan", "Quedan fuera", "Rechazados", "Nuevos", "Con cambios", "Ya no están"],
    rows: SUMMARY_ROWS.map(({ key, label }) => {
      const count = completed.summary[key]
      return [label, count.received, count.current, count.archived, count.rejected, count.created, count.updated, count.voided]
    }),
    sheets: [
      issueSheet("Por resolver", issues.filter((item) => item.outcome === "por_resolver")),
      issueSheet("Diferencias", issues.filter((item) => item.outcome !== "por_resolver")),
      {
        worksheetName: completed.mode === "simulate" ? "Lo que cambiaría" : "Cambios",
        headers: ["Persona", "RUT", "Faena", "Dato", "Qué pasó", "Detalle"],
        rows: changes.map((item) => [...identity(item), item.label, item.detail]),
      },
      ...(unavailable.length > 0 ? [{
        worksheetName: "Comprobantes que faltan",
        headers: ["Persona", "RUT", "Primer día", "Último día"],
        rows: unavailable.map(({ name, rut, startsOn, endsOn }) => [name, rut, excelPlainDate(startsOn), excelPlainDate(endsOn)]),
        columnFormats: { 2: EXCEL_DATE_FORMAT, 3: EXCEL_DATE_FORMAT },
      }] : []),
    ],
  }
}

/** Lo que hay que saber para leer las cifras. */
export function reportNotes({ mode, startedAt, summary }: NonNullable<TransferOverview["completed"]>): string[] {
  const { compared, equal } = summary.balanceCheck
  return [
    mode === "simulate"
      ? `Es la simulación del ${formatDateTime(startedAt)}: no cambió nada en Chome.` : `Es el traslado del ${formatDateTime(startedAt)}.`,
    ...(compared > 0 ? [`El saldo de vacaciones calza en ${equal} de ${compared} personas.`] : []),
  ]
}
