import type { Metadata } from "next"
import { redirect } from "next/navigation"
import { can, requirePermission } from "@/lib/auth/can"
import { resolveWorksiteScope } from "@/lib/auth/scope"
import { PageContainer } from "@/components/ui/page-container"
import { Breadcrumbs, PageHeader } from "@/components/ui/page-header"
import { resolvePagination } from "@/lib/pagination"
import { isEmergencyListTab, resolveEmergencyQuickFilter } from "@/lib/prevention/emergency-list-filters"
import {
  getEmergencyDashboardCounts,
  listEmergencyDrills,
  listEmergencyPlansPage,
  listEmergencyWorksites,
} from "@/lib/services/prevention-emergency"
import { loadProgramSlotCalendar, listCurrentEmergencyPlanIds } from "@/lib/services/prevention-program-calendar"
import { getPdtpOperationalYears } from "@/lib/services/prevention-pdtp"
import { ProgramComplianceSection } from "@/components/prevention/program-compliance-section"
import { DEFAULT_SLOT_CALENDAR_WORDING, type SlotCalendarWording } from "@/lib/prevention/slot-compliance-calendar"
import { DeclareImminentRiskButton } from "@/components/prevention/declare-imminent-risk-button"
import { NewPlanDialog } from "./emergencias-dialogs"
import { EmergencyList } from "./emergency-list"
import { PdtpScheduledActivityPanelServer } from "@/components/prevention/pdtp-scheduled-activity-panel-server"

export const metadata: Metadata = { title: "Emergencias y simulacros" }

type SearchParams = { page?: string; tab?: string; vista?: string }

/** RIE-31: el vacío dice por qué y qué paso lo resuelve. */
const DRILLS_CALENDAR_WORDING: SlotCalendarWording = {
  ...DEFAULT_SLOT_CALENDAR_WORDING,
  noneDue: "Todavía no hay simulacros exigibles: el programa de trabajo no está activado para estas faenas o su plan de emergencia sigue en borrador. Activa el programa en Programa de trabajo y aprueba el plan de cada faena; el simulacro se programa desde el plan.",
}

