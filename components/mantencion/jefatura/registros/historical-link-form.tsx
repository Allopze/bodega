"use client"

import * as React from "react"
import { linkHistoricalAction } from "@/app/(app)/mantencion/registros/historicos/actions"
import { Button } from "@/components/ui/button"
import { Callout } from "@/components/ui/callout"
import { Combobox, type ComboboxOption } from "@/components/ui/combobox"
import { ConfirmDialog } from "@/components/ui/confirm-dialog"
import { Field } from "@/components/ui/field"
import { useOperation } from "@/lib/hooks/use-operation"

/**
 * Identificar el equipo o la faena de una respuesta de formulario. Es definitivo desde la plataforma (el servicio no
 * deja cambiarlo después): por eso el botón dice «Identificar» y un `ConfirmDialog` muestra lo que se va a guardar (UI-HIS-6).
 * Si el servidor rechaza, el diálogo se queda abierto y muestra el motivo: el mensaje sale de `useOperation`, no de un
 * toast que desaparece.
 */
export function HistoricalLinkForm({ sourceKey, needsVehicle, needsWorksite, vehicles, sites }: {
  sourceKey: string; needsVehicle: boolean; needsWorksite: boolean; vehicles: ComboboxOption[]; sites: ComboboxOption[]
}) {
  const [vehicleId, setVehicleId] = React.useState("")
  const [worksiteId, setWorksiteId] = React.useState("")
  const [confirming, setConfirming] = React.useState(false)
  const save = useOperation()
  const vehicleName = vehicles.find((option) => option.value === vehicleId)?.label
  const worksiteName = sites.find((option) => option.value === worksiteId)?.label
  const failure = save.messageTone === "error" ? save.message : ""

  function submit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault()
    // Un intento anterior no debe reaparecer al volver a abrir el diálogo.
    save.setMessage("")
    setConfirming(true)
  }
  function confirm() {
    // Sólo el éxito cierra el diálogo: un rechazo se queda en pantalla con su motivo.
    save.run(
      () => linkHistoricalAction({ sourceKey, vehicleId: vehicleId || undefined, worksiteId: worksiteId || undefined }),
      () => setConfirming(false),
    )
  }
  return (
    <>
      <form onSubmit={submit} className="space-y-4">
        <Callout tone="warning">
          Compara los datos originales antes de elegir. La asociación queda registrada con tu usuario. Una vez guardado, no se puede cambiar desde la plataforma.
        </Callout>
        {needsVehicle && <Field label="Equipo" htmlFor="historical-vehicle"><Combobox id="historical-vehicle" options={vehicles} value={vehicleId} onChange={setVehicleId} clearLabel="Sin identificar" placeholder="Buscar código o patente" /></Field>}
        {needsWorksite && <Field label="Faena" htmlFor="historical-worksite"><Combobox id="historical-worksite" options={sites} value={worksiteId} onChange={setWorksiteId} clearLabel="Sin identificar" placeholder="Buscar faena" /></Field>}
        <Button type="submit" disabled={!vehicleId && !worksiteId}>Identificar</Button>
      </form>
      <ConfirmDialog
        open={confirming}
        onOpenChange={setConfirming}
        variant="warning"
        title="¿Identificar este trabajo?"
        description="Una vez guardado, no se puede cambiar desde la plataforma."
        confirmLabel="Identificar"
        loading={save.pending}
        error={failure || undefined}
        onConfirm={confirm}
      >
        <ul className="space-y-1 text-sm">
          {vehicleId && <li>Equipo: <span className="font-semibold">{vehicleName ?? "Equipo elegido"}</span></li>}
          {worksiteId && <li>Faena: <span className="font-semibold">{worksiteName ?? "Faena elegida"}</span></li>}
        </ul>
      </ConfirmDialog>
    </>
  )
}
