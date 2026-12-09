"use client"

import Link from "next/link"
import { Button } from "@/components/ui/button"
import { Textarea } from "@/components/ui/textarea"
import { Checkbox } from "@/components/ui/checkbox"
import {
  Dialog, DialogTrigger, DialogContent, DialogHeader, DialogTitle, DialogClose,
  DialogDescription,
} from "@/components/ui/dialog"
import { Field } from "@/components/ui/field"
import { MetaBadge } from "@/components/states/state-badge"
import { formatDateDisplay } from "@/lib/sst/date"
import { resultadoBadgeVariant, estadoBadgeVariant, tipoBadgeVariant } from "@/lib/sst/badges"
import { Check, LockSimple, Printer, Warning } from "@phosphor-icons/react"
import { SignatureCapture } from "@/components/prevention/signature-capture"
import type { SignatureCaptureInput } from "@/lib/prevention/signatures"
import { resultadoLabel } from "./helpers"
import { evaluatorRoleLabel } from "@/lib/prevention/admin-contrato-label"
import { countOf, formatPercent, formatQty } from "@/lib/utils"
import type { EvaluationProgress } from "./evaluation-progress"

interface Props {
  workerName: string
  workerRut: string
  worksiteName: string
  worksiteAdminContratoLabel: string | null
  cargoLabels: string[]
  evaluation: {
    evaluatorRole?: string | null
    fechaEvaluacion: Date | string
    estado: string
    tipo: string
    resultadoFinal?: string | null
    definicionCode?: string | null
    id: string
  }
  isCerrado: boolean
  canViewFullEvaluation: boolean
  canClose: boolean
  closePending: boolean
  compliance: { total: number; percentage: number; cumplidos: number; noCumplidos: number }
  progress: EvaluationProgress
  saveState: null | "saving" | { ts: string } | "error"
  canEditAnyVisible: boolean
  closeOpen: boolean
  setCloseOpen: (v: boolean) => void
  restricciones: string
  setRestricciones: (v: string) => void
  observaciones: string
  setObservaciones: (v: string) => void
  hasCritical: boolean
  setHasCritical: (v: boolean) => void
  hasReincidence: boolean
  setHasReincidence: (v: boolean) => void
  handleClose: () => void
  goToNextPending: () => void
  requiresWorkerSignature: boolean
  /** Hay una firma completa (pantalla, papel o «No pudo firmar» con motivo) lista para enviar. */
  workerSignatureReady: boolean
  setWorkerSignature: (value: SignatureCaptureInput | null) => void
  answeredCount: number
}

