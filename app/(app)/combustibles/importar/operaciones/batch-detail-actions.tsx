"use client"

import { useActionState, useRef, useState } from "react"
import { useRouter } from "next/navigation"
import { Button } from "@/components/ui/button"
import { Combobox } from "@/components/ui/combobox"
import { ConfirmDialog } from "@/components/ui/confirm-dialog"
import { toast } from "@/lib/toast"
import { linkOperationVehicleAction, linkOperationWorksiteAction } from "../../actions-operaciones-batch"
import type { ActionState } from "@/lib/validation/masters"

const INITIAL_STATE: ActionState = { ok: true }

export function LinkOperationVehicleForm({
  batchId, plate, vehicles,
}: {
  batchId: string
  plate: string
  vehicles: Array<{ id: string; plate: string; code?: string | null; type?: string | null }>
}) {
  const router = useRouter()
  const formRef = useRef<HTMLFormElement>(null)
  const [vehicleId, setVehicleId] = useState("")
  const [confirming, setConfirming] = useState(false)
  const [state, formAction, pending] = useActionState(async (_prev: ActionState, fd: FormData) => {
    const res = await linkOperationVehicleAction(_prev, fd)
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
        <input type="hidden" name="plate" value={plate} />
        <input type="hidden" name="vehicleId" value={vehicleId} />
        <Combobox
          options={options}
          value={vehicleId}
          onChange={setVehicleId}
          placeholder="Buscar equipo por código o patente…"
          aria-label={`Equipo para la patente ${plate}`}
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
        description={`Todas las cargas de ${plate} de este archivo pasarán a ${selected ? [selected.code, selected.plate].filter(Boolean).join(" · ") : "ese equipo"}.`}
        confirmLabel="Vincular"
        onConfirm={() => { setConfirming(false); formRef.current?.requestSubmit() }}
      />
    </>
  )
}

export function LinkOperationWorksiteForm({
  batchId, faenaNombre, worksites,
}: {
  batchId: string
  faenaNombre: string
  worksites: Array<{ id: string; name: string }>
}) {
  const router = useRouter()
  const formRef = useRef<HTMLFormElement>(null)
  const [worksiteId, setWorksiteId] = useState("")
  const [confirming, setConfirming] = useState(false)
  const [state, formAction, pending] = useActionState(async (_prev: ActionState, fd: FormData) => {
    const res = await linkOperationWorksiteAction(_prev, fd)
    if (res.ok) { toast.success(res.message); router.refresh() }
    else toast.error(res.message)
    return res
  }, INITIAL_STATE)
  const selected = worksites.find((worksite) => worksite.id === worksiteId)
  const options = worksites.map((worksite) => ({ value: worksite.id, label: worksite.name }))

  return (
    <>
      <form ref={formRef} action={formAction} className="flex flex-wrap items-center gap-2">
        <input type="hidden" name="batchId" value={batchId} />
        <input type="hidden" name="faenaNombre" value={faenaNombre} />
        <input type="hidden" name="worksiteId" value={worksiteId} />
        <Combobox
          options={options}
          value={worksiteId}
          onChange={setWorksiteId}
          placeholder="Buscar faena…"
          aria-label={`Faena para ${faenaNombre}`}
          disabled={pending}
          className="w-56"
        />
        <Button type="button" size="sm" disabled={!worksiteId || pending} onClick={() => setConfirming(true)}>
          {pending ? "Vinculando…" : "Vincular"}
        </Button>
        {state.fieldErrors && <span className="text-xs text-[var(--color-danger)]">Revisa los datos</span>}
      </form>
      <ConfirmDialog
        open={confirming}
        onOpenChange={setConfirming}
        variant="warning"
        title="Vincular la faena"
        description={`Todas las cargas de ${faenaNombre} de este archivo pasarán a ${selected?.name ?? "esa faena"}.`}
        confirmLabel="Vincular"
        onConfirm={() => { setConfirming(false); formRef.current?.requestSubmit() }}
      />
    </>
  )
}
