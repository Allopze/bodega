"use client"

import * as React from "react"
import { countOf, formatDateTime } from "@/lib/utils"
import { useEffect } from "react"
import { LockOpen, Trash } from "@phosphor-icons/react"
import { DataTable } from "@/components/ui/data-table"
import { MetaBadge, type StateMetaInput } from "@/components/states/state-badge"
import { Button } from "@/components/ui/button"
import { ResponsiveDataListCard, ResponsiveDataListField } from "@/components/ui/responsive-data-list"
import { TableRow, TableCell } from "@/components/ui/table"
import { toast } from "@/lib/toast"
import { INITIAL_STATE } from "@/lib/form-state"
import { clearRateLimitKeyAction, pruneRateLimitLocksAction } from "./actions"
import { useFormAction } from "@/lib/hooks/use-form-action"

export interface RateLimitRow {
  key: string
  count: number
  successCount: number
  lockUntil: number
  updatedAt: string
}

const COLUMNS = [
  { key: "key", label: "Acceso", sortable: true, width: "w-72" },
  { key: "count", label: "Intentos fallidos", sortable: true, numeric: true, width: "w-32" },
  { key: "successCount", label: "Intentos correctos", sortable: true, numeric: true, width: "w-32" },
  { key: "lockStatus", label: "Bloqueo", sortable: true, width: "w-32" },
  { key: "updatedAt", label: "Última actualización", sortable: true, width: "w-48" },
  { key: "", label: "", sortable: false, width: "w-32" },
]

interface RateLimitListProps {
  rows: RateLimitRow[]
  total: number
}

function lockStatus(lockUntil: number): StateMetaInput {
  if (lockUntil > Date.now()) return { label: "Bloqueado", variant: "danger" }
  if (lockUntil > 0) return { label: "Vencido", variant: "warning" }
  return { label: "Sin bloqueo", variant: "success" }
}

function formatLockUntil(lockUntil: number): string {
  if (!lockUntil || lockUntil <= 0) return "—"
  const d = new Date(lockUntil)
  if (d.getTime() <= Date.now()) return `Venció el ${formatDateTime(d)}`
  return formatDateTime(d)
}

export function RateLimitList({ rows, total }: RateLimitListProps) {
  const [clearState, clearAction] = useFormAction(clearRateLimitKeyAction, { initialState: INITIAL_STATE })
  const [pruneState, pruneAction] = useFormAction(pruneRateLimitLocksAction, { initialState: INITIAL_STATE })
  useEffect(() => {
    if (clearState.message) {
      (clearState.ok ? toast.success : toast.error).call(null, clearState.message)
    }
  }, [clearState])
  useEffect(() => {
    if (pruneState.message) {
      (pruneState.ok ? toast.success : toast.error).call(null, pruneState.message)
    }
  }, [pruneState])
  const dataRows = rows as (RateLimitRow & Record<string, unknown>)[]
  // Purgar sólo tiene sentido si hay algo vencido. Con todos los registros a la vista se sabe con
  // certeza; si la lista está recortada (hay más de los mostrados) no se puede asegurar que no haya.
  const [now] = React.useState(() => Date.now())
  const hasExpired = rows.some((r) => r.lockUntil > 0 && r.lockUntil <= now)
  const nothingToPrune = !hasExpired && rows.length >= total

  return (
    <>
      {/* Sin registros, el estado vacío de la tabla ya lo dice: no se repite arriba. */}
      {total > 0 && (
        <div className="mb-3 flex flex-wrap items-center justify-between gap-3">
          <p className="text-xs text-[var(--color-text-muted)]">
            {rows.length === total
              ? countOf(total, "registro")
              : `Mostrando ${rows.length} de ${countOf(total, "registro")}`}
          </p>
          <form action={pruneAction}>
            <Button
              type="submit"
              variant="secondary"
              size="sm"
              disabled={nothingToPrune}
              title={nothingToPrune ? "No hay bloqueos vencidos que purgar" : undefined}
            >
              <Trash size={14} />Purgar bloqueos vencidos
            </Button>
          </form>
        </div>
      )}
      <DataTable
        caption="Bloqueos por intentos fallidos de acceso"
        columns={COLUMNS}
        rows={dataRows}
        searchKeys={["key"]}
        pageSize={20}
        emptyTitle="Sin bloqueos registrados"
        emptyDescription="Aquí aparece quien supera los intentos permitidos de acceso."
        renderMobileCard={(row) => {
          const r = row as RateLimitRow
          const status = lockStatus(r.lockUntil)
          return (
            <ResponsiveDataListCard
              title={<span className="font-mono">{r.key}</span>}
              status={<MetaBadge meta={status} />}
              actions={
                <form action={clearAction}>
                  <input type="hidden" name="key" value={r.key} />
                  <Button type="submit" variant="ghost" size="sm">
                    <LockOpen size={14} />Liberar
                  </Button>
                </form>
              }
            >
              <ResponsiveDataListField label="Intentos fallidos">
                <span className="font-mono tabular-nums text-[var(--color-text)]">{r.count}</span>
              </ResponsiveDataListField>
              <ResponsiveDataListField label="Intentos correctos">
                <span className="font-mono tabular-nums text-[var(--color-text)]">{r.successCount}</span>
              </ResponsiveDataListField>
              <ResponsiveDataListField label="Bloqueo">
                {formatLockUntil(r.lockUntil)}
              </ResponsiveDataListField>
              <ResponsiveDataListField label="Actualización">
                {r.updatedAt ? formatDateTime(r.updatedAt) : "—"}
              </ResponsiveDataListField>
            </ResponsiveDataListCard>
          )
        }}
        renderRow={(row) => {
          const r = row as RateLimitRow
          const status = lockStatus(r.lockUntil)
          return (
            <React.Fragment key={r.key}>
              <TableRow>
                <TableCell className="font-mono text-xs">{r.key}</TableCell>
                <TableCell className="text-right">{r.count}</TableCell>
                <TableCell className="text-right text-[var(--color-text-muted)]">{r.successCount}</TableCell>
                <TableCell>
                  <MetaBadge meta={status} />
                </TableCell>
                <TableCell className="text-xs text-[var(--color-text-muted)]">
                  {formatLockUntil(r.lockUntil)}
                  <div>{r.updatedAt ? formatDateTime(r.updatedAt) : "—"}</div>
                </TableCell>
                <TableCell>
                  <form action={clearAction}>
                    <input type="hidden" name="key" value={r.key} />
                    <Button type="submit" variant="ghost" size="sm">
                      <LockOpen size={14} />Liberar
                    </Button>
                  </form>
                </TableCell>
              </TableRow>
            </React.Fragment>
          )
        }}
      />
    </>
  )
}
