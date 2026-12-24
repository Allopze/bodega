"use client"

import { Card } from "@/components/ui/card"
import * as React from "react"
import Link from "next/link"
import { useRouter } from "next/navigation"
import { Tooltip } from "@/components/ui/tooltip"
import { MetaBadge } from "@/components/states/state-badge"
import { Callout } from "@/components/ui/callout"
import { Button } from "@/components/ui/button"
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog"
import { Combobox } from "@/components/ui/combobox"
import { Field } from "@/components/ui/field"
import { Textarea } from "@/components/ui/textarea"
import { Checkbox } from "@/components/ui/checkbox"
import { useLocalStorageState } from "@/lib/hooks/use-local-storage-state"
import { useOperation } from "@/lib/hooks/use-operation"
import { pdtpProgramStatusLabel, pdtpProgramStatusVariant } from "@/lib/prevention/pdtp"
import { legalRepresentativeStatement, LEGAL_REPRESENTATIVE_ACTING_AS } from "@/lib/prevention/pdtp/legal-representative"
import type { MinimumContentCandidate, MinimumContentRow } from "@/lib/prevention/pdtp/minimum-content"
import {
  activatePdtpProgramAction,
  archivePdtpProgramAction,
  closePdtpProgramYearAction,
  decidePdtpApprovalStepAction,
  reopenRejectedPdtpProgramAction,
  submitPdtpProgramForReviewAction,
} from "../actions"

type ProgramLifecycle = {
  id: string
  status: string
  elaboratedByName: string
  contentVersion: number
  contentDigest: string | null
  reviewStartedAt: string | null
  approvedByJdprAt: string | null
  approvedByLegalAt: string | null
  rejectionReason: string | null
  /** PREV-C03.6: año del programa y cierre formal del año (todas sus versiones). */
  year?: number
  yearClosedAt?: string | null
}

/** Lo que el servidor calculó sobre el cierre anual (`getPdtpYearCloseReadiness`).
 *  Sólo se entrega cuando el año del programa ya terminó y la versión está activa. */
type YearCloseState = {
  year: number
  canClose: boolean
  blockers: string[]
  /** Faenas dadas de baja que todavía deben meses: se enlazan a su vista para
   * cerrarlos, porque no aparecen entre las faenas operativas. */
  deactivatedWorksites?: Array<{ name: string; href: string }>
  /** PRG-05 (art. 14 DS 44): la evaluación anual firmada es requisito del cierre. */
  evaluation?: { signed: boolean; href: string | null }
}

type LifecyclePermissions = {
  canSubmitReview: boolean
  canApprove: boolean
  canSignLegal: boolean
  canActivate: boolean
  canManageLifecycle: boolean
}

type ApprovalStepProgress = {
  id: string
  code: string
  label: string
  isRequired: boolean
  canDecide: boolean
  decision: { decision: string; decidedAt: string } | null
}

function nextStep(program: ProgramLifecycle, pendingStep: ApprovalStepProgress | undefined, submitBlockers: string[]): string {
  if (program.status === "draft") {
    return submitBlockers.length > 0
      ? "Resuelve los puntos pendientes para poder enviar esta versión a revisión."
      : "Completa el contenido y envía una versión a revisión."
  }
  if (program.status === "rejected") return "Corrige las observaciones y reabre una nueva versión de contenido."
  if (program.status === "active") return "La versión aprobada está vigente y su contenido base permanece bloqueado."
  if (program.status === "closed" && program.yearClosedAt) {
    return `El año${program.year ? ` ${program.year}` : ""} está cerrado formalmente: no admite hechos nuevos ni tardíos.`
  }
  if (program.status === "closed") return "Reemplazada por una versión posterior: conserva la evidencia de su período y no admite nuevas ejecuciones."
  if (program.status === "archived") return "Esta versión se conserva solo como expediente histórico."
  if (pendingStep) return `Contenido congelado; falta completar: ${pendingStep.label}.`
  return "Todas las decisiones están completas; falta aceptar y activar la versión. La vigencia comenzará en ese momento."
}

