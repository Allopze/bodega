import type { Metadata } from "next"
import Link from "next/link"
import { redirect, notFound } from "next/navigation"
import { eq } from "drizzle-orm"
import { ClipboardText } from "@phosphor-icons/react/dist/ssr"
import { requireAuth, can } from "@/lib/auth/can"
import { canAccessWorksite } from "@/lib/auth/scope"
import { db } from "@/db"
import { pdtpActivities, pdtpExecutions, worksites } from "@/db/schema"
import {
  getPdtpProgram,
  listActionPlanItems,
  listFollowups,
} from "@/lib/services/prevention-pdtp"
import { findInspectionTemplateForPdtpActivity } from "@/lib/services/pdtp-adapters/inspection-templates-2026"
import { listPdtpExecutionHistory } from "@/lib/services/pdtp/execution-history"
import { hasPendingPdtpExecutionAnnulment } from "@/lib/services/pdtp/review-requests"
import { PageContainer } from "@/components/ui/page-container"
import { Breadcrumbs, PageHeader } from "@/components/ui/page-header"
import { RequestAnnulmentButton } from "./request-annulment-button"
import { Button } from "@/components/ui/button"
import { EmptyState } from "@/components/ui/empty-state"
import { MONTH_LABELS } from "@/lib/utils"
import { ExecutionActionPlanPanel } from "./execution-action-plan-panel"
import { SubmissionHistory } from "./submission-history"
import { PdtpEvidenceThumbs } from "../../../pdtp-evidence-thumbs"
import { PdtpExecutionStatusBadge } from "../../../pdtp-sheet-table-ui"

export const metadata: Metadata = { title: "Verificación de ejecución PDTP" }

type Props = { params: Promise<{ programId: string; executionId: string }> }

/** El retorno tiene que ser una ruta que exista: la de detalle no la hay sin sus ids. */
const FORBIDDEN_HREF = `/forbidden?desde=${encodeURIComponent("/prevencion/pdtp")}`

