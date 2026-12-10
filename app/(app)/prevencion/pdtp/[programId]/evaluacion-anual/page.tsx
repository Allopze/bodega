import type { Metadata } from "next"
import Link from "next/link"
import { notFound, redirect } from "next/navigation"
import { can, requireAuth } from "@/lib/auth/can"
import { resolveWorksiteScope } from "@/lib/auth/scope"
import { getPdtpProgram } from "@/lib/services/prevention-pdtp"
import {
  buildPdtpAnnualEvaluationSuggestion,
  getPdtpAnnualEvaluationView,
  type PdtpEvaluationIndicatorsSnapshot,
} from "@/lib/services/pdtp/annual-evaluation"
import { getActiveExpert } from "@/lib/services/prevention-experts"
import { PDTP_EVALUATION_MET_LABEL } from "@/lib/prevention/pdtp-evaluation"
import { Callout } from "@/components/ui/callout"
import { Button } from "@/components/ui/button"
import { Card } from "@/components/ui/card"
import { MetaBadge } from "@/components/states/state-badge"
import { PageContainer } from "@/components/ui/page-container"
import { Breadcrumbs, PageHeader } from "@/components/ui/page-header"
import { PDTP_EXPERT_REGISTRY_HREF, PDTP_NO_EXPERT_NOTICE } from "@/lib/services/pdtp/period-closure-notice"
import { pdtpActivityCountsLabel } from "@/lib/services/pdtp/management-report"
import { formatDate, formatDateTime } from "@/lib/utils"
import { PdtpAnnualEvaluationForm, type EvaluationImprovementRow, type EvaluationObjectiveRow } from "./evaluation-form"

export const metadata: Metadata = { title: "Evaluación anual del programa" }

type PageProps = { params: Promise<{ programId: string }> }

function percentLabel(value: number | null): string {
  return value === null ? "Sin planificación" : `${Math.round(value * 100)} %`
}

/**
 * Evaluación anual del programa de trabajo preventivo (art. 14 DS 44: al menos
 * anual, incluida la eficacia). Es requisito del cierre del año: sin ella
 * firmada, `closePdtpProgramYear` no avanza.
 *
 * Los indicadores se calculan con el reporte de gestión (la misma fuente que
 * los cierres mensuales) y se congelan al guardar. La firma la pone quien
 * puede cerrar el año (`prevention:pdtp:lifecycle:manage`).
 */
