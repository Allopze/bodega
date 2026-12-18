import type { Metadata } from "next"
import Link from "next/link"
import { Suspense } from "react"
import { redirect } from "next/navigation"
import { Button } from "@/components/ui/button"
import { EmptyState } from "@/components/ui/empty-state"
import { PageContainer } from "@/components/ui/page-container"
import { PageHeader } from "@/components/ui/page-header"
import { ServerPagination } from "@/components/ui/server-pagination"
import { StageTabs } from "@/components/ui/stage-tabs"
import { NewWorkOrderCta } from "@/components/mantencion/jefatura/ot/new-ot-sheet"
import { SyncRejectionsCallout } from "@/components/mantencion/jefatura/ot/ot-sync-rejections"
import { OT_FILTER_PARAMS, OT_SHARED_QUEUE_TABS, OT_VISIBLE_TABS, buildOtTabs, defaultOtTab, hasExplicitTab, hasWorkOrderFilters, otWorkTabs, parseWorkOrderQuery, queueDifferenceNotice, type RawSearchParams } from "@/components/mantencion/jefatura/ot/ot-filters"
import { OtListFilters } from "@/components/mantencion/jefatura/ot/ot-list-filters"
import { OtTable } from "@/components/mantencion/jefatura/ot/ot-table"
import { OtAssignBulkBar, OtAssignProvider, type AssignableRow } from "@/components/mantencion/jefatura/ot/ot-assign"
import { can, requireAnyPermission } from "@/lib/auth/can"
import { buildPaginationHref, resolvePagination } from "@/lib/pagination"
import { allWorksitesLabel } from "@/lib/auth/worksite-label"
import { logger } from "@/lib/logger"
import { viewerFromSession } from "@/lib/services/mantencion/access"
import { QUEUE_ORDER_ACTIONS, loadPanelQueueCounts, type QueueOrderAction } from "@/lib/services/mantencion/panel"
import { suggestedMechanicsForOrders } from "@/lib/services/mantencion/requests/suggested-mechanic"
import { listSyncRejections } from "@/lib/services/mantencion/sync-rejections"
import { canAssignFromList, workOrderVisibility } from "@/lib/services/mantencion/work-orders/access"
import {
  listAssignableMechanics, listExecutionWorksiteOptions, listWorkOrderEquipmentOptions, listWorkOrders, listWorksiteMechanics, loadWorkOrderFilterOptions, type WorkOrderTab,
} from "@/lib/services/mantencion/work-orders/query"
import { getOperationalSettings } from "@/lib/services/system-settings"
import { todayInChile } from "@/lib/utils"
import { OtExportButton } from "./ot-export-button"

export const metadata: Metadata = { title: "Órdenes de trabajo" }
export const dynamic = "force-dynamic"

const PATHNAME = "/mantencion/ot"

/** Pestaña de la lista en la que actúa cada acción de la cola (`loadPanelQueueCounts`). */
const QUEUE_TAB: Record<QueueOrderAction, WorkOrderTab> = {
  assign: "solicitada",
  start: "asignada",
  work: "en_ejecucion",
  receive: "trabajo_terminado",
  conform: "recepcionada",
}

/** La acción de la cola que corresponde a cada pestaña repartida entre varias personas (inversa de `QUEUE_TAB`). */
const QUEUE_ACTION: Record<(typeof OT_SHARED_QUEUE_TABS)[number], QueueOrderAction> = {
  solicitada: "assign",
  trabajo_terminado: "receive",
  recepcionada: "conform",
}

/**
 * Qué dice una pestaña vacía: qué significa y qué hacer, sin jerga (regla A4). Con filtros, nombra la búsqueda y sólo
 * habla de «otro período» si hay un período puesto (UI-OT-34). Quien sólo ejecuta lee su propio caso, en segunda
 * persona: no revisa ni asigna, y la jefatura es quien le manda el trabajo (UIUX-234).
 */
