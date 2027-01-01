"use client"

import { useWorksiteFilterPresence } from "@/components/layout/header-context"
import * as React from "react"
import Link from "next/link"
import { ArrowSquareOut, PencilSimple, Plus, Trash } from "@phosphor-icons/react"
import { MetaBadge } from "@/components/states/state-badge"
import { Button } from "@/components/ui/button"
import { Checkbox } from "@/components/ui/checkbox"
import { DataTable, type ColumnDef } from "@/components/ui/data-table"
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog"
import { Field } from "@/components/ui/field"
import { ListingToolbar, type ActiveFilterChip } from "@/components/ui/listing-toolbar"
import { Input } from "@/components/ui/input"
import { ResponsiveDataListCard, ResponsiveDataListField } from "@/components/ui/responsive-data-list"
import { RowActions } from "@/components/ui/row-actions"
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"
import { TableCell, TableRow } from "@/components/ui/table"
import { Textarea } from "@/components/ui/textarea"
import { useOperation } from "@/lib/hooks/use-operation"
import { useUrlFilters } from "@/lib/hooks/use-url-filters"
import { CONTAINER_STATUS_LABELS, containerStatusVariant, type ContainerStatus } from "@/lib/prevention/containers"
import { createContainerAction, deleteContainerAction, updateContainerAction } from "./actions"

export interface ContainerRow {
  id: string
  worksiteId: string
  worksiteName: string
  code: string
  location: string
  status: string
  notes: string | null
  isActive: boolean
  version: number
  inspectionCount: number
}

export interface WorksiteOption { id: string; name: string }

const REQUIRED_MESSAGE = "Completa este campo"

const COLUMNS: ColumnDef[] = [
  { key: "code", label: "Código", sortable: true },
  { key: "worksiteName", label: "Faena", sortable: true },
  { key: "location", label: "Ubicación", sortable: true },
  { key: "status", label: "Estado", sortable: true },
  { key: "inspectionCount", label: "Inspecciones", sortable: true, numeric: true },
  { key: "", label: "", sortable: false, width: "w-12" },
]

function statusLabel(status: string) {
  return CONTAINER_STATUS_LABELS[status as ContainerStatus] ?? status
}

/**
 * «Nuevo contenedor» del encabezado. La faena sale preseleccionada sólo si es la
 * de la persona (`defaultWorksiteId`); si no tiene una a la vista, queda vacía y
 * hay que elegirla: la primera de la lista no es un valor por defecto honesto.
 */
export function ContainerPageActions({ worksites, canManage, defaultWorksiteId }: {
  worksites: WorksiteOption[]
  canManage: boolean
  defaultWorksiteId?: string
}) {
  const [open, setOpen] = React.useState(false)
  if (!canManage) return null
  return <>
    <Button size="sm" onClick={() => setOpen(true)}><Plus size={14} />Nuevo contenedor</Button>
    <NewContainerDialog open={open} onOpenChange={setOpen} worksites={worksites} defaultWorksiteId={defaultWorksiteId ?? ""} />
  </>
}

/** Botón «Editar contenedor» de la ficha, con el mismo diálogo de la lista. */
export function ContainerDetailActions({ row, worksites }: { row: ContainerRow; worksites: WorksiteOption[] }) {
  const [open, setOpen] = React.useState(false)
  return <>
    <Button size="sm" variant="secondary" onClick={() => setOpen(true)}><PencilSimple size={14} />Editar contenedor</Button>
    <EditContainerDialog row={row} worksites={worksites} open={open} onOpenChange={setOpen} />
  </>
}

