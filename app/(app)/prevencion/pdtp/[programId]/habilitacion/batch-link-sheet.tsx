"use client"

import * as React from "react"
import {
  applyPdtpLinkBatchAction,
  previewPdtpLinkBatchAction,
} from "@/app/(app)/prevencion/pdtp/actions/instrument-links"
import { MetaBadge } from "@/components/states/state-badge"
import { Button } from "@/components/ui/button"
import { Field } from "@/components/ui/field"
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"
import {
  Sheet,
  SheetBody,
  SheetContent,
  SheetDescription,
  SheetFooter,
  SheetHeader,
  SheetTitle,
} from "@/components/ui/sheet"
import { PanelCloseButton } from "@/components/prevention/pdtp-links/panel-close-button"
import { Textarea } from "@/components/ui/textarea"
import { countOf, pluralize } from "@/lib/utils"
import { isValidReason, REASON_MAX_LENGTH, REASON_MIN_LENGTH } from "@/lib/validation/reason-thresholds"
import { PdtpInstrumentPicker } from "@/components/prevention/pdtp-links/instrument-picker"
import { ALL_WORKSITES_LABEL, lowerKind } from "@/components/prevention/pdtp-links/labels"
import { initialLinkWorksite } from "@/components/prevention/pdtp-links/link-dialogs"
import { useLinkOperation } from "@/components/prevention/pdtp-links/use-link-operation"
import type {
  PdtpInstrumentSummary,
  PdtpLinkBatchApplyResult,
  PdtpLinkBatchPreviewRow,
  PdtpLinkBatchRowStatus,
} from "@/lib/services/pdtp/instrument-links-contract"
import type { CenterConnector } from "./link-center-types"

const ALL = "_all"
const DEFAULT_REASON = "Vinculación en lote desde el Centro de vinculaciones."

type Stage = "elegir" | "revisar" | "resultado"

export type BatchActivity = {
  activityId: string
  /** «N°24 Inspección de extintores». */
  label: string
}

const STATUS_META: Record<PdtpLinkBatchRowStatus, { label: string; variant: "success" | "info" | "danger" }> = {
  ready: { label: "Lista", variant: "success" },
  already_linked: { label: "Ya vinculada", variant: "info" },
  conflict: { label: "En conflicto", variant: "danger" },
  incompatible: { label: "No compatible", variant: "danger" },
  forbidden: { label: "Sin permiso", variant: "danger" },
  not_found: { label: "No encontrada", variant: "danger" },
}

/**
 * «Vincular en lote»: un instrumento para varias actividades elegidas, en tres pasos que no se
 * pueden saltar: elegir, revisar y confirmar.
 *
 * - Un instrumento para N actividades (no N × M): el producto cartesiano de «elige varios y
 *   varios» deja a la persona sin forma de saber qué va a quedar vinculado con qué.
 * - La vista previa dice, fila por fila, qué se vinculará y qué no y por qué. Sólo se confirman
 *   las filas listas.
 * - Confirmar es atómico: si una fila falla en el servidor (alguien cambió algo entre la vista
 *   previa y la confirmación) no se escribe ninguna, y el resultado dice cuáles.
 */
