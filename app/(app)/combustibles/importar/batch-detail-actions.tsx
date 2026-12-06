"use client"

import { useActionState, useRef, useState } from "react"
import { useRouter } from "next/navigation"
import { Button } from "@/components/ui/button"
import { Combobox } from "@/components/ui/combobox"
import { ConfirmDialog } from "@/components/ui/confirm-dialog"
import { toast } from "@/lib/toast"
import { linkConsumptionPlateAction } from "../actions-consumos"
import type { ActionState } from "@/lib/validation/masters"

const INITIAL_STATE: ActionState = { ok: true }

export function LinkPlateForm({
  batchId, patente, vehicles,
}: {
  batchId: string
  patente: string
  vehicles: Array<{ id: string; plate: string; code?: string | null; type?: string | null }>
}) {
  const router = useRouter()
  const formRef = useRef<HTMLFormElement>(null)
  const [vehicleId, setVehicleId] = useState("")
  const [confirming, setConfirming] = useState(false)
  const [state, formAction, pending] = useActionState(async (_prev: ActionState, fd: FormData) => {
    const res = await linkConsumptionPlateAction(_prev, fd)
    if (res.ok) { toast.success(res.message); router.refresh() }
    else toast.error(res.message)
    return res
  }, INITIAL_STATE)
  const selected = vehicles.find((vehicle) => vehicle.id === vehicleId)
  const options = vehicles.map((vehicle) => ({
    value: vehicle.id,
    label: [vehicle.code, vehicle.plate].filter(Boolean).join(" · "),
    hint: vehicle.type ?? undefined,
  }))

  return (
    <>
      <form ref={formRef} action={formAction} className="flex flex-wrap items-center gap-2">
        <input type="hidden" name="batchId" value={batchId} />
        <input type="hidden" name="patente" value={patente} />
        <input type="hidden" name="vehicleId" value={vehicleId} />
        <Combobox
          options={options}
          value={vehicleId}
          onChange={setVehicleId}
          placeholder="Buscar equipo por código o patente…"
          aria-label={`Equipo para la patente ${patente}`}
          disabled={pending}
          className="w-56"
        />
        <Button type="button" size="sm" disabled={!vehicleId || pending} onClick={() => setConfirming(true)}>
          {pending ? "Vinculando…" : "Vincular"}
        </Button>
        {state.fieldErrors && <span className="text-xs text-[var(--color-danger)]">Revisa los datos</span>}
      </form>
      <ConfirmDialog
        open={confirming}
        onOpenChange={setConfirming}
        variant="warning"
        title="Vincular la patente"
        description={`Todas las cargas de ${patente} de este archivo pasarán a ${selected ? [selected.code, selected.plate].filter(Boolean).join(" · ") : "ese equipo"}, y los próximos reportes de tarjeta usarán el mismo vínculo.`}
        confirmLabel="Vincular"
        onConfirm={() => { setConfirming(false); formRef.current?.requestSubmit() }}
      />
    </>
  )
}
