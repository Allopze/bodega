import type { Metadata } from "next"
import { redirect } from "next/navigation"
import { requireAuth, can, canAny } from "@/lib/auth/can"
import { resolveWorksiteScope } from "@/lib/auth/scope"
import { db } from "@/db"
import { sstWeeklyEvaluations } from "@/db/schema/sst"
import { workers, worksites } from "@/db/schema/worksites"
import { eq } from "drizzle-orm"
import { PageHeader, Breadcrumbs } from "@/components/ui/page-header"
import { PageContainer } from "@/components/ui/page-container"
import { resolveEvaluatorRole } from "@/lib/sst/resolve-evaluator-role"
import { listWorkerEvaluations } from "@/lib/services/sst-module/worker-evaluations"
import { WorkerEvaluations } from "./worker-evaluations"
import { evaluationsForVisit, listOpenEvaluationVisits } from "./visit-context"
import { RiskInformationCard } from "./_components/risk-information-card"
import { TrainingStatusCard } from "./_components/training-status-card"

export const metadata: Metadata = { title: "Ficha preventiva" }

interface Props {
  params: Promise<{ workerId: string }>
}

export default async function WorkerEvaluationsPage({ params }: Props) {
  const { workerId } = await params

  let session
  try {
    session = await requireAuth()
  } catch {
    redirect(`/forbidden?desde=${encodeURIComponent("/prevencion/trabajador")}`)
  }

  if (!canAny(session, "sst:view", "sst:evaluate_acompanamiento", "prevention:risk_information:view", "prevention:training:view")) {
    redirect(`/forbidden?desde=${encodeURIComponent("/prevencion/trabajador")}`)
  }

  const scope = resolveWorksiteScope(session)
  const worksiteIds: string[] | "all" =
    scope.mode === "all" ? "all" :
    scope.mode === "some" ? scope.ids :
    []

  // Fetch worker details
  const [worker] = await db
    .select({
      id: workers.id,
      firstName: workers.firstName,
      lastName: workers.lastName,
      rut: workers.rut,
      position: workers.position,
      worksiteId: workers.worksiteId,
      worksiteName: worksites.name,
      adminContratoLabel: worksites.adminContratoLabel,
    })
    .from(workers)
    .leftJoin(worksites, eq(workers.worksiteId, worksites.id))
    .where(eq(workers.id, workerId))
    .limit(1)

  if (!worker) {
    redirect("/prevencion")
  }

  // Verify worksite scope access
  if (worksiteIds !== "all" && !worksiteIds.includes(worker.worksiteId)) {
    redirect(`/forbidden?desde=${encodeURIComponent("/prevencion/trabajador")}`)
  }

  // Sólo las evaluaciones de faenas del alcance (#33): la faena actual del
  // trabajador no dice nada de dónde se hicieron sus actas anteriores.
  const evaluations = await listWorkerEvaluations(workerId, worksiteIds)

  const openVisits = listOpenEvaluationVisits(evaluations, worker.worksiteId)
  // Con una sola visita en borrador se muestra como el caso de trabajo actual.
  // Con varias, el usuario la elige antes de añadir otra participación.
  const activeVisitId = openVisits.length === 1 ? openVisits.at(0)?.id ?? null : null
  const currentVisitEvaluations = evaluationsForVisit(evaluations, activeVisitId)

  // Fetch weekly evaluations only for the active visit; older visits are history.
  const condEval = currentVisitEvaluations.find(e => e.evaluatorRole === 'conductor_lider')
  let weeklyEvals: typeof sstWeeklyEvaluations.$inferSelect[] = []
  if (condEval) {
    weeklyEvals = await db
      .select()
      .from(sstWeeklyEvaluations)
      .where(eq(sstWeeklyEvaluations.evaluationId, condEval.id))
      .orderBy(sstWeeklyEvaluations.semana)
  }

  const workerName = `${worker.firstName} ${worker.lastName}`.trim()

  const permissions = {
    canCreate: can(session, "sst:create"),
    canEvaluateAcompanamiento: can(session, "sst:evaluate_acompanamiento"),
    canDelete: can(session, "sst:manage"),
  }

  // Determine current user's evaluator role
  const userPermissions = session.user.permissions ?? []
  const userRoles = session.user.roles ?? []
  const userEvaluatorRole = resolveEvaluatorRole({
    permissions: userPermissions,
    roles: userRoles as string[],
  })

  return (
    <PageContainer>
      <PageHeader
        title={`Ficha preventiva de ${workerName}`}
        description={`RUT: ${worker.rut || "—"} · Faena: ${worker.worksiteName || "—"}`}
        breadcrumb={
          <Breadcrumbs items={[
            { label: "Inicio", href: "/dashboard" },
            { label: "Evaluaciones SST", href: "/prevencion" },
            { label: workerName },
          ]} />
        }
      />
      {/* Plan normativo, Tanda 1: información de riesgos (art. 15, línea 1-A) y curso de 8 h (art. 16, línea 1-B). */}
      {can(session, "prevention:risk_information:view") && (
        <RiskInformationCard workerId={worker.id} worksiteId={worker.worksiteId} canRecord={can(session, "prevention:risk_information:record")} />
      )}
      {can(session, "prevention:training:view") && <TrainingStatusCard workerId={worker.id} worksiteId={worker.worksiteId} />}
      {canAny(session, "sst:view", "sst:evaluate_acompanamiento") && (
        <WorkerEvaluations
          worker={worker}
          evaluations={currentVisitEvaluations}
          weeklyEvals={weeklyEvals}
          permissions={permissions}
          userEvaluatorRole={userEvaluatorRole}
          openVisits={openVisits}
        />
      )}
    </PageContainer>
  )
}
