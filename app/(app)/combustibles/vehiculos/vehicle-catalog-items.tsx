"use client"

import { CatalogRowActions } from "@/components/admin/catalog-row-actions"
import { MetaBadge } from "@/components/states/state-badge"
import { Checkbox } from "@/components/ui/checkbox"
import { TableCell, TableRow } from "@/components/ui/table"
import { formatFuelVehicleStatus } from "@/lib/combustibles/validation"
import type { VehicleForEdit } from "./vehicle-form"

export type VehicleRow = VehicleForEdit & {
  equipmentTypeName: string
  usualFuelSupplierName: string | null
  worksiteName: string | null
  responsibleName: string | null
  isActive: boolean
}
interface ItemProps {
  vehicle: VehicleRow
  selected: boolean
  onSelect: (id: string) => void
  onEdit: (vehicle: VehicleRow) => void
  // Activar y desactivar exigen motivo (CO-025/CO-028): ambas direcciones
  // abren el mismo diálogo de confirmación, no sólo la baja.
  onToggleRequest: (id: string, activate: boolean) => void
  toggleAction: (formData: FormData) => void
  togglePending: boolean
}

function operationalStatus(vehicle: VehicleRow) {
  return formatFuelVehicleStatus(vehicle.operationalStatus)
}

export function VehicleDesktopRow({ vehicle, selected, onSelect, onEdit, onToggleRequest, toggleAction, togglePending }: ItemProps) {
  return <TableRow key={vehicle.id}>
    <TableCell><Checkbox labelHidden label={`Seleccionar ${vehicle.plate}`} checked={selected} onChange={() => onSelect(vehicle.id)} onClick={(event) => event.stopPropagation()} /></TableCell>
    <TableCell className="font-mono text-sm font-semibold">{vehicle.plate}</TableCell>
    <TableCell className="text-sm text-[var(--color-text-muted)]">{vehicle.equipmentTypeName}</TableCell>
    <TableCell className="text-sm text-[var(--color-text-muted)]">{vehicle.worksiteName ?? "—"}</TableCell>
    <TableCell className="text-sm text-[var(--color-text-muted)]">{vehicle.responsibleName ?? "—"}</TableCell>
    <TableCell className="text-sm text-[var(--color-text-muted)]">{operationalStatus(vehicle)}</TableCell>
    <TableCell><MetaBadge meta={{ label: `${vehicle.isActive ? "Activo" : "Inactivo"}`, variant: vehicle.isActive ? "success" : "default" }} dot className="w-20 justify-center" /></TableCell>
    <TableCell><div className="flex items-center justify-end gap-2"><CatalogRowActions id={vehicle.id} isActive={vehicle.isActive} label={`vehículo ${vehicle.plate}`} onEdit={() => onEdit(vehicle)} toggleAction={toggleAction} onToggleRequest={onToggleRequest} togglePending={togglePending} /></div></TableCell>
  </TableRow>
}

export function VehicleMobileCard({ vehicle, selected, onSelect, onEdit, onToggleRequest, toggleAction, togglePending }: ItemProps) {
  return <article key={vehicle.id} className="rounded-[var(--radius-2xl)] bg-[var(--color-surface)] p-4 shadow-[var(--shadow-card)]">
    {/* La casilla dibuja 16 px: en el teléfono su `<label>` se lleva a 44 × 44 para marcarla con el pulgar, y el
        margen negativo compensa el crecimiento para que la tarjeta no cambie (UIUX-22). */}
    <div className="flex items-start justify-between gap-3"><div className="flex min-w-0 flex-1 items-center gap-2"><span className="-m-3.5 flex [&>label]:size-11 [&>label]:justify-center"><Checkbox labelHidden label={`Seleccionar ${vehicle.plate}`} checked={selected} onChange={() => onSelect(vehicle.id)} /></span><div><p className="font-mono text-sm font-semibold text-[var(--color-text)]">{vehicle.plate}</p><p className="text-xs text-[var(--color-text-muted)]">{vehicle.equipmentTypeName}</p></div></div><MetaBadge meta={{ label: `${vehicle.isActive ? "Activo" : "Inactivo"}`, variant: vehicle.isActive ? "success" : "default" }} dot className="shrink-0" /></div>
    <dl className="mt-3 grid grid-cols-2 gap-x-3 gap-y-2 text-xs"><div><dt className="text-[var(--color-text-subtle)]">Faena</dt><dd className="text-[var(--color-text-muted)]">{vehicle.worksiteName ?? "—"}</dd></div><div><dt className="text-[var(--color-text-subtle)]">Responsable</dt><dd className="text-[var(--color-text-muted)]">{vehicle.responsibleName ?? "—"}</dd></div><div className="col-span-2"><dt className="text-[var(--color-text-subtle)]">Estado operacional</dt><dd className="text-[var(--color-text-muted)]">{operationalStatus(vehicle)}</dd></div></dl>
    <div className="mt-3 flex items-center justify-end gap-2 border-t border-[var(--color-border)] pt-2"><CatalogRowActions id={vehicle.id} isActive={vehicle.isActive} label={`vehículo ${vehicle.plate}`} onEdit={() => onEdit(vehicle)} toggleAction={toggleAction} onToggleRequest={onToggleRequest} togglePending={togglePending} /></div>
  </article>
}
