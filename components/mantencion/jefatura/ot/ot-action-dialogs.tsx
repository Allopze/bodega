"use client"

import * as React from "react"
import { useRouter } from "next/navigation"
import {
  assignWorkOrderAction, changeWorkOrderEstimateAction, finishWorkOrderAction, markWorkOrderItemsAction,
  receiveWorkOrderAction, conformWorkOrderAction, reclassifyWorkOrderAction, rejectWorkOrderAction, reopenWorkOrderAction,
  startWorkOrderAction, updateWorkOrderEntryAction,
} from "@/app/(app)/mantencion/ot/[id]/actions"
import { Button } from "@/components/ui/button"
import { Callout } from "@/components/ui/callout"
import { Checkbox } from "@/components/ui/checkbox"
import { Combobox } from "@/components/ui/combobox"
import { ConfirmDialog } from "@/components/ui/confirm-dialog"
import { DatePicker } from "@/components/ui/date-picker"
import { DateTimePicker } from "@/components/ui/date-time-picker"
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog"
import { Field } from "@/components/ui/field"
import { Input } from "@/components/ui/input"
import { OptionSelect } from "@/components/ui/option-select"
import { Textarea } from "@/components/ui/textarea"
import { useOperation, type OperationResult } from "@/lib/hooks/use-operation"
import { ACTION_TYPES, ACTION_TYPE_LABELS, SPECIALTIES, SPECIALTY_LABELS, type ActionType, type Specialty } from "@/lib/mantencion/action-type"
import { meterName, parseReadingInput, readingFromTyping } from "@/lib/mantencion/format"
import { parseLocaleNumber } from "@/lib/mantencion/normalize"
import {
  hasAtMostDecimals, OT_ITEM_KIND_LABELS, OT_ITEM_MAX_PER_KIND, OT_LABOR_HOURS_MAX, type OtItemKind,
} from "@/lib/mantencion/work-order-states"
import type { MantUnit } from "@/lib/mantencion/types"
import type { WorkOrderDetail, WorkOrderItemDetail } from "@/lib/services/mantencion/work-orders/types"
import { toast } from "@/lib/toast"
import { chileLocalDateTimeToUtc, chileWallClockDate } from "@/lib/utils"
import { isValidReason, REASON_MIN_LENGTH } from "@/lib/validation/reason-thresholds"
import { reservedUnusedText, type ReservedUnusedNotice } from "../notas-pedido/reserved-unused"
import { checkEntryReading, lastReadingText, readingToText, type EntryReadings } from "./ot-entry-reading"
import { AskCallout } from "./record/record-step-lectura"

/** Datos que viajan con toda acción sobre una OT existente. */
export interface OtBase {
  workOrderId: string
  expectedVersion: number
}

export interface DialogProps {
  open: boolean
  onOpenChange: (open: boolean) => void
  base: OtBase
  folio: string
}

/** Hora de pared de Chile como `YYYY-MM-DDTHH:mm`, el valor del `DateTimePicker`. */
export function chileNowLocal(): string {
  return chileWallClockDate(new Date()).toISOString().slice(0, 16)
}

function isoToChileLocal(iso: string): string {
  return chileWallClockDate(new Date(iso)).toISOString().slice(0, 16)
}

/**
 * Horas hombre tecleadas (OT-8): el mismo parser numérico de la app. «1.250» son 1250 horas y «1,5» son 1,5; lo
 * ambiguo no se adivina. `null` = vacío, `"invalid"` = no se entiende.
 */
function parseLaborHours(text: string): number | null | "invalid" {
  return parseLocaleNumber(text.trim())
}

/** Dentro del tope de la columna y con como máximo dos decimales (`numeric(8,2)`, OT-9). */
function laborHoursInRange(value: number): boolean {
  return value >= 0 && value <= OT_LABOR_HOURS_MAX && hasAtMostDecimals(value, 2)
}

function laborHoursMessage(value: number | null | "invalid"): string {
  if (value === "invalid") return "Indica las horas como número, por ejemplo 8 o 1,5."
  if (value !== null && value > OT_LABOR_HOURS_MAX) return `Indica horas entre 0 y ${OT_LABOR_HOURS_MAX.toLocaleString("es-CL")}.`
  return "Usa como máximo dos decimales en las horas hombre."
}

/** Aviso cuando otra sesión cambió la OT mientras el diálogo estaba abierto (UI-OT-2): el diálogo no reenvía solo. */
export const STALE_OPEN_NOTICE = "La orden cambió mientras la tenías abierta. Cierra este cuadro y vuelve a abrirlo para ver lo nuevo."

