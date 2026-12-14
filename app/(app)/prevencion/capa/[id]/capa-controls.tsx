"use client"

import * as React from "react"
import Link from "next/link"
import { useRouter } from "next/navigation"
import { Button } from "@/components/ui/button"
import { DatePicker } from "@/components/ui/date-picker"
import { Field } from "@/components/ui/field"
import { Input } from "@/components/ui/input"
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"
import { Textarea } from "@/components/ui/textarea"
import { toast } from "@/lib/toast"
import { uploadCapaEvidence } from "@/lib/prevention/upload-capa-evidence"
import type { CapaStatus } from "@/lib/services/prevention-capa"
import {
  CAPA_NOBODY_CAN_ACT,
  CAPA_PRIORITY_LABELS,
  CAPA_RECONCILIATION_LABELS,
  capaAssigneeLabel,
  capaCloseConflict,
  capaHasAssignee,
  capaSuggestionText,
  capaVerificationConflict,
  suggestCapaResponsible,
  type CapaAssignee,
} from "@/lib/prevention/capa"
import {
  addCapaEvidenceAction,
  addCapaFollowupAction,
  reconcileCapaActionAction,
  transitionCapaActionAction,
  updateCapaActionAction,
} from "../actions"

interface Props {
  action: {
    id: string
    version: number
    status: CapaStatus
    priority: string
    targetDate: string
    responsibleUserId: string | null
    reconciliationStatus: string
    sourceType: string
    sourceId: string
    /** IC-3: lo que el servidor mira al enviar, verificar y cerrar; ausente = no se anticipa nada. */
    creatorUserId?: string
    completedByUserId?: string | null
    verifiedByUserId?: string | null
    evidenceRequired?: boolean
    /** Evidencia vigente que cuenta: activa y que no sea nota (misma definición que el servidor). */
    evidenceCount?: number
  }
  /** Quien mira la pantalla, para avisar de la segregación antes de que el servidor la rechace. */
  viewerUserId?: string
  /** AR-7: quienes cierran en esta faena (sin quien mira), para decir a quién espera una CAPA verificada. */
  closerNames?: string[]
  users: CapaAssignee[]
  permissions: {
    manage: boolean
    complete: boolean
    verify: boolean
    close: boolean
    reconcile: boolean
    overrideSegregation: boolean
  }
}

