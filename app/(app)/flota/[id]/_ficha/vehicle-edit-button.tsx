"use client"

import * as React from "react"
import { PencilSimple } from "@phosphor-icons/react"
import { Button } from "@/components/ui/button"
import { useOperation } from "@/lib/hooks/use-operation"
import { toast } from "@/lib/toast"
import { VehicleForm } from "@/app/(app)/combustibles/vehiculos/vehicle-form"
import { loadVehicleEditAction, type VehicleEditPayload } from "./edit-vehicle-action"

/**
 * El formulario del padrón de un vehículo, con su apertura. El diálogo se devuelve aparte (`dialog`) para que
 * quien lo abre desde un menú lo dibuje fuera del menú: el menú se desmonta al cerrarse y se llevaría el diálogo.
 * Pide los datos al abrir; mientras llegan, la acción dice que está abriendo. Al guardar, la acción del padrón
 * refresca las pestañas de la ficha.
 */
export function useVehicleEditor(vehicleId: string) {
  const [payload, setPayload] = React.useState<VehicleEditPayload | null>(null)
  const [open, setOpen] = React.useState(false)
  const { pending, run } = useOperation()
  // Cada apertura monta un formulario nuevo: lo que se escribió y se canceló no reaparece.
  const [openCount, setOpenCount] = React.useState(0)

  function openEditor() {
    if (pending) return
    run(
      async () => {
        const result = await loadVehicleEditAction(vehicleId)
        if (!result.ok) return result
        setPayload(result.data)
        setOpenCount((count) => count + 1)
        setOpen(true)
        return { ok: true }
      },
      () => undefined,
      (failure) => toast.error(failure.message ?? "No se pudo abrir el formulario. Inténtalo de nuevo."),
    )
  }

  const dialog = payload ? (
    <VehicleForm
      key={openCount}
      open={open}
      onClose={() => setOpen(false)}
      {...payload.catalogs}
      editVehicle={payload.vehicle}
      maintenanceBrands={payload.maintenanceBrands}
      canTransfer={payload.canTransfer}
    />
  ) : null

  return { openEditor, pending, dialog }
}

/**
 * «Editar vehículo» de la cabecera de la ficha: el formulario del padrón en una hoja lateral,
 * el único lugar donde se edita la identidad del vehículo (crítica 2026-11-15, paso 4b). Mientras
 * abre, sigue enfocable (`aria-disabled`, no `disabled`): al perder el foco, el retorno de la hoja
 * caería en el cuerpo de la página (UI-TRV-17).
 */
export function VehicleEditButton({ vehicleId }: { vehicleId: string }) {
  const editor = useVehicleEditor(vehicleId)
  return (
    <>
      <Button variant="secondary" size="sm" onClick={editor.openEditor} aria-disabled={editor.pending || undefined} aria-busy={editor.pending || undefined}>
        <PencilSimple size={14} aria-hidden />
        {editor.pending ? "Abriendo…" : "Editar vehículo"}
      </Button>
      {editor.dialog}
    </>
  )
}