export function BatchLinkSheet({
  open,
  onOpenChange,
  activities,
  connector,
  programWorksites,
  canLinkAllWorksites = true,
  existingFor,
  onStale,
  onDone,
}: {
  open: boolean
  onOpenChange: (open: boolean) => void
  activities: BatchActivity[]
  connector: CenterConnector
  programWorksites: Array<{ id: string; name: string }>
  /** `false` = no se ofrece «Todas las faenas» y se exige elegir una. Por defecto, sí. */
  canLinkAllWorksites?: boolean
  /**
   * Los instrumentos que una actividad tiene vinculados AHORA (los datos vivos de la lista, no los
   * de cuando se abrió el lote). La vista previa los dice en las filas «listas»: sumar un segundo
   * instrumento es válido, pero la persona tiene que saber que ya había otro.
   */
  existingFor?: (activityId: string) => string[]
  /** Se llama cuando la confirmación no guardó nada porque algo cambió: la lista se recarga. */
  onStale?: () => void
  /** Se llama cuando el lote se aplicó: la página recarga sus datos y limpia la selección. */
  onDone: () => void
}) {
  return (
    <Sheet open={open} onOpenChange={onOpenChange}>
      <SheetContent stableHeight className="sm:max-w-xl">
        <SheetHeader>
          <div>
            <SheetTitle>Vincular en lote</SheetTitle>
            <SheetDescription>
              {countOf(activities.length, "actividad", "actividades")} de {connector.label}. Un mismo {connector.kinds.length === 1 ? lowerKind(connector.kinds[0]!.label) : "instrumento"} para todas.
            </SheetDescription>
          </div>
          <PanelCloseButton />
        </SheetHeader>
        {open && (
          <BatchForm
            onOpenChange={onOpenChange}
            activities={activities}
            connector={connector}
            programWorksites={programWorksites}
            canLinkAllWorksites={canLinkAllWorksites}
            existingFor={existingFor}
            onStale={onStale}
            onDone={onDone}
          />
        )}
      </SheetContent>
    </Sheet>
  )
}