/**
 * Corre una acción de la OT: el error queda dentro del diálogo, que sigue abierto con lo escrito; el éxito avisa con
 * un toast, cierra y refresca la página con la versión nueva. El diálogo guarda la versión con que se abrió
 * (`useFrozenBase`): si otra sesión la cambió, el reenvío no pasa en silencio con la versión nueva. Ante ese conflicto
 * se refresca la página y el aviso dice que hay que cerrar y volver a abrir.
 */
function useOtAction(onDone: () => void) {
  const router = useRouter()
  const operation = useOperation()
  const run = (call: () => Promise<OperationResult>, okMessage: string) => {
    operation.run(
      call,
      (result) => {
        toast.success(result.message ?? okMessage)
        onDone()
        router.refresh()
      },
      (result) => {
        if (/otra sesi[oó]n/i.test(result.message ?? "")) {
          operation.setMessage(STALE_OPEN_NOTICE)
          router.refresh()
        }
      },
    )
  }
  return { ...operation, run }
}

/** La base de la OT tal como estaba al abrir el diálogo: un conflicto posterior no la cambia (UI-OT-2). */
function useFrozenBase(base: OtBase): OtBase {
  const [frozen] = React.useState(base)
  return frozen
}

/**
 * Descarte con texto escrito (UI-OT-6): Esc o un clic fuera no cierran un diálogo con texto sin preguntar. Devuelve lo
 * que el diálogo necesita para pedir confirmación con `DiscardConfirm`.
 */
export function useDiscardGuard(dirty: boolean, close: () => void, pending: boolean) {
  const [asking, setAsking] = React.useState(false)
  const requestClose = () => {
    if (pending) return
    if (dirty) setAsking(true)
    else close()
  }
  return { asking, setAsking, requestClose }
}

export function DiscardConfirm({ open, onCancel, onDiscard }: { open: boolean; onCancel: () => void; onDiscard: () => void }) {
  return (
    <ConfirmDialog
      open={open}
      onOpenChange={(next) => { if (!next) onCancel() }}
      title="¿Descartar los cambios?"
      description="Lo que escribiste se pierde."
      confirmLabel="Descartar"
      cancelLabel="Seguir editando"
      variant="destructive"
      onConfirm={onDiscard}
    />
  )
}

function ErrorLine({ message }: { message: string }) {
  if (!message) return null
  return <p role="alert" className="mt-2 text-sm text-[var(--color-danger-ink)]">{message}</p>
}

function Footer({ pending, onCancel, submitLabel, disabled }: { pending: boolean; onCancel: () => void; submitLabel: string; disabled?: boolean }) {
  return (
    <DialogFooter>
      <Button type="button" variant="secondary" onClick={onCancel} disabled={pending}>Cancelar</Button>
      <Button type="submit" loading={pending} disabled={disabled}>{submitLabel}</Button>
    </DialogFooter>
  )
}

// ── Asignar / reasignar ──────────────────────────────────────────────────────

export function AssignDialog({
  open, onOpenChange, base, folio, mechanics, currentUserId,
}: DialogProps & { mechanics: Array<{ id: string; name: string; worksiteNames: string[] }>; currentUserId: string | null }) {
  const frozen = useFrozenBase(base)
  const [mechanicId, setMechanicId] = React.useState("")
  const op = useOtAction(() => onOpenChange(false))
  const reassigning = !!currentUserId
  const options = mechanics.map((mechanic) => ({
    value: mechanic.id,
    label: mechanic.worksiteNames.length ? `${mechanic.name} · ${mechanic.worksiteNames.join(", ")}` : mechanic.name,
    textValue: mechanic.name,
  }))
  function submit(event: React.FormEvent) {
    event.preventDefault()
    op.run(() => assignWorkOrderAction({ ...frozen, assignedToUserId: mechanicId }), reassigning ? "Mecánico reasignado" : "Mecánico asignado")
  }
  return (
    <Dialog open={open} onOpenChange={(next) => { if (!op.pending) onOpenChange(next) }}>
      <DialogContent>
        <form onSubmit={submit}>
          <DialogHeader>
            <DialogTitle>{reassigning ? "Reasignar" : "Asignar"} {folio}</DialogTitle>
            <DialogDescription>Puedes asignarla a un mecánico de cualquier faena. Le avisamos por la app.</DialogDescription>
          </DialogHeader>
          <Field label="Mecánico" htmlFor="ot-assign-mechanic" required>
            <OptionSelect id="ot-assign-mechanic" placeholder="Elige un mecánico" options={options} value={mechanicId} onValueChange={setMechanicId} />
          </Field>
          <ErrorLine message={op.message} />
          <Footer pending={op.pending} onCancel={() => onOpenChange(false)} submitLabel={reassigning ? "Reasignar" : "Asignar"} disabled={!mechanicId || mechanicId === currentUserId} />
        </form>
      </DialogContent>
    </Dialog>
  )
}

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

// ── Entrega estimada ─────────────────────────────────────────────────────────