export default async function PdtpExecutionDetailPage({ params }: Props) {
  let session
  try { session = await requireAuth() }
  catch { redirect(FORBIDDEN_HREF) }
  if (!can(session, "prevention:pdtp:view")) redirect(FORBIDDEN_HREF)

  const { programId, executionId } = await params
  const program = await getPdtpProgram(programId)
  if (!program) notFound()

  const [execution] = await db.select().from(pdtpExecutions).where(eq(pdtpExecutions.id, executionId)).limit(1)
  if (!execution) notFound()
  if (!canAccessWorksite(session, execution.worksiteId)) notFound()

  const [activity] = await db.select().from(pdtpActivities).where(eq(pdtpActivities.id, execution.activityId)).limit(1)
  if (!activity || activity.programId !== programId) notFound()

  // D10 (diseño 2026-08-12): las actividades de inspección se ejecutan en el
  // módulo Inspecciones, que acredita el PDTP solo al completar el run.
  const inspectionTemplate = await findInspectionTemplateForPdtpActivity(activity.n)

  const [worksite] = await db.select({ name: worksites.name }).from(worksites).where(eq(worksites.id, execution.worksiteId)).limit(1)

  const [actionItems, history] = await Promise.all([
    listActionPlanItems(executionId),
    // PREV-I04: cada envío, rechazo, aprobación y reversión, con sus archivos.
    listPdtpExecutionHistory(executionId),
  ])
  const followupLists = await Promise.all(actionItems.map((item) => listFollowups(item.id)))
  const followupsByItem = Object.fromEntries(actionItems.map((item, i) => [item.id, followupLists[i]!]))

  const canManageActions = can(session, "prevention:pdtp:action:manage")
  const canVerifyActions = can(session, "prevention:pdtp:action:verify")
  // PRV-12: una aprobación manual se corrige pidiendo su anulación. La de
  // integración se corrige en su módulo de origen, que revoca acá.
  const canRequestAnnulment = can(session, "prevention:pdtp:approve")
    && execution.status === "approved"
    && execution.origin !== "integration"
  const annulmentPending = canRequestAnnulment && await hasPendingPdtpExecutionAnnulment(execution.id)

  // El historial ya pinta los archivos de cada envío: aquí sólo si no los tiene.
  const historyShowsFiles = history.some((entry) =>
    (entry.changeType === "submitted" || entry.changeType === "resubmitted") && entry.files.length > 0)
  const evidencePhotos = Array.isArray(execution.evidencePhotos) ? execution.evidencePhotos as string[] : []
  const hasEvidence = Boolean(execution.evidenceUrl || execution.evidenceText) || evidencePhotos.length > 0

  return (
    <PageContainer width="workbench">
      <PageHeader
        title={`Verificación N°${activity.n}: ${activity.activity}`}
        description={`${worksite?.name ?? "Faena no disponible"} · ${MONTH_LABELS[execution.month - 1]} ${execution.year} · semana ${execution.week} · Cantidad ejecutada: ${execution.executedQuantity}`}
        actions={
          <div className="flex flex-wrap items-center gap-2">
            <PdtpExecutionStatusBadge status={execution.status} />
            {annulmentPending
              ? <span className="text-sm text-(--color-text-muted)">Anulación en revisión</span>
              : canRequestAnnulment && <RequestAnnulmentButton executionId={execution.id} label={`N°${activity.n}`} />}
          </div>
        }
        breadcrumb={
          <Breadcrumbs items={[
            { label: "Inicio", href: "/dashboard" },
            { label: "Programa de trabajo", href: "/prevencion/pdtp" },
            { label: program.title, href: `/prevencion/pdtp/${programId}` },
            { label: "Verificación" },
          ]} />
        }
      />

      <div className="space-y-8">
        {inspectionTemplate ? (
          <EmptyState
            icon={<ClipboardText size={20} />}
            title="Esta actividad se ejecuta en Inspecciones"
            description={`Usa la plantilla «${inspectionTemplate.name}». Al completar la inspección, esta actividad del programa queda acreditada sola, con sus hallazgos y su plan de acción.`}
            action={
              <Button asChild size="sm">
                <Link href="/prevencion/inspecciones">Ir a Inspecciones</Link>
              </Button>
            }
          />
        ) : (
          /* El motor de checklist propio del PDTP se retiró: los instrumentos
           * viven en Inspecciones. Una actividad sin plantilla ahí se verifica
           * por la evidencia de su ejecución, y lo que aparezca se levanta como
           * acción en el plan de abajo. Se dice en voz alta en vez de dejar el
           * hueco: la página se titula «Verificación» y un espacio en blanco se
           * lee como una falla. */
          <EmptyState
            icon={<ClipboardText size={20} />}
            title="Esta actividad no se verifica con un formulario"
            description="Su cumplimiento se respalda con la evidencia adjunta a la ejecución. Si la verificación levantó algo que corregir, regístralo como acción en el plan de acción."
          />
        )}

        {!historyShowsFiles && (
          <section aria-labelledby="evidencia-ejecucion-titulo" className="space-y-2">
            <h2 id="evidencia-ejecucion-titulo" className="text-sm font-semibold text-(--color-text)">Evidencia</h2>
            {hasEvidence ? (
              <PdtpEvidenceThumbs
                evidenceUrl={execution.evidenceUrl}
                evidencePhotos={evidencePhotos}
                evidenceText={execution.evidenceText}
                origin={execution.origin}
                max={10}
              />
            ) : (
              <p className="text-sm text-(--color-text-muted)">Esta ejecución no tiene archivo ni observación.</p>
            )}
          </section>
        )}

        <SubmissionHistory entries={history} />

        <ExecutionActionPlanPanel
          executionId={executionId}
          worksiteId={execution.worksiteId}
          items={actionItems}
          followupsByItem={followupsByItem}
          canManage={canManageActions}
          canVerify={canVerifyActions}
        />
      </div>
    </PageContainer>
  )
}