export default async function EmergenciasPage({ searchParams }: { searchParams: Promise<SearchParams> }) {
  let session
  try { session = await requirePermission("prevention:emergency:view") }
  catch { redirect("/forbidden") }

  const access = {
    userId: session.user.id,
    scope: resolveWorksiteScope(session),
    permissions: session.user.permissions,
  }
  const canManage = session.user.permissions.includes("prevention:emergency:manage")
  const canDeclareImminentRisk = can(session, "prevention:imminent_risk:declare")
  const raw = await searchParams
  const tab = isEmergencyListTab(raw.tab) ? raw.tab : "plans"
  const quickFilter = resolveEmergencyQuickFilter(tab, raw.vista)
  const pageSize = 50
  // `resolvePagination` con `totalItems: 0` recorta cualquier página a la 1 (aún no se
  // sabe el total): el desplazamiento de la lista sale del parámetro tal cual y el total
  // real se resuelve después, para el paginador.
  const requestedPage = Number.parseInt(raw.page ?? "", 10)
  const offset = Number.isFinite(requestedPage) && requestedPage > 1 ? (requestedPage - 1) * pageSize : 0

  // El calendario de simulacros mide TODAS las faenas del alcance, no sólo las de la página de planes.
  const worksiteScope: string[] | "all" = access.scope.mode === "all" ? "all" : access.scope.mode === "some" ? access.scope.ids : []
  const slotYear = (await getPdtpOperationalYears()).primary

  const [plansPage, drills, worksites, counts, calendar, planIds] = await Promise.all([
    listEmergencyPlansPage(access, { limit: pageSize, offset, quickFilter: tab === "plans" ? quickFilter : undefined }),
    listEmergencyDrills(access, { quickFilter: tab === "drills" ? quickFilter : undefined }),
    canManage ? listEmergencyWorksites(access) : Promise.resolve([]),
    getEmergencyDashboardCounts(access),
    loadProgramSlotCalendar("drills", worksiteScope, slotYear),
    listCurrentEmergencyPlanIds(worksiteScope),
  ])

  const resolvedPagination = resolvePagination({ pageParam: raw.page, totalItems: plansPage.total, pageSize })

  return (
    <PageContainer>
      <PageHeader
        title="Emergencias y simulacros"
        description="Planes de emergencia por faena, escenarios, organigrama de respuesta, recursos, contactos y simulacros con resultado derivado a CAPA."
        breadcrumb={<Breadcrumbs items={[
          { label: "Inicio", href: "/dashboard" },
          { label: "Prevención", href: "/prevencion" },
          { label: "Gestión de riesgos de desastres", href: "/prevencion/cgrd" },
          { label: "Plan de emergencia" },
        ]} />}
        // Layout 5 / A3: vivía en la barra de filtros y sólo en la pestaña
        // Planes. Crear un plan es acción de página: va en el header, en ambas
        // pestañas (un simulacro se programa desde el detalle del plan).
        actions={(canManage && worksites.length > 0) || canDeclareImminentRisk ? (
          <div className="flex flex-wrap items-center gap-2">
            {canDeclareImminentRisk && <DeclareImminentRiskButton variant="secondary" />}
            {canManage && worksites.length > 0 && <NewPlanDialog worksites={worksites} />}
          </div>
        ) : undefined}
      />
      {/* Sin casillas de simulacro (programa sin activar o sin faenas en el alcance) no se dibuja:
        * la lista de abajo ya explica el vacío. */}
      <ProgramComplianceSection
        title={`Simulacros del programa ${slotYear}`}
        caption={`Cumplimiento mensual de simulacros de emergencia ${slotYear}, por faena`}
        calendar={calendar}
        noun={{ singular: "faena", plural: "faenas" }}
        wording={DRILLS_CALENDAR_WORDING}
        // La casilla se resuelve en el plan de la faena (ahí se registra el simulacro). Una faena sin plan
        // vigente no tiene a dónde llevar: la celda queda sin enlace en vez de apuntar a la nada.
        hrefFor={(worksiteId) => {
          const planId = planIds.get(worksiteId)
          return planId ? `/prevencion/emergencias/${planId}?anio=${slotYear}` : undefined
        }}
        linkNavigation={{}}
        // «Exportar Excel» de «Ver datos»: permiso propio, no el de ver (decisión 2026-11-16).
        excel={can(session, "prevention:emergency:export") ? {
          permission: "prevention:emergency:export",
          notes: [`Simulacros del programa ${slotYear} de todas las faenas del alcance de quien exporta, no sólo las de la página de planes.`],
        } : undefined}
        className="mb-4"
      />
      <EmergencyList
        plans={plansPage.rows.map((row) => ({
          id: row.plan.id,
          code: row.plan.code,
          title: row.plan.title,
          status: row.plan.status,
          worksiteName: row.worksiteName,
          scenarios: row.scenarios,
          roles: row.roles,
          drills: row.drills,
          version: row.plan.version,
          approverName: row.approverName,
          approvedAt: row.plan.approvedAt,
        }))}
        drills={drills.map((row) => ({
          id: row.drill.id,
          planTitle: row.planTitle,
          worksiteName: row.worksiteName,
          scenarioType: row.drill.scenarioType,
          scheduledFor: row.drill.scheduledFor,
          status: row.drill.status,
          outcome: row.drill.outcome,
        }))}
        worksites={worksites}
        canManage={canManage}
        plansPagination={resolvedPagination}
        tab={tab}
        quickFilter={quickFilter}
        counts={counts}
      />
      <PdtpScheduledActivityPanelServer connectorKey="emergencies" />
    </PageContainer>
  )
}