export function EstimateDialog({ open, onOpenChange, base, folio, current }: DialogProps & { current: string | null }) {
  const frozen = useFrozenBase(base)
  const [estimate, setEstimate] = React.useState(current ?? "")
  const [reason, setReason] = React.useState("")
  const op = useOtAction(() => onOpenChange(false))
  const changing = !current || estimate !== current
  const reasonOk = !current || isValidReason(reason)
  function submit(event: React.FormEvent) {
    event.preventDefault()
    op.run(() => changeWorkOrderEstimateAction({ ...frozen, estimatedDeliveryDate: estimate, reason: reason.trim() || null }), "Entrega estimada actualizada")
  }
  return (
    <Dialog open={open} onOpenChange={(next) => { if (!op.pending) onOpenChange(next) }}>
      <DialogContent {...(current ? {} : { "aria-describedby": undefined })}>
        <form onSubmit={submit}>
          <DialogHeader>
            <DialogTitle>Cambiar la entrega estimada de {folio}</DialogTitle>
            {current && <DialogDescription>El cambio queda en los movimientos de la orden, con su motivo.</DialogDescription>}
          </DialogHeader>
          <div className="flex flex-col gap-4">
            <Field label="Nueva entrega estimada" htmlFor="ot-estimate-date" required>
              <DatePicker id="ot-estimate-date" value={estimate} onChange={setEstimate} ariaLabel="Nueva entrega estimada" />
            </Field>
            {current && (
              <Field label="Motivo del cambio" htmlFor="ot-estimate-reason" required helper={`Al menos ${REASON_MIN_LENGTH} caracteres.`}>
                <Textarea id="ot-estimate-reason" value={reason} rows={3} maxLength={1000} onChange={(event) => setReason(event.target.value)} placeholder="Ej. Llegó tarde el repuesto desde Santiago." />
              </Field>
            )}
          </div>
          <ErrorLine message={op.message} />
          <Footer pending={op.pending} onCancel={() => onOpenChange(false)} submitLabel="Guardar fecha" disabled={!estimate || !changing || !reasonOk} />
        </form>
      </DialogContent>
    </Dialog>
  )
}

// ── Ítems SÍ / NO ────────────────────────────────────────────────────────────

interface Mark { done: "si" | "no" | null; note: string }

/** Un ítem agregado en el taller, todavía sin guardar. `id` estable: la lista no reutiliza la fila de otro (UI-OT-23). */
interface AddedItem { id: number; kind: OtItemKind; description: string }

