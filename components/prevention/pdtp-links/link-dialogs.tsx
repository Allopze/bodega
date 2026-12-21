"use client"

import * as React from "react"
import {
  linkPdtpInstrumentAction,
  replacePdtpInstrumentLinkAction,
  unlinkPdtpInstrumentAction,
} from "@/app/(app)/prevencion/pdtp/actions/instrument-links"
import { Button } from "@/components/ui/button"
import { ConfirmDialog } from "@/components/ui/confirm-dialog"
import { ClearableDatePicker } from "@/components/ui/clearable-date-picker"
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog"
import { Field } from "@/components/ui/field"
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"
import {
  Sheet,
  SheetBody,
  SheetCloseButton,
  SheetContent,
  SheetDescription,
  SheetFooter,
  SheetHeader,
  SheetTitle,
} from "@/components/ui/sheet"
import { Textarea } from "@/components/ui/textarea"
import { toast } from "@/lib/toast"
import { isValidReason, REASON_MAX_LENGTH, REASON_MIN_LENGTH } from "@/lib/validation/reason-thresholds"
import type {
  PdtpActivityCandidate,
  PdtpInstrumentKind,
  PdtpInstrumentRef,
  PdtpInstrumentSummary,
  PdtpLinkOperationResult,
} from "@/lib/services/pdtp/instrument-links-contract"
import { PdtpActivityPicker } from "./activity-picker"
import { PdtpInstrumentCard } from "./instrument-card"
import { PdtpInstrumentPicker } from "./instrument-picker"
import { ALL_WORKSITES_LABEL, linkImputationText, lowerKind, programLabel } from "./labels"
import { useLinkOperation } from "./use-link-operation"

/** Radix no admite `value=""` en un ítem: este centinela es «todas las faenas». */
const ALL = "_all"

/* ── Piezas compartidas ─────────────────────────────────────────────────── */

/**
 * El rechazo por huella: alguien más cambió los vínculos de la actividad mientras la persona
 * los editaba. Lo que corresponde es recargar y volver a decidir con lo nuevo; reintentar con
 * lo viejo sólo repite el rechazo.
 */
function OperationFeedback({
  message,
  conflict,
  onRefresh,
}: {
  message: string
  conflict: boolean
  onRefresh?: () => void
}) {
  if (!message) return null
  return (
    <div role="alert" className="rounded-[var(--radius-lg)] border border-[var(--color-danger-line)] bg-[var(--color-danger-tint)] p-3 text-sm text-[var(--color-danger-ink)]">
      <p>{message}</p>
      {conflict && onRefresh && (
        <Button type="button" size="sm" variant="secondary" className="mt-2" onClick={onRefresh}>
          Actualizar
        </Button>
      )}
    </div>
  )
}

function announce(result: PdtpLinkOperationResult, done: string) {
  if (result.changed === false) toast.info("Ya estaba vinculado: no hubo cambios.")
  else toast.success(done)
}

/** Faena (opcional) y opciones de vigencia y motivo, comunes a las dos formas de vincular. */
function LinkOptions({
  worksites,
  worksiteId,
  onWorksiteChange,
  validFrom,
  onValidFromChange,
  reason,
  onReasonChange,
  disabled,
  worksiteHint,
}: {
  worksites: Array<{ id: string; name: string }>
  worksiteId: string
  onWorksiteChange: (value: string) => void
  validFrom: string
  onValidFromChange: (value: string) => void
  reason: string
  onReasonChange: (value: string) => void
  disabled: boolean
  worksiteHint?: string
}) {
  const uid = React.useId()
  return (
    <div className="space-y-3">
      <Field label="Faena" htmlFor={`${uid}-worksite`} hint={worksiteHint ?? "Déjalo en «Todas las faenas» salvo que sólo una deba acreditar con este instrumento."}>
        <Select value={worksiteId} onValueChange={onWorksiteChange} disabled={disabled}>
          <SelectTrigger id={`${uid}-worksite`}><SelectValue /></SelectTrigger>
          <SelectContent>
            <SelectItem value={ALL}>{ALL_WORKSITES_LABEL}</SelectItem>
            {worksites.map((worksite) => <SelectItem key={worksite.id} value={worksite.id}>{worksite.name}</SelectItem>)}
          </SelectContent>
        </Select>
      </Field>
      <details className="rounded-[var(--radius-md)] border border-[var(--color-border)] px-3 py-2 text-sm">
        <summary className="cursor-pointer select-none text-[var(--color-text-muted)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--color-primary)]">
          Más opciones
        </summary>
        <div className="mt-3 space-y-3">
          <Field
            label="Vigente desde"
            htmlFor={`${uid}-from`}
            hint="Por defecto, hoy. No puede caer en un mes con informe mensual cerrado."
          >
            <ClearableDatePicker
              id={`${uid}-from`}
              value={validFrom}
              onChange={onValidFromChange}
              placeholder="Hoy"
              clearLabel="Usar hoy"
              clearAriaLabel="Usar hoy como inicio de la vigencia"
              disabled={disabled}
            />
          </Field>
          <Field label="Motivo" htmlFor={`${uid}-reason`} hint="Opcional. Queda en el historial del vínculo.">
            <Textarea
              id={`${uid}-reason`}
              rows={2}
              value={reason}
              maxLength={REASON_MAX_LENGTH}
              disabled={disabled}
              onChange={(event) => onReasonChange(event.target.value)}
            />
          </Field>
        </div>
      </details>
    </div>
  )
}

