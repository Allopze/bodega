import type { Metadata } from "next"
import Link from "next/link"
import { redirect } from "next/navigation"
import { can, canAny, requireAnyPermission } from "@/lib/auth/can"
import { worksiteScopeSql } from "@/lib/auth/scope"
import { db } from "@/db"
import { itTickets, itAssets, workers, worksites } from "@/db/schema"
import { and, eq, asc, inArray, sql } from "drizzle-orm"
import { PageHeader, Breadcrumbs } from "@/components/ui/page-header"
import { PageContainer } from "@/components/ui/page-container"
import { Button } from "@/components/ui/button"
import { SegmentedControl } from "@/components/ui/segmented-control"
import { IT_TICKET_OPEN_STATUSES } from "@/lib/validation/ti"
import { listTickets, countTickets, countTicketsByStatus } from "@/lib/services/ti/tickets"
import { parseTicketOrder } from "@/lib/services/ti/ticket-sla"
import { listAssetOptions } from "@/lib/services/ti/assets"
import { TicketsTable } from "./tickets-table"
import { TicketCta } from "./ticket-sheet"
import { TicketFilters } from "./ticket-filters"
import { TicketStatusPills } from "./status-pills"
import { EmptyState } from "@/components/ui/empty-state"
import { ServerPagination } from "@/components/ui/server-pagination"
import { buildPaginationHref, resolvePagination } from "@/lib/pagination"
import { DEFAULT_PAGE_SIZE } from "@/lib/constants"

export const metadata: Metadata = { title: "Mesa de ayuda" }

function single(value: string | string[] | undefined): string {
  return typeof value === "string" ? value : ""
}

