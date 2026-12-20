"use client"

import * as React from "react"
import { Button } from "@/components/ui/button"
import { Callout } from "@/components/ui/callout"
import { Field } from "@/components/ui/field"
import { Input } from "@/components/ui/input"
import { toast } from "@/lib/toast"
import { addScheduleItemAction } from "@/app/(app)/mantencion/pautas/[id]/actions"
import { useScheduleEdit } from "./use-schedule-edit"

/**
 * «Agregar sistema» al final de la matriz: un sistema nuevo nace con su primer
 * ítem (un sistema vacío no existe en la pauta). Si el nombre coincide con uno
 * existente, el ítem se suma a ese sistema en vez de duplicarlo.
 */
export function ScheduleAddSystem({ scheduleId, systems }: { scheduleId: string; systems: string[] }) {
  const [system, setSystem] = React.useState("")
  const [item, setItem] = React.useState("")
  const { pending, justSucceeded, edit } = useScheduleEdit()
  // El mensaje del servidor no es sólo «listo»: dice dónde quedó el ítem y qué revisar
  // («Desmarca los que no correspondan»). Queda escrito bajo el formulario hasta el próximo envío.
  const [note, setNote] = React.useState<string | null>(null)

  function submit() {
    if (!system.trim() || !item.trim()) { toast.error("Escribe el nombre del sistema y su primer ítem."); return }
    setNote(null)
    edit(
      () => addScheduleItemAction({ scheduleId, groupName: system, name: item }),
      // El formulario sigue a la vista y la matriz muestra el sistema nuevo: el aviso es el check del botón,
      // y lo que hay que revisar queda escrito debajo.
      (outcome) => { setSystem(""); setItem(""); setNote(outcome.message ?? null) },
    )
  }

  return (
    <form className="flex flex-wrap items-end gap-3 border-t border-[var(--color-border)] p-4" onSubmit={(event) => { event.preventDefault(); submit() }} aria-label="Agregar un sistema nuevo">
      <p className="w-full text-sm text-[var(--color-text-muted)]">¿Falta un sistema? Escribe su nombre y el primer ítem que se revisa en él; los demás se agregan después en la matriz.</p>
      <Field label="Nombre del sistema" htmlFor="schedule-new-system" className="w-56">
        <Input id="schedule-new-system" list="schedule-systems" value={system} maxLength={120} autoComplete="off" placeholder="Ej: Carrocería, Frenos" onChange={(event) => setSystem(event.target.value)} />
        <datalist id="schedule-systems">{systems.map((name) => <option key={name} value={name} />)}</datalist>
      </Field>
      <Field label="Primer ítem del sistema" htmlFor="schedule-new-system-item" className="w-72 max-w-full">
        <Input id="schedule-new-system-item" value={item} maxLength={120} autoComplete="off" placeholder="Ej: Revisar estado de la pintura" onChange={(event) => setItem(event.target.value)} />
      </Field>
      <Button type="submit" variant="secondary" loading={pending} done={justSucceeded} doneLabel="Agregado">Agregar sistema a la pauta</Button>
      {note && <Callout tone="info" className="w-full">{note}</Callout>}
    </form>
  )
}
