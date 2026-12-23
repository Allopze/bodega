"use client"

import * as React from "react"
import { Button } from "@/components/ui/button"
import { Field } from "@/components/ui/field"
import { FileInput } from "@/components/ui/file-input"
import { Select, SelectTrigger, SelectValue, SelectContent, SelectItem } from "@/components/ui/select"
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog"
import { PencilSimple } from "@phosphor-icons/react"
import { markPdtpActivityDeclarativeAction, markPdtpExecutionFormAction } from "./actions"
import { Textarea } from "@/components/ui/textarea"
import { submitWithoutReset, useFormAction, type FormActionState } from "@/lib/hooks/use-form-action"
import { useOperation } from "@/lib/hooks/use-operation"
import { currentPdtpPeriod, type PdtpPeriod } from "@/lib/services/pdtp/period"
import { listPdtpEffectiveWeeks } from "@/lib/services/pdtp/retirement"
import { codeYear, MONTH_LABELS } from "@/lib/utils"

type PdtpExecutionFormProps = {
  activityId: string
  /**
   * PREV-I01: N° y nombre de la actividad, para que el diálogo diga qué se
   * está registrando. En el teléfono la fila queda fuera de la vista al abrir
   * el diálogo y, sin esto, "Registrar ejecución" no nombraba ninguna.
   */
  activityN?: number
  activityName?: string
  worksiteId: string
  year?: number
  defaultMonth?: number
  defaultWeek?: number
  effectiveFrom?: PdtpPeriod | null
  /** Fecha desde la que rige el retiro de la actividad: sólo se ofrecen las semanas anteriores (F125). */
  retiredFrom?: string | null
  evidenceRequirement?: string | null
  /**
   * Ronda de corrección (2026-09-23): mientras `markPdtpExecution` restauró
   * el gate genérico (texto/URL/foto) para cualquier mecanismo, sólo
   * `constancia` exige específicamente un archivo real (Task 9) — la
   * observación de texto ya no basta ahí. Sin este dato la etiqueta de
   * abajo prometía lo mismo para los dos casos.
   */
  mechanism?: string | null
  /**
   * PREV-B02: qué basta para declarar la actividad realizada. Por defecto un
   * archivo; `declaration_allowed` es la excepción declarada en la actividad
   * (respaldo fuera de la plataforma) y aun así exige una observación.
   */
  manualEvidencePolicy?: string | null
  /** PRV-08: semanas ya aprobadas por debajo de lo planificado. */
  partialApprovedCells?: Array<{ month: number; week: number; executed: number; planned: number }>
  /** Semanas rechazadas que hay que corregir, con el motivo de quien revisó. */
  rejectedCells?: Array<{ month: number; week: number; reason: string }>
  /**
   * FR-06: quien gestiona el programa (`prevention:pdtp:program:manage`) puede
   * marcar la actividad como declarativa desde aquí. La acción del servidor
   * vuelve a exigir el permiso; esta bandera sólo decide si se ofrece.
   */
  canMarkDeclarative?: boolean
}

/** Mismo tope que `POST /api/prevencion/pdtp/evidence`. */
const MAX_EVIDENCE_BYTES = 25 * 1024 * 1024

