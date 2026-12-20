"use client"

import {useState, type ReactNode} from "react"
import { useFormAction } from "@/lib/hooks/use-form-action"
import { useFormStatus } from "react-dom"
import { ArrowsMerge, CheckCircle, PencilSimple, Plus, Tag, ToggleLeft, ToggleRight } from "@phosphor-icons/react"
import { AliasManager } from "./alias-manager"
import { CapabilityForm } from "./capability-form"
import { MergeDialog } from "./merge-dialog"
import { PositionForm } from "./position-form"
import { reviewWorkerPositionAction, toggleWorkerCapabilityActiveAction, toggleWorkerPositionActiveAction } from "./actions"
import type { WorkerCapabilityCatalogRow, WorkerPositionCatalogRow } from "./types"
import { Badge } from "@/components/ui/badge"
import { MetaBadge } from "@/components/states/state-badge"
import { DataTable } from "@/components/ui/data-table"
import { PageHeader } from "@/components/ui/page-header"
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs"
import { TableCell, TableRow } from "@/components/ui/table"
import { Button } from "@/components/ui/button"
import { RowActions, type RowAction } from "@/components/ui/row-actions"
import { useActionStateToast } from "@/lib/hooks/use-action-watchers"
import { useOperation } from "@/lib/hooks/use-operation"
import { INITIAL_STATE } from "@/lib/form-state"
import { countOf } from "@/lib/utils"
import {
  DRIVER_LICENSE_CLASS_INFO,
  formatLicenseClassList,
  sortLicenseClasses,
} from "@/lib/validation/driver-licenses"

/** Estado del catálogo. Vive acá y no como mapa suelto en cada celda para que
 *  cargos y capacidades no se separen en etiqueta ni en color. */
function catalogStateMeta(isActive: boolean, labels: { on: string; off: string }) {
  return isActive
    ? { label: labels.on, variant: "success" as const }
    : { label: labels.off, variant: "neutral" as const }
}

const POSITION_COLUMNS = [
  { key: "name", label: "Cargo", sortable: true },
  { key: "workerCount", label: "Trabajadores", sortable: true, width: "w-28" },
  { key: "capabilitySearch", label: "Capacidades y licencia", sortable: false },
  { key: "status", label: "Estado", sortable: false, width: "w-28" },
  { key: "actions", label: "", sortable: false, width: "w-24" },
]

const CAPABILITY_COLUMNS = [
  { key: "name", label: "Capacidad", sortable: true },
  { key: "positionCount", label: "Cargos", sortable: true, width: "w-24" },
  { key: "overrideCount", label: "Excepciones", sortable: true, width: "w-32" },
  { key: "isActive", label: "Estado", sortable: true, width: "w-24" },
  { key: "actions", label: "", sortable: false, width: "w-24" },
]

/**
 * Clases de licencia que exige el cargo. Etiquetas mono compactas con el nombre
 * completo de la clase en `title` (A6): «A4» solo no dice qué habilita.
 */
function LicenseClassTags({ classes }: { classes: readonly string[] }) {
  const sorted = sortLicenseClasses(classes)
  if (sorted.length === 0) return null
  return (
    <span role="group" aria-label={`Exige licencia ${formatLicenseClassList(sorted)}`} className="inline-flex flex-wrap items-center gap-1">
      <span aria-hidden className="text-xs text-[var(--color-text-subtle)]">Licencia</span>
      {sorted.map((code) => (
        <span
          key={code}
          title={DRIVER_LICENSE_CLASS_INFO[code].name}
          className="rounded-[var(--radius-xs)] border border-[var(--color-border)] bg-[var(--color-surface-2)] px-1.5 py-0.5 font-mono text-2xs font-semibold tabular-nums text-[var(--color-text)]"
        >
          {DRIVER_LICENSE_CLASS_INFO[code].short}
        </span>
      ))}
    </span>
  )
}

/** Acción de fila: sólo icono, así que el nombre accesible va en `aria-label`.
 *  `SubmitButton` no sirve acá porque siempre pinta su `label` como texto. */
function ActionSubmit({ label, disabled, children }: { label: string; disabled?: boolean; children: ReactNode }) {
  const { pending } = useFormStatus()
  return (
    <Button type="submit" variant="ghost" size="icon-sm" aria-label={label} title={label} disabled={disabled || pending} aria-busy={pending}>
      {children}
    </Button>
  )
}