/* ── Vincular desde la actividad: la persona elige el instrumento ───────── */

export type PdtpLinkInstrumentSheetProps = {
  open: boolean
  onOpenChange: (open: boolean) => void
  activityId: string
  /** «N°24 Inspección de extintores»: se repite en el resumen de lo que se va a hacer. */
  activityLabel: string
  connectorKey: string
  kinds: readonly PdtpInstrumentKind[]
  /** Faenas del programa, para acotar el vínculo (opcional). */
  programWorksites: Array<{ id: string; name: string }>
  /** Huella de los vínculos de la actividad que la persona vio. */
  expectedFingerprint?: string | null
  /** Faena preseleccionada (p. ej. la que la fila marcaba como pendiente). */
  defaultWorksiteId?: string | null
  createHref?: string | null
  createLabel?: string
  onLinked?: (result: PdtpLinkOperationResult) => void
  /** Recarga lo que se ve cuando el servidor rechazó por huella desactualizada. */
  onRefresh?: () => void
}

export function PdtpLinkInstrumentSheet(props: PdtpLinkInstrumentSheetProps) {
  return (
    <Sheet open={props.open} onOpenChange={props.onOpenChange}>
      <SheetContent stableHeight>
        {/* Montar el formulario sólo abierto lo vacía al cerrar: reabrir no hereda la elección anterior. */}
        {props.open && <LinkInstrumentForm {...props} />}
      </SheetContent>
    </Sheet>
  )
}

function LinkInstrumentForm({
  onOpenChange,
  activityId,
  activityLabel,
  connectorKey,
  kinds,
  programWorksites,
  expectedFingerprint = null,
  defaultWorksiteId = null,
  createHref = null,
  createLabel,
  onLinked,
  onRefresh,
}: PdtpLinkInstrumentSheetProps) {
  const operation = useLinkOperation()
  const [instrument, setInstrument] = React.useState<PdtpInstrumentSummary | null>(null)
  const [worksiteId, setWorksiteId] = React.useState(defaultWorksiteId ?? ALL)
  const [validFrom, setValidFrom] = React.useState("")
  const [reason, setReason] = React.useState("")
  const pickerId = React.useId()
  const worksiteName = worksiteId === ALL ? null : programWorksites.find((item) => item.id === worksiteId)?.name ?? null
  const noun = kinds.length === 1 ? lowerKind(kinds[0]!.label) : "instrumento"

  function submit() {
    if (!instrument) return
    operation.run(
      () => linkPdtpInstrumentAction({
        activityId,
        instrument: instrument.ref,
        worksiteId: worksiteId === ALL ? null : worksiteId,
        validFrom: validFrom || null,
        reason: reason.trim() || null,
        expectedFingerprint,
      }),
      (result) => {
        onOpenChange(false)
        announce(result, `Vinculaste ${instrument.name} a la actividad.`)
        onLinked?.(result)
      },
    )
  }

  return (
    <>
      <SheetHeader>
        <div>
          <SheetTitle>Vincular {noun}</SheetTitle>
          <SheetDescription>{activityLabel}</SheetDescription>
        </div>
        <SheetCloseButton />
      </SheetHeader>
      <SheetBody className="space-y-4">
        <Field label={kinds.length === 1 ? kinds[0]!.label : "Instrumento"} htmlFor={pickerId} required>
          <PdtpInstrumentPicker
            id={pickerId}
            connectorKey={connectorKey}
            kinds={kinds}
            value={instrument}
            onChange={setInstrument}
            worksiteId={worksiteId === ALL ? null : worksiteId}
            disabled={operation.pending}
            createHref={createHref}
            createLabel={createLabel}
          />
        </Field>

        {instrument && (
          <>
            <LinkOptions
              worksites={programWorksites}
              worksiteId={worksiteId}
              onWorksiteChange={setWorksiteId}
              validFrom={validFrom}
              onValidFromChange={setValidFrom}
              reason={reason}
              onReasonChange={setReason}
              disabled={operation.pending}
            />
            <p className="rounded-[var(--radius-md)] bg-[var(--color-surface-2)] px-3 py-2 text-sm text-[var(--color-text)]">
              {linkImputationText({ activityLabel, worksiteName, eventLabel: instrument.eventLabel })}
            </p>
            {instrument.status !== "usable" && (
              <p className="text-sm text-[var(--color-warning-ink)]">
                {instrument.enablementHint ?? "El instrumento todavía no está vigente"}: el vínculo queda reservado y la
                actividad figura como pendiente de habilitación hasta entonces.
              </p>
            )}
          </>
        )}

        <OperationFeedback message={operation.message} conflict={operation.conflict} onRefresh={onRefresh} />
      </SheetBody>
      <SheetFooter>
        <Button type="button" variant="secondary" onClick={() => onOpenChange(false)} disabled={operation.pending}>
          Cancelar
        </Button>
        <Button type="button" onClick={submit} loading={operation.pending} disabled={!instrument}>
          Vincular
        </Button>
      </SheetFooter>
    </>
  )
}

