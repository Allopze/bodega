import type { Metadata } from "next"
import type { ReactNode } from "react"
import { notFound, redirect } from "next/navigation"
import { MetaBadge } from "@/components/states/state-badge"
import { Callout } from "@/components/ui/callout"
import { Card } from "@/components/ui/card"
import { PageContainer } from "@/components/ui/page-container"
import { Breadcrumbs, PageHeader } from "@/components/ui/page-header"
import { can, requireAuth } from "@/lib/auth/can"
import { resolveWorksiteScope } from "@/lib/auth/scope"
import {
  CASE_CATEGORY_LABELS,
  KARIN_CHANNEL_LABELS,
  KARIN_DERIVATION_DAYS,
  KARIN_DERIVATION_VERIFY_NOTE,
  KARIN_STAGE_LABELS,
  karinDeadlines,
  karinDerivationOverdue,
  karinListCountdown,
  karinNextAction,
  plainDay,
  type KarinCaseCategory,
  type KarinChannel,
  type KarinStep,
} from "@/lib/prevention/karin"
import { getReservedCaseSummary } from "@/lib/services/prevention-reserved-cases"
import { formatDate, todayInChile } from "@/lib/utils"
import { CaseSteps } from "../_components/case-steps"
import { ViewContent } from "../_components/view-content"

export const metadata: Metadata = { title: "Caso reservado" }

function Row({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="flex gap-2">
      <dt className="text-[var(--color-text-muted)]">{label}:</dt>
      <dd className="font-medium text-[var(--color-text)]">{children}</dd>
    </div>
  )
}

export default async function ReservedCasePage({ params }: { params: Promise<{ id: string }> }) {
  let session
  try { session = await requireAuth() }
  catch { redirect("/forbidden") }
  if (!can(session, "prevention:reserved_case:view") && !can(session, "prevention:reserved_case:investigate")) redirect("/forbidden")
  const { id } = await params

  // Sólo metadatos y sólo para un miembro del caso: otro recibe lo mismo que si no existiera.
  const row = await getReservedCaseSummary({
    caseId: id,
    userId: session.user.id,
    scope: resolveWorksiteScope(session),
    permissions: session.user.permissions,
  })
  if (!row) notFound()

  const channel = row.channel as KarinChannel | null

  const today = todayInChile()
  const isKarin = row.category === "ley_karin"
  const canInvestigate = can(session, "prevention:reserved_case:investigate")
  const countdown = karinListCountdown(row, today)
  const deadlines = row.receivedAt && isKarin ? karinDeadlines(row.receivedAt) : null
  const nextAction = karinNextAction(row.stage)

  // Pasos que se ofrecen ahora; el servidor vuelve a validar el orden.
  const steps: KarinStep[] = []
  if (canInvestigate && row.stage !== "cerrada") {
    if (isKarin) {
      if (!row.derivedToDtAt && row.status !== "en_investigacion") steps.push("derivacion_it", "inicio_investigacion")
      if (row.status === "en_investigacion" && !row.reportSentToDtAt) steps.push("informe_dt")
      if (!row.protectiveMeasuresAt) steps.push("medidas_resguardo")
      if (row.derivedToDtAt || row.reportSentToDtAt) steps.push("cierre")
    } else {
      steps.push("cierre")
    }
  }

  return (
    <PageContainer width="workbench">
      <PageHeader
        title={`Caso ${row.code}`}
        description={`${CASE_CATEGORY_LABELS[row.category as KarinCaseCategory] ?? row.category} · ${row.worksiteName}`}
        breadcrumb={<Breadcrumbs items={[
          { label: "Prevención", href: "/prevencion" },
          { label: "Casos reservados", href: "/prevencion/casos-reservados" },
          { label: row.code },
        ]} />}
      />

      <div className="space-y-4">
        <Card as="section" aria-labelledby="case-summary-title" className="p-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 id="case-summary-title" className="text-sm font-semibold text-[var(--color-text)]">Estado del caso</h2>
            <MetaBadge meta={{ label: KARIN_STAGE_LABELS[row.stage], variant: row.stage === "cerrada" ? "success" : "default" }} />
          </div>
          <dl className="mt-3 grid gap-x-6 gap-y-1 text-sm sm:grid-cols-2">
            <Row label="Faena">{row.worksiteName}</Row>
            <Row label="Recepción">{row.receivedAt ? formatDate(row.receivedAt) : "—"}</Row>
            {channel && <Row label="Medio">{KARIN_CHANNEL_LABELS[channel] ?? channel}</Row>}
            {isKarin && deadlines && (
              <Row label="Investigación hasta">
                {formatDate(deadlines.investigationDueOn)} (30 días)
                {countdown && <span className={countdown.overdue ? " text-[var(--color-danger-ink)]" : ""}> · {countdown.label}</span>}
              </Row>
            )}
            {isKarin && deadlines && !row.derivedToDtAt && row.status !== "en_investigacion" && (
              <Row label="Derivar a la IT hasta">
                {formatDate(deadlines.derivationDueOn)} ({KARIN_DERIVATION_DAYS} días · {KARIN_DERIVATION_VERIFY_NOTE})
              </Row>
            )}
            <Row label="Derivada a la IT">{row.derivedToDtAt ? formatDate(row.derivedToDtAt) : "No"}</Row>
            <Row label="Medidas de resguardo">{row.protectiveMeasuresAt ? formatDate(row.protectiveMeasuresAt) : "Sin registrar"}</Row>
            <Row label="Informe enviado a la DT">{row.reportSentToDtAt ? formatDate(row.reportSentToDtAt) : "No"}</Row>
            <Row label="Cierre">{row.closedAt ? formatDate(row.closedAt) : "Abierto"}</Row>
          </dl>
          {karinDerivationOverdue(row, today) && (
            <Callout tone="danger" role="alert" className="mt-3">
              Pasó el plazo de {KARIN_DERIVATION_DAYS} días para derivar a la Inspección del Trabajo y la investigación interna no se inició. Registra una de las dos.
            </Callout>
          )}
          {!row.receivedAt && isKarin && (
            <Callout tone="warning" className="mt-3">Este caso no tiene fecha de recepción registrada: no se pueden calcular sus plazos.</Callout>
          )}
          {isKarin && !row.protectiveMeasuresAt && row.stage !== "cerrada" && (
            <p className="mt-3 text-sm text-[var(--color-text-muted)]">Pendiente: registrar las medidas de resguardo para quienes intervienen.</p>
          )}
        </Card>

        {canInvestigate && (
          <Card as="section" aria-labelledby="case-steps-title" className="p-4">
            <h2 id="case-steps-title" className="text-sm font-semibold text-[var(--color-text)]">Etapas</h2>
            {nextAction && <p className="mb-3 mt-1 text-sm text-[var(--color-text-muted)]">Qué falta: {nextAction}.</p>}
            <CaseSteps caseId={row.id} steps={steps} today={today} minDate={row.receivedAt ? plainDay(row.receivedAt) : null} />
          </Card>
        )}

        <section aria-labelledby="case-content-title" className="space-y-2">
          <h2 id="case-content-title" className="text-sm font-semibold text-[var(--color-text)]">Contenido</h2>
          <ViewContent caseId={row.id} />
        </section>

        <p className="text-xs text-[var(--color-text-muted)]">
          Cada acceso al contenido y cada etapa quedan registrados en la auditoría de accesos sensibles.
        </p>
      </div>
    </PageContainer>
  )
}
