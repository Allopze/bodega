"use client"

import * as React from "react"
import { Button } from "@/components/ui/button"
import { ChoiceCardGroup, type ChoiceCardOption } from "@/components/ui/choice-card-group"
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog"
import { Field } from "@/components/ui/field"
import { Textarea } from "@/components/ui/textarea"
import { useOperation } from "@/lib/hooks/use-operation"
import { formatReading } from "@/lib/mantencion/format"
import { MIN_JUMP_REASON, pickNearest } from "@/lib/mantencion/milestones"
import type { MantUnit } from "@/lib/mantencion/types"
import { toast } from "@/lib/toast"
import { confirmRecordMilestoneAction } from "@/app/(app)/mantencion/registros/[id]/actions"

/** Una lectura dentro de una frase sin que la unidad quede sola en la línea siguiente («239.500 / km»). */
const unbreakable = (value: number, unit: MantUnit) => formatReading(value, unit).replace(" ", "\u00A0")

/** «Hito de los 240.000 km» / «Hito de las 12.600 h»: con «hito de» delante, la cifra no se lee como el tipo de pauta («80.000 km»). */
export function milestoneTitle(value: number, unit: MantUnit): string {
  return `Hito de ${unit === "km" ? "los" : "las"} ${formatReading(value, unit)}`
}

/**
 * Las opciones de «Confirmar hito». `candidates` son los hitos del servicio que se hizo; con la lectura del registro se ordenan
 * de la más cercana a la más lejana y cada uno dice a cuánto queda de ella. La más cercana viene elegida y lo dice, salvo un
 * empate exacto (dos hitos a la misma distancia): ahí nadie elige por jefatura (`pickNearest`, la regla del backfill).
 * Sin la lectura no se puede afirmar cuál es la más cercana: se ofrecen tal como llegan y sin elegir ninguno.
 */
export function milestoneChoices(
  candidates: readonly number[],
  unit: MantUnit,
  reading?: number,
): { options: Array<ChoiceCardOption<number>>; nearest: number | null } {
  if (reading === undefined) return { options: candidates.map((value) => ({ value, title: milestoneTitle(value, unit) })), nearest: null }
  const gap = (value: number) => Math.round(Math.abs(value - reading) * 10) / 10
  const ordered = [...candidates].sort((a, b) => gap(a) - gap(b) || a - b)
  const nearest = pickNearest(ordered, reading, Number.POSITIVE_INFINITY)
  const options = ordered.map((value) => {
    const distance = gap(value)
    const away = distance === 0 ? "Igual a la lectura" : `A ${formatReading(distance, unit)} de la lectura`
    return { value, title: milestoneTitle(value, unit), description: value === nearest ? `${away} · la más cercana` : away }
  })
  return { options, nearest }
}

/**
 * «Confirmar hito» (UI-PAN-6): jefatura elige qué hito cubrió una preventiva que quedó «por confirmar» y deja su motivo. Es un
 * handler imperativo (no hay `<form action>`), así que usa `useOperation`. El servidor vuelve a pedir `mant:schedules:manage` y
 * a validar que el hito sea del servicio que se hizo; aquí sólo se ofrecen los candidatos que le corresponden.
 *
 * El servicio no tiene cómo cambiar un hito ya confirmado, así que la decisión se toma con los hitos a la vista (no tras abrir
 * una lista) y escritos como «Hito de los 240.000 km», con su distancia a la lectura: «80.000 km» no puede significar a la vez
 * el tipo de pauta y una lectura.
 *
 * `reading`, `service` y `equipmentCode` son del registro y los pasa el detalle. Sin ellos el diálogo sigue funcionando, pero
 * sin distancias ni elección previa (sin la lectura no se puede decir cuál es la más cercana).
 */
export function ConfirmMilestone({ recordId, unit, candidates, folio, reading, service, equipmentCode }: {
  recordId: string
  unit: MantUnit
  candidates: readonly number[]
  folio: string | null
  /** Lectura con que se firmó la preventiva, en `unit`. */
  reading?: number
  /** El servicio que se hizo: 80.000 en «Preventiva 80.000 km». */
  service?: number | null
  /** Código del equipo, para decir de quién es la próxima mantención. */
  equipmentCode?: string | null
}) {
  const [open, setOpen] = React.useState(false)
  const { options, nearest } = React.useMemo(() => milestoneChoices(candidates, unit, reading), [candidates, unit, reading])
  const [covered, setCovered] = React.useState<number | null>(nearest)
  const [reason, setReason] = React.useState("")
  const op = useOperation({ feedback: "message" })
  const ready = covered !== null && reason.trim().length >= MIN_JUMP_REASON

  function reset() {
    setCovered(nearest)
    setReason("")
  }

  function close() {
    if (op.pending) return
    setOpen(false)
    reset()
    op.setMessage("")
  }

  function submit(event: React.FormEvent) {
    event.preventDefault()
    if (covered === null) return
    op.run(
      () => confirmRecordMilestoneAction({ recordId, covered, reason }),
      (result) => {
        setOpen(false)
        reset()
        toast.success(result.message ?? "Hito confirmado.")
      },
    )
  }

  const serviceText = service != null ? `de ${unbreakable(service, unit)}` : null
  const facts = [serviceText, reading !== undefined ? `con lectura de ${unbreakable(reading, unit)}` : null].filter(Boolean).join(" ")

  return (
    <>
      <Button type="button" variant="secondary" size="sm" onClick={() => { op.setMessage(""); reset(); setOpen(true) }}>Confirmar hito</Button>
      <Dialog open={open} onOpenChange={(next) => { if (next) setOpen(true); else close() }}>
        <DialogContent>
          <form onSubmit={submit}>
            <DialogHeader>
              <DialogTitle>Confirmar el hito de {folio ?? "la preventiva"}</DialogTitle>
              <DialogDescription>
                {facts && <span className="mb-1 block">Preventiva {facts}.</span>}
                <span className="block">
                  La próxima mantención {equipmentCode ? `de ${equipmentCode}` : "del equipo"} se calcula desde el hito que elijas. Queda con tu nombre,
                  la fecha y el motivo, y no se puede cambiar después.
                </span>
              </DialogDescription>
            </DialogHeader>
            <div className="flex flex-col gap-4">
              <Field label="Hito que cubrió" required helper={`Sólo los hitos que corresponden a una preventiva ${serviceText ?? "como esta"}.`}>
                <ChoiceCardGroup<number>
                  label="Hito que cubrió" required className="sm:grid-cols-1"
                  options={options} value={covered} onChange={setCovered} disabled={op.pending}
                />
              </Field>
              <Field label="Motivo" htmlFor="mant-milestone-reason" required helper={`Al menos ${MIN_JUMP_REASON} caracteres.`}>
                <Textarea id="mant-milestone-reason" value={reason} onChange={(event) => setReason(event.target.value)} rows={3} maxLength={500} placeholder="Ej: lo revisé con el mecánico y la factura del taller." />
              </Field>
            </div>
            {op.message && <p role="alert" className="mt-2 text-sm text-[var(--color-danger-ink)]">{op.message}</p>}
            <DialogFooter>
              <Button type="button" variant="secondary" onClick={close} disabled={op.pending}>Cancelar</Button>
              <Button type="submit" loading={op.pending} disabled={!ready}>Confirmar hito</Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
    </>
  )
}
