"use client"

import * as React from "react"
import { CaretDown } from "@phosphor-icons/react"
import { Button } from "@/components/ui/button"
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger } from "@/components/ui/dropdown-menu"
import { useVehicleDecommission, useVehicleReactivate } from "../_estado/vehicle-estado-dialogs"
import { useVehicleEditor } from "./vehicle-edit-button"
import { useVehicleOwnershipEditor } from "./vehicle-ownership-button"

/**
 * «Más acciones» de la cabecera de la ficha del vehículo (UIUX-198): todo lo que cambia el equipo y no es la tarea
 * de todos los días, en un solo menú y en todas las pestañas — «Editar vehículo», «Propietario y ubicación», y «Dar
 * de baja» o «Reactivar equipo». Antes eran dos botones en la cabecera y la baja vivía en una franja aparte que sólo
 * tenía el Resumen. Es el mismo menú que usa la pestaña Mantención (UI-FIC-7), y como allí los diálogos se dibujan
 * fuera de él, que se desmonta al cerrarse. Qué ítems hay lo decide el servidor (`VehicleFichaContext`); cada acción
 * vuelve a exigir su permiso.
 */
export function VehicleFichaMoreActions({
  vehicleId,
  code,
  today,
  canEditVehicle,
  canDecommission,
  canReactivate,
}: {
  vehicleId: string
  /** Cómo se nombra el equipo en los diálogos («Dar de baja KA-115»). */
  code: string
  /** Hoy en Chile, calculado en el servidor: la fecha de la baja no puede ser posterior. */
  today: string
  canEditVehicle: boolean
  canDecommission: boolean
  canReactivate: boolean
}) {
  const vehicle = useVehicleEditor(vehicleId)
  const owner = useVehicleOwnershipEditor(vehicleId)
  const decommission = useVehicleDecommission({ vehicleId, code, today })
  const reactivate = useVehicleReactivate({ vehicleId, code })
  const triggerRef = React.useRef<HTMLButtonElement>(null)
  if (!canEditVehicle && !canDecommission && !canReactivate) return null
  return (
    <>
      <DropdownMenu modal={false}>
        <DropdownMenuTrigger asChild>
          {/* Mientras «Editar vehículo» o «Propietario y ubicación» piden sus datos, el menú lo dice. */}
          <Button ref={triggerRef} variant="ghost" size="sm" loading={vehicle.pending || owner.pending}>
            Más acciones
            <CaretDown className="h-3.5 w-3.5 shrink-0" aria-hidden />
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent
          align="end"
          // Igual que en Mantención: un clic en el disparador mientras el menú sale no debe cerrarlo y reabrirlo.
          onPointerDownOutside={(event) => {
            if (event.target instanceof Node && triggerRef.current?.contains(event.target)) event.preventDefault()
          }}
        >
          {canEditVehicle && <DropdownMenuItem onSelect={() => vehicle.openEditor()}>Editar vehículo</DropdownMenuItem>}
          {canEditVehicle && <DropdownMenuItem onSelect={() => owner.openEditor()}>Propietario y ubicación</DropdownMenuItem>}
          {canReactivate && <DropdownMenuItem onSelect={reactivate.open}>Reactivar equipo</DropdownMenuItem>}
          {canDecommission && (
            <>
              {canEditVehicle && <DropdownMenuSeparator />}
              {/* La acción grave va última y en rojo, como «Eliminar» en `RowActions` (TB4). */}
              <DropdownMenuItem
                className="text-[var(--color-danger-ink)] focus:text-[var(--color-danger-ink)] data-highlighted:text-[var(--color-danger-ink)]"
                onSelect={decommission.open}
              >
                Dar de baja
              </DropdownMenuItem>
            </>
          )}
        </DropdownMenuContent>
      </DropdownMenu>
      {vehicle.dialog}
      {owner.dialog}
      {decommission.dialog}
      {reactivate.dialog}
    </>
  )
}
