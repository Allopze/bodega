"use client"

import * as React from "react"
import { useRouter } from "next/navigation"
import { CaretRight, WarningCircle } from "@phosphor-icons/react"
import { Callout } from "@/components/ui/callout"
import { DataTable } from "@/components/ui/data-table"
import { MetaBadge } from "@/components/states/state-badge"
import { Button } from "@/components/ui/button"
import { Field } from "@/components/ui/field"
import { Input } from "@/components/ui/input"
import { ListingToolbar } from "@/components/ui/listing-toolbar"
import { ClearableDatePicker } from "@/components/ui/clearable-date-picker"
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"
import { TableRow, TableCell } from "@/components/ui/table"
import { formatDateTime } from "@/lib/utils"
import { auditActionLabel, auditActionVariant, auditEntityLabel } from "@/components/admin/audit-labels"
import type { AuditEntityTypeOption } from "./audit-filters"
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
  /** `?entidad=`: la historia completa de un registro (M-18). */
  entidad: string
  tipo: string
  usuario: string
  desde: string
  hasta: string
}

const COLUMNS = [
  { key: "createdAt",  label: "Fecha y hora", sortable: true  },
  { key: "userEmail",  label: "Usuario",     sortable: true  },
  { key: "action",     label: "Acción",      sortable: true, width: "w-36" },
  { key: "entityType", label: "Entidad",     sortable: true, width: "w-40" },
  { key: "entityCode", label: "Código o ID", sortable: true  },
  { key: "reason",     label: "Motivo",      sortable: false },
]

/** Radix no admite un ítem con valor vacío: «Todos los tipos» usa este centinela. */
const ALL_TYPES = "__todos__"

const DATE_FIELD_LABEL = { desde: "Desde", hasta: "Hasta" } as const

function FilterBar({
  filters,
  entityTypes,
  onClear,
}: {
  filters: AuditFilters
  entityTypes: AuditEntityTypeOption[]
  onClear: () => void
}) {
  const router = useRouter()
  // Un tipo filtrado que ya no aparece en la bitácora sigue visible como opción.
  const typeOptions = filters.tipo && !entityTypes.some((option) => option.value === filters.tipo)
    ? [...entityTypes, { value: filters.tipo, label: filters.tipo }]
    : entityTypes
  // Control de fecha de la plataforma (no el `<input type="date">` nativo, que pinta «mm/dd/yyyy»
  // según el idioma del navegador). Va controlado: el selector escribe su valor en un campo oculto.
  const [desde, setDesde] = React.useState(filters.desde)
  const [hasta, setHasta] = React.useState(filters.hasta)
  function apply(form: FormData) {
    const params = new URLSearchParams()
    for (const key of ["entidad", "tipo", "usuario", "desde", "hasta"] as const) {
      const value = String(form.get(key) ?? "").trim()
      if (value && value !== ALL_TYPES) params.set(key, value)
    }
    const query = params.toString()
    router.replace(query ? `/admin/auditoria?${query}` : "/admin/auditoria", { scroll: false })
  }
  // `?entidad=` llega por enlace y no tiene campo a la vista: su chip es lo que dice que la lista está acotada.
  function removeEntity() {
    const params = new URLSearchParams()
    for (const key of ["tipo", "usuario", "desde", "hasta"] as const) {
      if (filters[key]) params.set(key, filters[key])
    }
    const query = params.toString()
    router.replace(query ? `/admin/auditoria?${query}` : "/admin/auditoria", { scroll: false })
  }
  return (
    <ListingToolbar
      activeChips={filters.entidad ? [{ key: "entidad", label: "Registro", value: filters.entidad, displayValue: filters.entidad }] : []}
      onRemoveChip={removeEntity}
    >
      <form
        noValidate
        className="flex w-full min-w-0 flex-col gap-2 sm:w-auto sm:flex-row sm:flex-wrap sm:items-end"
        onSubmit={(event) => { event.preventDefault(); apply(new FormData(event.currentTarget)) }}
      >
        <Field label="Usuario o correo" htmlFor="audit-usuario" className="sm:w-44">
          <Input id="audit-usuario" name="usuario" defaultValue={filters.usuario} placeholder="Ej: jefa.bodega" />
        </Field>
        <Field label="Tipo de entidad" htmlFor="audit-tipo" className="sm:w-48">
          <Select name="tipo" defaultValue={filters.tipo || ALL_TYPES} searchable>
            <SelectTrigger id="audit-tipo">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value={ALL_TYPES}>Todos los tipos</SelectItem>
              {typeOptions.map((option) => (
                <SelectItem key={option.value} value={option.value}>{option.label}</SelectItem>
              ))}
            </SelectContent>
          </Select>
        </Field>
        <Field label="Desde" htmlFor="audit-desde" className="sm:w-40">
          <ClearableDatePicker id="audit-desde" name="desde" value={desde} onChange={setDesde} max={hasta || undefined} placeholder="Elige una fecha" ariaLabel="Desde" />
        </Field>
        <Field label="Hasta" htmlFor="audit-hasta" className="sm:w-40">
          <ClearableDatePicker id="audit-hasta" name="hasta" value={hasta} onChange={setHasta} min={desde || undefined} placeholder="Elige una fecha" ariaLabel="Hasta" />
        </Field>
        <div className="flex items-center gap-2">
          <Button type="submit" variant="primary">Filtrar</Button>
          <Button
            type="button"
            variant="secondary"
            onClick={() => {
              onClear()
              router.replace("/admin/auditoria", { scroll: false })
            }}
          >
            Limpiar
          </Button>
        </div>
        {filters.entidad && <input type="hidden" name="entidad" value={filters.entidad} />}
      </form>
    </ListingToolbar>
  )
}

