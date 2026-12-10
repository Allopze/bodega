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
import { PreventiveStrip } from "./_components/preventive-strip"
import { WorkerEppCard } from "./_components/worker-epp-card"
import { HabilitationCard } from "./_components/habilitation-card"
import { ExportFolderButton } from "./_components/export-folder-button"
import { getWorkerPreventiveFile } from "@/lib/services/prevention-worker-folder"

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

  // PER-11 / PER-12: los cinco estados de la persona, sus EPP y la carpeta de
  // habilitación. Cada bloque se lee del módulo dueño y sólo si el perfil lo ve.
  const preventiveFile = await getWorkerPreventiveFile(session, worker.id)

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
            { label: "Prevención", href: "/prevencion" },
            { label: "Ficha preventiva" },
          ]} />
        }
        actions={can(session, "prevention:training:export") ? <ExportFolderButton workerId={worker.id} /> : undefined}
      />
      {preventiveFile && <PreventiveStrip items={preventiveFile.strip} />}
      {/* Plan normativo, Tanda 1: información de riesgos (art. 15, línea 1-A) y curso de 8 h (art. 16, línea 1-B). */}
      {can(session, "prevention:risk_information:view") && (
        <div id="informacion-riesgos" className="scroll-mt-4">
          <RiskInformationCard workerId={worker.id} worksiteId={worker.worksiteId} canRecord={can(session, "prevention:risk_information:record")} />
        </div>
      )}
      {can(session, "prevention:training:view") && (
        <div id="capacitacion" className="scroll-mt-4">
          <TrainingStatusCard workerId={worker.id} worksiteId={worker.worksiteId} />
        </div>
      )}
      {preventiveFile && (preventiveFile.gaps || preventiveFile.deliveries) && (
        <WorkerEppCard gaps={preventiveFile.gaps} deliveries={preventiveFile.deliveries} canViewRequirements={can(session, "prevention:epp:view")} />
      )}
      {preventiveFile && (
        <HabilitationCard
          workerId={worker.id}
          license={preventiveFile.license}
          health={preventiveFile.health}
          canViewLicenses={can(session, "flota:manage_licenses")}
          canViewEvaluations={canAny(session, "sst:view", "sst:evaluate_acompanamiento")}
        />
      )}
      {canAny(session, "sst:view", "sst:evaluate_acompanamiento") && (
        <div id="evaluaciones" className="scroll-mt-4">
          <WorkerEvaluations
            worker={worker}
            evaluations={currentVisitEvaluations}
            weeklyEvals={weeklyEvals}
            permissions={permissions}
            userEvaluatorRole={userEvaluatorRole}
            openVisits={openVisits}
          />
        </div>
      )}
    </PageContainer>
  )
}
