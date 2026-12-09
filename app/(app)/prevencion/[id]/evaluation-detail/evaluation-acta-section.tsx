"use client"

import * as React from "react"
import Link from "next/link"
import { useRouter } from "next/navigation"
import { TabsContent } from "@/components/ui/tabs"
import { Badge } from "@/components/ui/badge"
import { Callout } from "@/components/ui/callout"
import { SubmitButton } from "@/components/ui/submit-button"
import { SignatureCapture } from "@/components/prevention/signature-capture"
import { useFormAction } from "@/lib/hooks/use-form-action"
import { toast } from "@/lib/toast"
import { formatDate, formatDateTime, todayInChile } from "@/lib/utils"
import { signatureDueOn } from "@/lib/prevention/risk-information"
import { completeActaSignatureAction } from "@/app/(app)/prevencion/informacion-riesgos/actions"
import { resultadoLabel } from "./helpers"
import { MetaBadge } from "@/components/states/state-badge"
import { Button } from "@/components/ui/button"
import { MOTIVO_LABELS, resultadoBadgeVariant } from "@/lib/sst/badges"
import { SIGNATURE_ROLE_LABELS } from "@/lib/sst/cargos"
import { formatPercent } from "@/lib/utils"
import { CaretLeft, CaretRight } from "@phosphor-icons/react"
import type { ChecklistDefinition } from "@/lib/sst/types"

/** La firma de la persona trabajadora tal como llega de la base, sin nada que no se pinte. */
export interface WorkerSignatureView {
  method: string
  signerName: string
  signedAt: string
  imagePath: string | null
  unableReason: string | null
  voidedAt: string | null
}

interface Props {
  requiresWorkerSignature?: boolean
  workerSignature?: WorkerSignatureView | null
  workerName?: string
  workerId?: string
  /** Puede completar la firma pendiente (permiso de cierre). */
  canSign?: boolean
  answeredCount?: number
  definition: ChecklistDefinition
  evaluation: {
    motivo?: string | null
    resultadoFinal?: string | null
    porcentajeCumplimiento?: number | null
    restricciones?: string | null
    observacionesGenerales?: string | null
    estado: string
    id: string
  }
  isCerrado: boolean
  activeNavigationIndex: number
  navigationItems: { value: string; label: string }[]
  moveActiveSection: (offset: number) => void
}

export function EvaluationActaSection({
  definition,
  evaluation,
  isCerrado,
  activeNavigationIndex,
  navigationItems,
  moveActiveSection,
  requiresWorkerSignature = false,
  workerSignature = null,
  workerName = "",
  workerId,
  canSign = false,
  answeredCount,
}: Props) {
  return (
    <TabsContent value="acta">
      <div className="border border-(--color-border) bg-(--color-surface) p-5 space-y-5">
        <h3 className="text-base font-semibold text-(--color-text)">Acta de cierre</h3>

        {evaluation.motivo && (
          <div>
            <p className="text-eyebrow mb-1">Motivo</p>
            <p className="text-sm text-(--color-text)">{MOTIVO_LABELS[evaluation.motivo] ?? evaluation.motivo}</p>
          </div>
        )}

        {isCerrado && evaluation.resultadoFinal && (
          <div>
            <p className="text-eyebrow mb-1">Resultado final</p>
            {answeredCount === 0 ? (
              // Un acta cerrada sin respuestas no puede decir «apto» (PER-14).
              <MetaBadge meta={{ label: "Acta sin respuestas registradas", variant: "warning" }} />
            ) : (
              <MetaBadge meta={{ label: resultadoLabel(evaluation.resultadoFinal), variant: resultadoBadgeVariant(evaluation.resultadoFinal) }} />
            )}
            {evaluation.porcentajeCumplimiento !== null && answeredCount !== 0 && (
              <p className="mt-1 text-sm text-text-subtle">
                Cumplimiento: {formatPercent(evaluation.porcentajeCumplimiento!)}
              </p>
            )}
          </div>
        )}

        {evaluation.restricciones && (
          <div>
            <p className="text-eyebrow mb-1">Restricciones</p>
            <p className="text-sm text-(--color-text)">{evaluation.restricciones}</p>
          </div>
        )}

        {evaluation.observacionesGenerales && (
          <div>
            <p className="text-eyebrow mb-1">Observaciones generales</p>
            <p className="text-sm text-(--color-text)">{evaluation.observacionesGenerales}</p>
          </div>
        )}

        {!isCerrado && (
          <div className="rounded-(--radius) border border-(--color-border) bg-surface-2 px-4 py-3">
            <p className="text-sm text-(--color-text-muted)">
              El acta de cierre se completa al cerrar la evaluación. Usa el botón <strong>Cerrar evaluación</strong> en la cabecera cuando hayas finalizado el checklist.
            </p>
          </div>
        )}

        {/* `closingAct` es opcional desde que hay instrumentos que registran
            desviaciones y no tienen acta. Las evaluaciones de personas sí la
            declaran, pero el tipo ya no lo garantiza. */}
        {(definition.closingAct?.signatureRoles.length ?? 0) > 0 && (
          <div>
            <p className="text-eyebrow mb-2">Firmas</p>
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
              {definition.closingAct!.signatureRoles.map((role) => role === "trabajador" && requiresWorkerSignature ? (
                <WorkerSignatureBlock key={role} signature={workerSignature} isCerrado={isCerrado} />
              ) : (
                <div
                  key={role}
                  className="h-16 rounded-(--radius) border-2 border-dashed border-(--color-border) flex flex-col items-center justify-end pb-1"
                >
                  <span className="text-xs text-text-subtle">{SIGNATURE_ROLE_LABELS[role] ?? role}</span>
                  <span className="text-2xs text-text-subtle">en el acta impresa</span>
                </div>
              ))}
            </div>
            {requiresWorkerSignature && isCerrado && workerSignature && workerSignature.method === "no_pudo_firmar" && canSign && workerId && (
              <PendingSignatureForm evaluationId={evaluation.id} workerName={workerName} />
            )}
            {requiresWorkerSignature && isCerrado && workerId && (
              <p className="mt-3 text-sm text-text-subtle">
                Al cerrar el acta quedó abierto el registro de información de riesgos del puesto (art. 15 DS 44), con esta firma de la persona. Falta registrar lo informado y la firma de quien informa en la{" "}
                <Link href={`/prevencion/trabajador/${workerId}#informacion-riesgos`} className="underline">ficha de la persona</Link>.
              </p>
            )}
          </div>
        )}

        <div className="pt-4 border-t border-[var(--color-border)] flex justify-between gap-2">
          <Button
            type="button"
            variant="secondary"
            onClick={() => moveActiveSection(-1)}
            disabled={activeNavigationIndex === 0}
          >
            <CaretLeft size={14} weight="bold" aria-hidden="true" />
            Anterior
          </Button>
          <Button
            type="button"
            variant="secondary"
            onClick={() => moveActiveSection(1)}
            disabled={activeNavigationIndex >= navigationItems.length - 1}
          >
            Siguiente
            <CaretRight size={14} weight="bold" aria-hidden="true" />
          </Button>
        </div>
      </div>
    </TabsContent>
  )
}