/** FormData de un registro del catálogo, para las acciones que se eligen en el menú. */
function catalogFormData(fields: Record<string, string>) {
  const formData = new FormData()
  for (const [key, value] of Object.entries(fields)) formData.set(key, value)
  return formData
}

export function WorkerPositionCatalog({ positions, capabilities }: { positions: WorkerPositionCatalogRow[]; capabilities: WorkerCapabilityCatalogRow[] }) {
  const [positionToEdit, setPositionToEdit] = useState<WorkerPositionCatalogRow | null>(null)
  const [capabilityToEdit, setCapabilityToEdit] = useState<WorkerCapabilityCatalogRow | null>(null)
  const [aliasPosition, setAliasPosition] = useState<WorkerPositionCatalogRow | null>(null)
  const [mergePosition, setMergePosition] = useState<WorkerPositionCatalogRow | null>(null)
  // El alta también vive en la cabecera; desde el catálogo vacío hace falta una
  // salida propia, porque ahí es donde el usuario descubre que no hay nada.
  const [creating, setCreating] = useState<"position" | "capability" | null>(null)
  // La pestaña activa decide qué crea el botón del encabezado: «Nuevo cargo» o «Nueva capacidad».
  const [tab, setTab] = useState<"positions" | "capabilities">("positions")
  const [reviewState, reviewAction] = useFormAction(reviewWorkerPositionAction, { initialState: INITIAL_STATE })
  // Activar/desactivar se elige en el menú de la fila (TB4): es un handler
  // imperativo, no el envío de un `<form>`, así que va con `useOperation`.
  const toggleOperation = useOperation({ feedback: "toast" })

  useActionStateToast([reviewState])

  const positionRows = positions.map((position) => ({
    ...position,
    // Las clases entran al buscador de la barra superior: «A4» encuentra los
    // cargos que la exigen.
    capabilitySearch: [
      ...position.capabilities.map((capability) => capability.name),
      ...sortLicenseClasses(position.requiredLicenseClasses).map((code) => DRIVER_LICENSE_CLASS_INFO[code].short),
    ].join(" "),
    status: `${position.isActive ? "Activo" : "Inactivo"} ${position.needsReview ? "Pendiente de revisión" : "Revisado"}`,
  }))

  /**
   * TB4: a la vista sólo queda la acción contextual (TB3) —marcar revisado un
   * cargo pendiente—; editar, alias, fusionar y activar/desactivar van en el
   * menú «⋯». Un cargo de sistema no se edita, fusiona ni desactiva: esas
   * entradas no aparecen.
   */
  function positionMenu(position: WorkerPositionCatalogRow): RowAction[] {
    return [
      { label: "Editar", icon: <PencilSimple size={15} />, hidden: position.isSystem, onSelect: () => setPositionToEdit(position) },
      { label: "Gestionar alias", icon: <Tag size={15} />, onSelect: () => setAliasPosition(position) },
      { label: "Fusionar en otro cargo", icon: <ArrowsMerge size={15} />, hidden: position.isSystem, onSelect: () => setMergePosition(position) },
      {
        label: position.isActive ? "Desactivar" : "Activar",
        icon: position.isActive ? <ToggleLeft size={15} /> : <ToggleRight size={15} />,
        hidden: position.isSystem,
        disabled: toggleOperation.pending,
        onSelect: () => toggleOperation.run(() => toggleWorkerPositionActiveAction(INITIAL_STATE, catalogFormData({
          id: position.id,
          code: position.code,
          name: position.name,
          needsReview: String(position.needsReview),
          activate: String(!position.isActive),
        }))),
      },
    ]
  }

  function positionActions(position: WorkerPositionCatalogRow) {
    return (
      <div className="flex items-center justify-end gap-1">
        {position.needsReview && !position.isSystem && (
          <form action={reviewAction}>
            <input type="hidden" name="id" value={position.id} />
            <input type="hidden" name="code" value={position.code} />
            <input type="hidden" name="name" value={position.name} />
            <input type="hidden" name="isActive" value={String(position.isActive)} />
            <ActionSubmit label={`Marcar ${position.name} como revisado`}><CheckCircle size={18} /></ActionSubmit>
          </form>
        )}
        <RowActions label={`cargo ${position.name}`} actions={positionMenu(position)} />
      </div>
    )
  }

  function renderPositionRow(position: (typeof positionRows)[number]) {
    return (
      <TableRow key={position.id}>
        <TableCell>
          <p className="text-sm font-semibold text-[var(--color-text)]">{position.name}</p>
          <p className="font-mono text-xs text-[var(--color-text-subtle)]">{position.code}</p>
        </TableCell>
        <TableCell className="text-sm text-[var(--color-text-muted)]">{position.workerCount}</TableCell>
        <TableCell>
          <div className="flex flex-wrap items-center gap-1">
            {position.capabilities.length > 0
              ? position.capabilities.map((capability) => <Badge key={capability.id} variant="info" size="sm">{capability.name}</Badge>)
              : <span className="text-xs text-[var(--color-text-subtle)]">Sin capacidades</span>}
            <LicenseClassTags classes={position.requiredLicenseClasses} />
          </div>
        </TableCell>
        <TableCell>
          <div className="flex flex-wrap gap-1">
            <MetaBadge meta={catalogStateMeta(position.isActive, { on: "Activo", off: "Inactivo" })} size="sm" />
            {position.needsReview && <Badge variant="warning" size="sm">Por revisar</Badge>}
          </div>
        </TableCell>
        <TableCell>{positionActions(position)}</TableCell>
      </TableRow>
    )
  }

  function renderPositionCard(position: (typeof positionRows)[number]) {
    return (
      <article className="rounded-[var(--radius-xl)] border border-[var(--color-border)] bg-[var(--color-surface)] p-4 shadow-[var(--shadow-card)]">
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0"><h2 className="truncate text-sm font-semibold text-[var(--color-text)]">{position.name}</h2><p className="font-mono text-xs text-[var(--color-text-subtle)]">{position.code}</p></div>
          {position.needsReview && <Badge variant="warning" size="sm">Por revisar</Badge>}
        </div>
        <p className="mt-3 text-xs text-[var(--color-text-muted)]">{countOf(position.workerCount, "trabajador")}</p>
        <div className="mt-2 flex flex-wrap items-center gap-1">
          {position.capabilities.map((capability) => <Badge key={capability.id} variant="info" size="sm">{capability.name}</Badge>)}
          <LicenseClassTags classes={position.requiredLicenseClasses} />
        </div>
        <div className="mt-3 border-t border-[var(--color-border)] pt-2">{positionActions(position)}</div>
      </article>
    )
  }

  function capabilityActions(capability: WorkerCapabilityCatalogRow) {
    return (
      <div className="flex items-center justify-end">
        <RowActions
          label={`capacidad ${capability.name}`}
          actions={[
            { label: "Editar", icon: <PencilSimple size={15} />, onSelect: () => setCapabilityToEdit(capability) },
            {
              label: capability.isActive ? "Desactivar" : "Activar",
              icon: capability.isActive ? <ToggleLeft size={15} /> : <ToggleRight size={15} />,
              disabled: toggleOperation.pending,
              onSelect: () => toggleOperation.run(() => toggleWorkerCapabilityActiveAction(INITIAL_STATE, catalogFormData({
                id: capability.id,
                code: capability.code,
                name: capability.name,
                description: capability.description ?? "",
                activate: String(!capability.isActive),
              }))),
            },
          ]}
        />
      </div>
    )
  }

  function renderCapabilityRow(capability: WorkerCapabilityCatalogRow) {
    return (
      <TableRow key={capability.id}>
        <TableCell><p className="text-sm font-semibold text-[var(--color-text)]">{capability.name}</p><p className="font-mono text-xs text-[var(--color-text-subtle)]">{capability.code}</p>{capability.description && <p className="mt-1 text-xs text-[var(--color-text-muted)]">{capability.description}</p>}</TableCell>
        <TableCell className="text-sm text-[var(--color-text-muted)]">{capability.positionCount}</TableCell>
        <TableCell className="text-sm text-[var(--color-text-muted)]">{capability.overrideCount}</TableCell>
        <TableCell><MetaBadge meta={catalogStateMeta(capability.isActive, { on: "Activa", off: "Inactiva" })} size="sm" /></TableCell>
        <TableCell>{capabilityActions(capability)}</TableCell>
      </TableRow>
    )
  }

  function renderCapabilityCard(capability: WorkerCapabilityCatalogRow) {
    return (
      <article className="rounded-[var(--radius-xl)] border border-[var(--color-border)] bg-[var(--color-surface)] p-4 shadow-[var(--shadow-card)]">
        <div className="flex items-start justify-between gap-3"><div><h2 className="text-sm font-semibold text-[var(--color-text)]">{capability.name}</h2><p className="font-mono text-xs text-[var(--color-text-subtle)]">{capability.code}</p></div><MetaBadge meta={catalogStateMeta(capability.isActive, { on: "Activa", off: "Inactiva" })} size="sm" /></div>
        <p className="mt-3 text-xs text-[var(--color-text-muted)]">{countOf(capability.positionCount, "cargo")} · {countOf(capability.overrideCount, "excepción", "excepciones")}</p>
        <div className="mt-3 border-t border-[var(--color-border)] pt-2">{capabilityActions(capability)}</div>
      </article>
    )
  }

  return (
    <>
      <PageHeader
        title="Cargos y capacidades"
        description="Normaliza los cargos de la dotación y define qué capacidades heredan sus trabajadores."
        breadcrumb={[
          { label: "Inicio", href: "/dashboard" },
          { label: "Administración", href: "/admin" },
          { label: "Cargos y capacidades" },
        ]}
        actions={tab === "positions"
          ? <Button size="sm" onClick={() => setCreating("position")}><Plus size={14} />Nuevo cargo</Button>
          : <Button size="sm" onClick={() => setCreating("capability")}><Plus size={14} />Nueva capacidad</Button>}
      />
      <Tabs value={tab} onValueChange={(next) => setTab(next === "capabilities" ? "capabilities" : "positions")}>
        <TabsList className="mb-3">
          <TabsTrigger value="positions">Cargos <span className="ml-1.5 text-xs text-[var(--color-text-subtle)]">{positions.length}</span></TabsTrigger>
          <TabsTrigger value="capabilities">Capacidades <span className="ml-1.5 text-xs text-[var(--color-text-subtle)]">{capabilities.length}</span></TabsTrigger>
        </TabsList>
        <TabsContent value="positions">
          <DataTable caption="Catálogo de cargos" columns={POSITION_COLUMNS} rows={positionRows} searchKeys={["name", "code", "capabilitySearch", "status"]} pageSize={25} emptyTitle="Sin cargos" emptyDescription="Crea el primer cargo para asignarlo a los trabajadores." emptyAction={<Button size="sm" onClick={() => setCreating("position")}><Plus size={14} />Nuevo cargo</Button>} renderRow={renderPositionRow} renderMobileCard={renderPositionCard} />
        </TabsContent>
        <TabsContent value="capabilities">
          <p className="mb-3 text-xs text-[var(--color-text-muted)]">
            Las excepciones son personas a las que se les agregó o quitó la capacidad aparte de la que hereda su cargo.
          </p>
          <DataTable caption="Catálogo de capacidades" columns={CAPABILITY_COLUMNS} rows={capabilities} searchKeys={["name", "code", "description"]} pageSize={25} emptyTitle="Sin capacidades" emptyDescription="Crea una capacidad para clasificar las funciones de los cargos." emptyAction={<Button size="sm" onClick={() => setCreating("capability")}><Plus size={14} />Nueva capacidad</Button>} renderRow={renderCapabilityRow} renderMobileCard={renderCapabilityCard} />
        </TabsContent>
      </Tabs>
      <PositionForm key={positionToEdit?.id ?? "closed-position"} open={Boolean(positionToEdit)} onClose={() => setPositionToEdit(null)} editPosition={positionToEdit} capabilities={capabilities} />
      <PositionForm key="nuevo-cargo" open={creating === "position"} onClose={() => setCreating(null)} capabilities={capabilities} />
      <CapabilityForm key={capabilityToEdit?.id ?? "closed-capability"} open={Boolean(capabilityToEdit)} onClose={() => setCapabilityToEdit(null)} editCapability={capabilityToEdit} />
      <CapabilityForm key="nueva-capacidad" open={creating === "capability"} onClose={() => setCreating(null)} />
      <AliasManager key={aliasPosition?.id ?? "closed-alias"} position={aliasPosition} open={Boolean(aliasPosition)} onClose={() => setAliasPosition(null)} />
      <MergeDialog key={mergePosition?.id ?? "closed-merge"} position={mergePosition} positions={positions} open={Boolean(mergePosition)} onClose={() => setMergePosition(null)} />
    </>
  )
}