/* ── Vincular desde el instrumento: la persona elige la actividad ───────── */

export type PdtpLinkActivitySheetProps = {
  open: boolean
  onOpenChange: (open: boolean) => void
  instrument: PdtpInstrumentRef
  /** «Inducción de seguridad (CUR-012)»: el nombre con que la persona lo conoce. */
  instrumentLabel: string
  kindLabel: string
  /** «al cerrar una sesión o capacitación del curso», si se conoce. */
  eventLabel?: string | null
  /** Qué falta para que el instrumento acredite, si todavía no es vigente. */
  enablementHint?: string | null
  defaultYear?: number
  defaultWorksiteId?: string | null
  onLinked?: (result: PdtpLinkOperationResult) => void
  onRefresh?: () => void
}

export function PdtpLinkActivitySheet(props: PdtpLinkActivitySheetProps) {
  return (
    <Sheet open={props.open} onOpenChange={props.onOpenChange}>
      <SheetContent stableHeight>
        {props.open && <LinkActivityForm {...props} />}
      </SheetContent>
    </Sheet>
  )
}

function LinkActivityForm({
  onOpenChange,
  instrument,
  instrumentLabel,
  kindLabel,
  eventLabel = null,
  enablementHint = null,
  defaultYear,
  defaultWorksiteId = null,
  onLinked,
  onRefresh,
}: PdtpLinkActivitySheetProps) {
  const operation = useLinkOperation()
  const [activity, setActivity] = React.useState<PdtpActivityCandidate | null>(null)
  const [worksiteId, setWorksiteId] = React.useState(defaultWorksiteId ?? ALL)
  const [validFrom, setValidFrom] = React.useState("")
  const [reason, setReason] = React.useState("")
  const pickerId = React.useId()
  const worksites = activity?.worksites ?? []
  const worksiteName = worksiteId === ALL ? null : worksites.find((item) => item.id === worksiteId)?.name ?? null
  const activityLabel = activity
    ? `N°${activity.n} ${activity.title} (${programLabel(activity.programYear, activity.programVersion)})`
    : ""

  function choose(next: PdtpActivityCandidate | null) {
    setActivity(next)
    // Una faena que la nueva actividad no tiene no puede quedar elegida.
    if (next && worksiteId !== ALL && !(next.worksites ?? []).some((item) => item.id === worksiteId)) setWorksiteId(ALL)
  }

  function submit() {
    if (!activity) return
    operation.run(
      () => linkPdtpInstrumentAction({
        activityId: activity.activityId,
        instrument,
        worksiteId: worksiteId === ALL ? null : worksiteId,
        validFrom: validFrom || null,
        reason: reason.trim() || null,
        expectedFingerprint: activity.fingerprint,
      }),
      (result) => {
        onOpenChange(false)
        announce(result, `Vinculaste ${instrumentLabel} a la actividad N°${activity.n}.`)
        onLinked?.(result)
      },
    )
  }

  return (
    <>
      <SheetHeader>
        <div>
          <SheetTitle>Vincular actividad</SheetTitle>
          <SheetDescription>{kindLabel}: {instrumentLabel}</SheetDescription>
        </div>
        <SheetCloseButton />
      </SheetHeader>
      <SheetBody className="space-y-4">
        <Field label="Actividad del programa" htmlFor={pickerId} required>
          <PdtpActivityPicker
            id={pickerId}
            instrument={instrument}
            value={activity}
            onChange={choose}
            defaultYear={defaultYear}
            defaultWorksiteId={defaultWorksiteId}
          />
        </Field>

        {activity && (
          <>
            <LinkOptions
              worksites={worksites}
              worksiteId={worksiteId}
              onWorksiteChange={setWorksiteId}
              validFrom={validFrom}
              onValidFromChange={setValidFrom}
              reason={reason}
              onReasonChange={setReason}
              disabled={operation.pending}
              worksiteHint={activity.worksites === null
                ? "Esta actividad rige en todas las faenas del programa: el vínculo vale para todas."
                : undefined}
            />
            <p className="rounded-[var(--radius-md)] bg-[var(--color-surface-2)] px-3 py-2 text-sm text-[var(--color-text)]">
              {linkImputationText({ activityLabel, worksiteName, eventLabel })}
            </p>
            {enablementHint && (
              <p className="text-sm text-[var(--color-warning-ink)]">
                {enablementHint}: el vínculo queda reservado y la actividad figura como pendiente de habilitación hasta entonces.
              </p>
            )}
          </>
        )}

        <OperationFeedback message={operation.message} conflict={operation.conflict} onRefresh={onRefresh} />
      </SheetBody>
      <SheetFooter>
        <Button type="button" variant="secondary" onClick={() => onOpenChange(false)} disabled={operation.pending}>
          Cancelar
        </Button>
        <Button type="button" onClick={submit} loading={operation.pending} disabled={!activity}>
          Vincular
        </Button>
      </SheetFooter>
    </>
  )
}

