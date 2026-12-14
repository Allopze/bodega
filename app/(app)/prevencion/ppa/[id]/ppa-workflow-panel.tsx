"use client"

import * as React from "react"
import { useRouter } from "next/navigation"
import { Button } from "@/components/ui/button"
import { Field } from "@/components/ui/field"
import { Input } from "@/components/ui/input"
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"
import { Textarea } from "@/components/ui/textarea"
import { useOperation } from "@/lib/hooks/use-operation"
import {
  addPpaEvidenceAction,
  authorizePpaRestartAction,
  cancelPpaAction,
  closePpaAction,
  declarePpaCorrectionAction,
  verifyPpaCorrectionAction,
} from "../actions"
import { REASON_MAX_LENGTH, REASON_MIN_LENGTH, isValidReason, reasonRequiredMessage } from "@/lib/validation/reason-thresholds"
import { PPA_EFFECTIVENESS_MAX_LENGTH } from "@/lib/validation/ppa"
import { checkEvidence, describeEvidenceProblems } from "@/lib/validation/evidence-contract"
import { uploadCapaEvidence } from "@/lib/prevention/upload-capa-evidence"

type WorkflowStatus =
  | "detenido"
  | "en_correccion"
  | "pendiente_verificacion"
  | "autorizado"
  | "rechazado"
  | "cancelado"
  | "cerrado"
  | "aprobado_auto"

interface Props {
  ppaId: string
  ppaVersion: number
  status: WorkflowStatus
  verified: boolean
  capa: {
    id: string
    version: number
    status: string
    evidenceCount: number
  } | null
  canCorrect: boolean
  canVerify: boolean
  canAuthorize: boolean
  canCancel: boolean
  canClose: boolean
}

