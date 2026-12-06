"use client"

import * as React from "react"
import { useRouter } from "next/navigation"
import { CaretRight } from "@phosphor-icons/react"
import { DataTable } from "@/components/ui/data-table"
import { MetaBadge } from "@/components/states/state-badge"
import { Button } from "@/components/ui/button"
import { Field } from "@/components/ui/field"
import { Input } from "@/components/ui/input"
import { TableRow, TableCell } from "@/components/ui/table"
import { formatDateTime } from "@/lib/utils"
import { auditActionLabel, auditActionVariant, auditEntityLabel } from "@/components/admin/audit-labels"
import type { StateChange } from "./state-diff"

type AuditRow = {
  id: string
  userEmail:   string | null
  action: string
  entityType:  string
  entityId: string
  entityCode:  string | null
  /**
  * Sólo los campos que cambiaron, ya comparados en el servidor (UIUX-68): el
   * `old_state`/`new_state` completo no viaja al navegador para no dibujarse.
   */
  changes: StateChange[]
  reason: string | null
  createdAt:   string
}

export interface AuditFilters {
  entity: string
  tipo: string
  usuario: string
  desde: string
  hasta: string
}

const COLUMNS = [
  { key: "createdAt",  label: "Fecha/hora",  sortable: true  },
  { key: "userEmail",  label: "Usuario",
  sortable: true  },
  { key: "action",
  label: "Acción",      sortable: true, width: "w-36" },
  { key: "entityType", label: "Entidad",
  sortable: true, width: "w-40" },
  { key: "entityCode", label: "Código/ID",   sortable: true  },
  { key: "reason",
  label: "Motivo",      sortable: false },
]

function FilterBar({ filters }: { filters: AuditFilters }) {
  const router = useRouter()
  function apply(form: FormData) {
    const params = new URLSearchParams()
    for (const key of ["entity", "tipo", "usuario", "desde", "hasta"] as const) {
      const value = String(form.get(key) ?? "").trim()
      if (value) params.set(key, value)
    }
    const query = params.toString()
    router.replace(query ? `/admin/auditoria?${query}` : "/admin/auditoria", { scroll: false })
  }
  return (
    <form
      className="mb-4 grid grid-cols-1 gap-3 rounded-[var(--radius-xl)] border border-[var(--color-border)] bg-[var(--color-surface)] p-4 sm:grid-cols-2 lg:grid-cols-5"
      onSubmit={(event) => { event.preventDefault(); apply(new FormData(event.currentTarget)) }}
    >
      <Field label="Usuario o correo" htmlFor="audit-usuario">
        <Input id="audit-usuario" name="usuario" defaultValue={filters.usuario} placeholder="Ej: jefa.bodega" />
      </Field>
      <Field label="Tipo de entidad" htmlFor="audit-tipo">
        <Input id="audit-tipo" name="tipo" defaultValue={filters.tipo} placeholder="Ej: purchase_order" />
      </Field>
      <Field label="Desde" htmlFor="audit-desde">
        <Input id="audit-desde" name="desde" type="date" defaultValue={filters.desde} />
      </Field>
      <Field label="Hasta" htmlFor="audit-hasta">
        <Input id="audit-hasta" name="hasta" type="date" defaultValue={filters.hasta} />
      </Field>
      <div className="flex items-end gap-2">
        <Button type="submit" variant="secondary">Filtrar</Button>
        <Button
          type="button"
          variant="ghost"
          onClick={() => router.replace("/admin/auditoria", { scroll: false })}
        >
          Limpiar
        </Button>
      </div>
      {filters.entity && <input type="hidden" name="entity" value={filters.entity} />}
    </form>
  )
}