export function EvaluationInfoSection({
  workerName,
  workerRut,
  worksiteName,
  worksiteAdminContratoLabel,
  cargoLabels,
  evaluation,
  isCerrado,
  canViewFullEvaluation,
  canClose,
  closePending,
  compliance,
  progress,
  saveState,
  canEditAnyVisible,
  closeOpen,
  setCloseOpen,
  restricciones,
  setRestricciones,
  observaciones,
  setObservaciones,
  hasCritical,
  setHasCritical,
  hasReincidence,
  setHasReincidence,
  handleClose,
  goToNextPending,
  requiresWorkerSignature,
  workerSignatureReady,
  setWorkerSignature,
  answeredCount,
}: Props) {
  return (
    <div className="border border-(--color-border) bg-(--color-surface) p-5 space-y-4">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div className="space-y-1">
          <div className="flex items-center gap-2 flex-wrap">
            <h2 className="text-lg font-semibold text-(--color-text)">{workerName}</h2>
            {workerRut && <span className="text-sm text-text-subtle">RUT {workerRut}</span>}
            {evaluation.evaluatorRole && (
              <MetaBadge meta={{ label: `Rol: ${evaluatorRoleLabel(evaluation.evaluatorRole, worksiteAdminContratoLabel)}`, variant: "outline" }} />
            )}
          </div>
          <p className="text-sm text-(--color-text-muted)">{worksiteName}</p>
          <p className="text-sm text-text-subtle">
            Cargos: {cargoLabels.join(", ")}
          </p>
          <p className="text-sm text-text-subtle">
            Fecha: {formatDateDisplay(evaluation.fechaEvaluacion as string)}
          </p>
        </div>

        <div className="flex flex-col items-end gap-2">
          <div className="flex items-center gap-2">
            <MetaBadge meta={{ label: `${isCerrado ? "Cerrado" : "Borrador"}`, variant: estadoBadgeVariant(evaluation.estado) }} />
            {evaluation.tipo === "seguimiento" && (
              <MetaBadge meta={{ label: "Seguimiento", variant: tipoBadgeVariant(evaluation.tipo) }} />
            )}
          </div>

          {canViewFullEvaluation && (
            <div className="space-y-1 text-right">
              <div>
                <p className="text-sm font-semibold tabular-nums text-(--color-text)">
                  Avance {formatPercent(progress.percentage, 0)}
                </p>
                <p className="text-xs text-text-subtle">
                  {countOf(progress.answered, "ítem respondido", "ítems respondidos")} de {formatQty(progress.total)}
                </p>
              </div>
              <div>
                {compliance.total === 0 ? (
                  <p className="text-xs text-text-subtle">Sin resultado de cumplimiento</p>
                ) : (
                  <>
                    {/* El porcentaje se mide sobre lo respondido: con media lista
                        contestada, «100 %» se leía como «aprobado». */}
                    <p className="text-sm font-semibold tabular-nums text-(--color-text)">
                      Cumplimiento sobre lo respondido: {formatPercent(compliance.percentage)}
                    </p>
                    <p className="text-xs text-text-subtle">
                      {formatQty(compliance.cumplidos)} cumple · {formatQty(compliance.noCumplidos)} no cumple · {countOf(compliance.total, "ítem evaluado", "ítems evaluados")}
                    </p>
                  </>
                )}
              </div>
            </div>
          )}

          {canViewFullEvaluation && evaluation.resultadoFinal && (
            isCerrado && answeredCount === 0
              // Un acta cerrada sin una sola respuesta no puede decir «apto» (PER-14).
              ? <MetaBadge meta={{ label: "Acta sin respuestas registradas", variant: "warning" }} />
              : <MetaBadge meta={{ label: resultadoLabel(evaluation.resultadoFinal), variant: resultadoBadgeVariant(evaluation.resultadoFinal) }} />
          )}
        </div>
      </div>

      {canClose && !isCerrado && progress.pending.length > 0 && (
        <div className="flex flex-wrap items-center justify-between gap-3 border-t border-(--color-border) pt-3" role="status" aria-live="polite" aria-atomic="true">
          <p className="text-sm text-(--color-text-muted)">
            Cierre bloqueado: faltan {countOf(progress.pending.length, "ítem obligatorio", "ítems obligatorios")}. Primero: {progress.pending[0]!.sectionTitle}, {progress.pending[0]!.itemLabel}.
          </p>
          <Button type="button" size="sm" variant="secondary" className="min-h-11" onClick={goToNextPending}>
            Ir al siguiente pendiente
          </Button>
        </div>
      )}

      <div className="flex items-center gap-2 pt-1 border-t border-(--color-border)" aria-live="polite" aria-atomic="true">
        {saveState === "saving" && (
          <span role="status" className="text-xs text-text-subtle">Guardando…</span>
        )}
        {saveState === "error" && (
          <span role="alert" className="text-xs text-danger font-medium">
            Error al guardar: verifica tu conexión
          </span>
        )}
        {saveState !== null && saveState !== "saving" && saveState !== "error" && (
          <span className="flex items-center gap-1 text-xs text-text-subtle">
            <Check size={12} />
            Guardado {saveState.ts}
          </span>
        )}
        {saveState === null && canEditAnyVisible && (
          <span className="text-xs text-text-subtle">Autoguardado activo</span>
        )}
        {isCerrado && (
          <span className="flex items-center gap-1 text-xs text-text-subtle">
            <LockSimple size={12} />
            Solo lectura: evaluación cerrada
          </span>
        )}
        <div className="ml-auto flex items-center gap-2">
          {canViewFullEvaluation && (
            <Button asChild size="sm" variant="secondary">
              <Link href={`/sst/${evaluation.id}/print`} target="_blank" rel="noopener noreferrer">
                <Printer size={14} className="mr-1.5" />
                Imprimir
              </Link>
            </Button>
          )}

          {canClose && !isCerrado && (
            progress.pending.length > 0 ? (
              <Button type="button" size="sm" variant="secondary" className="min-h-11" onClick={goToNextPending}>
                Completar pendientes
              </Button>
            ) : (
              <Dialog open={closeOpen} onOpenChange={setCloseOpen}>
                <DialogTrigger asChild>
                  <Button size="sm" variant="signal" className="min-h-11">
                    <LockSimple size={14} className="mr-1.5" />
                    Cerrar evaluación
                  </Button>
                </DialogTrigger>
                <DialogContent>
                <DialogHeader>
                  <DialogTitle>Cerrar evaluación</DialogTitle>
                  <DialogDescription>Confirma los datos finales antes de dejar el registro en solo lectura.</DialogDescription>
                </DialogHeader>
                <div className="space-y-4 py-2">
                  <div className="flex items-start gap-2 rounded-(--radius) bg-(--color-warning-tint) border border-(--color-warning-line) p-3">
                    <Warning size={16} className="shrink-0 mt-0.5 text-(--color-warning-ink)" />
                    <p className="text-sm text-(--color-warning-ink)">
                      Una vez cerrada, la evaluación es <strong>inmutable</strong> por requerimiento legal (DS N°44/2024). Esta acción no se puede deshacer.
                    </p>
                  </div>

                  {evaluation.definicionCode === "trabajador_antiguo" && (
                    <div className="space-y-2">
                      <p className="text-sm font-medium text-(--color-text)">Condiciones especiales</p>
                      <Checkbox
                        id="hasCritical"
                        label="Existe desviación crítica"
                        checked={hasCritical}
                        onChange={(e) => setHasCritical(e.target.checked)}
                      />
                      <Checkbox
                        id="hasReincidence"
                        label="Existe reincidencia"
                        checked={hasReincidence}
                        onChange={(e) => setHasReincidence(e.target.checked)}
                      />
                    </div>
                  )}

                  <Field label="Restricciones" htmlFor="close-restricciones" helper="Opcional">
                    <Textarea
                      id="close-restricciones"
                      value={restricciones}
                      onChange={(e) => setRestricciones(e.target.value)}
                      placeholder="Indica restricciones para el trabajador…"
                      rows={3}
                      maxLength={500}
                    />
                  </Field>

                  <Field label="Observaciones generales" htmlFor="close-observaciones" helper="Opcional">
                    <Textarea
                      id="close-observaciones"
                      value={observaciones}
                      onChange={(e) => setObservaciones(e.target.value)}
                      placeholder="Observaciones del evaluador…"
                      rows={4}
                      maxLength={1000}
                    />
                  </Field>

                  {requiresWorkerSignature && (
                    <SignatureCapture
                      name="firmaTrabajador"
                      title="Firma de la persona trabajadora"
                      defaultSignerName={workerName}
                      signerNameEditable={false}
                      allowUnable
                      onChange={setWorkerSignature}
                    />
                  )}

                  <div className="flex gap-2 justify-end">
                    <DialogClose asChild>
                      <Button variant="ghost" disabled={closePending}>Cancelar</Button>
                    </DialogClose>
                    <Button onClick={handleClose} disabled={closePending || (requiresWorkerSignature && !workerSignatureReady)} aria-busy={closePending}>
                      {closePending ? "Cerrando…" : "Confirmar cierre"}
                    </Button>
                  </div>
                </div>
                </DialogContent>
              </Dialog>
            )
          )}
        </div>
      </div>
    </div>
  )
}