export function PdtpExecutionForm({ activityId, activityN, activityName, worksiteId, year, defaultMonth, defaultWeek, effectiveFrom, retiredFrom, evidenceRequirement, mechanism, manualEvidencePolicy, partialApprovedCells = [], rejectedCells = [], canMarkDeclarative = false }: PdtpExecutionFormProps) {
  const fileInputRef = React.useRef<HTMLInputElement>(null)
  const [open, setOpen] = React.useState(false)
  const programYear = year ?? codeYear()
  const firstEffectiveMonth = effectiveFrom?.year === programYear ? effectiveFrom.month : 1
  // PRV-03 (auditoría 2026-09-28): una semana que todavía no ocurre no se
  // ofrece, ni una en que la actividad ya estaba retirada; el servidor las
  // rechaza de todos modos.
  const allowedWeeks = listPdtpEffectiveWeeks(
    { status: retiredFrom ? "retired" : "active", retiredEffectiveFrom: retiredFrom ?? null },
    programYear,
    { effectiveFrom, until: currentPdtpPeriod() },
  )
  const allowedMonths = [...new Set(allowedWeeks.map((cell) => cell.month))]
  const initialMonth = Math.min(
    allowedMonths.at(-1) ?? firstEffectiveMonth,
    Math.max(firstEffectiveMonth, defaultMonth ?? firstEffectiveMonth),
  )
  const weeksForMonth = (month: number) => allowedWeeks.filter((cell) => cell.month === month).map((cell) => cell.week)
  const initialWeeks = weeksForMonth(initialMonth)
  const initialWeekCandidate = defaultWeek ?? initialWeeks[0] ?? 1
  // La más cercana: antes de la activación, la primera; después del retiro, la última.
  const nearestWeek = initialWeekCandidate < (initialWeeks[0] ?? 1) ? initialWeeks[0] : initialWeeks.at(-1)
  const [selectedMonth, setSelectedMonth] = React.useState(String(initialMonth))
  const initialWeekValue = String(initialWeeks.includes(initialWeekCandidate) ? initialWeekCandidate : nearestWeek ?? 1)
  const [selectedWeek, setSelectedWeek] = React.useState(initialWeekValue)
  const [isZero, setIsZero] = React.useState(false)
  const [state, formAction, pending] = useFormAction<FormActionState>(
    async (_prev, formData) => {
      const { toast } = await import("@/lib/toast")
      const file = fileInputRef.current?.files?.[0]
      // PREV-I09: un archivo sobre el tope se rechaza acá, con un motivo que
      // se entiende, en vez de llegar al servidor y volver como un error de
      // formato.
      if (file && file.size > MAX_EVIDENCE_BYTES) {
        const message = "El archivo supera 25 MB. Comprímelo o divide el PDF antes de subirlo."
        toast.error(message)
        return { ok: false, message }
      }
      if (file) {
        const uploadData = new FormData()
        uploadData.set("file", file)
        uploadData.set("activityId", activityId)
        uploadData.set("worksiteId", worksiteId)
        try {
          const res = await fetch("/api/prevencion/pdtp/evidence", { method: "POST", body: uploadData })
          if (!res.ok) {
            const json = await res.json().catch(() => ({}))
            toast.error(json.error ?? "Error al subir la evidencia.")
            return { ok: false, message: json.error ?? "Error al subir la evidencia." }
          }
          const json = await res.json()
          formData.set("evidenceUrl", json.path)
        } catch {
          toast.error("Error al subir la evidencia.")
          return { ok: false, message: "Error al subir la evidencia." }
        }
      }

      const result = await markPdtpExecutionFormAction(formData)
      if (!result.ok) {
        toast.error(result.message ?? "Error al registrar la ejecución PDTP.")
      } else {
        toast.success("Ejecución PDTP registrada.")
        setOpen(false)
      }
      return result
    },
  )
  const declarative = useOperation({ feedback: "toast" })
  const [declarativeOpen, setDeclarativeOpen] = React.useState(false)
  const [declarativeReason, setDeclarativeReason] = React.useState("")
  const partialCell = partialApprovedCells.find((cell) => String(cell.month) === selectedMonth && String(cell.week) === selectedWeek)
  const rejectedCell = rejectedCells.find((cell) => String(cell.month) === selectedMonth && String(cell.week) === selectedWeek)
  // PREV-B02 (ver `markPdtpExecution`): declarar una cantidad exige un
  // archivo, salvo la excepción declarada en la actividad —y una `constancia`
  // con requisito nunca la admite—. La observación sólo reemplaza al archivo
  // en esa excepción.
  const declarationAllowed = manualEvidencePolicy === "declaration_allowed"
    && !(evidenceRequirement && mechanism === "constancia")
  const observationLabel = declarationAllowed
    ? "Observación (obligatoria si no adjuntas un archivo)"
    : "Observación (no reemplaza al archivo)"
  // Una constancia con requisito declarado siempre exige archivo (PREV-B02).
  const canOfferDeclarative = canMarkDeclarative
    && !declarationAllowed
    && !(evidenceRequirement && mechanism === "constancia")
  const evidenceHelp = declarationAllowed
    ? "Si la evidencia está fuera de la plataforma, basta una observación escrita que diga dónde está."
    : "Adjunta una foto o un PDF: sin un archivo la actividad no se puede declarar realizada."

  return (
    // Sigue montado tras guardar: cada apertura parte de la semana pendiente de ahora.
    <Dialog
      open={open}
      onOpenChange={(next) => {
        if (next) { setSelectedMonth(String(initialMonth)); setSelectedWeek(initialWeekValue); setIsZero(false) }
        setOpen(next)
      }}
    >
      <DialogTrigger asChild>
        <Button type="button" size="sm" variant="secondary">
          <PencilSimple size={13} className="mr-1" />
          Registrar
        </Button>
      </DialogTrigger>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>
            {partialCell ? "Registrar complemento" : "Registrar ejecución"}{activityN !== undefined ? ` · N°${activityN}` : ""}
          </DialogTitle>
          <DialogDescription>
            {activityName && (
              <span className="block font-medium text-[var(--color-text)]">{activityName}</span>
            )}
            <span className="block">
              Ingresa la cantidad ejecutada para el período indicado y adjunta la evidencia (foto o PDF).
            </span>
          </DialogDescription>
        </DialogHeader>
        <form
          // Sin reinicio al rechazar: la cantidad volvía a 1 y el reintento
          // registraba otra cosa (F133).
          onSubmit={submitWithoutReset(formAction)}
          className="flex flex-col gap-4"
        >
          <input type="hidden" name="activityId" value={activityId} />
          <input type="hidden" name="worksiteId" value={worksiteId} />
          <input type="hidden" name="year" value={programYear} />
          {rejectedCell && (
            <p role="status" className="rounded-[var(--radius)] bg-[var(--color-warning-tint)] px-3 py-2 text-xs text-[var(--color-warning-ink)]">
              Esta semana se rechazó. Motivo: {rejectedCell.reason}
            </p>
          )}
          {partialCell && (
            <p role="status" className="rounded-[var(--radius)] bg-[var(--color-surface-2)] px-3 py-2 text-xs text-[var(--color-text-muted)]">
              Esta semana ya tiene {partialCell.executed} de {partialCell.planned} aprobadas. Lo que registres se suma como complemento y queda en revisión; lo aprobado no cambia.
            </p>
          )}

          <div className="grid grid-cols-3 gap-3">
            <Field label="Mes" htmlFor="exec-month">
              <Select
                name="month"
                value={selectedMonth}
                onValueChange={(value) => {
                  setSelectedMonth(value)
                  const monthWeeks = weeksForMonth(Number(value))
                  if (!monthWeeks.includes(Number(selectedWeek))) setSelectedWeek(String(monthWeeks[0]))
                }}
              >
                <SelectTrigger
                  id="exec-month"
                  className="h-9 text-sm"
                  error={!!state.fieldErrors?.month}
                  aria-invalid={!!state.fieldErrors?.month}
                >
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {allowedMonths.map((month) => (
                    <SelectItem key={month} value={String(month)}>{MONTH_LABELS[month - 1]}</SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </Field>
            <Field label="Semana" htmlFor="exec-week">
              <Select name="week" value={selectedWeek} onValueChange={setSelectedWeek}>
                <SelectTrigger
                  id="exec-week"
                  className="h-9 text-sm"
                  error={!!state.fieldErrors?.week}
                  aria-invalid={!!state.fieldErrors?.week}
                >
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {weeksForMonth(Number(selectedMonth)).map((week) => (
                    <SelectItem key={week} value={String(week)}>{week}</SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </Field>
            <Field label="Cantidad" htmlFor="exec-qty">
              <input
                id="exec-qty"
                name="executedQuantity"
                type="number"
                min="0"
                max="100000"
                step="0.25"
                defaultValue="1"
                onChange={(event) => setIsZero(event.target.value !== "" && Number(event.target.value) === 0)}
                aria-label="Cantidad"
                className="h-9 rounded-md border border-[var(--color-border-control)] bg-[var(--color-surface)] px-2 text-sm text-[var(--color-text)]"
                aria-invalid={!!state.fieldErrors?.executedQuantity}
              />
            </Field>
          </div>

          {isZero && (
            <p role="status" className="rounded-md bg-[var(--color-warning-tint)] px-3 py-2 text-xs text-[var(--color-warning-ink)]">
              Con 0 no suma cumplimiento. Si no se hizo, declárala como desvío en vez de registrarla.
            </p>
          )}

          {evidenceRequirement && (
            <p className="rounded-md bg-[var(--color-surface-2)] px-3 py-2 text-xs text-[var(--color-text-muted)]">
              Esta actividad exige evidencia: {evidenceRequirement}
            </p>
          )}

          {/* PREV-C02 (D3): la misma semana acreditada desde su módulo y
              cargada a mano vale el mayor de los dos, no la suma. Sin enlace:
              el destino depende de la actividad y lo resuelve la ficha. */}
          {(mechanism === "enganche" || mechanism === "compuesta") && (
            <p className="rounded-md bg-[var(--color-surface-2)] px-3 py-2 text-xs text-[var(--color-text-muted)]">
              Esta actividad también se acredita desde su módulo de origen. Si esa semana ya quedó acreditada allí, lo que registres aquí cuenta una sola vez: vale el mayor de los dos, no la suma.
            </p>
          )}

          <Field label={observationLabel} htmlFor="exec-obs">
            <input
              id="exec-obs"
              name="evidenceText"
              type="text"
              placeholder={evidenceRequirement ? evidenceRequirement : "Opcional"}
              aria-label="Observación"
              aria-required={declarationAllowed}
              className="h-9 w-full rounded-md border border-[var(--color-border-control)] bg-[var(--color-surface)] px-2 text-sm text-[var(--color-text)]"
            />
          </Field>

          <Field label="Evidencia (foto o PDF)" htmlFor="exec-file" hint={evidenceHelp}>
            <FileInput
              ref={fileInputRef}
              id="exec-file"
              accept="image/jpeg,image/png,application/pdf"
            />
          </Field>

          {canOfferDeclarative && (
            <div className="rounded-md border border-[var(--color-border)] p-3 text-xs">
              {!declarativeOpen ? (
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="text-[var(--color-text-muted)]">
                    ¿La evidencia de esta actividad vive fuera de la plataforma?
                  </span>
                  <Button type="button" size="sm" variant="ghost" className="min-h-11 sm:min-h-0" onClick={() => setDeclarativeOpen(true)}>
                    Marcar como declarativa
                  </Button>
                </div>
              ) : (
                <div className="flex flex-col gap-2">
                  <Field label="Motivo" htmlFor="exec-declarative-reason" hint="Queda en el control de cambios del programa. Con el programa activo el cambio se escribe en la revisión en borrador y rige al aprobarla.">
                    <Textarea
                      id="exec-declarative-reason"
                      rows={2}
                      value={declarativeReason}
                      onChange={(event) => setDeclarativeReason(event.target.value)}
                      placeholder="Ej.: el respaldo está en el sistema del mandante"
                    />
                  </Field>
                  <div className="flex flex-wrap justify-end gap-2">
                    <Button type="button" size="sm" variant="ghost" className="min-h-11 sm:min-h-0" disabled={declarative.pending} onClick={() => { setDeclarativeOpen(false); setDeclarativeReason("") }}>
                      Volver
                    </Button>
                    <Button
                      type="button"
                      size="sm"
                      variant="secondary"
                      className="min-h-11 sm:min-h-0"
                      loading={declarative.pending}
                      disabled={declarativeReason.trim().length < 10}
                      onClick={() => declarative.run(
                        () => markPdtpActivityDeclarativeAction(activityId, declarativeReason),
                        () => { setDeclarativeOpen(false); setDeclarativeReason("") },
                      )}
                    >
                      Confirmar
                    </Button>
                  </div>
                </div>
              )}
            </div>
          )}

          {!state.ok && state.message && (
            <p className="text-xs text-[var(--color-danger)]" role="alert">
              {state.message}
            </p>
          )}

          <DialogFooter>
            <Button type="button" variant="ghost" size="sm" onClick={() => setOpen(false)} disabled={pending}>
              Cancelar
            </Button>
            <Button type="submit" size="sm" disabled={pending}>
              {pending ? "Guardando…" : "Guardar ejecución"}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}