export function ContainerList({ rows, worksites, canManage }: {
  rows: ContainerRow[]
  worksites: WorksiteOption[]
  canManage: boolean
}) {
  useWorksiteFilterPresence()
  const { getFilter, setFilters, clearFilters } = useUrlFilters()
  const worksite = getFilter("faena") || "all"
  const status = getFilter("estado") || "all"
  const [editRow, setEditRow] = React.useState<ContainerRow | null>(null)
  const [deleteRow, setDeleteRow] = React.useState<ContainerRow | null>(null)

  // La búsqueda de texto es la del TopBar (`DataTable` la lee sola): aquí sólo quedan los filtros estructurados.
  const visible = rows.filter((row) =>
    (worksite === "all" || row.worksiteId === worksite)
    && (status === "all" || row.status === status))

  // Faena y estado tienen su select a la vista: sus chips no se repiten bajo la barra (`inBar`), pero siguen contando
  // para «Limpiar filtros».
  const chips: ActiveFilterChip[] = []
  if (worksite !== "all") {
    const name = worksites.find((item) => item.id === worksite)?.name
    if (name) chips.push({ key: "faena", label: "Faena", value: worksite, displayValue: name, inBar: true })
  }
  if (status !== "all") chips.push({ key: "estado", label: "Estado", value: status, displayValue: statusLabel(status), inBar: true })

  const actionsFor = (row: ContainerRow) => canManage ? (
    <RowActions
      label={`contenedor ${row.code}`}
      actions={[
        { label: "Editar", icon: <PencilSimple size={15} />, onSelect: () => setEditRow(row) },
        {
          label: row.inspectionCount > 0 ? "Borrar (tiene inspecciones)" : "Borrar",
          icon: <Trash size={15} />,
          tone: "danger",
          disabled: row.inspectionCount > 0,
          onSelect: () => setDeleteRow(row),
        },
      ]}
    />
  ) : null

  const toolbar = (
    <ListingToolbar
      activeChips={chips}
      onRemoveChip={(key) => setFilters({ [key]: null })}
      onClearAll={() => clearFilters()}
      hasActiveFilters={chips.length > 0}
    >
      <Select value={worksite} onValueChange={(value) => setFilters({ faena: value === "all" ? null : value })}>
        <SelectTrigger aria-label="Faena" className="w-52"><SelectValue placeholder="Faena" /></SelectTrigger>
        <SelectContent>
          <SelectItem value="all">Todas las faenas</SelectItem>
          {worksites.map((item) => <SelectItem key={item.id} value={item.id}>{item.name}</SelectItem>)}
        </SelectContent>
      </Select>
      <Select value={status} onValueChange={(value) => setFilters({ estado: value === "all" ? null : value })}>
        <SelectTrigger aria-label="Estado" className="w-48"><SelectValue placeholder="Estado" /></SelectTrigger>
        <SelectContent>
          <SelectItem value="all">Todos los estados</SelectItem>
          {(Object.keys(CONTAINER_STATUS_LABELS) as ContainerStatus[]).map((value) =>
            <SelectItem key={value} value={value}>{CONTAINER_STATUS_LABELS[value]}</SelectItem>)}
        </SelectContent>
      </Select>
    </ListingToolbar>
  )

  return <div className="space-y-4">
    <DataTable
      toolbar={toolbar}
      caption="Contenedores"
      columns={COLUMNS}
      rows={visible}
      searchKeys={["code", "location", "worksiteName"]}
      pageSize={25}
      emptyTitle="Sin contenedores"
      emptyDescription="Da de alta los contenedores de la faena para poder inspeccionarlos: la inspección del Anexo 14 exige elegir uno del catálogo."
      renderMobileCard={(row) => (
        <ResponsiveDataListCard
          key={row.id}
          headingLevel={2}
          title={<Link href={`/admin/contenedores/${row.id}`}>{row.code}</Link>}
          description={`${row.worksiteName} · ${row.location}`}
          status={<div className="flex flex-col items-end gap-1">
            <MetaBadge meta={{ label: statusLabel(row.status), variant: containerStatusVariant(row.status) }} />
            {!row.isActive && <MetaBadge meta={{ label: "Retirado", variant: "neutral" }} />}
          </div>}
          actions={actionsFor(row)}
        >
          <ResponsiveDataListField label="Inspecciones">
            <span className="font-mono tabular-nums">{row.inspectionCount}</span>
          </ResponsiveDataListField>
        </ResponsiveDataListCard>
      )}
      renderRow={(row) => <TableRow key={row.id}>
        <TableCell className="font-medium">
          <Link href={`/admin/contenedores/${row.id}`} className="inline-flex items-center gap-1 hover:underline">
            {row.code}
            <ArrowSquareOut size={14} aria-hidden="true" />
          </Link>
          {!row.isActive && <MetaBadge meta={{ label: "Retirado", variant: "neutral" }} className="ml-2" />}
        </TableCell>
        <TableCell>{row.worksiteName}</TableCell>
        <TableCell>{row.location}</TableCell>
        <TableCell><MetaBadge meta={{ label: statusLabel(row.status), variant: containerStatusVariant(row.status) }} /></TableCell>
        <TableCell className="text-right tabular-nums">{row.inspectionCount}</TableCell>
        <TableCell className="text-right">{actionsFor(row)}</TableCell>
      </TableRow>}
    />

    {editRow && <EditContainerDialog
      key={editRow.id}
      row={editRow}
      worksites={worksites}
      open
      onOpenChange={(next) => { if (!next) setEditRow(null) }}
    />}
    {deleteRow && <DeleteContainerDialog
      key={deleteRow.id}
      row={deleteRow}
      open
      onOpenChange={(next) => { if (!next) setDeleteRow(null) }}
    />}
  </div>
}