export function ItemsDialog({ open, onOpenChange, base, folio, items }: DialogProps & { items: WorkOrderItemDetail[] }) {
  const frozen = useFrozenBase(base)
  const [marks, setMarks] = React.useState<Record<string, Mark>>(() =>
    Object.fromEntries(items.map((item) => [item.id, { done: item.done, note: item.note ?? "" }])))
  const [added, setAdded] = React.useState<AddedItem[]>([])
  const addedSeq = React.useRef(0)
  const addItemButton = React.useRef<HTMLButtonElement>(null)
  const descriptionInputs = React.useRef(new Map<number, HTMLInputElement>())
  // Al quitar una línea, el foco va a la vecina (UI-OT-23): se marca aquí y se aplica después de pintar.
  const [focusId, setFocusId] = React.useState<number | null>(null)
  const op = useOtAction(() => onOpenChange(false))

  React.useEffect(() => {
    if (focusId === null) return
    descriptionInputs.current.get(focusId)?.focus()
    setFocusId(null)
  }, [focusId])

  const countOf = (kind: OtItemKind) => items.filter((item) => item.kind === kind).length + added.filter((item) => item.kind === kind).length

  const changed = items.filter((item) => {
    const mark = marks[item.id]
    return mark?.done != null && (mark.done !== item.done || mark.note.trim() !== (item.note ?? ""))
  })
  const validAdded = added.filter((item) => item.description.trim().length >= 3)
  const nothingToSend = changed.length === 0 && validAdded.length === 0

  function submit(event: React.FormEvent) {
    event.preventDefault()
    op.run(() => markWorkOrderItemsAction({
      ...frozen,
      marks: changed.map((item) => ({ itemId: item.id, done: marks[item.id]!.done as "si" | "no", note: marks[item.id]!.note.trim() || null })),
      added: validAdded.map((item) => ({ kind: item.kind, description: item.description.trim() })),
    }), "Ítems actualizados")
  }

  function removeAdded(index: number) {
    const isLast = index === added.length - 1
    setAdded((current) => current.filter((_, i) => i !== index))
    // Al quitar la última línea agregada, el foco va a «Agregar ítem de taller»; si no, a la vecina de abajo.
    if (isLast) addItemButton.current?.focus()
    else setFocusId(added[index + 1]?.id ?? null)
  }

  const setMark = (id: string, patch: Partial<Mark>) => setMarks((current) => ({ ...current, [id]: { ...(current[id] ?? { done: null, note: "" }), ...patch } }))

  return (
    <Dialog open={open} onOpenChange={(next) => { if (!op.pending) onOpenChange(next) }}>
      <DialogContent className="max-w-2xl">
        <form onSubmit={submit}>
          <DialogHeader>
            <DialogTitle>Marcar los ítems de {folio}</DialogTitle>
            <DialogDescription>Para terminar la orden, todos deben quedar marcados.</DialogDescription>
          </DialogHeader>
          <div className="flex flex-col gap-3">
            {items.length === 0 && <p className="text-sm text-[var(--color-text-muted)]">La orden no trae ítems pedidos. Puedes agregar los que se hacen en el taller.</p>}
            {items.map((item) => {
              const mark = marks[item.id] ?? { done: null, note: "" }
              return (
                <fieldset key={item.id} className="rounded-lg border border-[var(--color-border)] p-3">
                  <legend className="px-1 text-xs text-[var(--color-text-muted)]">{OT_ITEM_KIND_LABELS[item.kind]}</legend>
                  <p className="text-sm font-medium text-[var(--color-text)]">{item.description}</p>
                  <div className="mt-2 flex flex-wrap items-center gap-3">
                    <div role="group" aria-label={`¿Realizado? ${item.description}`} className="flex gap-2">
                      {(["si", "no"] as const).map((value) => (
                        <Button
                          key={value}
                          type="button"
                          size="sm"
                          aria-pressed={mark.done === value}
                          variant={mark.done === value ? "primary" : "secondary"}
                          onClick={() => setMark(item.id, { done: value })}
                        >
                          {value === "si" ? "Sí" : "No"}
                        </Button>
                      ))}
                    </div>
                    <Input
                      aria-label={`Nota de ${item.description}`}
                      className="min-w-48 flex-1"
                      value={mark.note}
                      maxLength={300}
                      placeholder="Nota (opcional)"
                      onChange={(event) => setMark(item.id, { note: event.target.value })}
                    />
                  </div>
                </fieldset>
              )
            })}

            {added.map((item, index) => (
              <div key={item.id} className="grid gap-2 rounded-lg border border-dashed border-[var(--color-border)] p-3 sm:grid-cols-[12rem_minmax(0,1fr)_auto]">
                <OptionSelect
                  aria-label={`Lista del ítem agregado ${index + 1}`}
                  options={(["mantencion", "anexo"] as const).map((kind) => ({ value: kind, label: OT_ITEM_KIND_LABELS[kind], disabled: countOf(kind) >= OT_ITEM_MAX_PER_KIND && item.kind !== kind }))}
                  value={item.kind}
                  onValueChange={(value) => setAdded((current) => current.map((entry, i) => (i === index ? { ...entry, kind: value === "anexo" ? "anexo" : "mantencion" } : entry)))}
                />
                <Input
                  ref={(element) => {
                    if (element) descriptionInputs.current.set(item.id, element)
                    else descriptionInputs.current.delete(item.id)
                  }}
                  aria-label={`Descripción del ítem agregado ${index + 1}`}
                  value={item.description}
                  maxLength={300}
                  placeholder="Trabajo agregado en el taller"
                  onChange={(event) => setAdded((current) => current.map((entry, i) => (i === index ? { ...entry, description: event.target.value } : entry)))}
                />
                <Button type="button" variant="ghost" size="sm" onClick={() => removeAdded(index)}>Quitar</Button>
              </div>
            ))}

            <div>
              <Button
                ref={addItemButton}
                type="button"
                variant="secondary"
                size="sm"
                disabled={countOf("mantencion") >= OT_ITEM_MAX_PER_KIND && countOf("anexo") >= OT_ITEM_MAX_PER_KIND}
                onClick={() => {
                  addedSeq.current += 1
                  const id = addedSeq.current
                  setAdded((current) => [...current, { id, kind: countOf("mantencion") < OT_ITEM_MAX_PER_KIND ? "mantencion" : "anexo", description: "" }])
                }}
              >
                Agregar ítem de taller
              </Button>
            </div>
          </div>
          <ErrorLine message={op.message} />
          <Footer pending={op.pending} onCancel={() => onOpenChange(false)} submitLabel="Guardar marcas" disabled={nothingToSend} />
        </form>
      </DialogContent>
    </Dialog>
  )
}

// ── Salida de taller ─────────────────────────────────────────────────────────

/**
 * Lo que impide terminar la OT, dicho en una frase (UI-OT-24): los ítems sin marcar y el registro que la salida exige.
 * `null` = se puede registrar la salida. Es presentación; el servidor vuelve a exigirlo.
 */
