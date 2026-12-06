import type { Metadata } from "next"
import Link from "next/link"
import { redirect } from "next/navigation"
import { db }       from "@/db"
import {
  purchaseOrders, purchaseOrderItems, purchaseOrderInvoices,
  worksites, suppliers,
  purchaseRequests,
} from "@/db/schema"
import { and, or, ilike, inArray, count, desc, eq, isNull, notInArray, sql } from "drizzle-orm"
import { requirePermission } from "@/lib/auth/can"
import { can } from "@/lib/auth/can"
import { isGlobalRole, visibleWorksiteIds } from "@/lib/auth/scope"
import { PageHeader, Breadcrumbs } from "@/components/ui/page-header"
import { PageContainer } from "@/components/ui/page-container"
import { HeaderSignals, type HeaderSignal } from "@/components/ui/header-signals"
import { ServerListFilters } from "@/components/ui/server-list-filters"
import { ServerPagination } from "@/components/ui/server-pagination"
import { buildPaginationHref, resolvePagination } from "@/lib/pagination"
import { parseListParams, periodSql, statusSql, eqFilter, worksiteEqSql } from "@/lib/adquisiciones/list-query"
import { orderNeedsInvoiceWork } from "@/lib/services/operational-work-queue"
import type { StageTab } from "@/components/ui/stage-tabs"
import { comprasInboxSql, comprasIssuedListWhere } from "./list-scope"
import { ISSUED_VIEW_ESTADO, isIssuedView, withoutIssuedView } from "./issued-view"
import { ComprasActions } from "./compras-actions"
import { OcList } from "./oc-list"
import type { OcRow } from "./oc-list"
import { PendingPurchaseList } from "./pending-purchase-list"
import {
  countPendingPurchaseItems, countPendingPurchaseRequests, listPendingPurchaseRequests,
} from "@/lib/services/purchasing"

export const metadata: Metadata = { title: "Compras" }

import { ORDERS_PAGE_SIZE, PENDING_PURCHASE_PAGE_SIZE } from "@/lib/constants"

/**
 * Etapas propias de Compras (A5: el estado se representa una sola vez, aquí).
 * Una vez emitida, la OC pasa a Recepción; por eso Compras sólo ofrece sus
 * estados de abastecimiento y su historial de anuladas.
 *
 * Las etapas de recepción no se incluyen ni siquiera como tabs vacías: son la
 * cola de /recepcion. Una OC completamente recibida sólo vuelve a Compras
 * mediante `factura=pendiente`, para que el trabajo tributario no desaparezca.
 *
 * El alcance efectivo lo impone `comprasInboxSql`; estas tabs sólo representan
 * los estados que la bandeja puede mostrar de forma operativa.
 */
const STAGE_GROUPS = [
  { value: "draft", label: "Borrador" },
  { value: "cancelled", label: "Anuladas" },
] as const

function escapeLikeLocal(v: string) { return v.replace(/[\\%_]/g, (c) => `\\${c}`) }