function BatchForm({
  onOpenChange,
  activities,
  connector,
  programWorksites,
  canLinkAllWorksites,
  existingFor,
  onStale,
  onDone,
}: {
  onOpenChange: (open: boolean) => void
  activities: BatchActivity[]
  connector: CenterConnector
  programWorksites: Array<{ id: string; name: string }>
  canLinkAllWorksites: boolean
  existingFor?: (activityId: string) => string[]
  onStale?: () => void
  onDone: () => void
}) {
  const [stage, setStage] = React.useState<Stage>("elegir")
  const [instrument, setInstrument] = React.useState<PdtpInstrumentSummary | null>(null)
  const [worksiteId, setWorksiteId] = React.useState(() => initialLinkWorksite(canLinkAllWorksites, null, programWorksites))
  const [reason, setReason] = React.useState(DEFAULT_REASON)
  const [preview, setPreview] = React.useState<PdtpLinkBatchPreviewRow[]>([])
  const [result, setResult] = React.useState<PdtpLinkBatchApplyResult | null>(null)
  const previewOp = useLinkOperation()
  const applyOp = useLinkOperation()
  const headingRef = React.useRef<HTMLHeadingElement>(null)
  const pickerId = React.useId()
  const worksiteFieldId = React.useId()
  const reasonId = React.useId()
  const noun = connector.kinds.length === 1 ? lowerKind(connector.kinds[0]!.label) : "instrumento"
  const labelOf = React.useMemo(() => new Map(activities.map((activity) => [activity.activityId, activity.label])), [activities])

  // Al cambiar de paso el contenido se reemplaza entero: el foco va al título del paso nuevo,
  // para que quien usa teclado o lector no se quede sobre un botón que ya no existe.
  React.useEffect(() => { headingRef.current?.focus() }, [stage])

  const worksiteName = worksiteId === ALL || worksiteId === "" ? null : programWorksites.find((item) => item.id === worksiteId)?.name ?? null
  // Quien no puede «todas» tiene que haber elegido una faena.
  const missingWorksite = !canLinkAllWorksites && worksiteId === ""

  function review() {
    if (!instrument || missingWorksite) return
    previewOp.run(
      () => previewPdtpLinkBatchAction(activities.map((activity) => ({
        activityId: activity.activityId,
        instrument: instrument.ref,
        worksiteId: worksiteId === ALL ? null : worksiteId,
      }))),
      (rows) => {
        setPreview(rows)
        setResult(null)
        setStage("revisar")
      },
    )
  }

  const ready = preview.filter((row) => row.status === "ready")
  const blocked = preview.filter((row) => row.status !== "ready")

  function confirm() {
    if (ready.length === 0) return
    applyOp.run(
      () => applyPdtpLinkBatchAction({
        rows: ready.map((row) => ({
          activityId: row.activityId,
          instrument: row.instrument,
          worksiteId: row.worksiteId ?? null,
          expectedFingerprint: row.fingerprint,
        })),
        reason: reason.trim(),
      }),
      (outcome) => {
        setResult(outcome)
        setStage("resultado")
        // Si no se guardó nada es porque otra persona cambió algo: se recarga la lista para que la
        // nueva vista previa se lea contra lo que hay ahora.
        if (outcome.ok) onDone()
        else onStale?.()
      },
    )
  }

  return (
    <>
      <SheetBody className="space-y-4">
        {stage === "elegir" && (
          <>
            <h3 ref={headingRef} tabIndex={-1} className="text-sm font-semibold text-[var(--color-text)] focus-visible:outline-hidden">
              1. Elige el {noun}
            </h3>
            <ul className="max-h-32 space-y-0.5 overflow-y-auto rounded-[var(--radius-md)] bg-[var(--color-surface-2)] px-3 py-2 text-sm text-[var(--color-text)]">
              {activities.map((activity) => <li key={activity.activityId}>{activity.label}</li>)}
            </ul>
            <Field label={connector.kinds.length === 1 ? connector.kinds[0]!.label : "Instrumento"} htmlFor={pickerId} required>
              <PdtpInstrumentPicker
                id={pickerId}
                connectorKey={connector.key}
                kinds={connector.kinds}
                value={instrument}
                onChange={setInstrument}
                disabled={previewOp.pending}
                createHref={connector.createHref}
                createLabel={connector.createLabel ?? undefined}
                inline
              />
            </Field>
            <Field
              label="Faena"
              htmlFor={worksiteFieldId}
              required={!canLinkAllWorksites}
              hint={canLinkAllWorksites
                ? "Déjalo en «Todas las faenas» salvo que sólo una deba acreditar con este instrumento."
                : "Tu cuenta sólo puede vincular una faena puntual: elige cuál."}
            >
              <Select value={worksiteId} onValueChange={setWorksiteId} disabled={previewOp.pending}>
                <SelectTrigger id={worksiteFieldId}><SelectValue placeholder="Elige la faena" /></SelectTrigger>
                <SelectContent>
                  {canLinkAllWorksites && <SelectItem value={ALL}>{ALL_WORKSITES_LABEL}</SelectItem>}
                  {programWorksites.map((worksite) => <SelectItem key={worksite.id} value={worksite.id}>{worksite.name}</SelectItem>)}
                </SelectContent>
              </Select>
            </Field>
            {previewOp.message && <p role="alert" className="text-sm text-[var(--color-danger-ink)]">{previewOp.message}</p>}
          </>
        )}

        {stage === "revisar" && (
          <>
            <h3 ref={headingRef} tabIndex={-1} className="text-sm font-semibold text-[var(--color-text)] focus-visible:outline-hidden">
              2. Revisa lo que se va a vincular
            </h3>
            {instrument && (
              <p className="text-sm text-[var(--color-text-muted)]">
                {instrument.kindLabel}: <span className="text-[var(--color-text)]">{instrument.name}</span>
                {" · "}
                {worksiteName ?? "todas las faenas"}
              </p>
            )}
            <p role="status" className="text-sm text-[var(--color-text)]">
              <strong className="tabular-nums">{ready.length}</strong> {pluralize(ready.length, "lista", "listas")} para vincular
              {blocked.length > 0 && (
                <>
                  {" y "}
                  <strong className="tabular-nums">{blocked.length}</strong> que no se {pluralize(blocked.length, "vinculará", "vincularán")}
                </>
              )}
              .
            </p>
            <PreviewList rows={[...blocked, ...ready]} labelOf={labelOf} existingFor={existingFor} />
            {ready.length > 0 && (
              <Field label="Motivo" htmlFor={reasonId} required hint={`Queda en el historial de cada vínculo. Mínimo ${REASON_MIN_LENGTH} caracteres.`}>
                <Textarea
                  id={reasonId}
                  rows={2}
                  value={reason}
                  maxLength={REASON_MAX_LENGTH}
                  disabled={applyOp.pending}
                  onChange={(event) => setReason(event.target.value)}
                />
              </Field>
            )}
            {applyOp.message && <p role="alert" className="text-sm text-[var(--color-danger-ink)]">{applyOp.message}</p>}
          </>
        )}

        {stage === "resultado" && result && (
          <>
            <h3 ref={headingRef} tabIndex={-1} className="text-sm font-semibold text-[var(--color-text)] focus-visible:outline-hidden">
              3. Resultado
            </h3>
            {result.ok ? (
              <div role="status" className="space-y-1 text-sm text-[var(--color-text)]">
                <p>
                  <strong className="tabular-nums">{result.applied}</strong> {pluralize(result.applied, "actividad quedó vinculada", "actividades quedaron vinculadas")}
                  {" · "}
                  {worksiteName ?? "todas las faenas"}.
                </p>
                {result.unchanged > 0 && (
                  <p className="text-[var(--color-text-muted)]">
                    {result.unchanged} {pluralize(result.unchanged, "actividad ya estaba vinculada", "actividades ya estaban vinculadas")}: no hubo cambios.
                  </p>
                )}
                {blocked.length > 0 && (
                  <p className="text-[var(--color-text-muted)]">
                    {blocked.length} {pluralize(blocked.length, "actividad no se vinculó", "actividades no se vincularon")}: su motivo está en la vista previa.
                  </p>
                )}
              </div>
            ) : (
              <>
                <p role="alert" className="text-sm text-[var(--color-danger-ink)]">
                  No se guardó nada. Algo cambió entre la vista previa y la confirmación: revisa las filas marcadas y vuelve a intentar.
                </p>
                <PreviewList rows={result.rows} labelOf={labelOf} existingFor={existingFor} />
              </>
            )}
          </>
        )}
      </SheetBody>

      <SheetFooter>
        {stage === "elegir" && (
          <>
            <Button type="button" variant="secondary" onClick={() => onOpenChange(false)}>Cancelar</Button>
            <Button type="button" onClick={review} loading={previewOp.pending} disabled={!instrument || missingWorksite}>Revisar</Button>
          </>
        )}
        {stage === "revisar" && (
          <>
            <Button type="button" variant="secondary" onClick={() => setStage("elegir")} disabled={applyOp.pending}>Volver</Button>
            <Button
              type="button"
              onClick={confirm}
              loading={applyOp.pending}
              disabled={ready.length === 0 || !isValidReason(reason)}
            >
              Vincular {countOf(ready.length, "actividad", "actividades")}
            </Button>
          </>
        )}
        {stage === "resultado" && (
          <>
            {result && !result.ok && (
              <Button type="button" variant="secondary" onClick={review} loading={previewOp.pending}>Volver a revisar</Button>
            )}
            <Button type="button" onClick={() => onOpenChange(false)}>Cerrar</Button>
          </>
        )}
      </SheetFooter>
    </>
  )
}