export function exitBlockers(pendingItems: number, needsLinkedRecord: boolean): string | null {
  const parts: string[] = []
  if (pendingItems > 0) {
    parts.push(pendingItems === 1 ? "marca el ítem pendiente (en «Más acciones» › «Marcar ítems»)" : `marca los ${pendingItems} ítems pendientes (en «Más acciones» › «Marcar ítems»)`)
  }
  if (needsLinkedRecord) parts.push("registra el trabajo (botón «Registrar trabajo»)")
  return parts.length ? `Antes de terminar: ${parts.join(" y ")}.` : null
}

export function FinishDialog({
  open, onOpenChange, base, folio, entryAt, savedWorkPerformed = null, savedLaborHours = null, pendingItems = 0, needsLinkedRecord = false,
}: DialogProps & {
  entryAt: string | null
  /**
   * Lo que la OT ya tiene guardado de una salida anterior (tras un rechazo o una reapertura). Se precarga:
   * antes el diálogo salía vacío y, al reenviar, un «2» pisaba en silencio un «8» (OTN-3).
   */
  savedWorkPerformed?: string | null
  savedLaborHours?: number | null
  /** Ítems todavía sin marcar: la salida los exige (UI-OT-24). */
  pendingItems?: number
  /** En taller y sin el registro que la salida exige (UI-OT-24). */
  needsLinkedRecord?: boolean
}) {
  const frozen = useFrozenBase(base)
  const [exitAt, setExitAt] = React.useState(chileNowLocal)
  const [note, setNote] = React.useState("")
  const [workPerformed, setWorkPerformed] = React.useState(savedWorkPerformed ?? "")
  const [laborHours, setLaborHours] = React.useState(savedLaborHours != null ? String(savedLaborHours) : "")
  const [hoursError, setHoursError] = React.useState<string | undefined>()
  const op = useOtAction(() => onOpenChange(false))
  const blockers = exitBlockers(pendingItems, needsLinkedRecord)
  // UI-OT-6: con texto escrito, Esc o un clic fuera preguntan antes de descartarlo.
  const dirty = note.trim() !== "" || workPerformed !== (savedWorkPerformed ?? "") || laborHours !== (savedLaborHours != null ? String(savedLaborHours) : "")
  const guard = useDiscardGuard(dirty, () => onOpenChange(false), op.pending)

  function submit(event: React.FormEvent) {
    event.preventDefault()
    if (blockers) return
    // OT-8: el mismo parser numérico que el resto de la app («1.250» son 1250 horas, «1,5» son 1,5).
    const hours = parseLaborHours(laborHours)
    if (hours === "invalid" || (hours !== null && !laborHoursInRange(hours))) {
      setHoursError(laborHoursMessage(hours))
      return
    }
    setHoursError(undefined)
    op.run(() => finishWorkOrderAction({
      ...frozen, exitAt: chileLocalDateTimeToUtc(exitAt), note: note.trim() || null, workPerformed: workPerformed.trim() || null, laborHours: hours,
    }), "Salida de taller registrada")
  }
  return (
    <>
      <Dialog open={open} onOpenChange={(next) => { if (!next) guard.requestClose() }}>
        <DialogContent>
          <form onSubmit={submit} noValidate>
            <DialogHeader>
              <DialogTitle>Registrar la salida de {folio}</DialogTitle>
              <DialogDescription>{blockers ?? "Exige todos los ítems marcados y al menos un registro de mantención vigente enlazado a la orden."}</DialogDescription>
            </DialogHeader>
            <div className="flex flex-col gap-4">
              <Field label="Fecha y hora de salida" htmlFor="ot-exit-at-date" required error={op.fieldError("exitAt")}>
                <DateTimePicker
                  id="ot-exit-at"
                  value={exitAt}
                  onChange={setExitAt}
                  min={entryAt ? isoToChileLocal(entryAt) : undefined}
                  max={chileNowLocal()}
                  dateLabel="Fecha de salida"
                  timeLabel="Hora de salida"
                />
              </Field>
              <Field label="Trabajo realizado (opcional)" htmlFor="ot-exit-work" helper={savedWorkPerformed || savedLaborHours != null ? "Ya había datos de una salida anterior: revísalos y corrige lo que cambió." : "Qué se hizo, en palabras de quien lo hizo."}>
                <Textarea id="ot-exit-work" value={workPerformed} rows={3} maxLength={4000} onChange={(event) => setWorkPerformed(event.target.value)} />
              </Field>
              <Field label="Horas hombre (opcional)" htmlFor="ot-exit-hours" error={hoursError} helper="Total de horas de trabajo de las personas que intervinieron.">
                {/* Texto y no número: el navegador le quitaría el punto de miles a «1.250» antes de que lo lea el parser (OT-8). */}
                <Input id="ot-exit-hours" type="text" inputMode="decimal" value={laborHours} onChange={(event) => setLaborHours(event.target.value)} />
              </Field>
              <Field label="Nota (opcional)" htmlFor="ot-exit-note">
                <Textarea id="ot-exit-note" value={note} rows={2} maxLength={1000} onChange={(event) => setNote(event.target.value)} />
              </Field>
            </div>
            <ErrorLine message={op.message} />
            <Footer pending={op.pending} onCancel={() => onOpenChange(false)} submitLabel="Registrar salida" disabled={!exitAt || blockers !== null} />
          </form>
        </DialogContent>
      </Dialog>
      <DiscardConfirm open={guard.asking} onCancel={() => guard.setAsking(false)} onDiscard={() => { guard.setAsking(false); onOpenChange(false) }} />
    </>
  )
}

