"use client"

import * as React from "react"
import { startWorkOrderAction, updateWorkOrderEntryAction } from "@/app/(app)/mantencion/ot/[id]/actions"
import { Combobox } from "@/components/ui/combobox"
import { DatePicker } from "@/components/ui/date-picker"
import { DateTimePicker } from "@/components/ui/date-time-picker"
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog"
import { Field } from "@/components/ui/field"
import { Input } from "@/components/ui/input"
import { OptionSelect } from "@/components/ui/option-select"
import { meterName, parseReadingInput, readingFromTyping } from "@/lib/mantencion/format"
import type { MantUnit } from "@/lib/mantencion/types"
import type { WorkOrderDetail } from "@/lib/services/mantencion/work-orders/types"
import { chileLocalDateTimeToUtc } from "@/lib/utils"
import { checkEntryReading, lastReadingText, readingToText, type EntryReadings } from "../ot-entry-reading"
import { AskCallout } from "../record/record-step-lectura"
import { type DialogProps, useFrozenBase, useOtAction } from "./use-ot-action"
import { ErrorLine, Footer } from "./parts"
import { isoToChileLocal, chileNowLocal } from "./ot-clock"

// ── Ingreso a taller ─────────────────────────────────────────────────────────

type Entry = NonNullable<WorkOrderDetail["entry"]>

