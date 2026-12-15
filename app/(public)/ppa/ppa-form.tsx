"use client"

import * as React from "react"
import { Button } from "@/components/ui/button"
import { ConfirmDialog } from "@/components/ui/confirm-dialog"
import { PPA_STOP_REASON_LABELS, isTareaCritica } from "@/lib/ppa/types"
import { validateRiskStep, type PpaStepBlock } from "@/lib/ppa/step-validation"
import { OfflineBanner } from "@/components/pwa/offline-banner"
import { LocalDraftNotice } from "@/components/pwa/local-draft-notice"
import { clearLocalFormDraft } from "@/lib/pwa/local-form-draft"
import { OfflineSavedMessage } from "./offline-saved"
import { usePpaForm } from "./ppa-form.hooks"
import { PpaDecisionStep, PpaIdentityStep, PpaRiskControlsStep } from "./ppa-form-steps"
import type { PpaFormProps } from "./ppa-form.types"

export { type PpaFormProps } from "./ppa-form.types"

// "Realizar otro PPA" necesita limpiar estado repartido entre usePpaForm y
// usePpaIdentity (p.ej. "manual" y los campos de identificación manual). En
// vez de exponer un reset campo a campo en dos hooks, un remount vía `key`
// reinicia ambos desde cero — el estado post-reset es genuino, no una
// aproximación parcial.
export function PpaForm(props: PpaFormProps) {
  const [formKey, setFormKey] = React.useState(0)
  return <PpaFormInner key={formKey} {...props} onRequestNewSubmission={() => setFormKey((k) => k + 1)} />
}

