import Link from "next/link"
import { redirect } from "next/navigation"
import { Button } from "@/components/ui/button"
import { EmptyState } from "@/components/ui/empty-state"
import { ExportButton } from "@/components/ui/export-button"
import { PageContainer } from "@/components/ui/page-container"
import { Breadcrumbs, PageHeader } from "@/components/ui/page-header"
import { PeriodControl } from "@/components/ui/period-control"
import { can, requirePermission } from "@/lib/auth/can"
import { serviceWorksiteScope } from "@/lib/auth/scope"
import { monthCosts } from "@/lib/fleet/tolls/costs"
import { latestReception } from "@/lib/fleet/tolls/lots"
import { isMonth } from "@/lib/fleet/tolls/months"
import { isRouteOperational } from "@/lib/services/module-toggles"
import { formatDateTime, MONTH_NAMES, todayInChile } from "@/lib/utils"
import { CostPanel } from "./_panel/cost-panel"
import { exportCosts } from "./export-actions"

export const metadata = { title: "Panel de peajes" }

const monthName = (month: string) => `${MONTH_NAMES[Number(month.slice(5)) - 1]} de ${month.slice(0, 4)}`

/** Lo que costaron los peajes de un mes. Sin mes pedido, el último ya terminado que tiene cobros. */
export default async function TollPanelPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const session = await requirePermission("peajes:view").catch(() => redirect("/forbidden"))
  if (!(await isRouteOperational("/peajes"))) redirect("/forbidden")
  const { periodo, faena } = await searchParams
  const latest = await latestReception()
  const current = todayInChile().slice(0, 7)
  const month = isMonth(periodo) && periodo <= current ? periodo : (latest.month ?? current)
  const { data, notes } = await monthCosts(serviceWorksiteScope(session), month)
  const site = typeof faena === "string" ? faena : ""
  const empty = data.rows.length === 0
  return (
    <PageContainer>
      <PageHeader
        title="Panel de peajes"
        breadcrumb={<Breadcrumbs items={[{ label: "Control operacional", href: "/control-operacional" }, { label: "Peajes" }]} />}
        description="Lo que cobraron las autopistas en el mes."
        actions={
          <div className="flex flex-wrap gap-2">
            <PeriodControl mode="month" month={month} {...(latest.first ? { minMonth: latest.first } : {})} />
            {!empty && can(session, "peajes:export") && <ExportButton action={exportCosts} filters={{ month, faena: site }} />}
          </div>
        }
      />
      {!empty ? (
        <CostPanel
          data={data}
          notes={notes}
          initialSite={site}
          status={latest.at ? `Últimos cobros recibidos el ${formatDateTime(latest.at)}.` : ""}
          vehicleLinks={can(session, "flota:view")}
        />
      ) : latest.month && latest.month !== month ? (
        <EmptyState
          title={`No hay cobros de ${monthName(month)}`}
          description={`El último mes con cobros es ${monthName(latest.month)}.`}
          action={<Button asChild><Link href={`/peajes?periodo=${latest.month}`}>Ver {monthName(latest.month)}</Link></Button>}
          secondaryAction={<Button asChild variant="secondary"><Link href="/peajes/portales">Ir a Portales</Link></Button>}
        />
      ) : latest.month ? (
        <EmptyState
          title="Tus faenas no tienen peajes este mes"
          description={`Hay cobros recibidos de ${monthName(month)}, pero ninguno es de una faena a tu cargo.`}
        />
      ) : (
        <EmptyState
          title="Todavía no se reciben cobros"
          description="Cuando la plataforma lea el primer portal, aquí aparece lo que gastó cada faena."
          action={<Button asChild><Link href="/peajes/portales">Ir a Portales</Link></Button>}
          secondaryAction={can(session, "admin:toll_settings") && <Button asChild variant="secondary"><Link href="/admin/peajes">Configurar portales</Link></Button>}
        />
      )}
    </PageContainer>
  )
}