export default async function TicketsPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>
}) {
  let session
  try { session = await requireAnyPermission(["ti:view", "ti:create_ticket", "ti:manage_tickets"]) }
  catch { redirect("/forbidden") }

  const canView = can(session, "ti:view")
  const canManage = can(session, "ti:manage_tickets")
  const canCreate = canAny(session, "ti:create_ticket", "ti:manage_tickets")
  const sp = await searchParams

  const faena = single(sp.faena)
  // `?faena=` se intersecta con el alcance del usuario (nunca lo amplía): una
  // faena ajena queda como «ninguna fila», no como «todas».
  const scope = worksiteScopeSql(session, itTickets.worksiteId, faena || undefined)
  const assetScope = worksiteScopeSql(session, itAssets.worksiteId)
  const workerScope = worksiteScopeSql(session, workers.worksiteId)
  const worksiteScope = worksiteScopeSql(session, worksites.id)

  // Quien solo tiene `ti:create_ticket` (representante de faena) ve
  // exclusivamente los tickets que él mismo levantó: antes creaba el ticket y
  // no volvía a verlo nunca, ni su avance ni su resolución.
  const ownTicketsOnly = !canView
  const assigned = single(sp.asignado)
  const dueParam = single(sp.vencimiento)
  const search = single(sp.q).trim().slice(0, 100)
  const baseFilters = {
    priority: single(sp.prioridad) || undefined,
    category: single(sp.categoria) || undefined,
    assigneeUserId: assigned === "yo" ? session.user.id : undefined,
    unassigned: assigned === "sin_asignar" ? true : undefined,
    due: dueParam === "vencido" || dueParam === "por_vencer" ? dueParam : undefined,
    search: search || undefined,
    requesterUserId: ownTicketsOnly ? session.user.id : undefined,
    scope,
  } as const
  const statusParam = single(sp.estado)
  // `estado=abiertos` es el grupo de estados abiertos (el tile «Tickets abiertos» de /ti lleva aquí, UIUX-200).
  const onlyOpen = statusParam === "abiertos"
  const status = onlyOpen ? undefined : statusParam || undefined
  const listScope = onlyOpen
    ? and(scope ?? sql`true`, inArray(itTickets.status, [...IT_TICKET_OPEN_STATUSES]))
    : scope
  // «Requiere tu atención» (TB5) es otro filtro: lo que espera a quien mira, no todo lo abierto del alcance. La
  // condición vive en el servicio (`ticketAttentionCondition`) y el contador sale de la misma consulta que la lista.
  const attentionViewer = { userId: session.user.id, canManage }
  const onlyAttention = single(sp.atencion) === "1"
  const attention = onlyAttention ? attentionViewer : undefined
  const order = parseTicketOrder(sp.orden)
  const hasOtherFilters = Boolean(
    status || onlyOpen || search || faena || assigned || dueParam || sp.prioridad || sp.categoria,
  )
  const hasFilters = hasOtherFilters || onlyAttention

  const total = await countTickets({ ...baseFilters, attention, status, scope: listScope })
  const pagination = resolvePagination({ pageParam: sp.pagina, totalItems: total, pageSize: DEFAULT_PAGE_SIZE })

  const [rows, statusCounts, attentionCount, workersList, worksitesList, assetOptions] = await Promise.all([
    listTickets({ ...baseFilters, attention, status, scope: listScope }, { limit: pagination.limit, offset: pagination.offset }, order),
    countTicketsByStatus({ ...baseFilters, attention }),
    countTickets({ ...baseFilters, attention: attentionViewer }),
    db.select({ id: workers.id, name: workers.firstName, lastName: workers.lastName, worksiteId: workers.worksiteId })
      .from(workers).where(and(eq(workers.isActive, true), workerScope)).orderBy(asc(workers.firstName), asc(workers.lastName)),
    db.select({ id: worksites.id, name: worksites.name })
      .from(worksites).where(and(eq(worksites.isActive, true), worksiteScope)).orderBy(asc(worksites.name)),
    listAssetOptions(assetScope),
  ])

  return (
    <PageContainer>
      <PageHeader
        title="Mesa de ayuda"
        description="Reporta y sigue problemas de equipos, correo, cuentas, accesos y más."
        breadcrumb={<Breadcrumbs items={[{ label: "Inicio", href: "/dashboard" }, { label: "TI", href: "/ti" }, { label: "Mesa de ayuda" }]} />}
        actions={canCreate ? (
          <TicketCta workers={workersList} worksites={worksitesList} assets={assetOptions} />
        ) : undefined}
      />

      {ownTicketsOnly && (
        <p className="mb-3 text-xs text-[var(--color-text-muted)]">
          Estás viendo los tickets que levantaste tú. El equipo de TI central atiende el resto.
        </p>
      )}

      <SegmentedControl
        ariaLabel="Filtrar por atención requerida"
        variant="segmented"
        className="mb-4"
        items={[
          { key: "todos", label: "Todos", active: !onlyAttention, href: buildPaginationHref("/ti/tickets", { ...sp, atencion: undefined }, 1, "pagina") },
          { key: "atencion", label: `Requiere tu atención (${attentionCount})`, active: onlyAttention, href: buildPaginationHref("/ti/tickets", { ...sp, atencion: "1" }, 1, "pagina") },
        ]}
      />
      <TicketFilters worksites={worksitesList} canManage={canManage} />
      <TicketStatusPills current={status ?? (onlyOpen ? "abiertos" : "")} counts={statusCounts} query={sp} />

      {/* Uno u otro, no los dos: `DataTable` ya pinta su propio "Sin
          resultados", así que renderizar ambos apilaba dos estados vacíos. Se
          conserva el de acá, que distingue "no hay nada todavía" de "los
          filtros no calzan", y ofrece la acción para dejar de estar vacío. */}
      {rows.length > 0 ? (
        <>
          <TicketsTable rows={rows} canManage={canManage} />
          <ServerPagination
            pagination={pagination}
            hrefForPage={(page) => buildPaginationHref("/ti/tickets", sp, page, "pagina")}
          />
        </>
      ) : onlyAttention && !hasOtherFilters ? (
        <EmptyState
          className="mt-4"
          compact
          title="Nada requiere tu atención"
          description={canManage
            ? "No tienes tickets por atender ni hay tickets sin responsable. Los que esperan al usuario o al proveedor siguen en «Todos»."
            : "Ningún ticket tuyo espera tu respuesta. Su avance sigue en «Todos»."}
          action={
            <Link href={buildPaginationHref("/ti/tickets", { ...sp, atencion: undefined }, 1, "pagina")} scroll={false}>
              <Button variant="secondary" size="sm">Ver todos</Button>
            </Link>
          }
        />
      ) : hasFilters ? (
        <EmptyState
          className="mt-4"
          compact
          title="Ningún ticket coincide con estos filtros"
          description="Prueba con otros términos o quita algún filtro para ver más tickets."
          action={
            <Link href="/ti/tickets" scroll={false}>
              <Button variant="secondary" size="sm">Limpiar filtros</Button>
            </Link>
          }
        />
      ) : (
        <EmptyState
          className="mt-4"
          compact
          title={ownTicketsOnly ? "Todavía no has reportado ningún problema" : "No hay tickets abiertos ni cerrados"}
          description={
            ownTicketsOnly
              ? "Crea un ticket para que el equipo de TI central atienda el requerimiento de tu faena."
              : "Cuando alguien reporte un problema de equipos, cuentas o accesos, aparecerá aquí."
          }
          action={canCreate ? (
            <TicketCta workers={workersList} worksites={worksitesList} assets={assetOptions} />
          ) : undefined}
        />
      )}
    </PageContainer>
  )
}