function WorksiteSelect({ id, value, onChange, worksites, error }: {
  id: string
  value: string
  onChange: (value: string) => void
  worksites: WorksiteOption[]
  error?: boolean
}) {
  return <Select value={value} onValueChange={onChange}>
    <SelectTrigger id={id} error={error}><SelectValue placeholder="Selecciona una faena" /></SelectTrigger>
    <SelectContent>{worksites.map((item) => <SelectItem key={item.id} value={item.id}>{item.name}</SelectItem>)}</SelectContent>
  </Select>
}

function NewContainerDialog({ open, onOpenChange, worksites, defaultWorksiteId }: {
  open: boolean
  onOpenChange: (open: boolean) => void
  worksites: WorksiteOption[]
  defaultWorksiteId: string
}) {
  const [worksiteId, setWorksiteId] = React.useState(defaultWorksiteId)
  const [clientErrors, setClientErrors] = React.useState<Record<string, string>>({})
  const operation = useOperation()
  const fieldError = (name: string) => clientErrors[name] ?? operation.fieldError(name)
  return <Dialog open={open} onOpenChange={(next) => {
    onOpenChange(next)
    if (next) { setWorksiteId(defaultWorksiteId); setClientErrors({}) }
  }}>
    <DialogContent>
      <form noValidate className="space-y-4" onSubmit={(event) => {
        event.preventDefault()
        const form = new FormData(event.currentTarget)
        const text = (key: string) => String(form.get(key) ?? "").trim() || null
        // Todos los errores a la vez, cada uno en su campo.
        const errors: Record<string, string> = {}
        if (!worksiteId) errors.worksiteId = "Selecciona una faena"
        if (!text("code")) errors.code = REQUIRED_MESSAGE
        if (!text("location")) errors.location = REQUIRED_MESSAGE
        setClientErrors(errors)
        if (Object.keys(errors).length > 0) return
        operation.run(() => createContainerAction({
          worksiteId,
          code: text("code"),
          location: text("location"),
          notes: text("notes"),
        }), () => onOpenChange(false))
      }}>
        <DialogHeader>
          <DialogTitle>Nuevo contenedor</DialogTitle>
          <DialogDescription>El código identifica al contenedor aunque cambie de faena, así que es único en todo el sistema.</DialogDescription>
        </DialogHeader>
        <Field label="Faena" htmlFor="new-container-worksite" required error={fieldError("worksiteId")}>
          <WorksiteSelect id="new-container-worksite" value={worksiteId} onChange={setWorksiteId} worksites={worksites} error={!!fieldError("worksiteId")} />
        </Field>
        {/* `htmlFor` + `id` explícitos: con `hint`, Field deja de envolver el
            control en el label, y sin esto el input se queda sin nombre
            accesible (lo destapó e2e/admin-contenedores.spec.ts). */}
        <div className="grid gap-3 md:grid-cols-2">
          <Field label="Código" required hint="Ej: CT-014" htmlFor="new-container-code" error={fieldError("code")}>
            <Input id="new-container-code" name="code" required maxLength={60} error={!!fieldError("code")} />
          </Field>
          <Field label="Ubicación" required hint="Punto dentro de la faena" htmlFor="new-container-location" error={fieldError("location")}>
            <Input id="new-container-location" name="location" required maxLength={300} error={!!fieldError("location")} />
          </Field>
        </div>
        <Field label="Observaciones" htmlFor="new-container-notes">
          <Textarea id="new-container-notes" name="notes" rows={3} maxLength={1000} />
        </Field>
        {operation.message && <p role="status" className="text-sm text-[var(--color-danger)]">{operation.message}</p>}
        <DialogFooter>
          <Button type="button" variant="secondary" onClick={() => onOpenChange(false)}>Cancelar</Button>
          <Button type="submit" disabled={operation.pending}>Crear contenedor</Button>
        </DialogFooter>
      </form>
    </DialogContent>
  </Dialog>
}