export default async function ComprasPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>
}) {
  let session
  try { session = await requirePermission("purchasing:view") }
  catch { redirect("/forbidden") }
  const sp = await searchParams
  const createdCountRaw = typeof sp.creadas === "string" ? Number(sp.creadas) : 0
  const createdCount = Number.isFinite(createdCountRaw) && createdCountRaw > 1 ? createdCountRaw : 0
  const noPendingItems = sp.sin_pendientes === "1"
  const visibleWsIds = visibleWorksiteIds(session)
  const worksiteScope = isGlobalRole(session)
    ? undefined
    : visibleWsIds.length > 0
      ? inArray(purchaseOrders.worksiteId, visibleWsIds)
      : sql`false`
  const requestWorksiteScope = isGlobalRole(session)
    ? undefined
    : visibleWsIds.length > 0
      ? inArray(purchaseRequests.worksiteId, visibleWsIds)
      : sql`false`

  // URL-synced search & filters (server-side, so search finds records on any page)
  const listParams = parseListParams(sp)
  // UIUX-08 (ADQ-01): las cifras «OC emitidas» del tablero, Analítica y Reportes
  // llegan acá con `estado=emitidas`. Es una vista de esta misma lista y no un
  // estado de la OC: abre el subconjunto que esas cifras cuentan —emitidas por
  // su día de emisión— en vez de la bandeja (borradores y anuladas), que era
  // una población distinta y por eso el destino mostraba cero o las anuladas.
  const issuedView = isIssuedView(listParams.estados)
  const statusFilter = withoutIssuedView(listParams.estados)

  // Export URL respects the active filters (estado→status, q/faena/proveedor passthrough).
  const exportParams = new URLSearchParams({ tipo: "compras" })
  if (listParams.q) exportParams.set("q", listParams.q)
  // `estados` es un arreglo: siempre truthy, así que el href llevaba `status=`
  // vacío incluso sin filtro de estado.
  if (statusFilter.length > 0) exportParams.set("status", statusFilter.join(","))
  if (listParams.faena) exportParams.set("faena", listParams.faena)
  if (listParams.proveedor) exportParams.set("proveedor", listParams.proveedor)
  if (listParams.factura === "pendiente") exportParams.set("factura", "pendiente")
  if (listParams.desde) exportParams.set("desde", listParams.desde)
  if (listParams.hasta) exportParams.set("hasta", listParams.hasta)
  const exportHref = `/api/reportes/export?${exportParams.toString()}`

  // Extended text search: match OC code OR supplier name via EXISTS subquery.
  const q = listParams.q.trim()
  const likePattern = q ? `%${escapeLikeLocal(q)}%` : null
  const textCondition = likePattern
    ? or(
        ilike(purchaseOrders.code, likePattern),
        sql`EXISTS (SELECT 1 FROM suppliers s WHERE s.id = ${purchaseOrders.supplierId} AND s.name ILIKE ${likePattern})`,
      )
    : undefined

  // Se aplica en SQL antes de contar y paginar, como el resto de los filtros:
  // filtrar la página ya traída dejaría el clásico "sin resultados" con la OC
  // buscada viviendo en otra página.
  const invoicePendingOnly = listParams.factura === "pendiente"
  const invoicePendingCondition = orderNeedsInvoiceWork

  // Los contadores de las tabs se cuentan sin el filtro de estado: cada tab
  // anuncia lo que entregaría al pulsarla, no lo que ya está en pantalla.
  const baseWhere = and(
    worksiteScope,
    textCondition,
    invoicePendingOnly ? invoicePendingCondition : undefined,
  )
  const scopeWhere = issuedView
    ? comprasIssuedListWhere(listParams, baseWhere)
    : and(
        baseWhere,
        comprasInboxSql({ invoicePendingOnly }),
        worksiteEqSql(purchaseOrders.worksiteId, listParams.faena),
        eqFilter(purchaseOrders.supplierId, listParams.proveedor),
        // El KPI "Inversión" del dashboard cuenta OC emitidas en su ventana; este
        // filtro es el destino equivalente: reproduce esa ventana en la lista.
        periodSql(purchaseOrders.issuedAt, listParams.desde, listParams.hasta),
      )
  const ordersWhere = and(scopeWhere, statusSql(purchaseOrders.status, statusFilter))

  // La cola de Compras: solicitudes aprobadas que todavía necesitan OC. El
  // contador y la tabla salen del MISMO predicado compartido
  // (`pendingPurchaseWhere`), así que el resumen no puede anunciar 8 con 5
  // filas debajo.
  //
  // La búsqueda y los filtros de faena/proveedor filtran las DOS secciones, y
  // por eso viven arriba de ambas, a nivel de página (ADQ-09). Antes estaban
  // dentro de «Órdenes de compra» y vaciaban esta cola en silencio; sacarle
  // los filtros a la cola (primera corrección) la dejó sin forma de encontrar
  // una solicitud entre decenas (E2E `flujo-cuatro-modulos`, 2026-10-05). Los
  // filtros de OC (estado, factura, período) siguen sin aplicarle: son
  // propiedades de la orden, y esta cola es de solicitudes sin OC.
  const pendingFilters = { q: listParams.q, worksiteId: listParams.faena, supplierId: listParams.proveedor }

  // ARQ-10: ninguna de estas consultas depende del resultado de otra —
  // todas cuelgan sólo de los filtros/scope ya resueltos arriba — así que van
  // en un solo Promise.all en vez de round-trips secuenciales.
  const [pendingCount, pendingRequestCount, [totalOrdersRow], [invoicePendingRow], stageCountRows, worksiteOptionRows, supplierOptionRows] = await Promise.all([
    issuedView ? Promise.resolve(0) : countPendingPurchaseItems(requestWorksiteScope, pendingFilters),
    issuedView ? Promise.resolve(0) : countPendingPurchaseRequests(requestWorksiteScope, pendingFilters),
    db.select({ total: count() }).from(purchaseOrders).where(ordersWhere),
    // La señal anuncia el atraso completo de la faena visible, no el de la vista
    // filtrada: si dependiera de los filtros, se apagaría justo al filtrar. Va
    // con el scope en modo factura —igual que el destino de su enlace— porque
    // antes descontaba las OC ya recibidas: anunciaba menos atraso del que hay,
    // y del que reporta la cola operacional con el mismo predicado.
    db.select({ total: count() }).from(purchaseOrders).where(and(
      worksiteScope,
      comprasInboxSql({ invoicePendingOnly: true }),
      invoicePendingCondition,
    )),
    db.select({ status: purchaseOrders.status, total: count() }).from(purchaseOrders).where(scopeWhere).groupBy(purchaseOrders.status),
    // Worksite options for the faena filter (scoped + active)
    db
      .select({ id: worksites.id, name: worksites.name })
      .from(worksites)
      .where(isGlobalRole(session)
        ? eq(worksites.isActive, true)
        : visibleWsIds.length > 0
          ? and(eq(worksites.isActive, true), inArray(worksites.id, visibleWsIds))
          : sql`false`),
    // Supplier options for the proveedor filter (active suppliers)
    db
      .select({ id: suppliers.id, name: suppliers.name })
      .from(suppliers)
      .where(eq(suppliers.isActive, true))
      .orderBy(suppliers.name),
  ])
  const invoicePendingCount = invoicePendingRow?.total ?? 0
  const countByStatus = Object.fromEntries(stageCountRows.map((row) => [row.status, row.total]))
  const scopeTotal = stageCountRows.reduce((sum, row) => sum + row.total, 0)
  // Con `factura=pendiente` la bandeja sólo contiene OC ya recibidas (ver
  // `comprasInboxSql`), así que «Borrador 0 / Anuladas 0» eran pestañas que no
  // podían sumar nunca: «Todas 8» con dos pestañas hermanas en cero. En ese modo
  // hay una sola pestaña y dice qué cuenta.
  //
  // La vista de emitidas no es un modo de la bandeja sino otra población: sus
  // pestañas de borrador/anuladas serían igual de vacías. Lleva su pestaña —la
  // que ya está abierta— y una salida a la bandeja que conserva período y faena.
  const stageTabs: StageTab[] = invoicePendingOnly
    ? [{ value: "", label: "Con factura pendiente", count: scopeTotal }]
    : issuedView
      ? [
          { value: ISSUED_VIEW_ESTADO, label: "Emitidas en el período", count: scopeTotal },
          { value: "", label: "Bandeja de Compras" },
        ]
      : [
          { value: "", label: "Todas", count: scopeTotal },
          ...STAGE_GROUPS.map((group) => ({
            value: group.value,
            label: group.label,
            count: group.value.split(",").reduce((sum, status) => sum + (countByStatus[status] ?? 0), 0),
          })),
        ]
  const pagination = resolvePagination({
    pageParam: sp.page,
    totalItems: totalOrdersRow?.total ?? 0,
    pageSize: ORDERS_PAGE_SIZE,
  })
  // La cola de pendientes pagina con su propio parámetro: con `page` compartido,
  // avanzar en el registro de OC reiniciaba la cola y al revés.
  const pendingPagination = resolvePagination({
    pageParam: sp.pendientes,
    totalItems: pendingRequestCount,
    pageSize: PENDING_PURCHASE_PAGE_SIZE,
  })
  const pendingRequests = pendingRequestCount > 0
    ? await listPendingPurchaseRequests(requestWorksiteScope, pendingFilters, {
        limit: pendingPagination.limit,
        offset: pendingPagination.offset,
      })
    : []
  const pendingPageHref = (page: number) => buildPaginationHref("/compras", sp, page, "pendientes")
  const worksiteOptions = worksiteOptionRows.map((w) => ({ value: w.id, label: w.name }))
  const supplierOptions = supplierOptionRows.map((s) => ({ value: s.id, label: s.name }))
  const worksiteScopeLabel = worksiteOptions.find((worksite) => worksite.value === listParams.faena)?.label
    ?? "todas las faenas permitidas"

  // ── Purchase orders ──────────────────────────────────────────────────────────
  const visibleOrders = await db
    .select({
      id:          purchaseOrders.id,
      code:        purchaseOrders.code,
      worksiteId:  purchaseOrders.worksiteId,
      supplierId:  purchaseOrders.supplierId,
      status:      purchaseOrders.status,
      invoiceReconciliationStatus: purchaseOrders.invoiceReconciliationStatus,
      invoiceNeedsWork: sql<boolean>`${orderNeedsInvoiceWork}`,
      totalAmount: purchaseOrders.totalAmount,
      issuedAt:    purchaseOrders.issuedAt,
      sentAt:      purchaseOrders.sentAt,
      createdAt:   purchaseOrders.createdAt,
    })
    .from(purchaseOrders)
    .where(ordersWhere)
    // El código desempata, y no por estética: las OC creadas en un mismo lote
    // comparten `createdAt` al milisegundo, así que el orden entre ellas lo
    // decidía el plan de la consulta. En pantalla se veía como 0011 delante de
    // 0012; en el paginador es peor, porque un orden inestable puede repetir
    // una fila en una página y saltársela en la otra. `code` es UNIQUE: basta
    // él para que el orden total sea determinista.
    .orderBy(desc(purchaseOrders.createdAt), desc(purchaseOrders.code))
    .limit(pagination.limit)
    .offset(pagination.offset)
  const pageHref = (page: number) => buildPaginationHref("/compras", sp, page)

  // ADQ-09 (auditoría 2026-10-05): una OC emitida sale de esta bandeja
  // (`comprasInboxSql`), así que buscar su código decía «Sin órdenes de compra»
  // como si no existiera. Si la búsqueda no halla nada, se revisa —barato: sólo
  // con texto y lista vacía— si coincide con una emitida fuera del alcance, para
  // mandar a la persona a su ficha en vez de dejarla creyendo que se perdió.
  const issuedMatches = q && visibleOrders.length === 0 && !invoicePendingOnly && !issuedView
    ? await db
        .select({ id: purchaseOrders.id, code: purchaseOrders.code, supplierName: suppliers.name })
        .from(purchaseOrders)
        .innerJoin(suppliers, eq(purchaseOrders.supplierId, suppliers.id))
        .where(and(
          worksiteScope,
          isNull(purchaseOrders.deletedAt),
          notInArray(purchaseOrders.status, ["draft", "cancelled"]),
          or(ilike(purchaseOrders.code, likePattern!), ilike(suppliers.name, likePattern!)),
        ))
        .orderBy(desc(purchaseOrders.createdAt))
        .limit(3)
    : []

  const canCreateOrder = can(session, "purchasing:create_order")
  const canDeleteOrder = can(session, "purchasing:delete_order")
  const canSendOrder = can(session, "purchasing:send_order")
  const headerSignals: HeaderSignal[] = []
  // Una OC con mercadería recibida y sin factura no se veía desde ninguna parte:
  // la columna "Facturas" mostraba el mismo "—" que en una recién emitida. La
  // señal va sólo para quien puede adjuntarla —el mismo permiso que exige
  // `addInvoiceAction`—; a los demás les queda la columna, que es informativa y
  // vive junto a su OC en vez de pedir una acción que no pueden ejecutar.
  if (can(session, "purchasing:send_order")) {
    headerSignals.push({
      key: "facturacion-pendiente",
      label: "Facturación pendiente",
      value: invoicePendingCount,
      tone: "signal",
      // Con el filtro puesto el chip es la salida, no la entrada: apuntaba a la
      // vista que ya se estaba mirando y `factura=pendiente` quedaba sin forma
      // de quitarse desde la pantalla.
      href: invoicePendingOnly ? "/compras" : "/compras?factura=pendiente",
      active: invoicePendingOnly,
    })
  }

  const orderIds    = visibleOrders.map((o) => o.id)
  const wsIds       = [...new Set(visibleOrders.map((o) => o.worksiteId))]
  const supplierIds = [...new Set(visibleOrders.map((o) => o.supplierId))]

  const [wsRows, supplierRows, itemCounts, invoiceCounts] = await Promise.all([
    wsIds.length > 0
      ? db
          .select({ id: worksites.id, name: worksites.name })
          .from(worksites)
          .where(inArray(worksites.id, wsIds))
      : Promise.resolve([]),

    supplierIds.length > 0
      ? db
          .select({ id: suppliers.id, name: suppliers.name })
          .from(suppliers)
          .where(inArray(suppliers.id, supplierIds))
      : Promise.resolve([]),

    orderIds.length > 0
      ? db
          .select({
            purchaseOrderId: purchaseOrderItems.purchaseOrderId,
            total: count(),
            // Las líneas con costo pendiente no suman al total de la OC; sin
            // este conteo la lista mostraría un monto que parece completo.
            pendingCost: sql<number>`count(*) filter (where ${purchaseOrderItems.unitPrice} is null)`,
          })
          .from(purchaseOrderItems)
          .where(inArray(purchaseOrderItems.purchaseOrderId, orderIds))
          .groupBy(purchaseOrderItems.purchaseOrderId)
      : Promise.resolve([]),

    orderIds.length > 0
      ? db
          .select({ purchaseOrderId: purchaseOrderInvoices.purchaseOrderId, total: count() })
          .from(purchaseOrderInvoices)
          .where(inArray(purchaseOrderInvoices.purchaseOrderId, orderIds))
          .groupBy(purchaseOrderInvoices.purchaseOrderId)
      : Promise.resolve([]),

  ])

  const wsMap  = Object.fromEntries(wsRows.map((w) => [w.id, w.name]))
  const supMap = Object.fromEntries(supplierRows.map((s) => [s.id, s.name]))
  const cntMap = Object.fromEntries(itemCounts.map((c) => [c.purchaseOrderId, c.total]))
  const pendingCostMap = Object.fromEntries(itemCounts.map((c) => [c.purchaseOrderId, Number(c.pendingCost)]))
  const invMap = Object.fromEntries(invoiceCounts.map((c) => [c.purchaseOrderId, c.total]))

  const rows: OcRow[] = visibleOrders.map((o) => ({
    id:           o.id,
    code:         o.code,
    worksiteName: wsMap[o.worksiteId]  ?? o.worksiteId,
    supplierName: supMap[o.supplierId] ?? o.supplierId,
    status:       o.status,
    invoiceReconciliationStatus: o.invoiceReconciliationStatus as OcRow["invoiceReconciliationStatus"],
    invoiceNeedsWork: Boolean(o.invoiceNeedsWork),
    itemCount:    cntMap[o.id] ?? 0,
    totalAmount:  o.totalAmount,
    pendingCostLines: pendingCostMap[o.id] ?? 0,
    invoiceCount: invMap[o.id] ?? 0,
    issuedAt:     o.issuedAt,
    sentAt:       o.sentAt,
    createdAt:    o.createdAt,
  }))

  return (
    <PageContainer>
      <PageHeader
        newShortcutHref="/compras/nueva"
        title="Compras"
        description="Solicitudes aprobadas que esperan orden de compra, y el registro de las OC generadas."
        breadcrumb={
          <Breadcrumbs items={[
            { label: "Inicio", href: "/dashboard" },
            { label: "Compras" },
          ]} />
        }
        headerActions={<HeaderSignals signals={headerSignals} />}
        actions={<ComprasActions canCreate={canCreateOrder} exportHref={exportHref} />}
      />
      <p className="mb-3 text-xs text-(--color-text-subtle)" aria-live="polite">
        Alcance de faena: <span className="font-medium text-(--color-text-muted)">{worksiteScopeLabel}</span>
      </p>

      {/* El trabajo activo del módulo va primero: qué solicitudes aprobadas
          siguen esperando una OC. El registro de OC queda debajo, para el
          seguimiento (emitir un borrador, perseguir su factura, anularla). */}
      <div className="mb-4">
        <ServerListFilters
          searchPlaceholder="Buscar solicitud, OC o proveedor..."
          worksiteOptions={worksiteOptions}
          supplierOptions={supplierOptions}
        />
      </div>

      {/* La vista de emitidas responde otra pregunta («cuáles son esas N OC del
          período»): la cola de solicitudes sin OC no le pertenece y arriba se
          leía como si el enlace hubiera fallado. */}
      {!issuedView && (
        <>
          <PendingPurchaseList
            hasActiveFilters={Boolean(listParams.q || listParams.faena || listParams.proveedor)}
            requests={pendingRequests}
            pendingItemCount={pendingCount}
            requestCount={pendingRequestCount}
            canCreate={canCreateOrder}
            createdCount={createdCount}
            noPendingItems={noPendingItems}
          />
          <ServerPagination pagination={pendingPagination} hrefForPage={pendingPageHref} />
        </>
      )}

      <div className={issuedView ? "flex flex-col gap-3" : "mt-8 flex flex-col gap-3"}>
        <div>
          <h2 className="text-h2">{issuedView ? "OC emitidas en el período" : "Órdenes de compra generadas"}</h2>
          <p className="mt-1 text-sm text-(--color-text-muted)">
            {issuedView ? (
              <>
                Las OC que salieron de borrador en la ventana del período, contadas por su día de emisión:
                el mismo conjunto que suman «OC emitidas» y «Gasto en OC» en el tablero, Analítica y Reportes.
                Su seguimiento de recepción vive en{" "}
                <Link href="/recepcion" className="underline underline-offset-2">Recepción</Link>.
              </>
            ) : (
              <>
                Registro y seguimiento. Una OC emitida sale de esta lista y continúa en{" "}
                <Link href="/recepcion" className="underline underline-offset-2">Recepción</Link>;
                acá queda para emitir su borrador, adjuntar la factura o anularla.
              </>
            )}
          </p>
        </div>
        <OcList
          orders={rows}
          stageTabs={stageTabs}
          canDelete={canDeleteOrder}
          canSend={canSendOrder}
          issuedMatches={issuedMatches}
          issuedView={issuedView}
        />
        <ServerPagination pagination={pagination} hrefForPage={pageHref} />
      </div>
    </PageContainer>
  )
}
