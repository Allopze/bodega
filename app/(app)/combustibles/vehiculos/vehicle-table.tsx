"use client"

import { useWorksiteFilterPresence } from "@/components/layout/header-context"
import * as React from "react"
import { DataTable } from "@/components/ui/data-table"
import { useCatalogSheet } from "@/components/admin/use-catalog-sheet"
import { ListingToolbar } from "@/components/ui/listing-toolbar"
import { ListingViews } from "@/components/ui/listing-views"
import { DensityToggle } from "@/components/ui/table-controls"
import { Button } from "@/components/ui/button"
import { Checkbox } from "@/components/ui/checkbox"
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter } from "@/components/ui/dialog"
import { Label } from "@/components/ui/field"
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"
import { Textarea } from "@/components/ui/textarea"
import { toast } from "@/lib/toast"
import { toggleFuelVehicleActiveAction, bulkToggleFuelVehicleActiveAction } from "../actions"
import { VehicleForm } from "./vehicle-form"
import { VehicleDesktopRow, VehicleMobileCard, type VehicleRow } from "./vehicle-catalog-items"
import { COLUMNS, CONTRACT } from "./catalog-contract"
import { countOf, pluralize } from "@/lib/utils"
import type { PadronBrandOption } from "@/lib/mantencion/padron-identity"

const MIN_REASON_LENGTH = 5
/** Radix prohíbe `value=""` en un ítem: este centinela es «sin filtro». */
const ALL = "_all"

/** Faenas o tipos presentes en la lista, sin repetir y por nombre. */
function distinctOptions(items: Array<{ id: string; name: string }>) {
  const byId = new Map(items.map((item) => [item.id, item.name]))
  return [...byId].map(([id, name]) => ({ id, name })).sort((a, b) => a.name.localeCompare(b.name, "es"))
}

async function toggleVehicleActive(_prev: unknown, formData: FormData) {
  const id = formData.get("id") as string
  const activate = formData.get("activate") === "true"
  const reason = String(formData.get("reason") ?? "")
  return toggleFuelVehicleActiveAction(id, activate, reason)
}