export function CapaControls({ action, users, permissions, viewerUserId, closerNames = [] }: Props) {
  const router = useRouter()
  const [pending, startTransition] = React.useTransition()
  const [evidenceKind, setEvidenceKind] = React.useState<"document" | "photo" | "url">("photo")
  const [evidenceReference, setEvidenceReference] = React.useState("")
  const [evidenceFile, setEvidenceFile] = React.useState<File | null>(null)
  // Cambiar la `key` del control de archivo lo vacía tras registrar: un <input type="file"> no se controla.
  const [evidenceFileKey, setEvidenceFileKey] = React.useState(0)
  const evidenceIsFile = evidenceKind === "photo" || evidenceKind === "document"
  const [evidenceDescription, setEvidenceDescription] = React.useState("")
  const [followupNote, setFollowupNote] = React.useState("")
  const [progress, setProgress] = React.useState("")
  const [transitionReason, setTransitionReason] = React.useState("")
  const [effectivenessAssessment, setEffectivenessAssessment] = React.useState("")
  const [segregationReason, setSegregationReason] = React.useState("")
  const [responsibleUserId, setResponsibleUserId] = React.useState(action.responsibleUserId ?? "unassigned")
  const [targetDate, setTargetDate] = React.useState(action.targetDate)
  const [priority, setPriority] = React.useState(action.priority)
  const [reconciliationStatus, setReconciliationStatus] = React.useState(action.reconciliationStatus)
  const [reconciliationReason, setReconciliationReason] = React.useState("")

  function run(operation: () => Promise<{ ok: boolean; message?: string }>) {
    startTransition(async () => {
      const result = await operation()
      if (result.ok) {
        toast.success(result.message ?? "Cambio registrado")
        router.refresh()
      } else {
        toast.error(result.message ?? "No se pudo registrar el cambio")
      }
    })
  }

  function transition(toStatus: CapaStatus, extra?: {
    effectivenessStatus?: "effective" | "ineffective" | "not_required"
    effectivenessAssessment?: string
    segregationExceptionReason?: string
  }) {
    run(() => transitionCapaActionAction({
      actionId: action.id,
      expectedVersion: action.version,
      toStatus,
      reason: transitionReason || undefined,
      ...extra,
    }))
  }

  function addEvidence() {
    if (!evidenceIsFile) {
      if (evidenceReference.trim().length < 3) return toast.error("Indica una URL verificable.")
      return run(() => addCapaEvidenceAction({
        actionId: action.id,
        expectedVersion: action.version,
        kind: evidenceKind,
        reference: evidenceReference,
        description: evidenceDescription || undefined,
      }))
    }
    if (!evidenceFile) return toast.error("Adjunta el archivo de la evidencia.")
    // Un documento o una foto se sube primero: el contrato de evidencia exige la
    // ruta almacenada y su SHA-256, y un texto libre ya no la acredita.
    run(async () => {
      const uploaded = await uploadCapaEvidence(action.id, evidenceFile)
      if (!uploaded.ok) return uploaded
      const result = await addCapaEvidenceAction({
        actionId: action.id,
        expectedVersion: action.version,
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
  }

  function addFollowup() {
    if (followupNote.trim().length < 3) return toast.error("Describe el seguimiento.")
    const parsedProgress = progress === "" ? undefined : Number(progress)
    if (parsedProgress !== undefined && (!Number.isInteger(parsedProgress) || parsedProgress < 0 || parsedProgress > 100)) {
      return toast.error("El avance debe ser un número entero entre 0 y 100.")
    }
    run(() => addCapaFollowupAction({
      actionId: action.id,
      expectedVersion: action.version,
      note: followupNote,
      progress: parsedProgress,
    }))
  }

  function verify() {
    if (effectivenessAssessment.trim().length < 5) return toast.error("Documenta cómo se comprobó la eficacia.")
    run(() => transitionCapaActionAction({
      actionId: action.id,
      expectedVersion: action.version,
      toStatus: "verified",
      reason: transitionReason.trim() || undefined,
      effectivenessStatus: "effective",
      effectivenessAssessment,
      segregationExceptionReason: segregationReason || undefined,
    }))
  }

  function saveAssignment() {
    run(() => updateCapaActionAction({
      actionId: action.id,
      expectedVersion: action.version,
      responsibleUserId: responsibleUserId === "unassigned" ? null : responsibleUserId,
      priority: priority as "low" | "medium" | "high" | "critical",
      targetDate,
    }))
  }

  function reconcile() {
    if (reconciliationReason.trim().length < 5) return toast.error("Documenta la decisión de conciliación.")
    run(() => reconcileCapaActionAction({
      actionId: action.id,
      expectedVersion: action.version,
      responsibleUserId: responsibleUserId === "unassigned" ? null : responsibleUserId,
      status: reconciliationStatus as "reconciled" | "needs_assignment" | "needs_evidence" | "needs_review",
      reason: reconciliationReason,
    }))
  }

  // IC-5 (D43): una CAPA sin responsable propone a quien la cumpliría, con un solo toque para asignarlo. No se precarga
  // en el selector: ese estado también lo lee «Conciliación histórica» y reasignar por abrir la pantalla sería un cambio
  // que nadie pidió. Quien la creó no se propone a sí mismo.
  const suggestion = action.responsibleUserId
    ? null
    : suggestCapaResponsible({ assignees: users, deriverUserId: action.creatorUserId })
  const nobodyCanAct = !capaHasAssignee(users)

  // IC-3: lo que el servidor rechazaría al final se dice al principio, con el motivo a la vista.
  const missingEvidence = Boolean(action.evidenceRequired) && (action.evidenceCount ?? 0) === 0
  const evidenceReason = permissions.complete
    ? "Esta acción exige evidencia: agrégala en «Agregar evidencia» antes de continuar."
    : "Esta acción exige evidencia y todavía no tiene: quien la ejecuta debe agregarla antes de continuar."
  const actorPermissions = permissions.overrideSegregation ? ["prevention:capa:override_segregation"] : []
  // «Sin motivo» responde si la persona es parte de la acción (blocked o needs_reason); con el motivo, si ya puede.
  // El campo de la excepción se dibuja por lo primero: si dependiera de lo segundo desaparecería al teclear el décimo carácter.
  const verifyArgs = viewerUserId && action.status === "pending_verification"
    ? {
      sourceType: action.sourceType,
      creatorUserId: action.creatorUserId ?? "",
      responsibleUserId: action.responsibleUserId,
      completedByUserId: action.completedByUserId,
      actorUserId: viewerUserId,
      permissions: actorPermissions,
    }
    : null
  const verifyInvolved = verifyArgs ? capaVerificationConflict(verifyArgs) : null
  const verifyConflict = verifyArgs ? capaVerificationConflict({ ...verifyArgs, segregationExceptionReason: segregationReason }) : null
  const closeArgs = viewerUserId && action.status === "verified"
    ? {
      sourceType: action.sourceType,
      verifiedByUserId: action.verifiedByUserId,
      actorUserId: viewerUserId,
      permissions: actorPermissions,
    }
    : null
  const closeInvolved = closeArgs ? capaCloseConflict(closeArgs) : null
  const closeConflict = closeArgs ? capaCloseConflict({ ...closeArgs, segregationExceptionReason: segregationReason }) : null
  const closersText = closerNames.length > 0 ? closerNames.join(", ") : null
  const terminal = action.status === "closed" || action.status === "cancelled"
  // El avance de una acción nacida de un PPA lo conduce el PPA (declarar →
  // verificar → autorizar → cerrar). El servidor rechaza transiciones y
  // ediciones sobre este origen; ocultamos los controles para no ofrecer un
  // botón que sólo puede fallar. Evidencia, seguimiento y conciliación siguen.
  const ppaDriven = action.sourceType === "ppa"

  return (
    <section className="space-y-3 rounded-lg border border-[var(--color-border)] bg-[var(--color-surface-2)] p-4">
      <div>
        <h2 className="text-sm font-semibold">Controles CAPA</h2>
        <p className="mt-1 text-xs text-[var(--color-text-subtle)]">Cada cambio vuelve a validar permiso, faena, estado y versión en el servidor.</p>
      </div>

      {ppaDriven && (
        <p className="rounded-md border border-[var(--color-border)] p-3 text-xs text-[var(--color-text-subtle)]">
          El avance y la asignación de esta acción se gestionan desde su PPA de origen:{" "}
          <Link href={`/prevencion/ppa/${action.sourceId}`} className="text-[var(--color-primary-ink)] hover:underline">
            ver el PPA
          </Link>.
        </p>
      )}

      {!terminal && !ppaDriven && (
        <div className="space-y-3 border-t border-[var(--color-border)] pt-3">
          <Field label="Motivo / resultado de la transición" htmlFor="capa-transition-reason" hint="Obligatorio al devolver, reabrir o cancelar; para enviar, verificar o cerrar es opcional.">
            <Textarea id="capa-transition-reason" rows={2} value={transitionReason} onChange={(event) => setTransitionReason(event.target.value)} maxLength={2000} />
          </Field>
          <div className="flex flex-wrap gap-2">
            {permissions.complete && (action.status === "pending" || action.status === "reopened") && (
              <Button size="sm" onClick={() => transition("in_progress")} loading={pending}>Iniciar implementación</Button>
            )}
            {permissions.complete && action.status === "in_progress" && (
              <Button size="sm" onClick={() => transition("pending_verification")} loading={pending} disabled={missingEvidence} title={missingEvidence ? evidenceReason : undefined}>Enviar a verificación</Button>
            )}
            {permissions.verify && action.status === "pending_verification" && (
              <Button size="sm" variant="secondary" onClick={() => transition("reopened", { effectivenessStatus: "ineffective" })} loading={pending}>Devolver a implementación</Button>
            )}
            {permissions.close && action.status === "verified" && (
              <Button size="sm" onClick={() => transition("closed", { segregationExceptionReason: segregationReason || undefined })} loading={pending} disabled={closeConflict !== null} title={closeInvolved === "blocked" ? "Verificaste esta acción: la cierra otra persona." : undefined}>Cerrar CAPA</Button>
            )}
            {permissions.verify && action.status === "verified" && (
              <Button size="sm" variant="secondary" onClick={() => transition("reopened", { effectivenessStatus: "ineffective" })} loading={pending}>Reabrir</Button>
            )}
            {permissions.manage && ["pending", "in_progress", "pending_verification", "reopened"].includes(action.status) && (
              <Button size="sm" variant="destructive" onClick={() => transition("cancelled")} loading={pending}>Cancelar CAPA</Button>
            )}
          </div>
          {permissions.complete && action.status === "in_progress" && missingEvidence && (
            <p className="text-xs text-[var(--color-warning-ink)]">{evidenceReason}</p>
          )}
          {action.status === "verified" && !permissions.close && (
            <p className="text-xs text-[var(--color-text-subtle)]">
              {closersText ? `Espera el cierre de ${closersText}.` : "Espera el cierre de quien tenga el permiso de cerrar CAPA en esta faena."}
            </p>
          )}
          {permissions.close && action.status === "verified" && closeInvolved && (
            <div className="space-y-2">
              <p className="text-xs text-[var(--color-warning-ink)]">
                {closeInvolved === "blocked"
                  ? `Verificaste esta acción, así que no puedes cerrarla.${closersText ? ` La cierra: ${closersText}.` : ""}`
                  : "Verificaste esta acción: para cerrarla tú, escribe el motivo de la excepción de segregación (mín. 10 caracteres)."}
              </p>
              {closeInvolved === "needs_reason" && (
                <Field label="Excepción de segregación" htmlFor="capa-close-segregation">
                  <Textarea id="capa-close-segregation" rows={2} value={segregationReason} onChange={(event) => setSegregationReason(event.target.value)} maxLength={2000} />
                </Field>
              )}
            </div>
          )}
        </div>
      )}

      {/* Una CAPA cerrada es terminal para todo lo demás, pero el servicio la deja
          reabrir cuando la medida resultó ineficaz; el botón vivía dentro del
          bloque de estados abiertos y nunca se mostraba. */}
      {permissions.verify && !ppaDriven && action.status === "closed" && (
        <div className="space-y-3 border-t border-[var(--color-border)] pt-3">
          <Field label="Motivo de la reapertura" htmlFor="capa-reopen-reason">
            <Textarea id="capa-reopen-reason" rows={2} value={transitionReason} onChange={(event) => setTransitionReason(event.target.value)} maxLength={2000} />
          </Field>
          <Button size="sm" variant="secondary" onClick={() => transition("reopened", { effectivenessStatus: "ineffective" })} loading={pending}>Reabrir</Button>
        </div>
      )}

      {permissions.verify && !ppaDriven && action.status === "pending_verification" && (
        <details className="border-t border-[var(--color-border)] pt-3" open>
          <summary className="cursor-pointer text-sm font-medium">Evaluación de eficacia</summary>
          <div className="mt-3 space-y-3">
            <Field label="Cómo se comprobó la eficacia" htmlFor="capa-effectiveness">
              <Textarea id="capa-effectiveness" rows={3} value={effectivenessAssessment} onChange={(event) => setEffectivenessAssessment(event.target.value)} maxLength={3000} />
            </Field>
            {/* El servicio exige segregación en toda prioridad; limitar el campo a
                alta/crítica dejaba sin salida a una baja o media. */}
            {missingEvidence && <p className="text-xs text-[var(--color-warning-ink)]">{evidenceReason}</p>}
            {verifyInvolved === "blocked" && (
              <p className="text-xs text-[var(--color-warning-ink)]">Creaste, ejecutaste o completaste esta acción: la verifica otra persona.</p>
            )}
            {verifyInvolved === "needs_reason" && (
              <Field label="Excepción de segregación (obligatoria: eres parte de esta acción)" htmlFor="capa-segregation">
                <Textarea id="capa-segregation" rows={2} value={segregationReason} onChange={(event) => setSegregationReason(event.target.value)} maxLength={2000} />
              </Field>
            )}
            <Button size="sm" onClick={verify} loading={pending} disabled={missingEvidence || verifyConflict !== null} title={missingEvidence ? evidenceReason : undefined}>Verificar eficacia</Button>
          </div>
        </details>
      )}

      {permissions.complete && !terminal && (
        // Con la evidencia exigida y ausente el formulario nace abierto: el motivo de «Enviar a verificación» deshabilitado apunta acá.
        <details className="border-t border-[var(--color-border)] pt-3" open={missingEvidence && action.status === "in_progress" ? true : undefined}>
          <summary className="cursor-pointer text-sm font-medium">Agregar evidencia</summary>
          <div className="mt-3 space-y-3">
            <Select value={evidenceKind} onValueChange={(value) => setEvidenceKind(value as typeof evidenceKind)}>
              <SelectTrigger aria-label="Tipo de evidencia"><SelectValue /></SelectTrigger>
              <SelectContent>
                <SelectItem value="photo">Fotografía</SelectItem>
                <SelectItem value="document">Documento</SelectItem>
                <SelectItem value="url">URL verificable</SelectItem>
              </SelectContent>
            </Select>
            {evidenceIsFile ? (
              <Field label="Archivo" htmlFor="capa-evidence-file" hint="PDF, JPG o PNG, hasta 25 MB.">
                <Input key={evidenceFileKey} id="capa-evidence-file" type="file" accept="application/pdf,image/jpeg,image/png" onChange={(event) => setEvidenceFile(event.target.files?.[0] ?? null)} />
              </Field>
            ) : (
              <Field label="URL verificable" htmlFor="capa-evidence-reference">
                <Input id="capa-evidence-reference" type="url" value={evidenceReference} onChange={(event) => setEvidenceReference(event.target.value)} maxLength={4000} placeholder="https://" />
              </Field>
            )}
            <Field label="Descripción (opcional)" htmlFor="capa-evidence-description">
              <Textarea id="capa-evidence-description" rows={2} value={evidenceDescription} onChange={(event) => setEvidenceDescription(event.target.value)} maxLength={1000} />
            </Field>
            <Button size="sm" variant="secondary" onClick={addEvidence} loading={pending}>Registrar evidencia</Button>
          </div>
        </details>
      )}

      {permissions.manage && !terminal && (
        <details className="border-t border-[var(--color-border)] pt-3">
          <summary className="cursor-pointer text-sm font-medium">Seguimiento</summary>
          <div className="mt-3 grid gap-3 sm:grid-cols-[1fr_120px]">
            <Field label="Nota" htmlFor="capa-followup-note">
              <Textarea id="capa-followup-note" rows={2} value={followupNote} onChange={(event) => setFollowupNote(event.target.value)} maxLength={3000} />
            </Field>
            <Field label="Avance %" htmlFor="capa-progress">
              <Input id="capa-progress" inputMode="numeric" value={progress} onChange={(event) => setProgress(event.target.value)} />
            </Field>
            <Button size="sm" variant="secondary" onClick={addFollowup} loading={pending}>Registrar seguimiento</Button>
          </div>
        </details>
      )}

      {permissions.manage && !terminal && !ppaDriven && (
        <details className="border-t border-[var(--color-border)] pt-3">
          <summary className="cursor-pointer text-sm font-medium">Asignación y plazo</summary>
          <div className="mt-3 grid gap-3 sm:grid-cols-2">
            <div className="space-y-1">
              <Field label="Responsable" htmlFor="capa-responsible" hint={nobodyCanAct ? CAPA_NOBODY_CAN_ACT : undefined}>
                <Select value={responsibleUserId} onValueChange={setResponsibleUserId}>
                  <SelectTrigger id="capa-responsible"><SelectValue /></SelectTrigger>
                  <SelectContent>
                    <SelectItem value="unassigned">Sin asignar</SelectItem>
                    {users.map((user) => <SelectItem key={user.id} value={user.id} disabled={user.canAct === false}>{capaAssigneeLabel(user)}</SelectItem>)}
                  </SelectContent>
                </Select>
              </Field>
              {suggestion && responsibleUserId !== suggestion.id && (
                <p className="flex flex-wrap items-center gap-2 text-xs text-[var(--color-text-subtle)]">
                  {capaSuggestionText(suggestion, false)}
                  <Button type="button" size="sm" variant="ghost" onClick={() => setResponsibleUserId(suggestion.id)}>Asignar a {suggestion.name}</Button>
                </p>
              )}
            </div>
            <Field label="Fecha objetivo" htmlFor="capa-target-date"><DatePicker id="capa-target-date" value={targetDate} onChange={setTargetDate} /></Field>
            <Field label="Prioridad" htmlFor="capa-priority">
              <Select value={priority} onValueChange={setPriority}>
                <SelectTrigger id="capa-priority"><SelectValue /></SelectTrigger>
                <SelectContent>
                  {Object.entries(CAPA_PRIORITY_LABELS).map(([value, label]) => (
                    <SelectItem key={value} value={value}>{label}</SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </Field>
            <Button size="sm" variant="secondary" onClick={saveAssignment} loading={pending}>Guardar cambios</Button>
          </div>
        </details>
      )}

      {permissions.reconcile && (
        <details className="border-t border-[var(--color-border)] pt-3" open={action.reconciliationStatus !== "reconciled"}>
          <summary className="cursor-pointer text-sm font-medium">Conciliación histórica</summary>
          <div className="mt-3 space-y-3">
            <Select value={reconciliationStatus} onValueChange={setReconciliationStatus}>
              <SelectTrigger aria-label="Estado de conciliación"><SelectValue /></SelectTrigger>
              <SelectContent>
                {Object.entries(CAPA_RECONCILIATION_LABELS).map(([value, label]) => (
                  <SelectItem key={value} value={value}>{label}</SelectItem>
                ))}
              </SelectContent>
            </Select>
            <Field label="Fundamento" htmlFor="capa-reconciliation-reason">
              <Textarea id="capa-reconciliation-reason" rows={2} value={reconciliationReason} onChange={(event) => setReconciliationReason(event.target.value)} maxLength={2000} />
            </Field>
            <Button size="sm" onClick={reconcile} loading={pending}>Registrar conciliación</Button>
          </div>
        </details>
      )}
    </section>
  )
}