function PpaFormInner(props: PpaFormProps & { onRequestNewSubmission: () => void }) {
  const {
    worksiteId, setWorksiteId,
    workPermitId, setWorkPermitId,
    rutSearch, setRutSearch,
    searchingWorker,
    matchedWorker,
    manual, manualAllowed, lockWorksite,
    draftStatus, draftSavedAt,
    workerName, setWorkerName,
    workerRut, setWorkerRut,
    workerCompany, setWorkerCompany,
    tipoTrabajo, setTipoTrabajo,
    cambioPlanificado, setCambioPlanificado,
    cambioDescripcion, setCambioDescripcion,
    peligroNoControlado, setPeligroNoControlado,
    peligroDescripcion, setPeligroDescripcion,
    controles, toggleControl,
    seguroComenzar, setSeguroComenzar,
    comp, setComp,
    confirmOpen, setConfirmOpen,
    stopReasons, pending,
    resolvedWorksiteName, online, savedOffline, savedSubmissionId,
    err,
    handleVerifyRut, onSubmit, toggleManual, doSubmit, resetIdentity,
  } = usePpaForm(props)

  const { worksites, workPermits, hasFaenaParam, tipoTrabajoOptions, controlOptions, complementarias, onRequestNewSubmission } = props
  const eligiblePermits = workPermits.filter((p) => p.worksiteId === worksiteId)
  const [step, setStep] = React.useState<1 | 2 | 3>(1)
  const [stepError, setStepError] = React.useState<string | null>(null)
  const isCriticalTask = isTareaCritica(tipoTrabajo)
  // Bloqueos vs avisos (F18): lo que sólo detiene el trabajo no impide avanzar.
  const riskStep = validateRiskStep({
    cambioPlanificado, cambioDescripcion, peligroNoControlado, peligroDescripcion,
    controles, isCriticalTask, complementariaKeys: complementarias.map((q) => q.key), comp,
  })

  function showStepError({ message, targetId }: PpaStepBlock) {
    setStepError(message)
    requestAnimationFrame(() => document.getElementById(targetId)?.focus())
  }

  // PPA-3: con el RUT escrito y sin verificar, «Continuar» lo verifica y el éxito ya fija persona y faena.
  const verifiesRutOnContinue = !manual && !matchedWorker && !!rutSearch.trim() && online
  const identityBlock = (): PpaStepBlock | null => {
    if (!worksiteId) return { message: "Selecciona o verifica la faena antes de continuar.", targetId: manual ? "worksite" : "rutSearch" }
    if (manual ? !workerName.trim() : !matchedWorker) return { message: "Identifica a la persona que realizará la tarea.", targetId: manual ? "wname" : "rutSearch" }
    return null
  }
  const taskBlock: PpaStepBlock | null = tipoTrabajo ? null : { message: "Selecciona el trabajo que vas a realizar.", targetId: "tipo" }
  // Lo que hoy impediría avanzar en el paso actual y lo que la alerta revalida al contestar. Con el RUT escrito pero sin verificar
  // la persona sigue sin identificar (el aviso se retira al verificarla, no al teclear), aunque «Continuar» la verifique.
  const currentBlock: PpaStepBlock | null = step === 1 ? (identityBlock() ?? taskBlock) : step === 2 ? riskStep.block : null

  // F89: la alerta roja del paso no debe sobrevivir a lo que dice. Con ella a la vista, cada cambio revalida el paso: si ya no
  // falta nada se retira, y si falta otra cosa pasa a decir esa (sin mover el foco). Es el patrón del aviso «Faltan respuestas»
  // del envío (`ppa-form.hooks.ts`): se retira sola al contestar, no en el siguiente «Continuar».
  const currentBlockMessage = currentBlock?.message ?? null
  React.useEffect(() => {
    if (stepError !== null && stepError !== currentBlockMessage) setStepError(currentBlockMessage)
  }, [stepError, currentBlockMessage])

  async function nextStep() {
    if (step === 1) {
      if (searchingWorker) return // verificación en curso: no es un fallo
      // Si falla, la verificación ya dijo por qué (aviso): no se repite como error del paso.
      if (verifiesRutOnContinue) {
        if (!(await handleVerifyRut())) return document.getElementById("rutSearch")?.focus()
      } else {
        const identity = identityBlock()
        if (identity) return showStepError(identity)
      }
      if (taskBlock) return showStepError(taskBlock)
    }
    if (step === 2) {
      const { block } = riskStep
      if (block) return showStepError(block)
    }
    setStepError(null)
    setStep((current) => Math.min(3, current + 1) as 1 | 2 | 3)
  }

  function previousStep() {
    setStepError(null)
    setStep((current) => Math.max(1, current - 1) as 1 | 2 | 3)
  }

  // El submit offline muestra la confirmación inline en vez de navegar — ver
  // el comentario de showOfflineSaved() en ppa-form.hooks.ts para el porqué.
  if (savedOffline) {
    return <OfflineSavedMessage onRequestNew={onRequestNewSubmission} submissionId={savedSubmissionId ?? undefined} />
  }

  return (
    <form onSubmit={(event) => {
      if (step < 3) {
        event.preventDefault()
        void nextStep()
        return
      }
      onSubmit(event)
    }} className="flex flex-col gap-6">
      {/* F99: «se guardará y enviará» sólo si hay con qué completarlo sin señal (enlace de faena acreditado o persona ya
          identificada); si no, el aviso del paso de identificación ya dice qué hacer. */}
      <OfflineBanner canSaveOffline={manualAllowed || !!matchedWorker} />
      {draftStatus === "saved" && (
        <div className="flex items-center justify-between gap-2">
          <LocalDraftNotice status={draftStatus} savedAt={draftSavedAt} />
          <Button
            type="button"
            variant="ghost"
            size="sm"
            onClick={() => { clearLocalFormDraft("ppa", "session"); onRequestNewSubmission() }}
          >
            Empezar de nuevo
          </Button>
        </div>
      )}
      <nav aria-label="Progreso del PPA" className="sticky top-2 z-10 rounded-[var(--radius-lg)] border border-[var(--color-border)] bg-[var(--color-surface)] p-2 shadow-[var(--shadow-card)]">
        <ol className="grid grid-cols-3 gap-1">
          {[
            [1, "Persona y tarea"],
            [2, "Riesgos y controles"],
            [3, "Decisión final"],
          ].map(([number, label]) => {
            const value = number as 1 | 2 | 3
            const active = step === value
            const complete = step > value
            return (
              <li key={number} className="min-w-0">
                <button type="button" onClick={() => value < step && (setStepError(null), setStep(value))} disabled={value > step} aria-current={active ? "step" : undefined} className={`flex w-full min-h-11 flex-col items-center justify-center rounded-[var(--radius)] px-1 text-center text-2xs font-medium ${active ? "bg-[var(--color-primary-tint)] text-[var(--color-primary-ink)]" : complete ? "text-[var(--color-text)]" : "text-[var(--color-text-subtle)]"}`}>
                  <span className="font-mono text-xs">{complete ? "✓" : number}</span>
                  <span className="truncate">{label}</span>
                </button>
              </li>
            )
          })}
        </ol>
      </nav>
      <p className="text-sm text-[var(--color-text-muted)]" aria-live="polite">Paso {step} de 3: {step === 1 ? "identifica la persona y la tarea" : step === 2 ? "revisa riesgos y controles" : "confirma si es seguro comenzar"}.</p>
      {stepError && <p role="alert" className="rounded-[var(--radius)] border border-[var(--color-danger)] bg-[var(--color-danger-tint)] px-3 py-2 text-sm text-[var(--color-danger-ink)]">{stepError}</p>}

      {step === 1 && (
        <PpaIdentityStep
          manualAllowed={manualAllowed}
          lockWorksite={lockWorksite}
          worksiteId={worksiteId}
          setWorksiteId={setWorksiteId}
          workPermitId={workPermitId}
          setWorkPermitId={setWorkPermitId}
          rutSearch={rutSearch}
          setRutSearch={setRutSearch}
          searchingWorker={searchingWorker}
          matchedWorker={matchedWorker}
          manual={manual}
          workerName={workerName}
          setWorkerName={setWorkerName}
          workerRut={workerRut}
          setWorkerRut={setWorkerRut}
          workerCompany={workerCompany}
          setWorkerCompany={setWorkerCompany}
          tipoTrabajo={tipoTrabajo}
          setTipoTrabajo={setTipoTrabajo}
          worksites={worksites}
          eligiblePermits={eligiblePermits}
          hasFaenaParam={hasFaenaParam}
          resolvedWorksiteName={resolvedWorksiteName}
          tipoTrabajoOptions={tipoTrabajoOptions}
          err={err}
          handleVerifyRut={handleVerifyRut}
          toggleManual={toggleManual}
          resetIdentity={resetIdentity}
        />
      )}

      {step === 2 && (
        <PpaRiskControlsStep
          cambioPlanificado={cambioPlanificado}
          setCambioPlanificado={setCambioPlanificado}
          cambioDescripcion={cambioDescripcion}
          setCambioDescripcion={setCambioDescripcion}
          peligroNoControlado={peligroNoControlado}
          setPeligroNoControlado={setPeligroNoControlado}
          peligroDescripcion={peligroDescripcion}
          setPeligroDescripcion={setPeligroDescripcion}
          controles={controles}
          toggleControl={toggleControl}
          comp={comp}
          setComp={setComp}
          controlOptions={controlOptions}
          complementarias={complementarias}
          isCriticalTask={isCriticalTask}
          err={err}
        />
      )}

      {step === 2 && riskStep.warnings.length > 0 && (
        <p role="status" className="rounded-[var(--radius)] border border-[var(--color-warning-line)] bg-[var(--color-warning-tint)] px-3 py-2 text-sm text-[var(--color-warning-ink)]">
          Puedes continuar, pero el trabajo se detendrá. {riskStep.warnings.join(". ")}.
        </p>
      )}

      {step === 3 && (
        <PpaDecisionStep
          seguroComenzar={seguroComenzar}
          setSeguroComenzar={setSeguroComenzar}
          err={err}
        />
      )}

      <div className="sticky bottom-2 flex gap-2 rounded-[var(--radius-lg)] border border-[var(--color-border)] bg-[var(--color-surface)] p-2 shadow-[var(--shadow-card)]">
        {step > 1 && <Button type="button" size="lg" variant="secondary" onClick={previousStep} className="flex-1">Volver</Button>}
        {step < 3 ? <Button type="button" size="lg" onClick={() => void nextStep()} className="flex-1">Continuar</Button> : <Button type="submit" size="lg" loading={pending} className="flex-1">{online ? "Enviar PPA" : "Guardar offline"}</Button>}
      </div>

      <ConfirmDialog
        open={confirmOpen}
        onOpenChange={setConfirmOpen}
        title="El trabajo se detendrá"
        description={
          "Según tus respuestas, el trabajo se detendrá y deberás avisar a tu supervisor. " +
          "Motivos: " +
          stopReasons.map((r) => PPA_STOP_REASON_LABELS[r] ?? r).join(" · ")
        }
        variant="warning"
        confirmLabel="Enviar de todos modos"
        cancelLabel="Revisar respuestas"
        onConfirm={doSubmit}
        loading={pending}
        // F100: el segundo toque de un doble toque en «Enviar PPA» caía sobre el fondo y cerraba el aviso al abrirse.
        outsideTapGuardMs={400}
      />
    </form>
  )
}
