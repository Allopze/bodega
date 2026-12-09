import type { Metadata } from "next"
import Link from "next/link"
import { redirect } from "next/navigation"
import { requireAuth, can } from "@/lib/auth/can"
import { resolveWorksiteScope } from "@/lib/auth/scope"
import {
  findPdtpWeeklyPending,
  listPendingPdtpExecutions,
  listPendingPdtpNotApplicable,
  listPendingPdtpScheduledInstanceOutcomes,
  getPdtpProgram,
} from "@/lib/services/prevention-pdtp"
import { PageContainer } from "@/components/ui/page-container"
import { Breadcrumbs, PageHeader } from "@/components/ui/page-header"
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRoot, TableRow } from "@/components/ui/table"
import { PdtpApprovalButtons } from "../pdtp-approval-buttons"
import { PdtpEvidenceThumbs } from "../pdtp-evidence-thumbs"
import { WeeklyScheduledSection } from "./weekly-scheduled-section"
import { NotApplicableReviewSection, type NotApplicableReviewItem } from "./not-applicable-review-section"
import { ReviewRequestsSection } from "./review-requests-section"
import { listPendingPdtpReviewRequests } from "@/lib/services/pdtp/review-requests"
import { countOf } from "@/lib/utils"
import { WhoCanApprove } from "@/components/prevention/who-can-approve"

export const metadata: Metadata = { title: "Aprobaciones PDTP" }

type PdtpApprovalsPageProps = {
  searchParams: Promise<{ programId?: string }>
}

export default async function PdtpApprovalsPage({ searchParams }: PdtpApprovalsPageProps) {
  let session
  try { session = await requireAuth() }
  catch { redirect("/forbidden") }
  if (!can(session, "prevention:pdtp:approve")) redirect("/forbidden")

  const { programId } = await searchParams
  const program = programId ? await getPdtpProgram(programId) : null

  const scope = resolveWorksiteScope(session)
  const worksiteIds: string[] | "all" =
    scope.mode === "all" ? "all" : scope.mode === "some" ? scope.ids : []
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
  const scopeDescription =
    scope.mode === "all"
      ? `Ejecuciones semanales${program ? ` de "${program.title}"` : " del programa de trabajo preventivo"} pendientes de aprobación, en todas las faenas.`
      : scope.mode === "some"
        ? `Ejecuciones semanales${program ? ` de "${program.title}"` : " del programa de trabajo preventivo"} pendientes de aprobación en tus ${countOf(scope.ids.length, "faena asignada", "faenas asignadas")}.`
        : "No tienes faenas asignadas, no se mostrarán ejecuciones pendientes."

  // One row per (activityId, worksiteId) pair — the same activity can be
  // pending in multiple faenas at once.
  const rows = new Map<string, {
    activityId: string
    activityN: number
    activityName: string
    worksiteId: string
    worksiteName: string
    pendingApprovals: Array<{
      id: string
      activityId: string
      month: number
      week: number
      evidenceText: string | null
      evidenceUrl: string | null
      evidencePhotos: string[]
      needsApprovalReason: boolean
      origin: string
      executedByUserId: string | null
    }>
  }>()
  for (const execution of pending) {
    const key = `${execution.activityId}::${execution.worksiteId}`
    let row = rows.get(key)
    if (!row) {
      row = {
        activityId: execution.activityId,
        activityN: execution.activityN,
        activityName: execution.activityName,
        worksiteId: execution.worksiteId,
        worksiteName: execution.worksiteName,
        pendingApprovals: [],
      }
      rows.set(key, row)
    }
    row.pendingApprovals.push({
      id: execution.id,
      activityId: execution.activityId,
      month: execution.month,
      week: execution.week,
      evidenceText: execution.evidenceText,
      evidenceUrl: execution.evidenceUrl,
      evidencePhotos: execution.evidencePhotos,
      needsApprovalReason: execution.needsApprovalReason,
      origin: execution.origin,
      executedByUserId: execution.executedByUserId,
    })
  }
  const groupedRows = [...rows.values()]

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
          program && (
            <Link href="/prevencion/pdtp/aprobaciones" className="text-sm text-[var(--color-primary)] hover:underline">
              Ver todos los programas
            </Link>
          )
        }
      />

      <WhoCanApprove
        permission="prevention:pdtp:approve"
        currentUserId={session.user.id}
        subject="las ejecuciones del programa"
        className="mb-4"
      />

      {groupedRows.length === 0 ? (
        <div className="rounded-lg border border-[var(--color-border)] bg-[var(--color-surface)] px-4 py-5">
          <p className="font-medium text-[var(--color-text)]">Sin pendientes</p>
          <p className="mt-1 text-sm text-[var(--color-text-muted)]">
            No hay ejecuciones pendientes de aprobación.
          </p>
        </div>
      ) : (
        <TableRoot stickyHeader>
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead className="min-w-[12rem]">Faena</TableHead>
                <TableHead className="min-w-[24rem]">Actividad</TableHead>
                <TableHead className="min-w-[16rem]">Periodos pendientes</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {groupedRows.map((row) => (
                <TableRow key={`${row.activityId}::${row.worksiteId}`}>
                  <TableCell>{row.worksiteName}</TableCell>
                  <TableCell>
                    <div className="space-y-2">
                      <div>
                        <span className="text-[var(--color-text-faint)]">N°{row.activityN}</span>{" "}
                        {row.activityName}
                      </div>
                      {row.pendingApprovals.some((e) => e.evidenceUrl || e.evidenceText || (e.evidencePhotos && e.evidencePhotos.length > 0)) && (
                        <div className="space-y-2">
                          {row.pendingApprovals.map((exec) => (
                            <PdtpEvidenceThumbs
                              key={exec.id}
                              evidenceUrl={exec.evidenceUrl}
                              evidencePhotos={exec.evidencePhotos}
                              evidenceText={exec.evidenceText}
                              origin={exec.origin}
                            />
                          ))}
                        </div>
                      )}
                    </div>
                  </TableCell>
                  <TableCell>
                    <PdtpApprovalButtons activityId={row.activityId} pendingApprovals={row.pendingApprovals} currentUserId={session.user.id} />
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </TableRoot>
      )}

      <NotApplicableReviewSection items={pendingNotApplicable} currentUserId={session.user.id} />

      <ReviewRequestsSection items={pendingReviewRequests} currentUserId={session.user.id} />

      <WeeklyScheduledSection targets={weeklyPending} />
    </PageContainer>
  )
}