export function VehicleCatalogTable({ vehicles, worksites, users, equipmentTypes, suppliers, products, maintenanceBrands, canTransfer = false }: {
  vehicles: VehicleRow[]
  worksites: Array<{ id: string; name: string }>
  users: Array<{ id: string; name: string }>
  equipmentTypes: Array<{ id: string; name: string; category: string; defaultMeterType: string; defaultPerformanceUnit: string; isActive: boolean }>
  suppliers: Array<{ id: string; name: string }>
  products: Array<{ id: string; name: string; unit: string; isActive: boolean }>
  /** Marcas de Mantención para los vehículos que están en ella (crítica 2026-11-15, paso 4b). */
  maintenanceBrands: PadronBrandOption[]
  canTransfer?: boolean
}) {
  const {
    sheetOpen: formOpen,
    editRow: editVehicle,
    openEdit,
    closeSheet,
    toggleAction,
    togglePending,
  } = useCatalogSheet<VehicleRow>(toggleVehicleActive)
  // Activar y desactivar exigen motivo (CO-025/CO-028): un único diálogo
  // simétrico para ambas direcciones, no sólo para la baja.
  const [toggleTarget, setToggleTarget] = React.useState<{ id: string; activate: boolean } | null>(null)
  const [toggleReason, setToggleReason] = React.useState("")
  const [tab, setTab] = React.useState<"active" | "inactive">("active")
  // Sin buscador propio a propósito: la tabla sólo se dibuja en
  // `/admin/flota-catalogos/vehiculos` (`/combustibles/vehiculos` redirige ahí),
  // donde la barra superior SÍ muestra «Filtrar en esta página», y `DataTable` se
  // conecta a ella sola. Un input propio dejaba dos buscadores y el de la barra
  // no filtraba nada (2026-11-07).
  const [selectedIds, setSelectedIds] = React.useState<Set<string>>(new Set())
  const [bulkActionType, setBulkActionType] = React.useState<"activate" | "deactivate" | null>(null)
  const [bulkReason, setBulkReason] = React.useState("")
  const [bulkPending, setBulkPending] = React.useState(false)

  // Filtros estructurados de la página (A2): faena y tipo. El texto sigue en la barra superior.
  const [worksiteFilter, setWorksiteFilter] = React.useState(ALL)
  useWorksiteFilterPresence()
  const [typeFilter, setTypeFilter] = React.useState(ALL)
  const worksiteOptions = React.useMemo(() => distinctOptions(vehicles.flatMap((v) => v.worksiteId && v.worksiteName ? [{ id: v.worksiteId, name: v.worksiteName }] : [])), [vehicles])
  const typeOptions = React.useMemo(() => distinctOptions(vehicles.map((v) => ({ id: v.equipmentTypeId, name: v.equipmentTypeName }))), [vehicles])
  const filteredVehicles = React.useMemo(
    () => vehicles.filter((v) => (worksiteFilter === ALL || v.worksiteId === worksiteFilter) && (typeFilter === ALL || v.equipmentTypeId === typeFilter)),
    [vehicles, worksiteFilter, typeFilter],
  )
  const hasFilter = worksiteFilter !== ALL || typeFilter !== ALL

  const activeVehicles = React.useMemo(() => filteredVehicles.filter((v) => v.isActive), [filteredVehicles])
  const inactiveVehicles = React.useMemo(() => filteredVehicles.filter((v) => !v.isActive), [filteredVehicles])

  // La selección no sobrevive a un cambio de pestaña ni de filtro: una acción en lote sólo debe alcanzar lo que se ve.
  React.useEffect(() => { setSelectedIds(new Set()) }, [tab, worksiteFilter, typeFilter])

  // ── Bulk selection helpers ────────────────────────────────────────────────
  // "Seleccionar todo" debe operar sobre lo que el usuario ve en la tabla
  // (filtrado por búsqueda + página actual), no sobre el tab completo — antes
  // marcaba vehículos ocultos por el buscador o en otras páginas.
  const [visibleActiveIds, setVisibleActiveIds] = React.useState<Set<string>>(new Set())
  const [visibleInactiveIds, setVisibleInactiveIds] = React.useState<Set<string>>(new Set())
  const onVisibleActiveRowsChange = React.useCallback(
    (rows: VehicleRow[]) => setVisibleActiveIds(new Set(rows.map((r) => r.id))), [])
  const onVisibleInactiveRowsChange = React.useCallback(
    (rows: VehicleRow[]) => setVisibleInactiveIds(new Set(rows.map((r) => r.id))), [])
  const allIds = tab === "active" ? visibleActiveIds : visibleInactiveIds
  const allSelected = allIds.size > 0 && allIds.size === selectedIds.size
    && Array.from(allIds).every((id) => selectedIds.has(id))

  const selectAllRef = React.useRef<HTMLInputElement>(null)

  React.useEffect(() => {
    if (selectAllRef.current) {
      selectAllRef.current.indeterminate = selectedIds.size > 0 && !allSelected
    }
  }, [selectedIds, allSelected])

  function toggleSelect(id: string) {
    setSelectedIds((prev) => {
      const next = new Set(prev)
      if (next.has(id)) next.delete(id)
      else next.add(id)
      return next
    })
  }

  function toggleSelectAll() {
    setSelectedIds((prev) => {
      const next = new Set(prev)
      if (allSelected) allIds.forEach((id) => next.delete(id))
      else allIds.forEach((id) => next.add(id))
      return next
    })
  }

  // Columns with checkbox
  const CHECKBOX_WIDTH = "w-10"
  const COLUMNS_WITH_CHECKBOX = [
    { key: "_sel", label: "Sel.", sortable: false, width: CHECKBOX_WIDTH },
    ...COLUMNS,
  ]

  const onToggleRequest = React.useCallback((id: string, activate: boolean) => {
    setToggleReason("")
    setToggleTarget({ id, activate })
  }, [])

  const renderRow = React.useCallback((v: VehicleRow) => {
    return <VehicleDesktopRow vehicle={v} selected={selectedIds.has(v.id)} onSelect={toggleSelect} onEdit={openEdit} onToggleRequest={onToggleRequest} togglePending={togglePending} />
  }, [openEdit, onToggleRequest, togglePending, selectedIds])

  const renderMobileCard = React.useCallback((v: VehicleRow) => {
    return <VehicleMobileCard vehicle={v} selected={selectedIds.has(v.id)} onSelect={toggleSelect} onEdit={openEdit} onToggleRequest={onToggleRequest} togglePending={togglePending} />
  }, [openEdit, onToggleRequest, togglePending, selectedIds])

  return (
    <>
      <div>
        {/* «Activos»/«Inactivos» son el estado (A5) y van de vistas; faena y tipo son filtros. La barra queda fuera
            de las dos tablas para que cambiar de vista no la remonte. */}
        <ListingToolbar
          views={(
            <ListingViews
              ariaLabel="Estado de los vehículos"
              onSelect={(key) => setTab(key as "active" | "inactive")}
              views={[
                { key: "active", label: "Activos", count: activeVehicles.length, active: tab === "active" },
                { key: "inactive", label: "Inactivos", count: inactiveVehicles.length, active: tab === "inactive" },
              ]}
            />
          )}
          hasActiveFilters={hasFilter}
          onClearAll={() => { setWorksiteFilter(ALL); setTypeFilter(ALL) }}
          clearLabel="Quitar filtros"
          actions={<DensityToggle rows={(tab === "active" ? activeVehicles : inactiveVehicles).length} />}
        >
          <Select value={worksiteFilter} onValueChange={setWorksiteFilter}>
            <SelectTrigger className="w-52" aria-label="Filtrar por faena"><SelectValue placeholder="Faena" /></SelectTrigger>
            <SelectContent>
              <SelectItem value={ALL}>Todas las faenas</SelectItem>
              {worksiteOptions.map((item) => <SelectItem key={item.id} value={item.id}>{item.name}</SelectItem>)}
            </SelectContent>
          </Select>
          <Select value={typeFilter} onValueChange={setTypeFilter}>
            <SelectTrigger className="w-52" aria-label="Filtrar por tipo de equipo"><SelectValue placeholder="Tipo de equipo" /></SelectTrigger>
            <SelectContent>
              <SelectItem value={ALL}>Todos los tipos</SelectItem>
              {typeOptions.map((item) => <SelectItem key={item.id} value={item.id}>{item.name}</SelectItem>)}
            </SelectContent>
          </Select>
        </ListingToolbar>

        {/* «Seleccionar todo» sólo si la pestaña tiene filas que marcar. */}
        {(tab === "active" ? activeVehicles : inactiveVehicles).length > 0 && (
          <div className="flex items-center gap-3 mb-3">
            <Checkbox
              ref={selectAllRef}
              checked={allSelected}
              onChange={toggleSelectAll}
              label={<span className="text-xs text-[var(--color-text-subtle)]">
                Seleccionar todo
              </span>}
            />
          </div>
        )}

        {selectedIds.size > 0 && (
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-[var(--color-border)] bg-[var(--color-chrome)] px-4 py-2 mb-3">
            <span className="text-sm font-medium text-[var(--color-text)]">
              {countOf(selectedIds.size, "vehículo")} {pluralize(selectedIds.size, "seleccionado", "seleccionados")}
            </span>
            <div className="flex items-center gap-2">
              {tab === "inactive" && (
                <Button
                  type="button"
                  size="sm"
                  variant="secondary"
                  onClick={() => setBulkActionType("activate")}
                >
                  Activar seleccionados
                </Button>
              )}
              {tab === "active" && (
                <Button
                  type="button"
                  size="sm"
                  variant="secondary"
                  onClick={() => setBulkActionType("deactivate")}
                >
                  Desactivar seleccionados
                </Button>
              )}
              <Button type="button" size="sm" variant="ghost" onClick={() => setSelectedIds(new Set())}>
                Limpiar selección
              </Button>
            </div>
          </div>
        )}

        {tab === "active" ? (
          <DataTable
            key="active"
            caption="Vehículos activos"
            columns={COLUMNS_WITH_CHECKBOX}
            rows={activeVehicles}
            searchKeys={CONTRACT.searchKeys as (keyof VehicleRow)[]}
            tableClassName="table-fixed min-w-0"
            hideDensityToggle
            pageSize={25}
            emptyTitle="Sin vehículos activos"
            emptyDescription={hasFilter ? "Ningún vehículo activo coincide con la faena y el tipo elegidos." : "No hay vehículos activos en el catálogo."}
            renderRow={renderRow}
            renderMobileCard={renderMobileCard}
            onVisibleRowsChange={onVisibleActiveRowsChange}
          />
        ) : (
          <DataTable
            key="inactive"
            caption="Vehículos inactivos"
            columns={COLUMNS_WITH_CHECKBOX}
            rows={inactiveVehicles}
            searchKeys={CONTRACT.searchKeys as (keyof VehicleRow)[]}
            tableClassName="table-fixed min-w-0"
            hideDensityToggle
            pageSize={25}
            emptyTitle="Sin vehículos inactivos"
            emptyDescription={hasFilter ? "Ningún vehículo inactivo coincide con la faena y el tipo elegidos." : "No hay vehículos dados de baja en el catálogo."}
            renderRow={renderRow}
            renderMobileCard={renderMobileCard}
            onVisibleRowsChange={onVisibleInactiveRowsChange}
          />
        )}
      </div>

      {/* Activar/desactivar exige motivo (CO-025/CO-028): mismo diálogo para ambas direcciones. */}
      <Dialog open={toggleTarget !== null} onOpenChange={(open) => { if (!open) setToggleTarget(null) }}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>{toggleTarget?.activate ? "¿Activar vehículo?" : "¿Desactivar vehículo?"}</DialogTitle>
          </DialogHeader>
          <p className="text-sm text-[var(--color-text-muted)]">
            {toggleTarget?.activate
              ? "El vehículo volverá a aparecer en las listas de selección."
              : "El vehículo quedará inactivo y no aparecerá en las listas de selección. Esta acción no elimina sus cargas ni registros históricos, y puede revertirse volviendo a activarlo."}
          </p>
          <div>
            <Label htmlFor="vehicle-toggle-reason" required>Motivo</Label>
            <Textarea
              id="vehicle-toggle-reason"
              value={toggleReason}
              onChange={(event) => setToggleReason(event.target.value)}
              rows={3}
              maxLength={500}
              placeholder="Registra el antecedente operacional de este cambio"
            />
          </div>
          <DialogFooter>
            <Button variant="secondary" onClick={() => setToggleTarget(null)} disabled={togglePending}>Cancelar</Button>
            <Button
              variant={toggleTarget?.activate ? "primary" : "signal"}
              disabled={togglePending || toggleReason.trim().length < MIN_REASON_LENGTH}
              onClick={() => {
                if (!toggleTarget) return
                const fd = new FormData()
                fd.set("id", toggleTarget.id)
                fd.set("activate", String(toggleTarget.activate))
                fd.set("reason", toggleReason)
                React.startTransition(() => {
                  toggleAction(fd)
                })
                setToggleTarget(null)
              }}
            >
              {togglePending ? "Guardando..." : (toggleTarget?.activate ? "Activar" : "Desactivar")}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Bulk action dialog — mismo motivo obligatorio que el individual. */}
      <Dialog open={bulkActionType !== null} onOpenChange={(open) => { if (!open) setBulkActionType(null) }}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>{bulkActionType === "activate" ? "¿Activar vehículos seleccionados?" : "¿Desactivar vehículos seleccionados?"}</DialogTitle>
          </DialogHeader>
          <p className="text-sm text-[var(--color-text-muted)]">
            {`Se ${bulkActionType === "activate" ? "activarán" : "desactivarán"} ${countOf(selectedIds.size, "vehículo")}. Esta acción no elimina cargas ni registros históricos y puede revertirse individualmente.`}
          </p>
          <div>
            <Label htmlFor="vehicle-bulk-toggle-reason" required>Motivo</Label>
            <Textarea
              id="vehicle-bulk-toggle-reason"
              value={bulkReason}
              onChange={(event) => setBulkReason(event.target.value)}
              rows={3}
              maxLength={500}
              placeholder="Registra el antecedente operacional de este cambio"
            />
          </div>
          <DialogFooter>
            <Button variant="secondary" onClick={() => setBulkActionType(null)} disabled={bulkPending}>Cancelar</Button>
            <Button
              variant={bulkActionType === "activate" ? "primary" : "signal"}
              disabled={bulkPending || bulkReason.trim().length < MIN_REASON_LENGTH}
              onClick={async () => {
                setBulkPending(true)
                const fd = new FormData()
                fd.set("ids", Array.from(selectedIds).join(","))
                fd.set("activate", String(bulkActionType === "activate"))
                fd.set("reason", bulkReason)
                let res
                try {
                  res = await bulkToggleFuelVehicleActiveAction({ ok: true, message: "" }, fd)
                  setBulkActionType(null)
                  setSelectedIds(new Set())
                  setBulkReason("")
                } finally {
                  setBulkPending(false)
                }
                if (res.ok) toast.success(res.message ?? "Operación exitosa")
                else toast.error(res.message ?? "Error al realizar la operación")
              }}
            >
              {bulkPending ? "Guardando..." : (bulkActionType === "activate" ? "Activar" : "Desactivar")}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <VehicleForm
        key={editVehicle?.id ?? "nuevo"}
        open={formOpen}
        onClose={closeSheet}
        worksites={worksites}
        users={users}
        equipmentTypes={equipmentTypes}
        suppliers={suppliers}
        products={products}
        editVehicle={editVehicle}
        highlightSaved
        maintenanceBrands={maintenanceBrands}
        canTransfer={canTransfer}
      />
    </>
  )
}
