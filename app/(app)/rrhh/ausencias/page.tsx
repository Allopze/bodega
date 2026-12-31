import { redirect } from "next/navigation"
import { asc, eq } from "drizzle-orm"
import { db } from "@/db"
import { worksites } from "@/db/schema"
import { PageContainer } from "@/components/ui/page-container"
import { Callout } from "@/components/ui/callout"
import { SectionNav } from "@/components/ui/section-nav"
import { ServerPagination } from "@/components/ui/server-pagination"
import { SummaryBar } from "@/components/ui/summary-bar"
import { requireAnyPermission } from "@/lib/auth/can"
import { countAbsences, getAbsenceCalendar, getAbsenceWorker, listAbsences, type AbsenceWorkerOption } from "@/lib/services/hr/absences"
import { HrError, hrCan, loadHrActor, scopeAllows } from "@/lib/services/hr/actor"
import { buildPaginationHref, resolvePagination } from "@/lib/pagination"
import { addDaysToPlainDate, todayInChile } from "@/lib/utils"
import { AbsenceCalendar } from "./absence-calendar"
import { AbsenceFilters } from "./absence-filters"
import { AbsenceTable } from "./absence-table"
import { monthBounds } from "./calendar-month"
import { AbsencesHeader } from "./register-absence"
import { absenceTypeOptions, parseAbsenceParams, type RawSearchParams } from "./search-params"

export const metadata = { title: "Ausencias" }

const BASE = "/rrhh/ausencias"
const PAGE_SIZE = 25

export default async function HrAbsencesPage({ searchParams }: { searchParams: Promise<RawSearchParams> }) {
  const session = await requireAnyPermission(["rrhh:absences:manage", "rrhh:absences:approve"]).catch(() => redirect("/forbidden"))
  const raw = await searchParams
  const actor = await loadHrActor(session)
  const canManage = hrCan(actor, "rrhh:absences:manage")
  const canSeeHealth = hrCan(actor, "rrhh:health:view")
  const today = todayInChile()
  const params = parseAbsenceParams(raw, { canSeeHealth, today })
  const pendingView = params.view === "por-resolver"
  const calendarView = params.view === "calendario"
  const types = absenceTypeOptions(canSeeHealth)

  // Valen en las tres vistas, así que también en las cifras de arriba.
  const shared = { worksiteId: params.worksiteId, q: params.q }

  const [counts, list, calendar, allWorksites, registrant] = await Promise.all([
    countAbsences(actor, shared),
    calendarView ? null : listAbsences(actor, {
      ...shared,
      ...(pendingView
        ? { view: "por_resolver" }
        : { view: "todas", status: params.status, type: params.type, workerId: params.workerId, from: params.from, to: params.to }),
      page: params.page,
      pageSize: PAGE_SIZE,
    }),
    calendarView ? getAbsenceCalendar(actor, { ...monthBounds(params.month), ...shared }) : null,
    db.select({ id: worksites.id, name: worksites.name }).from(worksites).where(eq(worksites.isActive, true)).orderBy(asc(worksites.name)),
    canManage && params.register ? findRegistrant(actor, params.register) : null,
  ])

  const visibleWorksites = allWorksites.filter((worksite) => scopeAllows(actor.scope, worksite.id))
  const filtered = Boolean(params.q || params.worksiteId || params.status || params.type || params.from || params.to || params.workerId)
  const hrefWithShared = (query: Record<string, string>) => {
    const search = new URLSearchParams(query)
    if (params.worksiteId) search.set("faena", params.worksiteId)
    if (params.q) search.set("q", params.q)
    return `${BASE}?${search}`
  }
  const filters = (
    <AbsenceFilters
      worksites={visibleWorksites}
      full={params.view === "todas"}
      types={types}
      personName={params.view === "todas" && params.workerId ? list?.rows[0]?.workerName ?? "Una persona" : undefined}
    />
  )
  const approvedHref = (from: string, to: string) => hrefWithShared({ vista: "todas", estado: "aprobada", desde: from, hasta: to })

  return (
    <PageContainer>
      <AbsencesHeader
        key={registrant?.worker?.workerId ?? "nuevo"}
        canManage={canManage}
        initialWorker={registrant?.worker ?? null}
        types={types}
        canSeeHealth={canSeeHealth}
      />

      {registrant?.error && <Callout tone="warning" role="alert" className="mb-4">{registrant.error}</Callout>}

      <SectionNav
        ariaLabel="Vistas de ausencias"
        activeKey={params.view}
        carryParams={["faena", "q"]}
        items={[
          { key: "por-resolver", href: BASE, label: "Por resolver", count: counts.porResolver },
          { key: "calendario", href: `${BASE}?vista=calendario`, label: "Calendario" },
          { key: "todas", href: `${BASE}?vista=todas`, label: "Todas" },
        ]}
      />

      <SummaryBar
        compact
        className="mb-3"
        stats={[
          { key: "hoy", label: "Ausencias hoy", value: counts.hoy, href: approvedHref(today, today) },
          { key: "semana", label: "En los próximos 7 días", value: counts.proximos7, href: approvedHref(addDaysToPlainDate(today, 1), addDaysToPlainDate(today, 7)) },
        ]}
      />

      {/* Con lista, los filtros van en la barra de la tabla; el calendario no tiene tabla y los lleva encima. */}
      {calendar && filters}
      {calendar && (
        <AbsenceCalendar
          month={params.month}
          today={today}
          rows={calendar.rows}
          holidays={calendar.holidays}
          hrefForMonth={(month) => hrefWithShared({ vista: "calendario", mes: month })}
          emptyDescription={filtered ? "Nadie calza con la búsqueda o la faena elegida." : "Nadie tiene vacaciones, permisos ni licencias este mes."}
        />
      )}
      {list && (
        <>
          <AbsenceTable
            toolbar={filters}
            rows={list.rows}
            pending={pendingView}
            canManage={canManage}
            pageSize={PAGE_SIZE}
            emptyTitle={filtered ? "Sin resultados" : pendingView ? "Estás al día" : "Todavía no hay ausencias"}
            emptyDescription={filtered
              ? "Nada calza con la búsqueda o los filtros."
              : pendingView
                ? "No hay solicitudes esperándote. Cuando alguien pida vacaciones o un permiso y te toque resolverlo, aparece aquí."
                : canManage
                  ? "Aparecen cuando alguien pide desde su teléfono o cuando registras una."
                  : "Aparecen cuando alguien de tus faenas pide o le registran una ausencia."}
          />
          <ServerPagination
            pagination={resolvePagination({ pageParam: String(params.page), totalItems: list.total, pageSize: PAGE_SIZE })}
            hrefForPage={(page) => buildPaginationHref(BASE, raw, page)}
          />
        </>
      )}
    </PageContainer>
  )
}

async function findRegistrant(
  actor: Awaited<ReturnType<typeof loadHrActor>>,
  workerId: string,
): Promise<{ worker?: AbsenceWorkerOption; error?: string }> {
  try {
    return { worker: await getAbsenceWorker(actor, workerId) }
  } catch (error) {
    if (error instanceof HrError) return { error: error.message }
    throw error
  }
}