function EditContainerDialog({ row, worksites, open, onOpenChange }: {
  row: ContainerRow
  worksites: WorksiteOption[]
  open: boolean
  onOpenChange: (open: boolean) => void
}) {
  const [worksiteId, setWorksiteId] = React.useState(row.worksiteId)
  const [status, setStatus] = React.useState(row.status)
  const [clientErrors, setClientErrors] = React.useState<Record<string, string>>({})
  const operation = useOperation()
  const fieldError = (name: string) => clientErrors[name] ?? operation.fieldError(name)
  return <Dialog open={open} onOpenChange={(next) => {
    onOpenChange(next)
    if (next) { setWorksiteId(row.worksiteId); setStatus(row.status); setClientErrors({}) }
  }}>
    <DialogContent>
      <form noValidate className="space-y-4" onSubmit={(event) => {
        event.preventDefault()
        const form = new FormData(event.currentTarget)
        const text = (key: string) => String(form.get(key) ?? "").trim() || null
        const errors: Record<string, string> = {}
        if (!worksiteId) errors.worksiteId = "Selecciona una faena"
        if (!text("code")) errors.code = REQUIRED_MESSAGE
        if (!text("location")) errors.location = REQUIRED_MESSAGE
        setClientErrors(errors)
        if (Object.keys(errors).length > 0) return
        operation.run(() => updateContainerAction({
          containerId: row.id,
          expectedVersion: row.version,
          worksiteId,
          status,
          code: text("code"),
          location: text("location"),
          notes: text("notes"),
          isActive: form.get("isActive") === "on",
        }), () => onOpenChange(false))
      }}>
        <DialogHeader>
          <DialogTitle>Editar contenedor</DialogTitle>
          <DialogDescription>
            {row.code} · {row.location}. Cambiar la faena traslada el contenedor y queda en auditoría; las inspecciones ya ejecutadas conservan su faena y la etiqueta con que se inspeccionó.
          </DialogDescription>
        </DialogHeader>
        <Field label="Faena" htmlFor={`edit-container-worksite-${row.id}`} required error={fieldError("worksiteId")}>
          <WorksiteSelect id={`edit-container-worksite-${row.id}`} value={worksiteId} onChange={setWorksiteId} worksites={worksites} error={!!fieldError("worksiteId")} />
        </Field>
        <div className="grid gap-3 md:grid-cols-2">
          <Field label="Código" htmlFor={`edit-container-code-${row.id}`} required error={fieldError("code")}>
            <Input id={`edit-container-code-${row.id}`} name="code" defaultValue={row.code} required maxLength={60} error={!!fieldError("code")} />
          </Field>
          <Field label="Ubicación" htmlFor={`edit-container-location-${row.id}`} required error={fieldError("location")}>
            <Input id={`edit-container-location-${row.id}`} name="location" defaultValue={row.location} required maxLength={300} error={!!fieldError("location")} />
          </Field>
        </div>
        <Field label="Estado" htmlFor={`edit-container-status-${row.id}`} required>
          <Select value={status} onValueChange={setStatus}>
            <SelectTrigger id={`edit-container-status-${row.id}`}><SelectValue /></SelectTrigger>
            <SelectContent>
              {(Object.keys(CONTAINER_STATUS_LABELS) as ContainerStatus[]).map((value) =>
                <SelectItem key={value} value={value}>{CONTAINER_STATUS_LABELS[value]}</SelectItem>)}
            </SelectContent>
          </Select>
        </Field>
        <Field label="Observaciones" htmlFor={`edit-container-notes-${row.id}`}>
          <Textarea id={`edit-container-notes-${row.id}`} name="notes" rows={3} defaultValue={row.notes ?? ""} maxLength={1000} />
        </Field>
        <div>
          <Checkbox id={`container-active-${row.id}`} name="isActive" defaultChecked={row.isActive} label="Vigente en el catálogo" />
          <p className="ml-6 text-xs text-[var(--color-text-subtle)]">Un contenedor retirado deja de ofrecerse como sujeto de inspección.</p>
        </div>
        {operation.message && <p role="status" className="text-sm text-[var(--color-danger)]">{operation.message}</p>}
        <DialogFooter>
          <Button type="button" variant="secondary" onClick={() => onOpenChange(false)}>Cancelar</Button>
          <Button type="submit" disabled={operation.pending}>Guardar cambios</Button>
        </DialogFooter>
      </form>
    </DialogContent>
  </Dialog>
}

function DeleteContainerDialog({ row, open, onOpenChange }: {
  row: ContainerRow
  open: boolean
  onOpenChange: (open: boolean) => void
}) {
  const operation = useOperation()
  return <Dialog open={open} onOpenChange={onOpenChange}>
    <DialogContent>
      <form className="space-y-4" onSubmit={(event) => {
        event.preventDefault()
        operation.run(() => deleteContainerAction({ containerId: row.id }), () => onOpenChange(false))
      }}>
        <DialogHeader>
          <DialogTitle>Borrar contenedor</DialogTitle>
          <DialogDescription>
            {row.code} · {row.location}. Sólo se permite para una ficha sin inspecciones. Si ya fue inspeccionado, márcalo como «Fuera de servicio».
          </DialogDescription>
        </DialogHeader>
        {operation.message && <p role="status" className="text-sm text-[var(--color-danger)]">{operation.message}</p>}
        <DialogFooter>
          <Button type="button" variant="secondary" onClick={() => onOpenChange(false)}>Cancelar</Button>
          <Button type="submit" variant="destructive" disabled={operation.pending}>Borrar contenedor</Button>
        </DialogFooter>
      </form>
    </DialogContent>
  </Dialog>
}