function emptyCopy(tab: WorkOrderTab, filtered: boolean, filtering: { q: string; hasPeriod: boolean }, onlyExecutes: boolean): { title: string; description: string } {
  if (filtered) {
    return {
      title: filtering.q ? `Ninguna orden coincide con «${filtering.q}»` : "Ninguna orden coincide con estos filtros",
      description: filtering.hasPeriod ? "Prueba con otro período o quita algún filtro." : "Quita algún filtro para ver más órdenes.",
    }
  }
  if (onlyExecutes && tab === "asignada") {
    return { title: "No tienes órdenes asignadas", description: "Tu jefatura te las asigna y aparecen aquí y en la app." }
  }
  if (onlyExecutes && tab === "en_ejecucion") {
    return { title: "No tienes equipos en taller", description: "Cuando registres el ingreso de un equipo, su orden aparece aquí hasta la salida." }
  }
  switch (tab) {
    case "solicitada": return { title: "No hay órdenes por asignar", description: "Las órdenes nuevas esperan hasta que la jefatura les asigna un mecánico." }
    case "asignada": return { title: "No hay órdenes asignadas", description: "Quedan las órdenes con mecánico que aún no ingresan el equipo al taller." }
    case "en_ejecucion": return { title: "No hay equipos en taller", description: "Cuando un mecánico registra el ingreso de un equipo, la orden aparece hasta su salida." }
    case "trabajo_terminado": return { title: "No hay equipos por recibir", description: "Aparecen las órdenes con el trabajo terminado, a la espera de quien retira el equipo del taller." }
    case "recepcionada": return { title: "No hay órdenes por conformidad", description: "Esperan las órdenes que el administrador de contrato debe recibir en faena para cerrarlas." }
    case "cerrada": return { title: "Aún no hay órdenes cerradas", description: "Una orden se cierra cuando se da la conformidad en faena." }
    case "anulada": return { title: "No hay órdenes anuladas", description: "Las órdenes anuladas siguen visibles aquí, con su motivo." }
    default: return { title: "Todavía no hay órdenes de trabajo abiertas", description: "Pide una reparación o una mantención para un equipo; cada paso queda aquí hasta la recepción en faena." }
  }
}