// ── Recepción y recepción en faena (conformidad) ─────────────────────────────

export function ReceiptDialog({
  open, onOpenChange, base, folio, mode, defaultName, reservedUnused = null, hasInspectionCapa = false, exitAt = null, receivedAt = null,
}: DialogProps & {
  mode: "receive" | "conform"
  defaultName: string
  /** Repuestos reservados para la OT y sin usar: la conformidad la cierra y pasan a stock libre de la faena (ADR 0001, D5). */
  reservedUnused?: ReservedUnusedNotice | null
  /** Nació de un hallazgo de inspección: la conformidad acredita su CAPA y cierra el hallazgo (UI-OT-4). */
  hasInspectionCapa?: boolean
  /** Salida de taller de la OT (ISO): la recepción no puede ser anterior (UI-OT-14). */
  exitAt?: string | null
  /** Recepción del equipo de la OT (ISO): la conformidad no puede ser anterior (UI-OT-14). */
  receivedAt?: string | null
}) {
  const frozen = useFrozenBase(base)
  const [at, setAt] = React.useState(chileNowLocal)
  const [name, setName] = React.useState(defaultName)
  const op = useOtAction(() => onOpenChange(false))
  const conform = mode === "conform"
  const notBefore = conform ? receivedAt : exitAt
  function submit(event: React.FormEvent) {
    event.preventDefault()
    const when = chileLocalDateTimeToUtc(at)
    op.run(
      () => (conform
        ? conformWorkOrderAction({ ...frozen, faenaReceivedAt: when, faenaReceiverName: name.trim() })
        : receiveWorkOrderAction({ ...frozen, receivedAt: when, receiverName: name.trim() })),
      conform ? "Conformidad registrada: la orden quedó cerrada" : "Equipo recibido",
    )
  }
  return (
    <Dialog open={open} onOpenChange={(next) => { if (!op.pending) onOpenChange(next) }}>
      <DialogContent>
        <form onSubmit={submit}>
          <DialogHeader>
            <DialogTitle>{conform ? "Dar conformidad a" : "Recibir equipo"} {folio}</DialogTitle>
            <DialogDescription>
              {conform
                ? "Confirma que el equipo llegó bien y cierra la orden."
                : "La registra quien retira el equipo del taller."}
            </DialogDescription>
          </DialogHeader>
          <div className="flex flex-col gap-4">
            {conform && hasInspectionCapa && (
              <Callout tone="info"><p>Nació de un hallazgo de inspección: al dar la conformidad se acredita su acción correctiva (CAPA) y el hallazgo se cierra.</p></Callout>
            )}
            {conform && reservedUnused && <Callout tone="info"><p>{reservedUnusedText(reservedUnused)}</p></Callout>}
            <Field label={conform ? "Fecha y hora de la conformidad" : "Fecha y hora de la recepción"} htmlFor="ot-receipt-at-date" required error={op.fieldError(conform ? "faenaReceivedAt" : "receivedAt")}>
              <DateTimePicker
                id="ot-receipt-at"
                value={at}
                onChange={setAt}
                max={chileNowLocal()}
                min={notBefore ? isoToChileLocal(notBefore) : undefined}
                dateLabel={conform ? "Fecha de conformidad" : "Fecha de recepción"}
                timeLabel={conform ? "Hora de conformidad" : "Hora de recepción"}
              />
            </Field>
            <Field label="Recibió" htmlFor="ot-receipt-name" required>
              <Input id="ot-receipt-name" value={name} maxLength={120} onChange={(event) => setName(event.target.value)} />
            </Field>
          </div>
          <ErrorLine message={op.message} />
          <Footer pending={op.pending} onCancel={() => onOpenChange(false)} submitLabel={conform ? "Dar conformidad" : "Recibir equipo"} disabled={!at || name.trim().length < 2} />
        </form>
      </DialogContent>
    </Dialog>
  )
}

// ── Rechazar / reabrir (con motivo) ──────────────────────────────────────────