export default async function PdtpAnnualEvaluationPage({ params }: PageProps) {
  let session
  try { session = await requireAuth() }
  catch { redirect(`/forbidden?desde=${encodeURIComponent("/prevencion/pdtp")}`) }
  if (!can(session, "prevention:pdtp:view")) redirect(`/forbidden?desde=${encodeURIComponent("/prevencion/pdtp")}`)

  const { programId } = await params
  const program = await getPdtpProgram(programId)
  if (!program) notFound()

  const scope = resolveWorksiteScope(session)
  const globalScope = scope.mode === "all"
  const canSign = can(session, "prevention:pdtp:lifecycle:manage") && globalScope
  const worksiteScope: string[] | "all" = scope.mode === "all" ? "all" : scope.mode === "some" ? scope.ids : []

  const [evaluationView, suggestion, expert] = await Promise.all([
    getPdtpAnnualEvaluationView(programId),
    buildPdtpAnnualEvaluationSuggestion(programId, worksiteScope),
    getActiveExpert(),
  ])
  const evaluation = evaluationView?.evaluation ?? null
  const signed = Boolean(evaluation?.signedAt)
  const frozen = evaluation?.indicatorsSnapshot as Partial<PdtpEvaluationIndicatorsSnapshot> | undefined
  // El snapshot vive en jsonb y puede venir incompleto (datos anteriores o cargados a mano). Sin
  // `worksites` no se trata como congelado: firmada, no muestra indicadores; abierta, usa los de hoy.
  const frozenComplete = Array.isArray(frozen?.worksites)
  const indicators = (frozenComplete && (signed || frozen!.worksites!.length > 0)
    ? frozen
    : signed ? undefined : suggestion?.indicators) as PdtpEvaluationIndicatorsSnapshot | undefined

  const initialObjectives: EvaluationObjectiveRow[] = evaluation
    ? (evaluation.objectives as EvaluationObjectiveRow[])
    : (suggestion?.objectives ?? [])
  const initialImprovements: EvaluationImprovementRow[] = evaluation ? (evaluation.improvements as EvaluationImprovementRow[]) : []
  const backupPath = evaluation?.signedBackupPath ?? frozen?.signedBackup?.path ?? null

  return (
    <PageContainer>
      <PageHeader
        title={`Evaluación anual ${program.year}`}
        description="Cumplimiento y eficacia del programa del año, con las medidas de mejora para el siguiente (art. 14 DS 44)."
        breadcrumb={
          <Breadcrumbs items={[
            { label: "Inicio", href: "/dashboard" },
            { label: "Prevención", href: "/prevencion" },
            { label: "Programa de trabajo", href: "/prevencion/pdtp" },
            { label: program.title, href: `/prevencion/pdtp/${programId}` },
            { label: "Evaluación anual" },
          ]} />
        }
      />

      <div className="space-y-4">
        {signed ? (
          <Callout tone="success" title="Evaluación firmada">
            Firmada por {evaluationView?.signerName ?? "quien cierra el año"} el {evaluation?.signedAt ? formatDateTime(evaluation.signedAt) : ""}.
            {evaluationView?.expertName ? ` Experto en prevención: ${evaluationView.expertName}.` : ""} Ya no se puede modificar y habilita el cierre del año.
          </Callout>
        ) : (
          <Callout tone="info" title="Requisito para cerrar el año">
            Sin esta evaluación firmada no se puede cerrar el año {program.year}. Los indicadores se congelan al guardarla.
          </Callout>
        )}
        {!canSign && !signed && (
          <Callout tone="warning">
            {globalScope
              ? "Quien cierra el año (ciclo de vida del programa) completa y firma esta evaluación. Aquí puedes revisarla."
              : "La evaluación es del programa completo: se completa con alcance de todas las faenas. Aquí puedes revisarla."}
          </Callout>
        )}
        {!expert && (
          <Callout tone="info">
            {PDTP_NO_EXPERT_NOTICE}.{" "}
            <Link href={PDTP_EXPERT_REGISTRY_HREF} className="font-medium underline">Ir al Departamento de Prevención</Link>
          </Callout>
        )}

        {indicators && (
          <Card as="section" aria-labelledby="eval-indicators" className="p-4">
            <h2 id="eval-indicators" className="text-sm font-semibold text-[var(--color-text)]">Indicadores del año</h2>
            <p className="mt-1 text-xs text-[var(--color-text-muted)]">
              {frozen?.generatedAt && (signed || (frozen.worksites?.length ?? 0) > 0) ? `Congelados el ${formatDate(frozen.generatedAt)}. ` : "Calculados hoy; se congelan al guardar. "}
              {indicators.counts ? `${pdtpActivityCountsLabel(indicators.counts)}; las retiradas no entran al cálculo.` : ""}
            </p>
            <dl className="mt-3 grid gap-3 sm:grid-cols-3">
              <div>
                <dt className="text-xs text-[var(--color-text-subtle)]">Cumplimiento del año</dt>
                <dd className="text-2xl font-semibold tabular-nums text-[var(--color-text)]">{percentLabel(indicators.percent)}</dd>
              </div>
              <div>
                <dt className="text-xs text-[var(--color-text-subtle)]">Ejecutado / planificado</dt>
                <dd className="text-sm tabular-nums text-[var(--color-text)]">{indicators.executed} / {indicators.planned}</dd>
              </div>
              <div>
                <dt className="text-xs text-[var(--color-text-subtle)]">Meta del programa</dt>
                <dd className="text-sm tabular-nums text-[var(--color-text)]">{percentLabel(indicators.target)}</dd>
              </div>
            </dl>
            {indicators.worksites.length > 0 && (
              <ul className="mt-3 divide-y divide-[var(--color-border)] text-sm">
                {indicators.worksites.map((worksite) => (
                  <li key={worksite.worksiteId} className="flex flex-wrap items-center justify-between gap-2 py-2">
                    <span className="text-[var(--color-text)]">{worksite.worksiteName}</span>
                    <span className="text-xs text-[var(--color-text-muted)]">
                      {percentLabel(worksite.percent)} · {worksite.meetingTarget} de {worksite.activities} actividades cumplen la meta
                    </span>
                  </li>
                ))}
              </ul>
            )}
          </Card>
        )}

        {canSign && !signed ? (
          <PdtpAnnualEvaluationForm
            programId={programId}
            year={program.year}
            initialObjectives={initialObjectives}
            initialConclusions={evaluation?.conclusions ?? ""}
            initialImprovements={initialImprovements}
            initialBackupPath={backupPath}
          />
        ) : evaluation ? (
          <SignedEvaluationView
            objectives={initialObjectives}
            conclusions={evaluation.conclusions}
            improvements={initialImprovements}
            backupName={backupPath ? backupPath.split("/").pop() ?? null : null}
          />
        ) : (
          <p className="text-sm text-[var(--color-text-muted)]">Todavía no se ha iniciado la evaluación de este año.</p>
        )}

        {signed && initialImprovements.length > 0 && (
          <Card as="section" aria-labelledby="eval-next-program" className="p-4">
            <h2 id="eval-next-program" className="text-sm font-semibold text-[var(--color-text)]">Para el programa de {program.year + 1}</h2>
            <p className="mt-1 text-sm text-[var(--color-text-muted)]">
              Las medidas de mejora quedan como sugerencias al crear el programa del año siguiente: se muestran para que las
              confirmes como objetivos o actividades, y no se crea nada sin tu confirmación.
            </p>
            <Button asChild size="sm" className="mt-3 min-h-11 sm:min-h-0">
              <Link href={`/prevencion/pdtp/nuevo?desdeEvaluacion=${programId}`}>Crear el programa {program.year + 1}</Link>
            </Button>
          </Card>
        )}
      </div>
    </PageContainer>
  )
}