/* ── Desvincular ────────────────────────────────────────────────────────── */

export type PdtpUnlinkConfirmProps = {
  open: boolean
  onOpenChange: (open: boolean) => void
  linkId: string
  /** «Inducción de seguridad de la actividad N°24»: lo que se va a desvincular. */
  targetLabel: string
  expectedFingerprint?: string | null
  onDone?: (result: PdtpLinkOperationResult) => void
  onRefresh?: () => void
  /** A dónde vuelve el foco al cerrar (el menú que abrió la confirmación ya no existe). */
  returnFocusRef?: React.RefObject<HTMLElement | null>
}

/**
 * Desvincular cierra el vínculo desde hoy; nunca lo borra. Lo ya acreditado se conserva, y por
 * eso pide un motivo: es el rastro de por qué dejó de contar.
 */
export function PdtpUnlinkConfirm({
  open,
  onOpenChange,
  linkId,
  targetLabel,
  expectedFingerprint = null,
  onDone,
  onRefresh,
  returnFocusRef,
}: PdtpUnlinkConfirmProps) {
  const operation = useLinkOperation()

  React.useEffect(() => { if (!open) operation.reset() }, [open, operation.reset]) // eslint-disable-line react-hooks/exhaustive-deps

  function confirm(reason: string) {
    operation.run(
      () => unlinkPdtpInstrumentAction({ linkId, reason, expectedFingerprint }),
      (result) => {
        onOpenChange(false)
        toast.success("Vínculo cerrado. Lo ya acreditado se conserva.")
        onDone?.(result)
      },
    )
  }

  return (
    <ConfirmDialog
      open={open}
      onOpenChange={onOpenChange}
      title="Desvincular"
      description={`${targetLabel}. El vínculo se cierra hoy: los hechos nuevos dejan de contar para esa actividad. Lo que ya se acreditó se conserva.`}
      variant="destructive"
      confirmLabel="Desvincular"
      reasonLabel="Motivo"
      reasonPlaceholder="Por qué deja de acreditar con este instrumento"
      loading={operation.pending}
      error={operation.message}
      returnFocusRef={returnFocusRef}
      onConfirm={confirm}
    >
      {operation.conflict && onRefresh && (
        <div className="px-1 pb-2">
          <Button type="button" size="sm" variant="secondary" onClick={onRefresh}>Actualizar</Button>
        </div>
      )}
    </ConfirmDialog>
  )
}