export function ProgramLifecycleControls({
  program,
  permissions,
  approvalSteps,
  submitBlockers = [],
  submitWarnings = [],
  activateBlockers = [],
  chooseWorksitesHref = null,
  approverNote = null,
  diffusionNotice = null,
  minimumContent,
  companyName,
  yearClose,
  children,
}: {
  program: ProgramLifecycle
  permissions: LifecyclePermissions
  approvalSteps?: ApprovalStepProgress[]
  /** PREV-C03.6: estado del cierre anual, si el año del programa ya terminó. */
  yearClose?: YearCloseState | null
  /** Motivos por los que el contenido todavía no se puede enviar a revisión.
   *  El servidor los vuelve a comprobar; aquí se anticipan para que el operador
   *  no descubra el bloqueo recién al pulsar el botón. */
  submitBlockers?: string[]
  /** M-14: avisos que no bloquean el envío (p. ej. actividades periódicas sin planificar). */
  submitWarnings?: string[]
  /** PRG-01: lo que frena la activación (MIPER vigente sin cubrir). Se anticipa igual que `submitBlockers`. */
  activateBlockers?: string[]
  /** El programa no dice en qué faenas se aplica y quien mira puede elegirlas: dónde se hace. */
  chooseWorksitesHref?: string | null
  /** Con un paso por aprobar que no le toca a quien mira: por qué, y quiénes sí pueden. */
  approverNote?: React.ReactNode
  /** PRG-04: aviso que no bloquea la activación (difusión a la dotación o remisión al comité sin registrar). */
  diffusionNotice?: string | null
  /** PRG-03: contenido mínimo de los arts. 8, 13 y 16; advertencia que no bloquea el envío. */
  minimumContent?: { rows: MinimumContentRow[]; activities: MinimumContentCandidate[] }
  /** PRG-02: razón social para la declaración del representante legal. */
  companyName?: string | null
  /** Sección adicional (p. ej. metadata del documento importado) que se
   *  pliega dentro de la misma tarjeta en vez de vivir en un bloque aparte. */
  children?: React.ReactNode
}) {
  const router = useRouter()
  const { pending, run } = useOperation({ feedback: "toast", onSuccess: () => router.refresh() })
  // PRG-03 / F126: qué actividad cubre cada elemento y los «No aplica» con su
  // motivo. Se guardan en el equipo hasta el envío: entre indicarlo y enviar se
  // sigue editando el programa, y al volver decía «Falta» otra vez.
  const [minimumContentAnswers, setMinimumContentAnswers] = useLocalStorageState(
    `pdtp-minimum-content:${program.id}`, NO_ANSWERS, parseMinimumContentAnswers, JSON.stringify,
  )
  const statusVariant = pdtpProgramStatusVariant(program.status)
  const steps: ApprovalStepProgress[] = approvalSteps ?? [
    {
      id: `${program.id}-approval-jdpr`, code: "jdpr", label: "Revisión JDPR", isRequired: true,
      canDecide: permissions.canApprove,
      decision: program.approvedByJdprAt ? { decision: "approved", decidedAt: program.approvedByJdprAt } : null,
    },
    {
      id: `${program.id}-approval-legal`, code: "legal", label: "Decisión Legal", isRequired: true,
      canDecide: permissions.canSignLegal,
      decision: program.approvedByLegalAt ? { decision: "approved", decidedAt: program.approvedByLegalAt } : null,
    },
  ]
  const pendingStep = steps.find((step) => step.isRequired && step.decision?.decision !== "approved")

  const canDecideCurrentStep = program.status === "in_review" && !!pendingStep?.canDecide
  // Un año cerrado formalmente es evidencia: no se archiva (el servidor también lo impide).
  const canArchive = ["in_review", "rejected", "closed"].includes(program.status) && permissions.canManageLifecycle && !program.yearClosedAt
  const showYearClose = program.status === "active" && !!yearClose && permissions.canManageLifecycle

  return (
    <Card as="section" aria-labelledby="program-lifecycle-title" className="overflow-hidden">
      <div className="flex flex-col gap-3 px-4 py-4 md:flex-row md:items-start md:justify-between">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-2">
            <h2 id="program-lifecycle-title" className="text-sm font-semibold text-[var(--color-text)]">Estado del programa</h2>
            <MetaBadge meta={{ label: pdtpProgramStatusLabel(program.status), variant: statusVariant }} dot />
          </div>
          <p className="mt-1 text-sm text-[var(--color-text-muted)]">{nextStep(program, pendingStep, submitBlockers)}</p>
          {/* La huella identifica lo firmado ante una auditoría; a la vista confundía con la
              versión del programa. Plegada, como en Plantillas (UIUX-245). */}
          {program.contentDigest && (
            <details className="text-xs text-[var(--color-text-muted)]">
              <summary className="w-fit cursor-pointer py-1 pointer-coarse:py-3.5">Ver huella de lo firmado</summary>
              <p className="break-all font-mono text-2xs text-[var(--color-text-subtle)]">Contenido v{program.contentVersion} · SHA-256 {program.contentDigest}</p>
            </details>
          )}
          {program.status === "draft" && submitBlockers.length > 0 && (
            <Callout tone="warning" className="mt-2 max-w-3xl" title="Pendiente antes de enviar a revisión:">
              <ul className="list-disc space-y-0.5 pl-5">
                {submitBlockers.map((blocker) => <li key={blocker}>{blocker}</li>)}
              </ul>
              {chooseWorksitesHref && (
                <Link href={chooseWorksitesHref} className="mt-1 inline-flex min-h-6 items-center font-medium underline pointer-coarse:min-h-11">Elegir las faenas</Link>
              )}
            </Callout>
          )}
          {program.status === "draft" && minimumContent && minimumContent.rows.length > 0 && (
            <MinimumContentReview
              rows={minimumContent.rows}
              activities={minimumContent.activities}
              answers={minimumContentAnswers}
              onChange={setMinimumContentAnswers}
            />
          )}
          {program.status === "in_review" && pendingStep && !pendingStep.canDecide && approverNote && (
            <div className="mt-2 max-w-3xl space-y-1">{approverNote}</div>
          )}
          {program.status === "in_review" && activateBlockers.length > 0 && (
            <Callout tone="warning" className="mt-2 max-w-3xl" title="Pendiente antes de activar:">
              <ul className="list-disc space-y-0.5 pl-5">
                {activateBlockers.map((blocker) => <li key={blocker}>{blocker}</li>)}
              </ul>
            </Callout>
          )}
          {program.status === "in_review" && !pendingStep && diffusionNotice && (
            <Callout tone="info" className="mt-2 max-w-3xl" title="Se activaría sin difusión registrada:">
              {diffusionNotice}
            </Callout>
          )}
          {program.status === "draft" && submitWarnings.length > 0 && (
            <Callout tone="info" className="mt-2 max-w-3xl" title="Revisa antes de enviar a revisión:">
              <ul className="list-disc space-y-0.5 pl-5">
                {submitWarnings.map((warning) => <li key={warning}>{warning}</li>)}
              </ul>
            </Callout>
          )}
          {showYearClose && yearClose && !yearClose.canClose && yearClose.blockers.length > 0 && (
            <Callout tone="warning" className="mt-2 max-w-3xl" title={`Pendiente antes de cerrar el año ${yearClose.year}:`}>
              <ul className="list-disc space-y-0.5 pl-5">
                {yearClose.blockers.map((blocker) => <li key={blocker}>{blocker}</li>)}
              </ul>
              {yearClose.evaluation && !yearClose.evaluation.signed && yearClose.evaluation.href && (
                <p className="mt-2">
                  <Link href={yearClose.evaluation.href} className="font-medium underline">
                    Completar y firmar la evaluación anual
                  </Link>
                </p>
              )}
              {(yearClose.deactivatedWorksites?.length ?? 0) > 0 && (
                <ul className="mt-2 space-y-0.5">
                  {yearClose.deactivatedWorksites!.map((worksite) => (
                    <li key={worksite.href}>
                      <Link href={worksite.href} className="font-medium underline">
                        Cerrar los meses de {worksite.name} (dada de baja)
                      </Link>
                    </li>
                  ))}
                </ul>
              )}
            </Callout>
          )}
          {program.status === "rejected" && program.rejectionReason && (
            <Callout tone="danger" className="mt-2 max-w-3xl">
              <span className="font-semibold">Observación:</span> {program.rejectionReason}
            </Callout>
          )}
        </div>

        <div className="flex shrink-0 flex-wrap gap-2">
          {program.status === "draft" && permissions.canSubmitReview && (
            <ConfirmAction
              title="Enviar esta versión a revisión"
              description="Se calculará una huella del programa y el contenido quedará bloqueado hasta que sea rechazado y reabierto como una nueva versión."
              confirmLabel="Enviar a revisión"
              pending={pending}
              disabled={submitBlockers.length > 0}
              disabledReason="Resuelve primero los puntos pendientes listados arriba."
              onConfirm={() => run(() => submitPdtpProgramForReviewAction(
                program.id,
                minimumContentAnswers.reasons,
                currentCoverage(minimumContentAnswers, minimumContent?.activities ?? []),
              ))}
            />
          )}
          {canDecideCurrentStep && pendingStep && pendingStep.code === "legal" && (
            <LegalSignAction
              label={pendingStep.label}
              companyName={companyName}
              pending={pending}
              onConfirm={(statement) => run(() => decidePdtpApprovalStepAction({
                programId: program.id,
                stepId: pendingStep.id,
                decision: "approved",
                actingAs: LEGAL_REPRESENTATIVE_ACTING_AS,
                actingAsStatement: statement,
              }))}
            />
          )}
          {canDecideCurrentStep && pendingStep && pendingStep.code !== "legal" && (
            <Button size="sm" loading={pending} onClick={() => run(() => decidePdtpApprovalStepAction({
              programId: program.id,
              stepId: pendingStep.id,
              decision: "approved",
            }))}>
              Aprobar: {pendingStep.label}
            </Button>
          )}
          {program.status === "in_review" && !pendingStep && permissions.canActivate && (
            <Button
              size="sm"
              loading={pending}
              disabled={activateBlockers.length > 0}
              title={activateBlockers.length > 0 ? "Resuelve primero los puntos pendientes listados arriba." : undefined}
              onClick={() => run(() => activatePdtpProgramAction(program.id))}
            >
              Aceptar y activar versión
            </Button>
          )}
          {canDecideCurrentStep && pendingStep && (
            <ReasonAction
              title="Rechazar esta versión"
              description="La observación quedará en la bitácora. Para corregir el contenido habrá que reabrir una nueva versión."
              confirmLabel="Rechazar versión"
              destructive
              pending={pending}
              onConfirm={(reason) => run(() => decidePdtpApprovalStepAction({
                programId: program.id,
                stepId: pendingStep.id,
                decision: "rejected",
                reason,
              }))}
            />
          )}
          {program.status === "rejected" && permissions.canManageLifecycle && (
            <ReasonAction
              title="Reabrir como nueva versión"
              description="Se invalidarán las decisiones anteriores, aumentará la versión de contenido y el programa volverá a ser editable."
              confirmLabel="Reabrir versión"
              pending={pending}
              onConfirm={(reason) => run(() => reopenRejectedPdtpProgramAction(program.id, reason))}
            />
          )}
          {showYearClose && yearClose && (
            <ReasonAction
              title={`Cerrar el año ${yearClose.year}`}
              description={`Todas las versiones de ${yearClose.year} quedarán cerradas. Los hechos que lleguen después para ese año se rechazarán y quedarán visibles en el libro de cumplimiento, sus meses ya no se podrán reabrir y el año no se podrá archivar. No hay forma de deshacerlo desde la plataforma.`}
              confirmLabel={`Cerrar el año ${yearClose.year}`}
              destructive
              disabled={!yearClose.canClose}
              disabledReason="Resuelve primero los puntos pendientes listados arriba."
              pending={pending}
              onConfirm={(reason) => run(() => closePdtpProgramYearAction(program.id, reason))}
            />
          )}
          {canArchive && (
            <ReasonAction
              title="Archivar esta versión"
              description={program.status === "closed"
                ? "El contenido y su historial se conservarán, pero la versión dejará de participar del flujo operativo."
                : `El contenido y sus firmas se conservan, pero ya no se podrá activar ni corregir. Después podrás crear otro programa${program.year ? ` para ${program.year}` : " para el mismo año"}.`}
              confirmLabel="Archivar versión"
              variant="secondary"
              pending={pending}
              onConfirm={(reason) => run(() => archivePdtpProgramAction(program.id, reason))}
            />
          )}
        </div>
      </div>

      {/* PREV-I14: las etapas son una secuencia, así que se anuncian como lista
          ordenada. `flex-wrap` + `basis` reparte tantas por fila como quepan
          (una sola a 390 px) sin columnas fijas que un valor largo desborde;
          `gap-px` sobre el fondo de borde dibuja los separadores. */}
      {/* PRG-22: en teléfono cada etapa es una línea (nombre a la izquierda, estado a la
          derecha) en vez de una tarjeta alta; desde `sm` vuelven las celdas. */}
      <ol aria-label="Etapas del programa" className="grid gap-px border-t border-[var(--color-border)] bg-[var(--color-border)] sm:flex sm:flex-wrap">
        <LifecycleStep label="Elaboración" value={program.elaboratedByName} done />
        {/* PREV-I14: un programa activo o cerrado tiene su versión congelada por
            definición, aunque venga de antes de que se registrara el envío. */}
        <LifecycleStep
          label="Versión congelada"
          value={program.reviewStartedAt || program.status === "active" || program.status === "closed" ? "Registrada" : "Pendiente"}
          done={!!program.reviewStartedAt || program.status === "active" || program.status === "closed"}
        />
        {steps.map((step) => (
          <LifecycleStep
            key={step.id}
            label={step.label}
            value={step.decision?.decision === "approved" ? "Aprobada" : step.isRequired ? "Pendiente" : "Opcional · pendiente"}
            done={step.decision?.decision === "approved"}
          />
        ))}
      </ol>

      {children}
    </Card>
  )
}