export function EntryDialog({
  open, onOpenChange, base, folio, unit, entry, catalogs, correcting, readings = null,
}: DialogProps & {
  unit: MantUnit
  entry: Entry | null
  catalogs: { workshops: Array<{ id: string; name: string }>; drivers: Array<{ id: string; name: string }> }
  /** Ya hay un ingreso: el diálogo lo corrige en vez de registrarlo. */
  correcting: boolean
  /** Las lecturas del equipo, para decir la última y validar la que se escribe. `null` = no se pudieron cargar. */
  readings?: EntryReadings | null
}) {
  const frozen = useFrozenBase(base)
  const [workshopKind, setWorkshopKind] = React.useState<"interno" | "externo">(entry?.workshopKind ?? "interno")
  const [workshopId, setWorkshopId] = React.useState(entry?.workshopId ?? "")
  const [manager, setManager] = React.useState(entry?.workshopManagerName ?? "")
  const [operatorDriverId, setOperatorDriverId] = React.useState<string | null>(entry?.operatorDriverId ?? null)
  const [operatorName, setOperatorName] = React.useState(entry?.operatorName ?? "")
  const [entryAt, setEntryAt] = React.useState(entry ? isoToChileLocal(entry.entryAt) : chileNowLocal())
  // Sólo la lectura de la unidad del equipo: la otra no se pide ni se envía (el servidor la descartaba en silencio).
  const [readingText, setReadingText] = React.useState(() => readingToText(unit === "km" ? entry?.odometer : entry?.hourmeter))
  const [estimate, setEstimate] = React.useState(entry?.estimatedDeliveryDate ?? "")
  // Los errores no se muestran mientras se tipea («8» baja de 7.501 camino a «8100»): al salir del campo o al enviar.
  const [readingTouched, setReadingTouched] = React.useState(false)
  const [attempted, setAttempted] = React.useState(false)
  const [ackJump, setAckJump] = React.useState<{ reading: number; workDate: string } | null>(null)
  const readingRef = React.useRef<HTMLInputElement>(null)
  const op = useOtAction(() => onOpenChange(false))

  const typed = parseReadingInput(readingText)
  const workDate = entryAt.slice(0, 10)
  const result = checkEntryReading({ text: readingText, unit, workDate, known: readings })
  const jump = result.ok ? result.jump : null
  const jumpPending = !!jump && result.ok && !(ackJump?.reading === result.value && ackJump.workDate === workDate)
  const readingError = !result.ok && (readingTouched || attempted) ? result.message : undefined
  const meter = meterName(unit)
  // La lectura no desactiva el botón: si no se entiende o choca, el motivo se dice junto al campo.
  const valid = !!entryAt && !!estimate && (workshopKind === "interno" || !!workshopId)

  const driverOptions = catalogs.drivers.map((driver) => ({ value: driver.id, label: driver.name }))
  const operatorValue = operatorDriverId ?? operatorName

  function chooseOperator(value: string) {
    const driver = catalogs.drivers.find((item) => item.id === value)
    if (driver) { setOperatorDriverId(driver.id); setOperatorName(driver.name) }
    else { setOperatorDriverId(null); setOperatorName(value) }
  }

  function send(reading: number) {
    const input = {
      ...frozen,
      entry: {
        workshopKind,
        workshopId: workshopKind === "externo" ? workshopId || null : null,
        workshopManagerName: manager.trim() || null,
        operatorDriverId,
        operatorName: operatorName.trim() || null,
        entryAt: chileLocalDateTimeToUtc(entryAt),
        odometer: unit === "km" ? reading : null,
        hourmeter: unit === "km" ? null : reading,
        estimatedDeliveryDate: estimate,
      },
      // EQ-2: el servidor exige la confirmación del salto de lectura; `submit` sólo llega aquí con el salto ya aceptado.
      readingJumpConfirmed: !!jump,
    }
    op.run(() => (correcting ? updateWorkOrderEntryAction(input) : startWorkOrderAction(input)), correcting ? "Ingreso corregido" : "Ingreso a taller registrado")
  }

  function submit(event: React.FormEvent) {
    event.preventDefault()
    setAttempted(true)
    if (!result.ok) { readingRef.current?.focus(); return }
    // Un salto de lectura se confirma: el aviso queda en pantalla con «Sí, está bien» y «Corregir la lectura».
    if (jumpPending) return
    send(result.value)
  }

  return (
    <Dialog open={open} onOpenChange={(next) => { if (!op.pending) onOpenChange(next) }}>
      <DialogContent>
        <form onSubmit={submit} noValidate>
          <DialogHeader>
            <DialogTitle>{correcting ? "Corregir el ingreso de" : "Registrar ingreso de"} {folio}</DialogTitle>
            <DialogDescription>{correcting ? "Corrige los datos del ingreso; el estado de la orden no cambia." : "Al ingresar, el equipo pasa a mantención si estaba operativo."}</DialogDescription>
          </DialogHeader>
          <div className="flex flex-col gap-4">
            <div className="grid gap-4 sm:grid-cols-2">
              <Field label="Taller" htmlFor="ot-entry-kind" required>
                <OptionSelect
                  id="ot-entry-kind"
                  options={[{ value: "interno", label: "Taller interno" }, { value: "externo", label: "Taller externo" }]}
                  value={workshopKind}
                  onValueChange={(value) => setWorkshopKind(value === "externo" ? "externo" : "interno")}
                />
              </Field>
              {workshopKind === "externo" && (
                <Field label="Taller externo" htmlFor="ot-entry-workshop" required>
                  <OptionSelect id="ot-entry-workshop" placeholder="Elige el taller" options={catalogs.workshops.map((item) => ({ value: item.id, label: item.name }))} value={workshopId} onValueChange={setWorkshopId} />
                </Field>
              )}
              <Field label="Encargado" htmlFor="ot-entry-manager">
                <Input id="ot-entry-manager" value={manager} maxLength={120} onChange={(event) => setManager(event.target.value)} />
              </Field>
              <Field label="Operador" htmlFor="ot-entry-operator">
                <Combobox id="ot-entry-operator" allowCustomValue options={driverOptions} value={operatorValue} onChange={chooseOperator} clearLabel="Sin operador" placeholder="Busca o escribe el nombre" />
              </Field>
            </div>
            {/* UI-OT-10: la etiqueta enlaza con el control de fecha; el grupo y sus partes se nombran por separado. UI-OT-14: no hay ingreso futuro. */}
            <Field label="Fecha y hora de ingreso" htmlFor="ot-entry-at-date" required error={op.fieldError("entryAt")}>
              <DateTimePicker id="ot-entry-at" value={entryAt} onChange={setEntryAt} max={chileNowLocal()} dateLabel="Fecha de ingreso" timeLabel="Hora de ingreso" />
            </Field>
            <div className="grid gap-4 sm:grid-cols-2">
              <Field
                label={`${meter.charAt(0).toUpperCase()}${meter.slice(1)} al ingresar (${unit === "km" ? "km" : "h"})`}
                htmlFor="ot-entry-reading"
                required
                error={readingError}
                helper={lastReadingText(readings, unit) ?? undefined}
              >
                <Input
                  ref={readingRef}
                  id="ot-entry-reading"
                  inputMode="decimal"
                  autoComplete="off"
                  placeholder="0"
                  value={typed.text}
                  error={!!readingError}
                  onChange={(event) => setReadingText(readingFromTyping(readingText, event.target.value))}
                  onBlur={() => setReadingTouched(true)}
                />
              </Field>
              {/* OT-15: al corregir el ingreso el servidor no cambia la fecha: se dice dónde sí se cambia, no «se puede cambiar después». */}
              <Field
                label="Entrega estimada"
                htmlFor="ot-entry-estimate"
                required
                helper={correcting ? "Para cambiarla usa «Cambiar entrega estimada» en «Más acciones»: lleva un motivo y queda en el historial." : "Se puede cambiar después; cada cambio queda en los movimientos de la orden."}
              >
                <DatePicker id="ot-entry-estimate" value={estimate} onChange={setEstimate} min={entryAt.slice(0, 10)} disabled={correcting} ariaLabel="Entrega estimada" />
              </Field>
            </div>
            {attempted && jumpPending && result.ok && jump && (
              <AskCallout
                title={jump.question}
                confirm={{
                  label: "Sí, está bien",
                  // Confirmar y enviar en un solo gesto, como en el registro desde el PC; si falta otro dato, sólo se confirma.
                  onClick: () => { setAckJump({ reading: result.value, workDate }); if (valid) send(result.value) },
                }}
                revise={{ label: "Corregir la lectura", onClick: () => readingRef.current?.focus() }}
              />
            )}
          </div>
          <ErrorLine message={op.message} />
          <Footer pending={op.pending} onCancel={() => onOpenChange(false)} submitLabel={correcting ? "Guardar corrección" : "Registrar ingreso"} disabled={!valid} />
        </form>
      </DialogContent>
    </Dialog>
  )
}
