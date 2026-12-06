"use client"

import { Button } from "@/components/ui/button"
import { useVehicleDecommission, useVehicleReactivate } from "./vehicle-estado-dialogs"

/**
 * Botones de baja y reactivación de la ficha del equipo.
 *
 * El control que los pinta es un componente de servidor (`VehicleFichaEstado`
 * resuelve permisos y la baja vigente), y los diálogos son hooks de cliente:
 * este puente es el que cruza la frontera (UIUX-198).
 */
export function VehicleEstadoActions({
  vehicleId,
  code,
  today,
  canDecommission,
  canReactivate,
}: {
  vehicleId: string
  code: string
  today: string
  canDecommission: boolean
  canReactivate: boolean
}) {
  const decommission = useVehicleDecommission({ vehicleId, code, today })
  const reactivate = useVehicleReactivate({ vehicleId, code })

  return (
    <>
      {canDecommission ? (
        <Button type="button" variant="secondary" size="sm" onClick={decommission.open}>
          Dar de baja
        </Button>
      ) : null}
      {canReactivate ? (
        <Button type="button" variant="secondary" size="sm" onClick={reactivate.open}>
          Reactivar
        </Button>
      ) : null}
      {decommission.dialog}
      {reactivate.dialog}
    </>
  )
}