/**
 * Glosario de abreviaturas de rol/paso comunes en SG-SST. Es texto
 * explicativo para tooltips, no una regla de negocio: cualquier plantilla
 * puede nombrar sus pasos de aprobación como quiera, esto solo expande las
 * siglas conocidas cuando aparecen literalmente en la etiqueta.
 */
const ROLE_ABBREVIATION_GLOSSARY: Record<string, string> = {
  JDPR: "Jefatura de Prevención de Riesgos",
  PRF: "Prevencionista de Riesgos en Faena",
  CPHS: "Comité Paritario de Higiene y Seguridad",
  RRHH: "Recursos Humanos",
}

function expandRoleAbbreviations(label: string): string | undefined {
  const found = Object.keys(ROLE_ABBREVIATION_GLOSSARY).filter((abbr) => new RegExp(`\\b${abbr}\\b`).test(label))
  if (found.length === 0) return undefined
  return found.map((abbr) => `${abbr}: ${ROLE_ABBREVIATION_GLOSSARY[abbr]}`).join(" · ")
}

function LifecycleStep({ label, value, done }: { label: string; value: string; done: boolean }) {
  return (
    <li className="flex min-w-0 items-baseline justify-between gap-3 bg-[var(--color-surface)] px-4 py-2 sm:block sm:flex-[1_1_12rem] sm:py-2.5">
      {/* La sigla expandida ("PDTP" → su nombre completo) vivía sólo en el
          `title`: MICRO-001 pedía expandir siglas, y hacerlo por hover deja
          fuera al teclado y al teléfono. `Tooltip` responde a foco; `tabIndex`
          hace alcanzable un rótulo que si no, no lo sería. */}
      <Tooltip content={expandRoleAbbreviations(label)} side="top">
        <p tabIndex={0} className="text-eyebrow w-fit max-w-full break-words rounded-(--radius-sm)">{label}</p>
      </Tooltip>
      <p className={done ? "text-right text-xs font-medium break-words text-[var(--color-success-ink)] sm:mt-0.5 sm:text-left" : "text-right text-xs break-words text-[var(--color-text-muted)] sm:mt-0.5 sm:text-left"}>{value}</p>
    </li>
  )
}