export function AuditLog({
  entries,
  filters,
  entityTypes,
  invalidDates = [],
}: {
  entries: AuditRow[]
  filters: AuditFilters
  entityTypes: AuditEntityTypeOption[]
  /** Fechas de la URL que no eran un día y se ignoraron (M24). */
  invalidDates?: ("desde" | "hasta")[]
}) {
  const [clears, setClears] = React.useState(0)
  return (
    <>
      {invalidDates.length > 0 && (
        <Callout tone="warning" role="status" icon={<WarningCircle size={16} weight="fill" />} className="mb-4">
          {`Se ignoró ${invalidDates.map((field) => `«${DATE_FIELD_LABEL[field]}»`).join(" y ")}: no es una fecha válida.`}
        </Callout>
      )}
      <DataTable
        // Los campos no son controlados: sin remontar con los filtros nuevos, «Limpiar» cambiaba la URL y dejaba lo
        // escrito en los campos. El contador cubre lo escrito sin aplicar, cuando la URL ya está limpia.
        toolbar={
          <FilterBar
            key={`${JSON.stringify(filters)}:${clears}`}
            filters={filters}
            entityTypes={entityTypes}
            onClear={() => setClears((count) => count + 1)}
          />
        }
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
                <p className="mt-1 text-xs text-[var(--color-text-muted)]">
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
                <dt className="text-[var(--color-text-subtle)]">Código o ID</dt>
                <dd className="break-all font-mono text-[var(--color-text-muted)]">
                  {e.entityCode ?? e.entityId}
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
            <TableCell className="align-top text-xs font-mono text-[var(--color-text-muted)] whitespace-nowrap">
              {formatDateTime(e.createdAt)}
            </TableCell>
            <TableCell className="align-top text-xs text-[var(--color-text-muted)]">
              {e.userEmail ?? <span className="text-[var(--color-text-subtle)]">Sistema</span>}
            </TableCell>
            <TableCell className="align-top">
              <MetaBadge meta={{ label: auditActionLabel(e.action), variant: auditActionVariant(e.action) }} />
            </TableCell>
            <TableCell className="align-top text-xs text-[var(--color-text-muted)]">
              {auditEntityLabel(e.entityType)}
            </TableCell>
            <TableCell className="align-top">
              {/* El identificador completo, que se parte si hace falta: cortado a 8 caracteres no servía para buscarlo. */}
              {e.entityCode
                ? <span className="font-mono text-xs">{e.entityCode}</span>
                : <span className="break-all font-mono text-xs text-[var(--color-text-subtle)]">{e.entityId}</span>
              }
            </TableCell>
            <TableCell className="align-top text-xs text-[var(--color-text-muted)] max-w-xs">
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