function SignedEvaluationView({
  objectives,
  conclusions,
  improvements,
  backupName,
}: {
  objectives: EvaluationObjectiveRow[]
  conclusions: string
  improvements: EvaluationImprovementRow[]
  backupName: string | null
}) {
  return (
    <div className="space-y-4">
      <Card as="section" aria-labelledby="eval-ro-objectives" className="p-4">
        <h2 id="eval-ro-objectives" className="text-sm font-semibold text-[var(--color-text)]">Cumplimiento por objetivo</h2>
        {objectives.length === 0 ? (
          <p className="mt-2 text-sm text-[var(--color-text-muted)]">El programa no tenía objetivos declarados.</p>
        ) : (
          <ul className="mt-2 divide-y divide-[var(--color-border)]">
            {objectives.map((row) => (
              <li key={row.objectiveId ?? row.label} className="py-2 text-sm">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="font-medium text-[var(--color-text)]">{row.label}</span>
                  {row.met && <MetaBadge meta={{ label: PDTP_EVALUATION_MET_LABEL[row.met], variant: row.met === "si" ? "success" : row.met === "parcial" ? "warning" : "danger" }} />}
                </div>
                <p className="text-xs text-[var(--color-text-muted)]">
                  Meta {row.target ?? "—"} · Logro {row.achieved ?? "—"}{row.comment ? ` · ${row.comment}` : ""}
                </p>
              </li>
            ))}
          </ul>
        )}
      </Card>
      <Card as="section" aria-labelledby="eval-ro-conclusions" className="p-4">
        <h2 id="eval-ro-conclusions" className="text-sm font-semibold text-[var(--color-text)]">Conclusiones</h2>
        <p className="mt-2 whitespace-pre-line text-sm text-[var(--color-text)]">{conclusions}</p>
      </Card>
      <Card as="section" aria-labelledby="eval-ro-improvements" className="p-4">
        <h2 id="eval-ro-improvements" className="text-sm font-semibold text-[var(--color-text)]">Medidas de mejora</h2>
        {improvements.length === 0 ? (
          <p className="mt-2 text-sm text-[var(--color-text-muted)]">Sin medidas de mejora registradas.</p>
        ) : (
          <ul className="mt-2 space-y-1 text-sm text-[var(--color-text)]">
            {improvements.map((row, index) => (
              <li key={index}>
                {row.description}
                <span className="text-xs text-[var(--color-text-muted)]">
                  {row.ownerName ? ` · ${row.ownerName}` : ""}{row.dueOn ? ` · plazo ${formatDate(row.dueOn)}` : ""}
                </span>
              </li>
            ))}
          </ul>
        )}
      </Card>
      {backupName && (
        <p className="text-sm">
          <a href={`/api/prevencion/pdtp/evaluacion-anual/evidence/${backupName}`} className="font-medium text-[var(--color-primary-ink)] underline" target="_blank" rel="noreferrer">
            Ver el respaldo firmado
          </a>
        </p>
      )}
    </div>
  )
}
