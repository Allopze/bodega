"use client"

import { PencilSimple, ToggleLeft, ToggleRight } from "@phosphor-icons/react"
import { MetaBadge } from "@/components/states/state-badge"
import { Checkbox } from "@/components/ui/checkbox"
import { ResponsiveDataListCard, ResponsiveDataListField } from "@/components/ui/responsive-data-list"
import { RowActions } from "@/components/ui/row-actions"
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
  togglePending: boolean
}

const OPERATIONAL_VARIANT = {
  operativo: "success",
  mantencion: "warning",
  reparacion: "danger",
  baja: "default",
} as const

/** El único estado del equipo: el operacional, y «Inactivo» sólo si no está en baja pero se desactivó. */
export function vehicleStateMeta(vehicle: Pick<VehicleRow, "isActive" | "operationalStatus">) {
  if (!vehicle.isActive && vehicle.operationalStatus !== "baja") return { label: "Inactivo", variant: "default" as const }
  return {
    label: formatFuelVehicleStatus(vehicle.operationalStatus),
    variant: OPERATIONAL_VARIANT[vehicle.operationalStatus as keyof typeof OPERATIONAL_VARIANT] ?? ("default" as const),
  }
}

/** Código interno bajo la patente; sin código, o igual a la patente (equipo «sin patente»), no se repite. */
function secondaryCode(vehicle: VehicleRow): string | null {
  const code = vehicle.code?.trim()
  return code && code !== vehicle.plate ? code : null
}

function VehicleRowActions({ vehicle, onEdit, onToggleRequest, togglePending }: Pick<ItemProps, "vehicle" | "onEdit" | "onToggleRequest" | "togglePending">) {
  return (
    <RowActions
      label={`vehículo ${vehicle.plate}`}
      actions={[
        { label: "Editar", icon: <PencilSimple size={15} />, onSelect: () => onEdit(vehicle) },
        vehicle.isActive
          ? { label: "Desactivar", icon: <ToggleLeft size={15} />, disabled: togglePending, onSelect: () => onToggleRequest(vehicle.id, false) }
          : { label: "Reactivar", icon: <ToggleRight size={15} />, disabled: togglePending, onSelect: () => onToggleRequest(vehicle.id, true) },
      ]}
    />
  )
}

export function VehicleDesktopRow({ vehicle, selected, onSelect, onEdit, onToggleRequest, togglePending }: ItemProps) {
  const code = secondaryCode(vehicle)
  return <TableRow key={vehicle.id}>
    <TableCell><Checkbox labelHidden label={`Seleccionar ${vehicle.plate}`} checked={selected} onChange={() => onSelect(vehicle.id)} onClick={(event) => event.stopPropagation()} /></TableCell>
    <TableCell>
      <span className="block font-mono text-sm font-semibold">{vehicle.plate}</span>
      {code && <span className="block font-mono text-xs text-[var(--color-text-subtle)]">{code}</span>}
    </TableCell>
    <TableCell className="text-sm text-[var(--color-text-muted)]">{vehicle.equipmentTypeName}</TableCell>
    <TableCell className="text-sm text-[var(--color-text-muted)]">{vehicle.worksiteName ?? "—"}</TableCell>
    <TableCell className="text-sm text-[var(--color-text-muted)]">{vehicle.responsibleName ?? "—"}</TableCell>
    <TableCell><MetaBadge meta={vehicleStateMeta(vehicle)} dot /></TableCell>
    <TableCell><div className="flex items-center justify-end"><VehicleRowActions vehicle={vehicle} onEdit={onEdit} onToggleRequest={onToggleRequest} togglePending={togglePending} /></div></TableCell>
  </TableRow>
}

/** TB6: identidad, estado y dos datos; el responsable sólo se escribe cuando lo hay. */
export function VehicleMobileCard({ vehicle, selected, onSelect, onEdit, onToggleRequest, togglePending }: ItemProps) {
  const code = secondaryCode(vehicle)
  return (
    <ResponsiveDataListCard
      headingLevel={2}
      title={<span className="font-mono font-semibold">{vehicle.plate}</span>}
      description={[vehicle.equipmentTypeName, code].filter(Boolean).join(" · ")}
      status={<MetaBadge meta={vehicleStateMeta(vehicle)} dot />}
      actions={
        <>
          {/* La casilla es el primer elemento de la fila de acciones: a la izquierda, con blanco de 44 px en el teléfono. */}
          <span className="mr-auto"><Checkbox label="Seleccionar" aria-label={`Seleccionar ${vehicle.plate}`} checked={selected} onChange={() => onSelect(vehicle.id)} /></span>
          <VehicleRowActions vehicle={vehicle} onEdit={onEdit} onToggleRequest={onToggleRequest} togglePending={togglePending} />
        </>
      }
    >
      <ResponsiveDataListField label="Faena">{vehicle.worksiteName ?? "—"}</ResponsiveDataListField>
      {vehicle.responsibleName && <ResponsiveDataListField label="Responsable">{vehicle.responsibleName}</ResponsiveDataListField>}
    </ResponsiveDataListCard>
  )
}
