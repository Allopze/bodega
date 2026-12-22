import type { Metadata } from "next"
import Link from "next/link"
import { redirect } from "next/navigation"
import { requireAuth, can } from "@/lib/auth/can"
import { canAccessWorksite, resolveWorksiteScope } from "@/lib/auth/scope"
import { eq } from "drizzle-orm"
import { db } from "@/db"
import { worksites } from "@/db/schema"
import {
  findPdtpWeeklyPending,
  listPendingPdtpExecutions,
  listPendingPdtpNotApplicable,
  listPendingPdtpScheduledInstanceOutcomes,
  getPdtpProgram,
} from "@/lib/services/prevention-pdtp"
import { PageContainer } from "@/components/ui/page-container"
import { Breadcrumbs, PageHeader } from "@/components/ui/page-header"
import { PendingExecutionsList } from "./pending-executions-list"
import { WeeklyScheduledSection } from "./weekly-scheduled-section"
import { NotApplicableReviewSection, type NotApplicableReviewItem } from "./not-applicable-review-section"
import { ReviewRequestsSection } from "./review-requests-section"
import { listPendingPdtpReviewRequests } from "@/lib/services/pdtp/review-requests"
import { countOf } from "@/lib/utils"
import { WhoCanApprove } from "@/components/prevention/who-can-approve"

export const metadata: Metadata = { title: "Aprobaciones PDTP" }

type PdtpApprovalsPageProps = {
  searchParams: Promise<{ programId?: string; faena?: string }>
}

export default async function PdtpApprovalsPage({ searchParams }: PdtpApprovalsPageProps) {
  let session
  try { session = await requireAuth() }
  catch { redirect("/forbidden") }
  if (!can(session, "prevention:pdtp:approve")) redirect("/forbidden")

  const { programId, faena } = await searchParams
  const program = programId ? await getPdtpProgram(programId) : null

  const scope = resolveWorksiteScope(session)
  // `?faena=` acota a una faena del alcance; una ajena se ignora, no amplía nada.
  const [worksite] = faena && canAccessWorksite(session, faena)
    ? await db.select({ id: worksites.id, name: worksites.name }).from(worksites).where(eq(worksites.id, faena)).limit(1)
    : []
  const worksiteIds: string[] | "all" =
    worksite ? [worksite.id] : scope.mode === "all" ? "all" : scope.mode === "some" ? scope.ids : []
  // Bug E: antes fijaba currentPdtpPeriod().year — una ejecución cuyo año
  // real es el del programa (no necesariamente el calendario) nunca
  // aparecía. Con programId filtra por ese programa sin importar su año;
  // sin programId muestra pendientes de todos los años/programas.
  // findPdtpWeeklyPending() recorre TODAS las faenas activas (lo necesita el
  // cron); acá se filtra al alcance real del usuario antes de mostrarlo. Las
  // dos lecturas son independientes, así que se resuelven en paralelo.
  // PREV-C07: los "No aplica" en revisión se aprueban acá, con el mismo
  // permiso y el mismo alcance de faenas que las ejecuciones.
  // Desde 0334 también el "no aplica" y la cancelación de ocurrencias
  // programadas, en la misma sección y con la misma regla.
  const [pending, weeklyPendingAll, pendingCellNotApplicable, pendingScheduledOutcomes, pendingReviewRequests] = await Promise.all([
    listPendingPdtpExecutions(worksiteIds, program ? { programId: program.id } : {}),
    findPdtpWeeklyPending(),
    listPendingPdtpNotApplicable(worksiteIds, program ? { programId: program.id } : {}),
    listPendingPdtpScheduledInstanceOutcomes(worksiteIds, program ? { programId: program.id } : {}),
    listPendingPdtpReviewRequests(worksiteIds, program ? { programId: program.id } : {}),
  ])
  const pendingNotApplicable: NotApplicableReviewItem[] = [
    ...pendingCellNotApplicable.map((item) => ({ ...item, kind: "cell" as const })),
    ...pendingScheduledOutcomes.map((item) => ({
      kind: "instance" as const,
      id: item.id,
      outcome: item.outcome,
      scheduledFor: item.scheduledFor,
      activityN: item.activityN,
      activityName: item.activityName,
      worksiteName: item.worksiteName,
      reason: item.reason,
      createdByUserId: item.requestedByUserId,
      createdByName: item.requestedByName,
      createdAt: item.requestedAt,
    })),
  ].sort((left, right) => left.createdAt.localeCompare(right.createdAt))
  const weeklyPending = worksiteIds === "all" ? weeklyPendingAll : weeklyPendingAll.filter((target) => worksiteIds.includes(target.worksiteId))
  // H-M4: el description debe reflejar el scope real del usuario para
  // no inducir a error (un usuario de faena solo ve sus faenas).
  const what = `Ejecuciones semanales${program ? ` de "${program.title}"` : " del programa de trabajo preventivo"} pendientes de aprobación`
  const scopeDescription = worksite
    ? `${what} en ${worksite.name}.`
    : scope.mode === "all"
      ? `${what}, en todas las faenas.`
      : scope.mode === "some"
        ? `${what} en tus ${countOf(scope.ids.length, "faena asignada", "faenas asignadas")}.`
        : "No tienes faenas asignadas, no se mostrarán ejecuciones pendientes."

  return (
    <PageContainer>
      <PageHeader
        title="Aprobaciones PDTP"
        description={scopeDescription}
        breadcrumb={
          <Breadcrumbs items={[
            { label: "Inicio", href: "/dashboard" },
            { label: "Prevención", href: "/prevencion" },
            { label: "Programa de trabajo", href: "/prevencion/pdtp" },
            ...(program ? [{ label: program.title, href: `/prevencion/pdtp/${program.id}` }] : []),
            { label: "Aprobaciones" },
          ]} />
        }
        actions={
          (program || worksite) && (
            <Link href="/prevencion/pdtp/aprobaciones" className="inline-flex min-h-6 items-center text-sm text-[var(--color-primary)] hover:underline pointer-coarse:min-h-11">
              Ver todo lo pendiente
            </Link>
          )
        }
      />

      <WhoCanApprove
        permission="prevention:pdtp:approve"
        currentUserId={session.user.id}
        viewerCanApprove
        subject="las ejecuciones del programa"
        className="mb-4"
      />

      {pending.length === 0 ? (
        <div className="rounded-lg border border-[var(--color-border)] bg-[var(--color-surface)] px-4 py-5">
          <p className="font-medium text-[var(--color-text)]">Sin pendientes</p>
          <p className="mt-1 text-sm text-[var(--color-text-muted)]">
            No hay ejecuciones pendientes de aprobación.
          </p>
        </div>
      ) : (
        <PendingExecutionsList executions={pending} currentUserId={session.user.id} />
      )}

      <NotApplicableReviewSection items={pendingNotApplicable} currentUserId={session.user.id} />

      <ReviewRequestsSection items={pendingReviewRequests} currentUserId={session.user.id} />

      <WeeklyScheduledSection targets={weeklyPending} />
    </PageContainer>
  )
}