export function AuditLog({ entries, filters }: { entries: AuditRow[]; filters: AuditFilters }) {
  return (
    <>
      <FilterBar filters={filters} />
      <DataTable
        caption="Log de auditoría"
        columns={COLUMNS}
        rows={entries}
        // M-18: también por id, para seguir la historia de un registro puntual.
        searchKeys={["userEmail", "entityType", "entityCode", "entityId", "action"]}
        // Igual que el tamaño de página del servidor: un paginador, no dos.
        pageSize={50}

        emptyTitle="Sin entradas de auditoría"
        emptyDescription="Las acciones del sistema aparecerán aquí."
        renderMobileCard={(e) => (
          <article className="rounded-[var(--radius-2xl)] bg-[var(--color-surface)] shadow-[var(--shadow-card)] p-4">
            <div className="flex items-start justify-between gap-3">
              <div className="min-w-0">
                <MetaBadge meta={{ label: auditActionLabel(e.action), variant: auditActionVariant(e.action) }} />
                <p className="mt-1 text-xs text-[var(--color-text-muted)]" title={e.entityType}>
                  {auditEntityLabel(e.entityType)}
                </p>
              </div>
              <p className="text-xs font-mono text-[var(--color-text-subtle)] whitespace-nowrap">
                {formatDateTime(e.createdAt)}
              </p>
            </div>

            <dl className="mt-3 grid grid-cols-2 gap-x-3 gap-y-2 text-xs">
              <div>
                <dt className="text-[var(--color-text-subtle)]">Usuario</dt>
                <dd className="text-[var(--color-text-muted)] truncate">{e.userEmail ?? "Sistema"}</dd>
              </div>
              <div className="text-right">
                <dt className="text-[var(--color-text-subtle)]">Código/ID</dt>
                <dd className="font-mono text-[var(--color-text-muted)] truncate">
                  {e.entityCode ?? e.entityId.slice(0, 8) + "…"}
                </dd>
              </div>
            </dl>

            {e.reason && (
              <p className="mt-2 text-xs text-[var(--color-text-subtle)] line-clamp-2 border-t border-[var(--color-border)] pt-2" title={e.reason}>
                {e.reason}
              </p>
            )}
            <ChangeDetails row={e} />
          </article>
        )}
        renderRow={(e) => (
          <TableRow key={e.id}>
            <TableCell className="text-xs font-mono text-[var(--color-text-muted)] whitespace-nowrap">
              {formatDateTime(e.createdAt)}
            </TableCell>
            <TableCell className="text-xs text-[var(--color-text-muted)]">
              {e.userEmail ?? <span className="text-[var(--color-text-subtle)]">Sistema</span>}
            </TableCell>
            <TableCell>
              <MetaBadge meta={{ label: auditActionLabel(e.action), variant: auditActionVariant(e.action) }} />
            </TableCell>
            <TableCell className="text-xs text-[var(--color-text-muted)]" title={e.entityType}>
              {auditEntityLabel(e.entityType)}
            </TableCell>
            <TableCell>
              {e.entityCode
                ? <span className="font-mono text-xs">{e.entityCode}</span>
                : <span className="text-xs font-mono text-[var(--color-text-subtle)] truncate max-w-[8rem] inline-block">{e.entityId.slice(0, 8)}…</span>
              }
            </TableCell>
            <TableCell className="text-xs text-[var(--color-text-muted)] max-w-xs">
              <span className="line-clamp-1" title={e.reason ?? undefined}>{e.reason ?? "—"}</span>
              <ChangeDetails row={e} />
            </TableCell>
          </TableRow>
        )}
      />
    </>
  )
}

/**
 * Detalle del cambio. Se monta cerrado y no dibuja nada hasta abrirlo: un
 * registro sin valores distintos no tiene «qué cambió» que mostrar.
 */
function ChangeDetails({ row }: { row: AuditRow }) {
  const [open, setOpen] = React.useState(false)
  const changes = row.changes
  if (changes.length === 0) return null
  return (
    <div className="mt-1">
      <button
        type="button"
        onClick={() => setOpen((value) => !value)}
        aria-expanded={open}
        className="inline-flex min-h-11 items-center gap-1 rounded text-2xs font-medium text-[var(--color-primary)] hover:underline sm:min-h-0"
      >
        <CaretRight size={12} aria-hidden className={open ? "rotate-90 transition-transform" : "transition-transform"} />
        {open ? "Ocultar el cambio" : `Ver el cambio (${changes.length})`}
      </button>
      {open && (
        <dl className="mt-2 space-y-1 rounded-[var(--radius)] bg-[var(--color-surface-2)] p-2 text-xs">
          {changes.map((change) => (
            <div key={change.field}>
              <dt className="font-medium text-[var(--color-text)]">{change.field}</dt>
              <dd className="text-[var(--color-text-muted)]">
                <span className="line-through opacity-70">{change.before}</span>
                {" → "}
                <span>{change.after}</span>
              </dd>
            </div>
          ))}
        </dl>
      )}
    </div>
  )
}
