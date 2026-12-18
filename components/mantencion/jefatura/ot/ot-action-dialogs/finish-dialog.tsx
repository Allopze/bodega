"use client"

import * as React from "react"
import { finishWorkOrderAction } from "@/app/(app)/mantencion/ot/[id]/actions"
import { DateTimePicker } from "@/components/ui/date-time-picker"
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog"
import { Field } from "@/components/ui/field"
import { Input } from "@/components/ui/input"
import { Textarea } from "@/components/ui/textarea"
import { chileLocalDateTimeToUtc } from "@/lib/utils"
import { type DialogProps, useFrozenBase, useOtAction, useDiscardGuard } from "./use-ot-action"
import { ErrorLine, Footer, DiscardConfirm } from "./parts"
import { parseLaborHours, laborHoursInRange, laborHoursMessage } from "./ot-labor-hours"
import { chileNowLocal, isoToChileLocal } from "./ot-clock"

// ── Salida de taller ─────────────────────────────────────────────────────────

/**
 * Lo que impide terminar la OT, dicho en una frase (UI-OT-24): los ítems sin marcar y el registro que la salida exige.
 * `null` = se puede registrar la salida. Es presentación; el servidor vuelve a exigirlo.
 */
export function exitBlockers(pendingItems: number, needsLinkedRecord: boolean): string | null {
  const parts: string[] = []
  if (pendingItems > 0) {
    parts.push(pendingItems === 1 ? "marca el ítem pendiente (en «Más acciones» › «Revisar trabajos realizados»)" : `marca los ${pendingItems} ítems pendientes (en «Más acciones» › «Revisar trabajos realizados»)`)
  }
  if (needsLinkedRecord) parts.push("registra el trabajo (botón «Registrar trabajo»)")
  return parts.length ? `Antes de terminar: ${parts.join(" y ")}.` : null
}

const FROM_RECORDS_HELPER = "Viene de los registros de la orden; corrige si cambió."

export function FinishDialog({
  open, onOpenChange, base, folio, entryAt, savedWorkPerformed = null, savedLaborHours = null, savedDiagnosis = null, suggestedWorkPerformed = null, suggestedLaborHours = null, pendingItems = 0, needsLinkedRecord = false,
}: DialogProps & {
  entryAt: string | null
  /**
   * Lo que la OT ya tiene guardado de una salida anterior (tras un rechazo o una reapertura). Se precarga:
   * antes el diálogo salía vacío y, al reenviar, un «2» pisaba en silencio un «8» (OTN-3).
   */
  savedWorkPerformed?: string | null
  savedLaborHours?: number | null
  /** Diagnóstico ya escrito (Trinorma 2026-12): opcional aquí; una correctiva lo necesita para cerrar. */
  savedDiagnosis?: string | null
  /**
   * Lo que proponen los registros vigentes enlazados (SIM-OT-5): sus descripciones unidas y la suma de sus horas. Sólo se usa
   * donde la OT no trae lo guardado de una salida anterior; sigue siendo editable y el servidor valida lo mismo de siempre.
   */
  suggestedWorkPerformed?: string | null
  suggestedLaborHours?: number | null
  /** Ítems todavía sin marcar: la salida los exige (UI-OT-24). */
  pendingItems?: number
  /** En taller y sin el registro que la salida exige (UI-OT-24). */
  needsLinkedRecord?: boolean
}) {
  const frozen = useFrozenBase(base)
  // Manda lo guardado de una salida anterior; si no hay, lo que traen los registros de la orden.
  const initialWork = savedWorkPerformed || suggestedWorkPerformed || ""
  const initialHours = savedLaborHours != null ? String(savedLaborHours) : suggestedLaborHours != null ? String(suggestedLaborHours) : ""
  const workFromRecords = !savedWorkPerformed && !!suggestedWorkPerformed
  const hoursFromRecords = savedLaborHours == null && suggestedLaborHours != null
  const [exitAt, setExitAt] = React.useState(chileNowLocal)
  const [note, setNote] = React.useState("")
  const [workPerformed, setWorkPerformed] = React.useState(initialWork)
  const [diagnosis, setDiagnosis] = React.useState(savedDiagnosis ?? "")
  const [laborHours, setLaborHours] = React.useState(initialHours)
  const [hoursError, setHoursError] = React.useState<string | undefined>()
  const op = useOtAction(() => onOpenChange(false))
  // Una sola ayuda para el resumen: lo guardado de antes manda sobre lo que traen los registros.
  const hadSaved = !!savedWorkPerformed || savedLaborHours != null
  const prefillHelper = hadSaved
    ? "Ya había datos de una salida anterior: revísalos y corrige lo que cambió."
    : workFromRecords ? FROM_RECORDS_HELPER : "Qué se hizo, en palabras de quien lo hizo."
  const blockers = exitBlockers(pendingItems, needsLinkedRecord)
  // UI-OT-6: con texto escrito, Esc o un clic fuera preguntan antes de descartarlo.
  const dirty = note.trim() !== "" || workPerformed !== initialWork || diagnosis !== (savedDiagnosis ?? "")
    || laborHours !== initialHours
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
      diagnosis: diagnosis.trim() || null,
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
              <Field label="Resumen para la orden" htmlFor="ot-exit-work" helper={prefillHelper}>
                <Textarea id="ot-exit-work" value={workPerformed} rows={3} maxLength={4000} onChange={(event) => setWorkPerformed(event.target.value)} />
              </Field>
              <Field label="Diagnóstico (opcional)" htmlFor="ot-exit-diagnosis" helper="Qué falla tenía el equipo. Una correctiva no cierra sin él.">
                <Textarea id="ot-exit-diagnosis" value={diagnosis} rows={2} maxLength={4000} onChange={(event) => setDiagnosis(event.target.value)} />
              </Field>
              <Field label="Horas hombre (suma de los registros)" htmlFor="ot-exit-hours" error={hoursError} helper={hoursFromRecords ? FROM_RECORDS_HELPER : "Total de horas de trabajo de las personas que intervinieron."}>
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