const SIGNATURE_IMAGE_BASE = "/api/prevencion/firmas/"

function WorkerSignatureBlock({ signature, isCerrado }: { signature: WorkerSignatureView | null; isCerrado: boolean }) {
  const label = SIGNATURE_ROLE_LABELS.trabajador
  if (!signature) {
    return (
      <div className="min-h-16 rounded-(--radius) border-2 border-dashed border-(--color-border) p-2 flex flex-col items-center justify-end">
        <span className="text-xs text-text-subtle">{label}</span>
        <span className="text-2xs text-text-subtle">{isCerrado ? "Sin firma registrada" : "Se firma al cerrar el acta"}</span>
      </div>
    )
  }
  const pending = signature.method === "no_pudo_firmar"
  return (
    <div className="min-h-16 rounded-(--radius) border border-(--color-border) p-2 space-y-1">
      {signature.method === "pantalla" && signature.imagePath && (
        // eslint-disable-next-line @next/next/no-img-element -- la firma se sirve desde una ruta con control de acceso, no desde un archivo estático
        <img src={`${SIGNATURE_IMAGE_BASE}${signature.imagePath.split("/").pop()}`} alt={`Firma de ${signature.signerName}`} className="h-12 w-full object-contain" />
      )}
      {signature.method === "papel" && <p className="text-xs text-text-subtle">Firmó en papel: el impreso queda como respaldo.</p>}
      {pending && (
        <div className="space-y-1">
          <Badge variant="warning">Firma pendiente</Badge>
          {signature.unableReason && <p className="text-xs text-text-subtle">{signature.unableReason}</p>}
          <p className="text-xs text-text-subtle">Plazo interno para firmar: {formatDate(signatureDueOn(todayInChile(signature.signedAt)))}</p>
        </div>
      )}
      <p className="text-xs text-text-subtle">{label}: {signature.signerName} · {formatDateTime(signature.signedAt)}</p>
    </div>
  )
}

function PendingSignatureForm({ evaluationId, workerName }: { evaluationId: string; workerName: string }) {
  const router = useRouter()
  const [state, action, pending] = useFormAction(completeActaSignatureAction)
  const handled = React.useRef<typeof state | null>(null)
  React.useEffect(() => {
    if (!state.ok || handled.current === state) return
    handled.current = state
    toast.success(state.message ?? "Firma registrada.")
    router.refresh()
  }, [state, router])
  return (
    <form action={action} className="mt-3 space-y-3">
      <input type="hidden" name="evaluationId" value={evaluationId} />
      {state.ok === false && state.message && <Callout tone="danger" role="alert">{state.message}</Callout>}
      <SignatureCapture name="firmaTrabajador" title="Completar la firma de la persona trabajadora" defaultSignerName={workerName} signerNameEditable={false} allowUnable={false} />
      <SubmitButton label="Guardar firma" loadingLabel="Guardando… " pending={pending} />
    </form>
  )
}