export default async function WorkOrdersPage({ searchParams }: { searchParams: Promise<RawSearchParams> }) {
  let session
  try {
    // El mecánico (`execute`) entra para ver y trabajar desde el PC las OT que tiene asignadas.
    session = await requireAnyPermission(["mant:ot:view_worksite", "mant:ot:view_all", "mant:ot:execute"], "/mantencion/ot")
  } catch {
    redirect("/forbidden")
  }
  const viewer = viewerFromSession(session)
  const raw = await searchParams
  const filters = parseWorkOrderQuery(raw)
  const canCreate = can(session, "mant:ot:create")
  const canManage = can(session, "mant:ot:manage")
  // El Excel de OT exige `mant:export`: quien no lo tiene no ve el botón (UI-OT-1; el servidor igual lo exige).
  const canExport = can(session, "mant:export")
  // Quien puede leer el Historial de mantenciones sabe adónde mirar cuando busca un trabajo que no es una OT de la plataforma.
  const canSeeHistory = can(session, "mant:records:view_worksite") || can(session, "mant:records:view_all")
  // Quien sólo ejecuta ve únicamente sus OT asignadas: «Por asignar» siempre estaría vacía.
  const onlyExecutes = !canManage && !can(session, "mant:ot:view_worksite") && !can(session, "mant:ot:view_all")

  const hiddenTabs: WorkOrderTab[] = onlyExecutes ? ["solicitada"] : []
  // SIM-OT-10: con búsqueda o equipo y sin pestaña elegida, la lista muestra todas las coincidencias (sin redirigir a una pestaña).
  const resultsMode = !!filters.allStates
  if (!hasExplicitTab(raw) && !resultsMode) {
    // Sin pestaña en la URL: «Por asignar» o, si no hay nada, la primera etapa con trabajo. El destino es una URL
    // con `?estado=` para que la pestaña activa se vea marcada y «Por asignar» no cambie de sentido al vaciarse.
    const { counts } = await listWorkOrders(viewer, { ...filters, page: 1, pageSize: 1 })
    // Quien no asigna abre donde le toca actuar (su cola, la misma del Panel y del menú); quien asigna, en «Por asignar».
    let own: Partial<Record<WorkOrderTab, number>> | undefined
    if (!canManage) {
      const queue = await loadPanelQueueCounts(session, viewer, undefined)
      own = Object.fromEntries(QUEUE_ORDER_ACTIONS.map((action) => [QUEUE_TAB[action], queue.orders[action]]))
    }
    const target = new URLSearchParams()
    for (const [key, value] of Object.entries(raw)) {
      const text = Array.isArray(value) ? value[0] : value
      if (text) target.set(key, text)
    }
    target.set("estado", defaultOtTab(counts, hiddenTabs, own))
    redirect(`${PATHNAME}?${target.toString()}`)
  }

  // Las pestañas donde está el trabajo de quien mira (según sus permisos): sólo ellas llevan el naranja. Un rol de sólo lectura no tiene ninguna.
  const workTabs = otWorkTabs(session.user.permissions ?? [])
  const sharedTabs = OT_SHARED_QUEUE_TABS.filter((tab) => workTabs.includes(tab))

  // «Por asignar» con permiso de asignar: «Asignar» en la fila y en lote (crítica 2026-12-01, P1).
  // «Asignar» sólo aplica en «Por asignar»: en resultados de todos los estados no se ofrece.
  const assigning = filters.tab === "solicitada" && canManage && !resultsMode
  const [options, list, equipment, mechanics, worksiteMechanics, executionWorksites, settings, syncRejections, queueOrders] = await Promise.all([
    loadWorkOrderFilterOptions(viewer),
    listWorkOrders(viewer, filters),
    listWorkOrderEquipmentOptions(viewer),
    (canCreate && canManage) || assigning ? listAssignableMechanics() : Promise.resolve(null),
    // Sin jefatura, la OT queda asignada al mecánico de la faena del equipo.
    canCreate && !canManage ? listWorksiteMechanics(viewer) : Promise.resolve(null),
    canCreate ? listExecutionWorksiteOptions() : Promise.resolve([]),
    getOperationalSettings(),
    // Envíos del teléfono que la plataforma no aceptó y nadie revisó (MEC-REJ-1): sólo quien asigna OT los revisa.
    canManage
      ? listSyncRejections(viewer, { onlyOpen: true, limit: 6 }).catch((error: unknown) => {
        logger.warn("[mantencion-ot] envíos rechazados del teléfono fallaron", error)
        return { rows: [], openCount: 0 }
      })
      : Promise.resolve({ rows: [], openCount: 0 }),
    // El número del menú para OT (la misma cola): sólo hace falta si hay pestañas repartidas entre varias personas. Quien sólo
    // ejecuta ve exactamente su cola en sus pestañas. Si falla, la lista sigue sin la línea.
    sharedTabs.length > 0
      ? loadPanelQueueCounts(session, viewer, undefined)
        .then((queue) => queue.orders)
        .catch((error: unknown) => {
          logger.warn("[mantencion-ot] cola de OT para la línea bajo las pestañas falló", error)
          return null
        })
      : Promise.resolve(null),
  ])

  // Las pedidas desde la app (MEC-OT-REQ, D26) traen elegido a quien las pidió en su «Asignar». Una sola consulta por página.
  const suggested = assigning && mechanics ? await suggestedMechanicsForOrders(list.rows.map((row) => row.id)) : null
  // Qué filas ofrecen «Asignar»: la misma regla que la ficha (`canActOnWorkOrder`), resuelta aquí; la acción la vuelve a exigir.
  const assignRows: AssignableRow[] = assigning && mechanics
    ? list.rows.map((row) => ({
      id: row.id,
      folio: row.folio,
      version: row.version ?? 0,
      worksiteId: row.equipmentWorksiteId,
      worksiteName: row.equipmentWorksiteName,
      canAssign: row.version !== undefined && canAssignFromList(viewer, row),
      suggestedMechanicId: suggested?.get(row.id) ?? null,
    }))
    : []
  const assignableIds = new Set(assignRows.filter((row) => row.canAssign).map((row) => row.id))

  // «Te tocan X de Y»: la cola del menú sólo trae las filas de OT que le tocan a esta persona; las pestañas de trabajo suman todo su alcance.
  // Con filtros (búsqueda, faena, período) las pestañas cuentan sólo lo filtrado y la comparación con la cola dejaría de valer.
  const queueNotice = queueOrders && !hasWorkOrderFilters(filters)
    ? queueDifferenceNotice(
      sharedTabs.reduce((sum, tab) => sum + queueOrders[QUEUE_ACTION[tab]], 0),
      sharedTabs.reduce((sum, tab) => sum + list.counts[tab], 0),
    )
    : null

  const pagination = resolvePagination({ pageParam: String(filters.page), totalItems: list.total, pageSize: filters.pageSize })
  const filtered = hasWorkOrderFilters(filters)
  const empty = emptyCopy(filters.tab, filtered, { q: filters.q ?? "", hasPeriod: !!(filters.from || filters.to || filters.closedFrom || filters.closedTo) }, onlyExecutes)
  const exportFilters = { tab: filters.tab, ...(resultsMode ? { allStates: true } : {}), worksiteId: filters.worksiteId, vehicleId: filters.vehicleId, assignedToUserId: filters.assignedToUserId, from: filters.from, to: filters.to, closedFrom: filters.closedFrom, closedTo: filters.closedTo, q: filters.q, partsPending: filters.partsPending }

  const params = new URLSearchParams()
  for (const [key, value] of Object.entries(raw)) {
    const first = Array.isArray(value) ? value[0] : value
    if (first && !(OT_FILTER_PARAMS as readonly string[]).includes(key) && key !== "pagina") params.set(key, first)
  }
  const clearFiltersHref = params.toString() ? `${PATHNAME}?${params.toString()}` : PATHNAME

  const cta = {
    equipment,
    mechanics,
    worksiteMechanics,
    worksites: executionWorksites,
    actionTypeRequired: settings.mantencionActionTypeRequired === 1,
    today: todayInChile(),
    defaultRequesterName: session.user.name ?? "",
  }

  return (
    <PageContainer>
      <PageHeader
        title="Órdenes de trabajo"
        description="Reparaciones y mantenciones pedidas al taller, desde la solicitud hasta la recepción en faena."
        breadcrumb={[{ label: "Control operacional", href: "/control-operacional" }, { label: "Mantención" }, { label: "Órdenes de trabajo" }]}
        actions={(
          <div className="flex flex-wrap items-center gap-2">
            {/* UI-OT-17: el enlace al Historial sale de la página y queda en la cabecera de «Cerradas». */}
            {filters.tab === "cerrada" && !resultsMode && canSeeHistory && (
              <Button asChild variant="ghost" size="sm">
                <Link href={filters.worksiteId ? `/mantencion/registros/historicos?faena=${encodeURIComponent(filters.worksiteId)}` : "/mantencion/registros/historicos"}>
                  Historial de mantenciones
                </Link>
              </Button>
            )}
            {canExport && <OtExportButton filters={exportFilters} />}
            {canCreate && <NewWorkOrderCta {...cta} />}
          </div>
        )}
      />

      <SyncRejectionsCallout rows={syncRejections.rows} openCount={syncRejections.openCount} />

      <div className="mb-3">
        <Suspense fallback={<div className="h-11 border-b border-[var(--color-border)] sm:h-9" aria-hidden />}>
          <StageTabs tabs={buildOtTabs(list.counts, {
            hide: hiddenTabs,
            work: workTabs,
            // Con una búsqueda, «Todas» (sin pestaña) es la activa y suma las coincidencias de todos los estados.
            all: filters.q || filters.vehicleId ? { count: OT_VISIBLE_TABS.reduce((sum, tab) => sum + list.counts[tab], 0) } : undefined,
          })} ariaLabel="Estado de las órdenes de trabajo" pageParam="pagina" />
        </Suspense>
        {queueNotice && <p className="mt-1.5 text-xs text-[var(--color-text-muted)]">{queueNotice}</p>}
      </div>

      {/* UI-OT-17: «Abiertas» se dice con un chip removible en la barra de filtros, no con un párrafo. Los tiles del tablero enlazan a «todas las abiertas». */}
      <OtListFilters
        openTab={filters.tab === "abiertas"}
        showMechanic={!onlyExecutes}
        allWorksitesLabel={allWorksitesLabel(workOrderVisibility(viewer).kind === "all")}
        options={options}
        equipment={equipment.map((item) => ({
          id: item.id,
          label: item.plate && item.plate !== item.code ? `${item.code} · ${item.plate}` : item.code,
        }))}
      />

      {resultsMode && list.rows.length > 0 && (
        <h2 className="mb-2 text-sm font-semibold text-[var(--color-text)]">
          Resultados de la búsqueda
          <span className="ml-2 font-normal text-[var(--color-text-muted)]">{list.total === 1 ? "1 orden" : `${list.total} órdenes`}, de todos los estados</span>
        </h2>
      )}

      {list.rows.length === 0 ? (
        <EmptyState
          title={empty.title}
          description={empty.description}
          action={filtered
            ? <Button asChild variant="secondary"><Link href={clearFiltersHref}>Quitar los filtros</Link></Button>
            : canCreate && (filters.tab === "solicitada" || filters.tab === "abiertas")
              // UI-OT-16: «Crear la primera orden» sólo si no hay ninguna OT en ninguna etapa.
              ? <NewWorkOrderCta {...cta} triggerLabel={Object.values(list.counts).some((count) => count > 0) ? "Nueva orden" : "Crear la primera orden"} />
              // UI-OT-29: una pestaña vacía lleva a las abiertas, donde sí hay trabajo.
              : filters.tab !== "abiertas"
                ? <Button asChild variant="secondary"><Link href={`${PATHNAME}?estado=abiertas`}>Ver todas las abiertas</Link></Button>
                : undefined}
        />
      ) : (
        assignableIds.size > 0 && mechanics ? (
          <OtAssignProvider rows={assignRows} mechanics={mechanics}>
            <OtTable rows={list.rows} tab={filters.tab} assignable={assignableIds} />
            <ServerPagination pagination={pagination} hrefForPage={(page) => buildPaginationHref(PATHNAME, raw, page, "pagina")} />
            <OtAssignBulkBar />
          </OtAssignProvider>
        ) : (
          <>
            {/* En resultados de todos los estados la tabla enseña el estado de cada fila (sin tab) y sus tarjetas cuelgan del h2. */}
            <OtTable rows={list.rows} tab={resultsMode ? undefined : filters.tab} cardHeadingLevel={resultsMode ? 3 : 2} />
            <ServerPagination pagination={pagination} hrefForPage={(page) => buildPaginationHref(PATHNAME, raw, page, "pagina")} />
          </>
        )
      )}
    </PageContainer>
  )
}
