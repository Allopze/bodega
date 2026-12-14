import type { Metadata } from "next"
import Link from "next/link"
import { redirect } from "next/navigation"
import { MetaBadge } from "@/components/states/state-badge"
import { Button } from "@/components/ui/button"
import { Callout } from "@/components/ui/callout"
import { Card } from "@/components/ui/card"
import { PageContainer } from "@/components/ui/page-container"
import { Breadcrumbs, PageHeader } from "@/components/ui/page-header"
import { can, requireAuth } from "@/lib/auth/can"
import { resolveWorksiteScope, serviceWorksiteScope } from "@/lib/auth/scope"
import {
  CASE_CATEGORY_LABELS,
  KARIN_STAGE_LABELS,
  currentKarinSemester,
  karinDerivationOverdue,
  karinListCountdown,
  karinNextAction,
  previousKarinSemester,
  type KarinCaseCategory,
} from "@/lib/prevention/karin"
import { listScopedWorksites } from "@/lib/services/ppa-module/reportes"
import {
  canManageKarinNotices,
  listKarinChannelNotices,
  listMyReservedReports,
  listOrphanReservedCases,
  listReservedCaseAssignments,
  listReservedCasesForMember,
} from "@/lib/services/prevention-reserved-cases"
import { formatDate, todayInChile } from "@/lib/utils"
import { CaseAssignments, type CaseAssignmentItem } from "./_components/case-assignments"
import { CasesTable, type CaseListItem } from "./_components/cases-table"
import { OrphanCases, type OrphanCaseItem } from "./_components/orphan-cases"
import { ChannelNoticeCard, type KarinNoticeView } from "./_components/channel-notice-card"
import { RegisterCaseDialog } from "./_components/register-case-dialog"

export const metadata: Metadata = { title: "Casos reservados" }

function evidenceName(path: string | null): string | null {
  return path?.split("/").pop() ?? null
}