export function PpaWorkflowPanel({
  ppaId,
  ppaVersion,
  status,
  verified,
  capa,
  canCorrect,
  canVerify,
  canAuthorize,
  canCancel,
  canClose,
}: Props) {
  const router = useRouter()
  const { pending, fieldError, run } = useOperation({ feedback: "toast", onSuccess: () => router.refresh() })
  const [evidenceKind, setEvidenceKind] = React.useState<"document" | "photo" | "url">("photo")
  const [evidenceReference, setEvidenceReference] = React.useState("")
  const [evidenceFile, setEvidenceFile] = React.useState<File | null>(null)
  // Cambiar la `key` del control de archivo lo vacía tras vincular: un <input type="file"> no se controla.
  const [evidenceFileKey, setEvidenceFileKey] = React.useState(0)
  const evidenceIsFile = evidenceKind !== "url"
  const [evidenceDescription, setEvidenceDescription] = React.useState("")
  const [declaration, setDeclaration] = React.useState("")
  const [verificationComment, setVerificationComment] = React.useState("")
  const [effectivenessAssessment, setEffectivenessAssessment] = React.useState("")
  const [restartComment, setRestartComment] = React.useState("")
  const [closeComment, setCloseComment] = React.useState("")
  const [cancelReason, setCancelReason] = React.useState("")
  const [errors, setErrors] = React.useState<Record<string, string>>({})

  function clearError(field: string) {
    setErrors((current) => {
      if (!current[field]) return current
      const next = { ...current }
      delete next[field]
      return next
    })
  }

  function fail(field: string, message: string) {
    setErrors((current) => ({ ...current, [field]: message }))
    return true
  }

  const isTerminal = status === "cancelado" || status === "cerrado" || status === "aprobado_auto"
  const canAddEvidence = canCorrect && capa && !["verified", "closed", "cancelled"].includes(capa.status)
  const hasStateAction =
    (status === "en_correccion" && canCorrect && capa) ||
    (status === "pendiente_verificacion" && !verified && canVerify && capa) ||
    (status === "pendiente_verificacion" && verified && canAuthorize) ||
    (status === "autorizado" && canClose)

  if (!canAddEvidence && !hasStateAction && (!canCancel || isTerminal)) return null

  function addEvidence() {
    if (!capa) return
    if (evidenceIsFile) {
      if (!evidenceFile) {
        fail("reference", "Adjunta el archivo de la evidencia.")
        return
      }
      // Foto o documento: se sube primero y la acción recibe la ruta almacenada con su SHA-256.
      run(async () => {
        const uploaded = await uploadCapaEvidence(capa.id, evidenceFile)
        if (!uploaded.ok) return { ok: false, message: uploaded.message }
        const result = await addPpaEvidenceAction({
          ppaId,
          actionId: capa.id,
          expectedCapaVersion: capa.version,
          kind: evidenceKind,
          reference: uploaded.path,
          checksumSha256: uploaded.checksumSha256,
          description: evidenceDescription || undefined,
        })
        if (result.ok) {
          setEvidenceFile(null)
          setEvidenceFileKey((key) => key + 1)
        }
        return result
      })
      return
    }
    const problem = describeEvidenceProblems(checkEvidence({ kind: evidenceKind, reference: evidenceReference }))
    if (problem) {
      fail("reference", problem)
      return
    }
    run(() => addPpaEvidenceAction({
      ppaId,
      actionId: capa.id,
      expectedCapaVersion: capa.version,
      kind: evidenceKind,
      reference: evidenceReference,
      description: evidenceDescription || undefined,
    }))
  }

  function declareImplemented() {
    if (!capa) return
    // PPAI-003: quien verifica recibía una declaración vacía y tenía que salir
    // a buscar si había evidencia. Ahora la declaración dice qué se hizo.
    if (!isValidReason(declaration)) {
      fail("declaration", reasonRequiredMessage("qué controles se implementaron"))
      return
    }
    run(() => declarePpaCorrectionAction({
      ppaId,
      expectedPpaVersion: ppaVersion,
      expectedCapaVersion: capa.version,
      declaration,
    }))
  }

  function verify(accepted: boolean) {
    if (!capa) return
    if (!isValidReason(verificationComment)) {
      fail("verificationComment", reasonRequiredMessage("cómo se hizo la verificación"))
      return
    }
    // La eficacia admite hasta PPA_EFFECTIVENESS_MAX_LENGTH: `isValidReason` la
    // topaba en 1000 y una comprobación larga se rechazaba como «vacía».
    if (accepted && effectivenessAssessment.trim().length < REASON_MIN_LENGTH) {
      fail("effectivenessAssessment", reasonRequiredMessage("cómo se comprobó la eficacia del control"))
      return
    }
    run(() => verifyPpaCorrectionAction({
      ppaId,
      expectedPpaVersion: ppaVersion,
      expectedCapaVersion: capa.version,
      accepted,
      comment: verificationComment,
      effectivenessStatus: accepted ? "effective" : undefined,
      effectivenessAssessment: accepted ? effectivenessAssessment : undefined,
    }))
  }

  function authorizeRestart() {
    run(() => authorizePpaRestartAction({
      ppaId,
      expectedPpaVersion: ppaVersion,
      comment: restartComment || undefined,
    }))
  }

  function closeCase() {
    if (!isValidReason(closeComment)) {
      fail("closeComment", reasonRequiredMessage("la observación de cierre"))
      return
    }
    run(() => closePpaAction({ ppaId, expectedPpaVersion: ppaVersion, comment: closeComment }))
  }

  function cancelCase() {
    if (!isValidReason(cancelReason)) {
      fail("cancelReason", reasonRequiredMessage("por qué se cancela la tarea"))
      return
    }
    run(() => cancelPpaAction({
      ppaId,
      expectedPpaVersion: ppaVersion,
      expectedCapaVersion: capa?.version,
      reason: cancelReason,
    }))
  }

  return (
    <section className="rounded-lg border border-[var(--color-border)] bg-[var(--color-surface-2)] p-4">
      <h2 className="text-sm font-semibold">Siguiente control</h2>
      <p className="mt-1 text-xs text-[var(--color-text-muted)]">
        El reinicio requiere evidencia, verificación independiente y autorización expresa.
      </p>

      {canAddEvidence && (
        <div className="mt-4 space-y-3 border-t border-[var(--color-border)] pt-4">
          <p className="text-sm font-medium">Evidencia de implementación</p>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-[150px_1fr]">
            <Field label="Tipo" htmlFor="ppa-evidence-kind">
              <Select value={evidenceKind} onValueChange={(value) => { setEvidenceKind(value as typeof evidenceKind); clearError("reference") }}>
                <SelectTrigger id="ppa-evidence-kind"><SelectValue /></SelectTrigger>
                <SelectContent>
                  <SelectItem value="photo">Fotografía</SelectItem>
                  <SelectItem value="document">Documento</SelectItem>
                  <SelectItem value="url">Enlace verificable</SelectItem>
                </SelectContent>
              </Select>
            </Field>
            {evidenceIsFile ? (
              <Field
                label="Archivo"
                htmlFor="ppa-evidence-file"
                error={errors.reference ?? fieldError("reference")}
                helper="PDF, JPG o PNG, hasta 25 MB."
              >
                <Input
                  key={evidenceFileKey}
                  id="ppa-evidence-file"
                  type="file"
                  accept="application/pdf,image/jpeg,image/png"
                  onChange={(event) => { setEvidenceFile(event.target.files?.[0] ?? null); clearError("reference") }}
                />
              </Field>
            ) : (
              <Field
                label="Referencia"
                htmlFor="ppa-evidence-reference"
                error={errors.reference ?? fieldError("reference")}
                helper="Enlace http o https a la evidencia."
              >
                <Input
                  id="ppa-evidence-reference"
                  value={evidenceReference}
                  onChange={(event) => { setEvidenceReference(event.target.value); clearError("reference") }}
                  placeholder="Ej.: https://…"
                  maxLength={4000}
                />
              </Field>
            )}
          </div>
          <Field label="Descripción (opcional)" htmlFor="ppa-evidence-description">
            <Textarea
              id="ppa-evidence-description"
              rows={2}
              value={evidenceDescription}
              onChange={(event) => setEvidenceDescription(event.target.value)}
              maxLength={1000}
            />
          </Field>
          <Button variant="secondary" size="sm" onClick={addEvidence} loading={pending}>
            Vincular evidencia
          </Button>
        </div>
      )}

      {status === "en_correccion" && canCorrect && capa && (
        <div className="mt-4 border-t border-[var(--color-border)] pt-4">
          <p className="text-sm">
            Evidencias verificables: <strong>{capa.evidenceCount}</strong>
          </p>
          <Field
            label="Qué controles se implementaron"
            htmlFor="ppa-declaration"
            error={errors.declaration ?? fieldError("declaration")}
          >
            <Textarea
              id="ppa-declaration"
              rows={3}
              value={declaration}
              onChange={(event) => { setDeclaration(event.target.value); clearError("declaration") }}
              maxLength={1000}
              placeholder="Describe el control instalado y dónde queda su evidencia."
            />
          </Field>
          <Button
            className="mt-3 w-full"
            onClick={declareImplemented}
            loading={pending}
            disabled={capa.evidenceCount === 0}
          >
            Declarar controles implementados
          </Button>
          {capa.evidenceCount === 0 && (
            <p className="mt-2 text-xs text-[var(--color-warning-ink)]">Adjunta al menos una evidencia documental, fotográfica o URL.</p>
          )}
        </div>
      )}

      {status === "pendiente_verificacion" && !verified && canVerify && capa && (
        <div className="mt-4 space-y-3 border-t border-[var(--color-border)] pt-4">
          <Field
            label="Resultado de la inspección"
            htmlFor="ppa-verification-comment"
            error={errors.verificationComment ?? fieldError("comment")}
          >
            <Textarea
              id="ppa-verification-comment"
              rows={3}
              value={verificationComment}
              onChange={(event) => { setVerificationComment(event.target.value); clearError("verificationComment") }}
              maxLength={REASON_MAX_LENGTH}
            />
          </Field>
          <Field
            label="Comprobación de eficacia"
            htmlFor="ppa-effectiveness"
            error={errors.effectivenessAssessment ?? fieldError("effectivenessAssessment")}
          >
            <Textarea
              id="ppa-effectiveness"
              rows={3}
              value={effectivenessAssessment}
              onChange={(event) => { setEffectivenessAssessment(event.target.value); clearError("effectivenessAssessment") }}
              maxLength={PPA_EFFECTIVENESS_MAX_LENGTH}
            />
          </Field>
          <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
            <Button variant="secondary" onClick={() => verify(false)} loading={pending}>Devolver a corrección</Button>
            <Button onClick={() => verify(true)} loading={pending}>Verificar controles</Button>
          </div>
        </div>
      )}

      {status === "pendiente_verificacion" && verified && canAuthorize && (
        <div className="mt-4 space-y-3 border-t border-[var(--color-border)] pt-4">
          <Field label="Observación de autorización (opcional)" htmlFor="ppa-restart-comment">
            <Textarea
              id="ppa-restart-comment"
              rows={2}
              value={restartComment}
              onChange={(event) => setRestartComment(event.target.value)}
              maxLength={1000}
            />
          </Field>
          <Button className="w-full" onClick={authorizeRestart} loading={pending}>
            Autorizar reinicio de la tarea
          </Button>
        </div>
      )}

      {status === "autorizado" && canClose && (
        <div className="mt-4 space-y-3 border-t border-[var(--color-border)] pt-4">
          <Field
            label="Observación de cierre"
            htmlFor="ppa-close-comment"
            error={errors.closeComment ?? fieldError("comment")}
          >
            <Textarea
              id="ppa-close-comment"
              rows={2}
              value={closeComment}
              onChange={(event) => { setCloseComment(event.target.value); clearError("closeComment") }}
              maxLength={REASON_MAX_LENGTH}
            />
          </Field>
          <Button variant="secondary" className="w-full" onClick={closeCase} loading={pending}>
            Cerrar administrativamente
          </Button>
        </div>
      )}

      {canCancel && !isTerminal && (
        <details className="mt-4 border-t border-[var(--color-border)] pt-4">
          <summary className="cursor-pointer text-sm font-medium text-[var(--color-danger)]">Cancelar esta tarea</summary>
          <div className="mt-3 space-y-3">
            <Field
              label="Motivo obligatorio"
              htmlFor="ppa-cancel-reason"
              error={errors.cancelReason ?? fieldError("reason")}
            >
              <Textarea
                id="ppa-cancel-reason"
                rows={2}
                value={cancelReason}
                onChange={(event) => { setCancelReason(event.target.value); clearError("cancelReason") }}
                maxLength={REASON_MAX_LENGTH}
              />
            </Field>
            <Button variant="destructive" size="sm" onClick={cancelCase} loading={pending}>Confirmar cancelación</Button>
          </div>
        </details>
      )}
    </section>
  )
}