/**
 * PRG-02 (art. 8 inc. 3 DS 44): el paso legal lo firma quien representa
 * legalmente a la empresa. La casilla es la declaración y su texto es lo que se
 * guarda con la decisión.
 */
function LegalSignAction({
  label,
  companyName,
  pending,
  onConfirm,
}: {
  label: string
  companyName?: string | null
  pending: boolean
  onConfirm: (statement: string) => void
}) {
  const [open, setOpen] = React.useState(false)
  const [declared, setDeclared] = React.useState(false)
  const statement = legalRepresentativeStatement(companyName)
  return (
    <Dialog open={open} onOpenChange={(value) => { setOpen(value); if (!value) setDeclared(false) }}>
      <DialogTrigger asChild><Button size="sm">Aprobar: {label}</Button></DialogTrigger>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Firma del representante legal</DialogTitle>
          <DialogDescription>
            El programa preventivo debe ser aprobado por el representante legal de la empresa. Tu firma queda registrada con esta declaración, la fecha y la huella del contenido que apruebas.
          </DialogDescription>
        </DialogHeader>
        <Checkbox
          id="legal-representative-declaration"
          label={statement}
          checked={declared}
          onChange={(event) => setDeclared(event.target.checked)}
        />
        <DialogFooter>
          <DialogClose asChild><Button type="button" variant="ghost">Cancelar</Button></DialogClose>
          <Button
            type="button"
            loading={pending}
            disabled={!declared}
            onClick={() => { onConfirm(statement); setOpen(false); setDeclared(false) }}
          >
            Firmar y aprobar
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}

/** Lo que la persona contestó por elemento: `coverage` guarda el id de la actividad; `reasons`, el motivo de «No aplica». */
type MinimumContentAnswers = { coverage: Record<string, string>; reasons: Record<string, string> }

const NO_ANSWERS: MinimumContentAnswers = { coverage: {}, reasons: {} }

function stringRecord(value: unknown): Record<string, string> {
  if (!value || typeof value !== "object") return {}
  return Object.fromEntries(Object.entries(value).filter((entry): entry is [string, string] => typeof entry[1] === "string"))
}

function parseMinimumContentAnswers(stored: string): MinimumContentAnswers | null {
  const parsed: unknown = JSON.parse(stored)
  if (!parsed || typeof parsed !== "object") return null
  const { coverage, reasons } = parsed as Partial<MinimumContentAnswers>
  return { coverage: stringRecord(coverage), reasons: stringRecord(reasons) }
}

/** Sólo lo que apunta a una actividad que sigue vigente: si se retiró o se borró, el elemento vuelve a faltar. */
function currentCoverage(answers: MinimumContentAnswers, activities: readonly MinimumContentCandidate[]): Record<string, string> {
  const ids = new Set(activities.map((activity) => activity.id))
  return Object.fromEntries(Object.entries(answers.coverage).filter(([, id]) => ids.has(id)))
}

function without(record: Record<string, string>, key: string): Record<string, string> {
  const { [key]: _removed, ...rest } = record
  return rest
}

const joinNumbers = (numbers: readonly number[], last: string) => {
  const labels = numbers.map((n) => `N°${n}`)
  return labels.length < 2 ? labels.join("") : `${labels.slice(0, -1).join(", ")} ${last} ${labels.at(-1)}`
}

/**
 * PRG-03: una fila por elemento del contenido mínimo (arts. 8, 13 y 16 DS 44).
 * Es una advertencia: ningún estado bloquea el envío.
 *
 * El sistema sólo reconoce los N° del programa base. Una actividad creada para
 * este programa la indica la persona con «Ya está en el programa» (F126); «No
 * aplica» pide un motivo. Las dos cosas se registran al enviar a revisión.
 */
function MinimumContentReview({
  rows,
  activities,
  answers,
  onChange,
}: {
  rows: MinimumContentRow[]
  activities: MinimumContentCandidate[]
  answers: MinimumContentAnswers
  onChange: (next: MinimumContentAnswers) => void
}) {
  // Qué fila está eligiendo actividad y cuál acaba de cambiar por un clic: su control nuevo toma el foco.
  const [choosing, setChoosing] = React.useState<string | null>(null)
  const [editing, setEditing] = React.useState<string | null>(null)
  const coverage = currentCoverage(answers, activities)
  const isPending = (row: MinimumContentRow) => !coverage[row.key] && (answers.reasons[row.key]?.trim().length ?? 0) < 10
  const missing = rows.filter((row) => row.status === "missing" && isPending(row)).length
  const toVerify = rows.filter((row) => row.status === "verify" && isPending(row)).length
  const pendingText = [
    missing > 0 ? `${missing} ${missing === 1 ? "falta" : "faltan"}` : null,
    toVerify > 0 ? `${toVerify} por verificar` : null,
  ].filter(Boolean).join(" y ")
  const options = activities.map((activity) => ({ value: activity.id, label: `N°${activity.n} · ${activity.title}` }))
  return (
    <section aria-label="Contenido mínimo del programa" className="mt-2 max-w-3xl rounded-lg border border-[var(--color-border)] bg-[var(--color-surface)]">
      <h3 className="border-b border-[var(--color-border)] px-3 py-2 text-sm font-semibold text-[var(--color-text)]">
        Contenido mínimo del programa
        <span className="ml-2 text-xs font-normal text-[var(--color-text-muted)]">
          {pendingText ? `${pendingText}; no impide el envío` : "Nada pendiente"}
        </span>
      </h3>
      <ul className="divide-y divide-[var(--color-border)]">
        {rows.map((row) => {
          const open = row.status !== "included"
          const covering = open ? activities.find((activity) => activity.id === coverage[row.key]) : undefined
          const reason = row.status === "missing" && !covering ? answers.reasons[row.key] : undefined
          const isChoosing = open && !covering && choosing === row.key
          const badge = row.status === "included" || covering
            ? { label: "Incluido", variant: "success" as const }
            : row.status === "verify"
              ? { label: "Verificar", variant: "warning" as const }
              : reason !== undefined
                ? { label: "No aplica", variant: "default" as const }
                : { label: "Falta", variant: "warning" as const }
          return (
            <li key={row.key} className="px-3 py-2 text-sm">
              <div className="flex flex-wrap items-center gap-2">
                <span className="min-w-0 flex-1 basis-60 text-[var(--color-text)]">{row.label}</span>
                <MetaBadge meta={badge} />
                {covering ? (
                  <Button
                    // Con clave propia: si React reutiliza el botón que estaba aquí, no vuelve a tomar el foco.
                    key="remove"
                    type="button"
                    size="sm"
                    variant="ghost"
                    className="min-h-11 sm:min-h-0"
                    aria-label={`Quitar la actividad que cubre «${row.label}»`}
                    autoFocus={editing === row.key}
                    onClick={() => onChange({ ...answers, coverage: without(answers.coverage, row.key) })}
                  >
                    Quitar
                  </Button>
                ) : open && reason === undefined && activities.length > 0 && (
                  <Button
                    type="button"
                    size="sm"
                    variant="ghost"
                    className="min-h-11 sm:min-h-0"
                    aria-expanded={isChoosing}
                    onClick={() => setChoosing(isChoosing ? null : row.key)}
                  >
                    {isChoosing ? "Cancelar" : "Ya está en el programa"}
                  </Button>
                )}
                {row.status === "missing" && !covering && !isChoosing && (
                  <Button
                    type="button"
                    size="sm"
                    variant="ghost"
                    className="min-h-11 sm:min-h-0"
                    onClick={() => {
                      if (reason !== undefined) {
                        onChange({ ...answers, reasons: without(answers.reasons, row.key) })
                        setEditing(null)
                      } else {
                        setEditing(row.key)
                        onChange({ ...answers, reasons: { ...answers.reasons, [row.key]: "" } })
                      }
                    }}
                  >
                    {reason !== undefined ? "Quitar «No aplica»" : "No aplica"}
                  </Button>
                )}
              </div>
              <p className="mt-0.5 text-xs text-[var(--color-text-muted)]">
                {row.basis}
                {row.foundNumbers.length > 0 && ` · actividad${row.foundNumbers.length === 1 ? "" : "es"} N°${row.foundNumbers.join(", N°")}`}
              </p>
              {covering ? (
                <p className="mt-0.5 text-xs text-[var(--color-text)]">
                  Lo cubre la N°{covering.n} «{covering.title}», según lo indicaste. Queda registrado al enviar a revisión.
                </p>
              ) : (
                <>
                  {row.verifyNote && <p className="mt-0.5 text-xs text-[var(--color-warning-ink)]">{row.verifyNote}</p>}
                  {row.status === "missing" && reason === undefined && row.expectedNumbers.length > 0 && (
                    <p className="mt-0.5 text-xs text-[var(--color-text-muted)]">
                      No está en el programa {row.expectedNumbers.length === 1 ? "la actividad" : "ninguna de las actividades"} {joinNumbers(row.expectedNumbers, "y")} del programa base. Si otra lo cubre, indícala con «Ya está en el programa».
                    </p>
                  )}
                </>
              )}
              {isChoosing && (
                <Field label="¿Qué actividad lo cubre?" htmlFor={`min-content-activity-${row.key}`} className="mt-2">
                  <Combobox
                    id={`min-content-activity-${row.key}`}
                    options={options}
                    maxVisible={options.length}
                    value=""
                    placeholder="Busca por N° o por nombre"
                    onChange={(activityId) => {
                      if (!activityId) return
                      onChange({ reasons: without(answers.reasons, row.key), coverage: { ...answers.coverage, [row.key]: activityId } })
                      setChoosing(null)
                      setEditing(row.key)
                    }}
                  />
                </Field>
              )}
              {reason !== undefined && (
                <div className="mt-2">
                  <label className="text-xs font-medium text-[var(--color-text)]" htmlFor={`min-content-${row.key}`}>
                    Motivo por el que no aplica (mínimo 10 caracteres)
                  </label>
                  <Textarea
                    id={`min-content-${row.key}`}
                    value={reason}
                    autoFocus={editing === row.key}
                    onChange={(event) => onChange({ ...answers, reasons: { ...answers.reasons, [row.key]: event.target.value } })}
                    rows={2}
                    maxLength={1000}
                    className="mt-1"
                  />
                </div>
              )}
            </li>
          )
        })}
      </ul>
    </section>
  )
}

function ConfirmAction({
  title,
  description,
  confirmLabel,
  pending,
  disabled = false,
  disabledReason,
  onConfirm,
}: {
  title: string
  description: string
  confirmLabel: string
  pending: boolean
  disabled?: boolean
  disabledReason?: string
  onConfirm: () => void
}) {
  if (disabled) {
    // Un botón deshabilitado sin explicación es un callejón sin salida; el
    // motivo viaja por `title` y por el texto accesible del propio bloque.
    return <Button size="sm" disabled title={disabledReason}>{confirmLabel}</Button>
  }
  return (
    <Dialog>
      <DialogTrigger asChild><Button size="sm">{confirmLabel}</Button></DialogTrigger>
      <DialogContent>
        <DialogHeader><DialogTitle>{title}</DialogTitle><DialogDescription>{description}</DialogDescription></DialogHeader>
        <DialogFooter>
          <DialogClose asChild><Button type="button" variant="ghost">Cancelar</Button></DialogClose>
          <Button type="button" loading={pending} onClick={onConfirm}>{confirmLabel}</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}

function ReasonAction({
  title,
  description,
  confirmLabel,
  pending,
  destructive = false,
  variant = "secondary",
  disabled = false,
  disabledReason,
  onConfirm,
}: {
  title: string
  description: string
  confirmLabel: string
  pending: boolean
  destructive?: boolean
  variant?: "secondary" | "ghost"
  disabled?: boolean
  disabledReason?: string
  onConfirm: (reason: string) => void
}) {
  const [open, setOpen] = React.useState(false)
  const [reason, setReason] = React.useState("")
  const valid = reason.trim().length >= 10

  if (disabled) {
    return <Button size="sm" variant={destructive ? "destructive" : variant} disabled title={disabledReason}>{confirmLabel}</Button>
  }

  function confirm() {
    if (!valid) return
    onConfirm(reason.trim())
    setOpen(false)
    setReason("")
  }

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild><Button size="sm" variant={destructive ? "destructive" : variant}>{confirmLabel}</Button></DialogTrigger>
      <DialogContent>
        <DialogHeader><DialogTitle>{title}</DialogTitle><DialogDescription>{description}</DialogDescription></DialogHeader>
        <label className="block text-sm font-medium text-[var(--color-text)]" htmlFor={`reason-${confirmLabel}`}>
          Motivo
        </label>
        <Textarea
          id={`reason-${confirmLabel}`}
          value={reason}
          onChange={(event) => setReason(event.target.value)}
          rows={4}
          minLength={10}
          maxLength={3000}
          placeholder="Describe la razón y el criterio utilizado…"
          className="mt-1"
        />
        <p className="mt-1 text-xs text-[var(--color-text-subtle)]">Mínimo 10 caracteres. Quedará registrado en la bitácora.</p>
        <DialogFooter>
          <DialogClose asChild><Button type="button" variant="ghost">Cancelar</Button></DialogClose>
          <Button type="button" variant={destructive ? "destructive" : "primary"} disabled={!valid} loading={pending} onClick={confirm}>{confirmLabel}</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