export default async function ReservedCasesPage() {
  let session
  try { session = await requireAuth() }
  catch { redirect("/forbidden") }
  const canReport = can(session, "prevention:reserved_case:report") || can(session, "prevention:reserved_case:investigate")
  const canList = can(session, "prevention:reserved_case:view") || can(session, "prevention:reserved_case:investigate")
  const canManageAssignments = can(session, "prevention:privacy:manage_requests")
  if (!canReport && !canList && !canManageAssignments) redirect("/forbidden")
  const canRegister = can(session, "prevention:reserved_case:investigate")
  const canNotices = canManageKarinNotices(session.user.permissions)
  const showNotices = canList || canNotices

  const today = todayInChile()
  const scope = resolveWorksiteScope(session)
  const [cases, mine, notices, registerWorksites, orphans, assignments] = await Promise.all([
    canList ? listReservedCasesForMember({ userId: session.user.id, scope, permissions: session.user.permissions }) : [],
    listMyReservedReports(session.user.id),
    showNotices ? listKarinChannelNotices(8) : [],
    canRegister ? listScopedWorksites(serviceWorksiteScope(session)) : [],
    canRegister ? listOrphanReservedCases({ userId: session.user.id, scope, permissions: session.user.permissions }) : [],
    canManageAssignments ? listReservedCaseAssignments({ scope, permissions: session.user.permissions }) : [],
  ])

  const orphanItems: OrphanCaseItem[] = orphans.map((row) => ({
    id: row.id,
    code: row.code,
    worksiteName: row.worksiteName,
    categoryLabel: CASE_CATEGORY_LABELS[row.category as KarinCaseCategory] ?? row.category,
    receivedAt: row.receivedAt,
  }))
  const assignmentItems: CaseAssignmentItem[] = assignments.map((row) => ({
    id: row.id,
    code: row.code,
    worksiteName: row.worksiteName,
    categoryLabel: CASE_CATEGORY_LABELS[row.category as KarinCaseCategory] ?? row.category,
    members: row.members.map((member) => ({
      userId: member.userId,
      name: member.name,
      roleLabel: member.role === "investigador" ? "Investigador" : member.role === "revisor" ? "Revisor" : "Custodio",
    })),
  }))

  const items: CaseListItem[] = cases.map((row) => {
    const countdown = karinListCountdown(row, today)
    return {
      id: row.id,
      code: row.code,
      worksiteName: row.worksiteName,
      categoryLabel: CASE_CATEGORY_LABELS[row.category as KarinCaseCategory] ?? row.category,
      receivedAt: row.receivedAt,
      stageLabel: KARIN_STAGE_LABELS[row.stage],
      nextAction: karinNextAction(row.stage),
      countdown: countdown ? { label: countdown.label, overdue: countdown.overdue } : null,
      derivationOverdue: karinDerivationOverdue(row, today),
    }
  })

  const semester = currentKarinSemester(today)
  const previous = previousKarinSemester(semester)
  const byPeriod = new Map(notices.map((notice) => [notice.period, notice]))
  const currentNotice = byPeriod.get(semester.period) ?? null
  const noticeView: KarinNoticeView = {
    period: semester.period,
    label: semester.label,
    current: currentNotice
      ? { noticedOn: currentNotice.noticedOn, medium: currentNotice.medium, evidenceName: evidenceName(currentNotice.evidencePath) }
      : null,
    history: notices
      .filter((notice) => notice.period !== semester.period)
      .map((notice) => ({ period: notice.period, noticedOn: notice.noticedOn, medium: notice.medium, evidenceName: evidenceName(notice.evidencePath) })),
    previousMissing: byPeriod.has(previous.period) ? null : { period: previous.period },
  }

  const actions = (
    <div className="flex flex-wrap gap-2">
      {canRegister && <RegisterCaseDialog worksites={registerWorksites.map(({ id, name }) => ({ id, name }))} today={today} />}
      {canReport && (
        <Button asChild>
          <Link href="/prevencion/casos-reservados/denunciar">Denunciar acoso o violencia</Link>
        </Button>
      )}
    </div>
  )

  return (
    <PageContainer width="wide">
      <PageHeader
        title="Casos reservados"
        description="Denuncias de acoso y violencia en el trabajo (Ley Karin), con sus plazos. La lista no muestra nombres ni relatos."
        breadcrumb={<Breadcrumbs items={[{ label: "Prevención", href: "/prevencion" }, { label: "Casos reservados" }]} />}
        actions={actions}
      />

      <div className="space-y-6">
        {showNotices && (
          <ChannelNoticeCard notice={noticeView} canRecord={canNotices} canDownload={canNotices} today={today} />
        )}

        {canList && (
          <section aria-labelledby="reserved-cases-title" className="space-y-2">
            <h2 id="reserved-cases-title" className="text-sm font-semibold text-[var(--color-text)]">Casos que tienes asignados</h2>
            <CasesTable cases={items} canRegister={canRegister} />
          </section>
        )}

        {canRegister && <OrphanCases items={orphanItems} />}

        {canManageAssignments && <CaseAssignments items={assignmentItems} />}

        {(!canList || mine.length > 0) && (
          <section aria-labelledby="my-reports-title" className="space-y-2">
            <h2 id="my-reports-title" className="text-sm font-semibold text-[var(--color-text)]">Mis denuncias</h2>
            {mine.length === 0 ? (
              <Callout tone="info">
                Aún no has hecho denuncias por esta vía. Si necesitas denunciar acoso o violencia en el trabajo, usa «Denunciar acoso o violencia»: queda reservado y sólo lo leen las personas designadas para investigar.
              </Callout>
            ) : (
              <Card className="divide-y divide-[var(--color-border)] overflow-hidden">
                {mine.map((report) => (
                  <div key={report.id} className="space-y-2 px-4 py-3">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <p className="font-mono text-sm font-semibold text-[var(--color-text)]">{report.code}</p>
                      <MetaBadge meta={{ label: KARIN_STAGE_LABELS[report.stage], variant: "default" }} />
                    </div>
                    <ul className="space-y-0.5 text-xs text-[var(--color-text-muted)]">
                      {report.milestones.map((milestone) => (
                        <li key={milestone.label}>{milestone.label}: {formatDate(milestone.date)}</li>
                      ))}
                      {report.dtIntakeNumber && <li>N.º de ingreso en la Dirección del Trabajo: {report.dtIntakeNumber}</li>}
                    </ul>
                  </div>
                ))}
              </Card>
            )}
            <p className="text-xs text-[var(--color-text-muted)]">Aquí ves sólo el N° de caso, la etapa, las fechas y el N° de ingreso en la Dirección del Trabajo. El relato no se muestra a nadie fuera de quienes investigan.</p>
          </section>
        )}
      </div>
    </PageContainer>
  )
}