const REJECT_DESCRIPTION = "La orden vuelve a «En taller» con el mismo mecánico, que verá tu motivo. Se borran la salida de taller y las recepciones registradas (quedan en los movimientos), el equipo vuelve a figurar en mantención y habrá que registrar de nuevo el trabajo y la salida. Avisamos a la jefatura de mantención."
const REOPEN_DESCRIPTION = "La orden cerrada vuelve a «En taller». Se borran la salida, la recepción y la conformidad (quedan en los movimientos), el equipo vuelve a figurar en mantención y lo reservado se liberó al cerrar y no se vuelve a reservar: pídelo de nuevo."

export function ReasonDialog({
  open, onOpenChange, base, folio, mode,
}: DialogProps & { mode: "reject" | "reopen" }) {
  const frozen = useFrozenBase(base)
  const [reason, setReason] = React.useState("")
  const reasonRef = React.useRef<HTMLTextAreaElement>(null)
  const op = useOtAction(() => onOpenChange(false))
  const reject = mode === "reject"
  // UI-OT-6: con motivo escrito, Esc o un clic fuera preguntan antes de descartarlo.
  const guard = useDiscardGuard(reason.trim() !== "", () => onOpenChange(false), op.pending)
  function submit(event: React.FormEvent) {
    event.preventDefault()
    op.run(() => (reject ? rejectWorkOrderAction({ ...frozen, reason: reason.trim() }) : reopenWorkOrderAction({ ...frozen, reason: reason.trim() })), reject ? "Orden devuelta al taller" : "Orden reabierta")
  }
  return (
    <>
      <Dialog open={open} onOpenChange={(next) => { if (!next) guard.requestClose() }}>
        {/* UI-TRV-17: el foco inicial lo pone el diálogo, no un `autoFocus` que el retorno de foco no alcanza a ver. */}
        <DialogContent onOpenAutoFocus={(event) => { event.preventDefault(); reasonRef.current?.focus() }}>
          <form onSubmit={submit}>
            <DialogHeader>
              <DialogTitle>{reject ? "Rechazar" : "Reabrir"} {folio}</DialogTitle>
              <DialogDescription>{reject ? REJECT_DESCRIPTION : REOPEN_DESCRIPTION}</DialogDescription>
            </DialogHeader>
            <Field label={reject ? "¿Qué hay que corregir?" : "Motivo de la reapertura"} htmlFor="ot-reason" required helper={`Al menos ${REASON_MIN_LENGTH} caracteres.`}>
              <Textarea ref={reasonRef} id="ot-reason" value={reason} rows={4} maxLength={1000} onChange={(event) => setReason(event.target.value)} />
            </Field>
            <ErrorLine message={op.message} />
            <Footer pending={op.pending} onCancel={() => onOpenChange(false)} submitLabel={reject ? "Rechazar" : "Reabrir"} disabled={!isValidReason(reason)} />
          </form>
        </DialogContent>
      </Dialog>
      <DiscardConfirm open={guard.asking} onCancel={() => guard.setAsking(false)} onDiscard={() => { guard.setAsking(false); onOpenChange(false) }} />
    </>
  )
}


// ── Corregir la clasificación ────────────────────────────────────────────────

/** Lo guardado que el diálogo precarga: tipo de acción, especialidades, faena de ejecución y horas hombre. */
export interface OtClassificationSnapshot {
  actionType: ActionType | null
  specialties: Specialty[]
  executionWorksiteId: string | null
  laborHours: number | null
  /** La OT ya pasó por la salida de taller: sólo entonces hay horas hombre que corregir. */
  hasExit: boolean
}

/**
 * «Corregir tipo de acción» (sólo jefatura): para una OT que ya no admite «Editar orden» (en taller, por
 * recibir, por conformidad o cerrada). Precarga lo guardado, pide un motivo y deja el cambio en los movimientos.
 * Envía la versión del momento de abrir: un conflicto («cambió en otra sesión») queda dentro del diálogo y no
 * pisa en silencio lo de la otra sesión.
 */
