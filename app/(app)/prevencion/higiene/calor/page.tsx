import type { Metadata } from "next"
import { redirect } from "next/navigation"
import { requirePermission } from "@/lib/auth/can"
import { resolveWorksiteScope } from "@/lib/auth/scope"
import { PageContainer } from "@/components/ui/page-container"
import { Breadcrumbs, PageHeader } from "@/components/ui/page-header"
import { getHeatOverview, listHeatAlerts } from "@/lib/services/prevention-heat"
import { todayInChile } from "@/lib/utils"
import { normalizeHeatObligations } from "@/lib/prevention/heat"
import { HeatPanel } from "./heat-panel"

export const metadata: Metadata = { title: "Calor" }

export default async function CalorPage() {
  let session
  try { session = await requirePermission("prevention:hygiene:view") }
  catch { redirect("/forbidden") }

  const access = {
    userId: session.user.id,
    scope: resolveWorksiteScope(session),
    permissions: session.user.permissions,
  }
  const today = todayInChile()
  const [overview, alerts] = await Promise.all([getHeatOverview(access, today), listHeatAlerts(access)])

  return (
    <PageContainer>
      <PageHeader
        title="Calor"
        description="Plan de gestión del calor por faena y registro diario de las alertas (art. 98 bis del DS 594)."
        breadcrumb={<Breadcrumbs items={[
          { label: "Inicio", href: "/dashboard" },
          { label: "Prevención", href: "/prevencion" },
          { label: "Higiene", href: "/prevencion/higiene" },
          { label: "Calor" },
        ]} />}
      />
      <HeatPanel
        season={overview.season}
        today={today}
        canManage={session.user.permissions.includes("prevention:heat:manage")}
        rows={overview.rows.map((row) => ({
          worksiteId: row.worksiteId,
          worksiteName: row.worksiteName,
          lastAlertDate: row.lastAlertDate,
          alertRecordedToday: row.alertRecordedToday,
          alertMissingToday: row.alertMissingToday,
          plan: row.plan
            ? {
              status: row.plan.status,
              measures: row.plan.measures,
              approvedAt: row.plan.approvedAt,
              obligations: normalizeHeatObligations(row.plan.obligations),
            }
            : null,
        }))}
        alerts={alerts.map((item) => ({
          id: item.alert.id,
          worksiteName: item.worksiteName,
          alertDate: item.alert.alertDate,
          source: item.alert.source,
          level: item.alert.level,
          maxTemperatureC: item.alert.maxTemperatureC,
          measures: item.alert.measures,
        }))}
      />
    </PageContainer>
  )
}