/* ── Cambiar el instrumento de un vínculo ───────────────────────────────── */

export type PdtpReplaceDialogProps = {
  open: boolean
  onOpenChange: (open: boolean) => void
  linkId: string
  current: PdtpInstrumentSummary
  /** «la actividad N°24»: a qué actividad pertenece el vínculo. */
  targetLabel: string
  connectorKey: string
  kinds: readonly PdtpInstrumentKind[]
  expectedFingerprint?: string | null
  onDone?: (result: PdtpLinkOperationResult) => void
  onRefresh?: () => void
  returnFocusRef?: React.RefObject<HTMLElement | null>
}

/**
 * Cambiar es cerrar el vínculo actual y abrir uno nuevo con otro instrumento, en un solo paso y
 * una sola auditoría: la actividad no queda ni un instante sin instrumento ni con los dos.
 */
export function PdtpReplaceDialog({
  open,
  onOpenChange,
  linkId,
  current,
  targetLabel,
  connectorKey,
  kinds,
  expectedFingerprint = null,
  onDone,
  onRefresh,
  returnFocusRef,
}: PdtpReplaceDialogProps) {
  const operation = useLinkOperation()
  const [instrument, setInstrument] = React.useState<PdtpInstrumentSummary | null>(null)
  const [reason, setReason] = React.useState("")
  const uid = React.useId()
  const reasonOk = isValidReason(reason)

  React.useEffect(() => {
    if (open) return
    setInstrument(null)
    setReason("")
    operation.reset()
    // `operation.reset` es estable.
  }, [open]) // eslint-disable-line react-hooks/exhaustive-deps

  const sameAsCurrent = instrument !== null
    && instrument.ref.sourceType === current.ref.sourceType
    && instrument.ref.sourceId === current.ref.sourceId
    && instrument.ref.eventType === current.ref.eventType

  function confirm() {
    if (!instrument || sameAsCurrent || !reasonOk) return
    operation.run(
      () => replacePdtpInstrumentLinkAction({ linkId, instrument: instrument.ref, reason: reason.trim(), expectedFingerprint }),
      (result) => {
        onOpenChange(false)
        announce(result, `Cambiaste el instrumento de ${targetLabel}.`)
        onDone?.(result)
      },
    )
  }

  return (
    <Dialog open={open} onOpenChange={(next) => { if (!operation.pending) onOpenChange(next) }}>
      <DialogContent
        onCloseAutoFocus={returnFocusRef ? (event) => { event.preventDefault(); returnFocusRef.current?.focus() } : undefined}
      >
        <DialogHeader>
          <DialogTitle>Cambiar instrumento</DialogTitle>
          <DialogDescription>
            {targetLabel}. El vínculo actual se cierra hoy y se abre uno nuevo; lo ya acreditado se conserva.
          </DialogDescription>
        </DialogHeader>
        <div className="space-y-4">
          <div>
            <p className="mb-1.5 text-sm font-medium text-[var(--color-text)]">Instrumento actual</p>
            <div className="rounded-[var(--radius-lg)] border border-[var(--color-border)] bg-[var(--color-surface-2)] p-3">
              <PdtpInstrumentCard instrument={current} showLinkCount={false} />
            </div>
          </div>
          <Field label="Instrumento nuevo" htmlFor={`${uid}-new`} required error={sameAsCurrent ? "Elige uno distinto del actual." : undefined}>
            <PdtpInstrumentPicker
              id={`${uid}-new`}
              connectorKey={connectorKey}
              kinds={kinds}
              value={instrument}
              onChange={setInstrument}
              disabled={operation.pending}
            />
          </Field>
          <Field label="Motivo del cambio" htmlFor={`${uid}-reason`} required hint={`Mínimo ${REASON_MIN_LENGTH} caracteres.`}>
            <Textarea
              id={`${uid}-reason`}
              rows={3}
              value={reason}
              maxLength={REASON_MAX_LENGTH}
              disabled={operation.pending}
              onChange={(event) => setReason(event.target.value)}
            />
          </Field>
          <OperationFeedback message={operation.message} conflict={operation.conflict} onRefresh={onRefresh} />
        </div>
        <DialogFooter>
          <Button type="button" variant="secondary" onClick={() => onOpenChange(false)} disabled={operation.pending}>
            Cancelar
          </Button>
          <Button
            type="button"
            onClick={confirm}
            loading={operation.pending}
            disabled={!instrument || sameAsCurrent || !reasonOk}
          >
            Cambiar
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