function PreviewList({
  rows,
  labelOf,
  existingFor,
}: {
  rows: PdtpLinkBatchPreviewRow[]
  labelOf: Map<string, string>
  existingFor?: (activityId: string) => string[]
}) {
  return (
    <ul className="divide-y divide-[var(--color-border)] rounded-[var(--radius-lg)] border border-[var(--color-border)]">
      {rows.map((row) => {
        const meta = STATUS_META[row.status]
        const existing = row.status === "ready" ? existingFor?.(row.activityId) ?? [] : []
        return (
          <li key={row.activityId} className="flex flex-wrap items-start justify-between gap-x-3 gap-y-1 px-3 py-2.5">
            <div className="min-w-0 flex-1">
              <p className="text-sm text-[var(--color-text)]">{row.activityLabel ?? labelOf.get(row.activityId) ?? "Actividad"}</p>
              {row.message && <p className="text-xs text-[var(--color-text-muted)]">{row.message}</p>}
              {existing.length > 0 && (
                <p className="text-xs text-[var(--color-warning-ink)]">
                  Ya tiene vinculado: {existing.join(", ")}. Este se sumará al que hay.
                </p>
              )}
            </div>
            <MetaBadge meta={meta} size="sm" dot />
          </li>
        )
      })}
    </ul>
  )
}
