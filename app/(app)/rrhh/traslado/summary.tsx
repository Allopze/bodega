"use client"

/** ¿Están cuadrados los datos? Lo que trajo el último traslado, dato por dato. */
import Link from "next/link"
import { DataTable, type ColumnDef } from "@/components/ui/data-table"
import { TableCell, TableCellNum, TableRow } from "@/components/ui/table"
import type { HrEntityCount } from "@/lib/hr/types"
import { transferError } from "@/lib/integrations/talana/hr/hr-messages"
import type { TransferOverview } from "@/lib/integrations/talana/hr/hr-read"
import type { ReceiptProgress } from "@/lib/integrations/talana/hr/hr-receipts"
import { formatDateTime, pluralize } from "@/lib/utils"
import { changeText, rejectedText, runHref, SUMMARY_ROWS, viewHref } from "./labels"

type Row = HrEntityCount & { id: string; label: string; change: string; notPassed: string }

export function TransferSummary({ completed, toReview, receipts }: {
  completed: NonNullable<TransferOverview["completed"]>
  /** Diferencias sin explicar. */
  toReview: number
  receipts: ReceiptProgress
}) {
  const { summary } = completed
  const simulated = completed.mode === "simulate"
  const { compared, equal } = summary.balanceCheck
  const rows: Row[] = SUMMARY_ROWS.map(({ key, label }) => ({
    id: key, label, ...summary[key], change: changeText(summary[key], key), notPassed: rejectedText(summary[key].rejected, key),
  }))
  const columns: ColumnDef<Row>[] = [
    { key: "label", label: "Dato" },
    { key: "received", label: "Talana trae", numeric: true },
    { key: "current", label: "Pasan", numeric: true },
    { key: "archived", label: "Quedan fuera", numeric: true },
    { key: "rejected", label: "Rechazados", numeric: true },
    { key: "change", label: simulated ? "Qué cambiaría" : "Qué cambió" },
  ]

  return (
    <>
      <div className="mb-5 space-y-1 text-sm text-[var(--color-text-muted)]">
        <p className="text-base font-semibold text-[var(--color-text)]">
          {toReview > 0
            ? (
              <Link href={viewHref("diferencias")} className="inline-flex min-h-11 items-center underline-offset-2 hover:underline sm:min-h-0">
                Hay {toReview} {pluralize(toReview, "diferencia")} por revisar.
              </Link>
            ) : simulated ? "La simulación no encontró diferencias." : "Los datos de Chome y Talana cuadran."}
        </p>
        <p>
          {simulated ? "Última simulación" : "Último traslado"}: {formatDateTime(completed.startedAt)}.
          {compared > 0 && ` El saldo de vacaciones calza en ${equal} de ${compared} ${pluralize(compared, "persona")}.`}
        </p>
      </div>
      <DataTable
        caption="Datos trasladados"
        columns={columns}
        rows={rows}
        searchKeys={["label", "change"]}
        explainEmptySearch
        renderRow={(row) => (
          <TableRow key={row.id}>
            <TableCell className="text-sm font-medium text-[var(--color-text)]">{row.label}</TableCell>
            <TableCellNum>{row.received}</TableCellNum>
            <TableCellNum>{row.current}</TableCellNum>
            <TableCellNum>{row.archived}</TableCellNum>
            <TableCellNum>{row.rejected}</TableCellNum>
            <TableCell className="text-sm text-[var(--color-text-muted)]">{row.change}</TableCell>
          </TableRow>
        )}
        renderMobileCard={(row) => (
          <div className="rounded-[var(--radius-2xl)] bg-[var(--color-surface)] p-4 shadow-[var(--shadow-card)]">
            <h2 className="text-sm font-medium text-[var(--color-text)]">{row.label}</h2>
            <p className="text-sm text-[var(--color-text-muted)]">
              Pasan {row.current} de {row.received}{row.rejected > 0 && `, ${row.notPassed}`}
            </p>
            <p className="mt-1 text-xs text-[var(--color-text-subtle)]">{row.change}</p>
          </div>
        )}
      />
      <div className="mt-3 space-y-1 text-sm text-[var(--color-text-subtle)]">
        <p>
          Queda fuera lo de quienes ya no tienen contrato activo.{" "}
          <Link href={runHref(completed.id)} className="inline-flex min-h-11 items-center text-[var(--color-primary-ink)] hover:underline sm:min-h-0">
            {simulated ? "Ver qué cambiaría" : "Ver qué cambió"}
          </Link>
        </p>
        <Receipts receipts={receipts} />
      </div>
    </>
  )
}

function Receipts({ receipts: { saved, pending, unavailable, errorCode } }: { receipts: ReceiptProgress }) {
  if (saved + pending + unavailable.length === 0) return null
  const failure = errorCode ? transferError(errorCode) : null
  return (
    <p>
      Comprobantes de vacaciones: {saved} {pluralize(saved, "guardado")}
      {pending > 0 && `, ${pending} por bajar. Se bajan de noche, hasta cien por vez`}.
      {unavailable.length > 0 && ` Talana no entregó ${unavailable.length}: ${unavailable.length === 1 ? "está" : "están"} en el Excel.`}
      {failure && ` La última descarga no terminó. ${failure.title} ${failure.passing ? "Sigue la próxima noche." : failure.help}`}
    </p>
  )
}