export function ReclassifyDialog({
  open, onOpenChange, base, folio, classification, executionWorksites, actionTypeRequired,
}: DialogProps & {
  classification: OtClassificationSnapshot
  /** Faenas elegibles como «Faena de ejecución» (ya sin la del equipo). */
  executionWorksites: Array<{ id: string; name: string }>
  actionTypeRequired: boolean
}) {
  const [actionType, setActionType] = React.useState<ActionType | "">(classification.actionType ?? "")
  const [specialties, setSpecialties] = React.useState<Specialty[]>(classification.specialties)
  const [executionWorksiteId, setExecutionWorksiteId] = React.useState(classification.executionWorksiteId ?? "")
  const [laborHours, setLaborHours] = React.useState(classification.laborHours != null ? String(classification.laborHours) : "")
  const [reason, setReason] = React.useState("")
  const [hoursError, setHoursError] = React.useState<string | undefined>()
  const [expectedVersion] = React.useState(base.expectedVersion)
  const op = useOtAction(() => onOpenChange(false))

  const toggleSpecialty = (specialty: Specialty, checked: boolean) => setSpecialties((current) => SPECIALTIES.filter((value) => (value === specialty ? checked : current.includes(value))))
  // OT-8: mismo parser que el diálogo de salida («1.250» son 1250 horas, «1,5» son 1,5).
  const hours = parseLaborHours(laborHours)
  const changed = (actionType || null) !== classification.actionType
    || JSON.stringify(specialties) !== JSON.stringify(classification.specialties)
    || (executionWorksiteId || null) !== classification.executionWorksiteId
    || (classification.hasExit && hours !== classification.laborHours)

  function submit(event: React.FormEvent) {
    event.preventDefault()
    if (classification.hasExit && hours !== null && (hours === "invalid" || !laborHoursInRange(hours))) {
      setHoursError(laborHoursMessage(hours))
      return
    }
    setHoursError(undefined)
    op.run(() => reclassifyWorkOrderAction({
      workOrderId: base.workOrderId,
      expectedVersion,
      actionType: actionType || null,
      specialties,
      executionWorksiteId: executionWorksiteId || null,
      // «invalid» no llega aquí: lo corta la comprobación de arriba.
      ...(classification.hasExit ? { laborHours: hours === "invalid" ? null : hours } : {}),
      reason: reason.trim(),
    }), "Tipo de acción corregido")
  }

  return (
    <Dialog open={open} onOpenChange={(next) => { if (!op.pending) onOpenChange(next) }}>
      <DialogContent>
        <form onSubmit={submit} noValidate>
          <DialogHeader>
            <DialogTitle>Corregir el tipo de acción de {folio}</DialogTitle>
            <DialogDescription>
              Estos datos alimentan el Panel y el Excel; el cambio queda en los movimientos de la orden, con su motivo.
            </DialogDescription>
          </DialogHeader>
          <div className="flex flex-col gap-4">
            <Field label="Tipo de acción" htmlFor="ot-reclass-tipo" required={actionTypeRequired}>
              <OptionSelect
                id="ot-reclass-tipo"
                emptyLabel={actionTypeRequired ? undefined : "Sin clasificar"}
                placeholder="Elige el tipo de acción"
                options={ACTION_TYPES.map((type) => ({ value: type, label: ACTION_TYPE_LABELS[type] }))}
                value={actionType}
                onValueChange={(value) => setActionType((ACTION_TYPES as readonly string[]).includes(value) ? (value as ActionType) : "")}
              />
            </Field>
            <fieldset className="flex flex-col gap-2">
              <legend className="mb-1.5 text-sm font-medium text-[var(--color-text)]">Especialidades</legend>
              <div className="flex flex-wrap gap-x-6 gap-y-2">
                {SPECIALTIES.map((specialty) => (
                  <Checkbox
                    key={specialty}
                    id={`ot-reclass-esp-${specialty}`}
                    label={SPECIALTY_LABELS[specialty]}
                    checked={specialties.includes(specialty)}
                    onChange={(event) => toggleSpecialty(specialty, event.target.checked)}
                  />
                ))}
              </div>
            </fieldset>
            {(executionWorksites.length > 0 || executionWorksiteId) && (
              <Field label="Faena de ejecución (opcional)" htmlFor="ot-reclass-faena" helper="Sólo si el trabajo se hizo en el taller de otra faena. Vacío = la del equipo.">
                <OptionSelect
                  id="ot-reclass-faena"
                  emptyLabel="La misma del equipo"
                  options={executionWorksites.map((worksite) => ({ value: worksite.id, label: worksite.name }))}
                  value={executionWorksiteId}
                  onValueChange={setExecutionWorksiteId}
                />
              </Field>
            )}
            {classification.hasExit && (
              <Field label="Horas hombre" htmlFor="ot-reclass-hours" error={hoursError} helper="Total de horas de trabajo de las personas que intervinieron.">
                <Input id="ot-reclass-hours" type="text" inputMode="decimal" value={laborHours} onChange={(event) => setLaborHours(event.target.value)} />
              </Field>
            )}
            <Field label="Motivo de la corrección" htmlFor="ot-reclass-reason" required helper={`Al menos ${REASON_MIN_LENGTH} caracteres.`}>
              <Textarea id="ot-reclass-reason" value={reason} rows={3} maxLength={1000} onChange={(event) => setReason(event.target.value)} placeholder="Ej. Se registró como correctiva, pero fue una mantención programada." />
            </Field>
          </div>
          <ErrorLine message={op.message} />
          <Footer pending={op.pending} onCancel={() => onOpenChange(false)} submitLabel="Guardar corrección" disabled={!changed || !isValidReason(reason)} />
        </form>
      </DialogContent>
    </Dialog>
  )
}
