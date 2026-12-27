"use client"

/** Los últimos traslados y qué cambió, o cambiaría, cada uno. */
import Link from "next/link"
import { MetaBadge } from "@/components/states/state-badge"
import { DataTable, type ColumnDef } from "@/components/ui/data-table"
import { TableCell, TableCellNum, TableRow } from "@/components/ui/table"
import { BLOCK_MESSAGES, transferError } from "@/lib/integrations/talana/hr/hr-messages"
import type { TransferItemView, TransferRunView } from "@/lib/integrations/talana/hr/hr-read"
import { rutSearchText } from "@/lib/rut"
import { formatDateTime, pluralize } from "@/lib/utils"
import { RUN_STATUS_META, runHref, viewHref } from "./labels"
import { PersonCell } from "./person-cell"

type RunRow = TransferRunView & { modeLabel: string; who: string; why: string | null }

const RUN_COLUMNS: ColumnDef<RunRow>[] = [
  { key: "startedAt", label: "Cuándo", sortable: true },
  { key: "status", label: "Resultado" },
  { key: "changes", label: "Cambios", numeric: true, sortable: true },
  { key: "who", label: "Quién", sortable: true },
]

const whyOf = ({ block, errorCode }: TransferRunView) =>
  block ? BLOCK_MESSAGES[block].title : errorCode ? transferError(errorCode).title : null

export function RunList({ runs }: { runs: TransferRunView[] }) {
  const rows = runs.map((run): RunRow => ({
    ...run, why: whyOf(run), modeLabel: run.mode === "simulate" ? "Simulación" : "Traslado",
    // Sin cuenta y a mano: se corrió desde el servidor.
    who: run.requestedBy ?? (run.scheduled ? "Automático" : "TI"),
  }))
  return (
    <DataTable
      caption="Últimos traslados"
      columns={RUN_COLUMNS}
      rows={rows}
      searchKeys={["modeLabel", "who", "why"]}
      pageSize={15}
      explainEmptySearch
      emptyTitle="Todavía no hay traslados"
      emptyDescription="Aquí queda cada simulación y cada traslado, con lo que cambió."
      renderRow={(run) => (
        <TableRow key={run.id}>
          <TableCell className="align-top"><When run={run} /></TableCell>
          <TableCell className="align-top"><Result run={run} /></TableCell>
          <TableCellNum className="align-top">{run.changes}</TableCellNum>
          <TableCell className="align-top text-sm text-[var(--color-text-muted)]">{run.who}</TableCell>
        </TableRow>
      )}
      renderMobileCard={(run) => (
        <div className="space-y-2 rounded-[var(--radius-2xl)] bg-[var(--color-surface)] p-4 shadow-[var(--shadow-card)]">
          <When run={run} />
          <Result run={run} />
          <p className="text-xs text-[var(--color-text-subtle)]">{run.changes} {pluralize(run.changes, "cambio")}, {run.who}</p>
        </div>
      )}
    />
  )
}

function When({ run }: { run: RunRow }) {
  return (
    <div>
      <Link href={runHref(run.id)} className="inline-flex min-h-11 items-center text-sm font-medium text-[var(--color-text)] hover:underline sm:min-h-0">
        {formatDateTime(run.startedAt)}
      </Link>
      <p className="text-xs text-[var(--color-text-subtle)]">{run.modeLabel}</p>
    </div>
  )
}

function Result({ run }: { run: RunRow }) {
  return (
    <div className="max-w-[68ch] space-y-1">
      <MetaBadge meta={RUN_STATUS_META[run.status]} size="sm" />
      {run.why && <p className="text-xs text-[var(--color-text-subtle)]">{run.why}</p>}
    </div>
  )
}

type ChangeRow = TransferItemView & { rutSearch: string }

const CHANGE_COLUMNS: ColumnDef<ChangeRow>[] = [
  { key: "name", label: "Persona", sortable: true },
  { key: "worksiteName", label: "Faena", sortable: true },
  { key: "subject", label: "Dato", sortable: true },
  { key: "label", label: "Qué pasó", sortable: true },
  { key: "detail", label: "Detalle" },
]

/** Por qué no hay cambios que mostrar. Uno que se cortó a la mitad pudo alcanzar a guardar algo: no se afirma lo contrario. */
function emptyText({ status, mode }: TransferRunView): string {
  if (status === "running") return "Todavía no termina."
  if (status === "blocked") return "Se detuvo antes de cambiar algo."
  if (status === "failed") return mode === "simulate" ? "Se cortó antes de terminar." : "Se cortó. Lo que alcanzó a guardar quedó, y el próximo traslado termina el trabajo."
  return "Chome ya estaba igual que Talana."
}

export function RunChanges({ run, items }: { run: TransferRunView; items: TransferItemView[] }) {
  const simulated = run.mode === "simulate"
  const why = whyOf(run)
  return (
    <>
      <div className="mb-3 space-y-1">
        <Link href={viewHref("historial")} className="inline-flex min-h-11 items-center text-sm text-[var(--color-primary-ink)] hover:underline sm:min-h-0">
          Volver al historial
        </Link>
        <h2 className="text-base font-semibold text-[var(--color-text)]">
          {simulated ? "Qué cambiaría según la simulación" : "Qué cambió con el traslado"} del {formatDateTime(run.startedAt)}
        </h2>
        {why && <p className="text-sm text-[var(--color-text-muted)]">{why}</p>}
      </div>
      <DataTable
        caption="Cambios"
        columns={CHANGE_COLUMNS}
        rows={items.map((item): ChangeRow => ({ ...item, rutSearch: rutSearchText(item.rut) }))}
        searchKeys={["name", "rutSearch", "worksiteName", "subject", "label", "detail"]}
        pageSize={25}
        explainEmptySearch
        emptyTitle="Sin cambios"
        emptyDescription={emptyText(run)}
        renderRow={(item) => (
          <TableRow key={item.id}>
            <TableCell className="align-top"><PersonCell name={item.name} rut={item.rut} workerId={item.hasFile ? item.workerId : null} /></TableCell>
            <TableCell className="align-top text-sm text-[var(--color-text-muted)]">{item.worksiteName}</TableCell>
            <TableCell className="align-top text-sm text-[var(--color-text-muted)]">{item.subject}</TableCell>
            <TableCell className="align-top text-sm text-[var(--color-text)]">{item.label}</TableCell>
            <TableCell className="align-top text-sm text-[var(--color-text-muted)]">{item.detail}</TableCell>
          </TableRow>
        )}
        renderMobileCard={(item) => (
          <div className="rounded-[var(--radius-2xl)] bg-[var(--color-surface)] p-4 shadow-[var(--shadow-card)]">
            <PersonCell name={item.name} rut={item.rut} workerId={item.hasFile ? item.workerId : null} />
            <p className="mt-2 text-sm text-[var(--color-text)]">{item.subject}: {item.label.toLowerCase()}</p>
            {item.detail && <p className="text-sm text-[var(--color-text-muted)]">{item.detail}</p>}
          </div>
        )}
      />
    </>
  )
}
