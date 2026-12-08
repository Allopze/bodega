"use client"

import * as React from "react"
import { useFormAction } from "@/lib/hooks/use-form-action"

import { Plus } from "@phosphor-icons/react"
import { Button } from "@/components/ui/button"
import { Callout } from "@/components/ui/callout"
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog"
import { Field } from "@/components/ui/field"
import { Input } from "@/components/ui/input"
import { OptionSelect } from "@/components/ui/option-select"
import { SubmitButton } from "@/components/ui/submit-button"
import { UNIT_OPTIONS } from "@/lib/mantencion/format"
import type { MantUnit } from "@/lib/mantencion/types"
import type { ActionState } from "@/lib/validation/operations"
import { createScheduleAction } from "@/app/(app)/mantencion/pautas/actions"

export interface CopyableSchedule { id: string; name: string; unit: MantUnit }

/**
 * «Nueva pauta»: vacía o copia de otra de la misma unidad, con nombre e
 * intervalos. Al crearla el servidor lleva directo a su editor, donde se ajustan
 * los ítems y se asignan los equipos. Los campos son controlados: con un error del
 * servidor (un nombre repetido, un intervalo mal escrito) lo escrito se conserva
 * y sólo se corrige lo marcado (UI-PAU-1). La unidad usa las mismas opciones que
 * el alta de equipos y el Panel (UI-TRV-11).
 */
export function NewScheduleDialog({ schedules }: { schedules: CopyableSchedule[] }) {
  const [open, setOpen] = React.useState(false)
  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>
        <Button size="sm"><Plus size={14} aria-hidden />Nueva pauta</Button>
      </DialogTrigger>
      <DialogContent>
        {/* Lo escrito se conserva tras un rechazo mientras el diálogo sigue abierto; al cerrarlo, Radix desmonta el
            contenido y con él el estado de la acción: la próxima apertura parte en blanco (revisión 2026-12-06). */}
        <NewScheduleForm schedules={schedules} onCancel={() => setOpen(false)} />
      </DialogContent>
    </Dialog>
  )
}

function NewScheduleForm({ schedules, onCancel }: { schedules: CopyableSchedule[]; onCancel: () => void }) {
  const [state, action] = useFormAction(createScheduleAction, { initialState: { ok: false } as ActionState })
  const [name, setName] = React.useState("")
  const [intervals, setIntervals] = React.useState("")
  const [unit, setUnit] = React.useState<MantUnit>("km")
  const [copyFromId, setCopyFromId] = React.useState("")
  const error = (field: string) => state.fieldErrors?.[field]?.[0]
  const copyable = schedules.filter((item) => item.unit === unit)

  function changeUnit(value: string) {
    const next = UNIT_OPTIONS.find((option) => option.value === value)?.value
    if (!next) return
    setUnit(next)
    setCopyFromId("")
  }

  return (
    <form action={action} noValidate>
      <DialogHeader>
        <DialogTitle>Nueva pauta</DialogTitle>
        <DialogDescription>Define cómo se mide y cada cuánto se hace.</DialogDescription>
      </DialogHeader>
      {!state.ok && state.message && !state.fieldErrors && <Callout tone="danger" role="alert" className="mb-3">{state.message}</Callout>}
      <div className="flex flex-col gap-4">
        <Field label="Nombre" required htmlFor="np-name" error={error("name")}>
          <Input
            id="np-name" name="name" value={name} onChange={(event) => setName(event.target.value)}
            autoComplete="off" maxLength={80} placeholder="Ej: Camionetas" error={!!error("name")}
          />
        </Field>
        <Field label="Se mide en" required htmlFor="np-unit" error={error("unit")}>
          <OptionSelect id="np-unit" name="unit" className="h-11 w-full sm:h-9" options={UNIT_OPTIONS} value={unit} onValueChange={changeUnit} />
        </Field>
        <Field label="Intervalos" required htmlFor="np-intervals" error={error("intervals")} helper="Separados por coma. El menor es el intervalo base.">
          <Input
            id="np-intervals" name="intervals" value={intervals} onChange={(event) => setIntervals(event.target.value)}
            className="font-mono" autoComplete="off" placeholder={unit === "km" ? "10000, 20000, 40000" : "250, 500, 1000"} error={!!error("intervals")}
          />
        </Field>
        <Field label="Partir de" htmlFor="np-copy" error={error("copyFromId")} helper="Al copiar se traen sistemas, ítems y reglas por marca.">
          <OptionSelect id="np-copy" name="copyFromId" className="h-11 w-full sm:h-9" emptyLabel="Pauta vacía" value={copyFromId} onValueChange={setCopyFromId} options={copyable.map((item) => ({ value: item.id, label: `Copia de «${item.name}»`, textValue: item.name }))} />
        </Field>
      </div>
      <DialogFooter>
        <Button type="button" variant="secondary" onClick={onCancel}>Cancelar</Button>
        <SubmitButton label="Crear pauta" loadingLabel="Creando…" />
      </DialogFooter>
    </form>
  )
}
