import type { Metadata } from "next"
import { redirect }       from "next/navigation"
import { db }             from "@/db"
import {
  purchaseRequests, purchaseRequestItems, requestItemAttributes,
  worksites, users as usersTable, products, suppliers, repuestoQuotations, serviceQuotations,
} from "@/db/schema"
import { eq, and, inArray, asc, sql, count } from "drizzle-orm"
import { highAmountMark, itemAmountClp, listApprovalTiers, mostRestrictiveHighAmountMark } from "@/lib/settings/approvals"
import { can, requirePermission } from "@/lib/auth/can"
import { approvalQueueFilter, quotationQueueFilter, type QuotationApprovalRequestType } from "@/lib/approvals-queue"
import { isGlobalRole, visibleWorksiteIds } from "@/lib/auth/scope"
import { PageHeader, Breadcrumbs } from "@/components/ui/page-header"
import { PageContainer } from "@/components/ui/page-container"
import { ServerPagination } from "@/components/ui/server-pagination"
import { buildPaginationHref, resolvePagination } from "@/lib/pagination"
import { parseListParams, textSearchSql, eqFilter, worksiteEqSql } from "@/lib/adquisiciones/list-query"
import type { ServerListFilterOption } from "@/components/ui/server-list-filters"
import { parseApprovalAgeParam } from "@/lib/approvals-age"
import { ApprovalAgeChart } from "./approval-age-chart"
import { ApprovalPanel } from "./approval-panel"
import { approvalAgeDaysSql, approvalAgeFilterSql, loadApprovalAgeCounts } from "./queue-age"
import { canApproveEpp, canSetDispatch } from "./roles"
import { readStockGlance, stockGlanceKey } from "@/lib/services/stock-glance"
import type { ApprovalHighAmount, ApprovalItem, ApprovalRequest, QuotationPendingRequest } from "./types"

export const metadata: Metadata = { title: "Aprobaciones" }

import { APPROVAL_REQUESTS_PAGE_SIZE } from "@/lib/constants"

export default async function AprobacionesPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>
}) {
  let session
  try { session = await requirePermission("approvals:approve") }
  catch { redirect("/forbidden") }
  const sp = await searchParams
  const listParams = parseListParams(sp)
  const selectedRequestId = typeof sp.solicitud === "string" ? sp.solicitud : ""
  const visibleWsIds = visibleWorksiteIds(session)
  // CHART-030: una sola foto del instante para la lista, el gráfico y el filtro
  // de antigüedad; medirlos contra relojes distintos haría discrepar a los tres.
  const now = new Date()
  const ageFilter = parseApprovalAgeParam(sp.antiguedad)
  // Alcance de la cola SIN el tramo de antigüedad: es lo que cuenta el gráfico,
  // que es a la vez el selector de ese filtro.
  const queueScope = and(
    // Predicado base compartido con el badge del rail (lib/approvals-queue.ts).
    approvalQueueFilter({ isGlobal: isGlobalRole(session), worksiteIds: visibleWsIds }),
    selectedRequestId ? eq(purchaseRequests.id, selectedRequestId) : undefined,
    // URL-synced filters
    textSearchSql(listParams.q, [purchaseRequests.code]),
    worksiteEqSql(purchaseRequests.worksiteId, listParams.faena),
    eqFilter(purchaseRequests.urgency, listParams.urgencia),
  )
  const requestFilter = and(queueScope, approvalAgeFilterSql(ageFilter, now))

  // ADQ-05: repuestos y servicios no entran a la cola ítem-a-ítem; se aprueban
  // eligiendo una cotización en el detalle. Se listan aparte, sólo los tipos que
  // este usuario puede aprobar, con los mismos filtros de URL que la cola.
  const quotationTypes: QuotationApprovalRequestType[] = [
    ...(can(session, "repuestos:approve") ? (["repuestos"] as const) : []),
    ...(can(session, "servicios:approve") ? (["servicios"] as const) : []),
  ]
  const quotationFilter = and(
    quotationQueueFilter({ isGlobal: isGlobalRole(session), worksiteIds: visibleWsIds }, quotationTypes),
    selectedRequestId ? eq(purchaseRequests.id, selectedRequestId) : undefined,
    textSearchSql(listParams.q, [purchaseRequests.code]),
    worksiteEqSql(purchaseRequests.worksiteId, listParams.faena),
    eqFilter(purchaseRequests.urgency, listParams.urgencia),
  )
  const QUOTATION_SECTION_LIMIT = 10

  // ARQ-10: ninguna depende de la otra — ambas cuelgan sólo del scope/filtro
  // ya resuelto arriba — así que van juntas en vez de en 2 round-trips.
  const [[totalRequestsRow], worksiteOptionRows, quotationRows, [quotationTotalRow], ageCounts, allTiers] = await Promise.all([
    db
      .select({ total: count() })
      .from(purchaseRequests)
      .where(requestFilter),
    // Worksite options for the faena filter (active, scoped)
    db
      .select({ id: worksites.id, name: worksites.name })
      .from(worksites)
      .where(and(
        eq(worksites.isActive, true),
        isGlobalRole(session)
          ? undefined
          : visibleWsIds.length > 0 ? inArray(worksites.id, visibleWsIds) : sql`false`,
      ))
      .orderBy(worksites.name),
    quotationTypes.length === 0
      ? Promise.resolve([])
      : db
          .select({
            id:          purchaseRequests.id,
            code:        purchaseRequests.code,
            requestType: purchaseRequests.requestType,
            worksiteName: worksites.name,
            itemCount:   sql<number>`(select count(*)::int from purchase_request_items qi where qi.request_id = ${purchaseRequests.id} and qi.status = 'requested')`,
            ageDays:     sql<number | null>`case when ${purchaseRequests.submittedAt} is null then null else greatest(0, floor(extract(epoch from (now() - ${purchaseRequests.submittedAt}::timestamptz)) / 86400))::int end`,
          })
          .from(purchaseRequests)
          .innerJoin(worksites, eq(worksites.id, purchaseRequests.worksiteId))
          .where(quotationFilter)
          .orderBy(asc(purchaseRequests.submittedAt))
          .limit(QUOTATION_SECTION_LIMIT),
    quotationTypes.length === 0
      ? Promise.resolve([{ total: 0 }])
      : db.select({ total: count() }).from(purchaseRequests).where(quotationFilter),
    loadApprovalAgeCounts(db, queueScope, now),
    // Tramos de monto configurados en /admin/parametros/compras: de ahí sale la marca «monto alto».
    listApprovalTiers(),
  ])
  const activeTiers = allTiers.filter((tier) => tier.active)
  const permissions = session.user.permissions as readonly string[]

  // Montos de las cotizaciones pendientes de las (a lo sumo 10) solicitudes listadas: sin esto el
  // monto sólo aparecía al abrir cada solicitud.
  const quotationIds = quotationRows.map((row) => row.id)
  const quotationAmounts = new Map<string, number[]>()
  if (quotationIds.length > 0) {
    const [repuestoRows, serviceRows] = await Promise.all([
      db.select({ requestId: repuestoQuotations.requestId, amount: repuestoQuotations.totalAmount })
        .from(repuestoQuotations)
        .where(and(inArray(repuestoQuotations.requestId, quotationIds), eq(repuestoQuotations.status, "pending"))),
      db.select({ requestId: serviceQuotations.requestId, amount: serviceQuotations.totalAmount })
        .from(serviceQuotations)
        .where(and(inArray(serviceQuotations.requestId, quotationIds), eq(serviceQuotations.status, "pending"))),
    ])
    for (const row of [...repuestoRows, ...serviceRows]) {
      const amount = Number(row.amount)
      if (!Number.isFinite(amount)) continue
      const known = quotationAmounts.get(row.requestId)
      if (known) known.push(amount)
      else quotationAmounts.set(row.requestId, [amount])
    }
  }
  const quotationRequests: QuotationPendingRequest[] = quotationRows.map((row) => {
    const amounts = quotationAmounts.get(row.id) ?? []
    // Entre varias cotizaciones manda la marca que quien mira no puede aprobar.
    const highAmount: ApprovalHighAmount | null = mostRestrictiveHighAmountMark(
      amounts.map((amount) => highAmountMark(activeTiers, row.requestType, amount, permissions)),
    )
    return {
      ...row,
      quotationCount: amounts.length,
      minAmountClp: amounts.length > 0 ? Math.min(...amounts) : null,
      maxAmountClp: amounts.length > 0 ? Math.max(...amounts) : null,
      highAmount,
    }
  })
  const quotationTotal = quotationTotalRow?.total ?? 0
  const pagination = resolvePagination({
    pageParam: sp.page,
    totalItems: totalRequestsRow?.total ?? 0,
    pageSize: APPROVAL_REQUESTS_PAGE_SIZE,
  })
  const pageHref = (page: number) => buildPaginationHref("/aprobaciones", sp, page)
  const worksiteOptions: ServerListFilterOption[] = worksiteOptionRows.map((w) => ({ value: w.id, label: w.name }))
  // Sin nada pendiente no se dibuja (el panel ya tiene su estado vacío).
  const ageChart = <ApprovalAgeChart counts={ageCounts} active={ageFilter} searchParams={sp} />

  // Load only submitted/in-review requests in the approver's worksite scope.
  const visible = await db
    .select({
      id:           purchaseRequests.id,
      code:         purchaseRequests.code,
      worksiteId:   purchaseRequests.worksiteId,
      urgency:      purchaseRequests.urgency,
      requestType:  purchaseRequests.requestType,
      status:       purchaseRequests.status,
      requesterId:  purchaseRequests.requesterId,
      submittedAt:  purchaseRequests.submittedAt,
      deliveryMode: purchaseRequests.deliveryMode,
      ageDays:      approvalAgeDaysSql(now),
    })
    .from(purchaseRequests)
    .where(requestFilter)
    .orderBy(asc(purchaseRequests.submittedAt))
    .limit(pagination.limit)
    .offset(pagination.offset)

  if (visible.length === 0) {
    return (
      <PageContainer>
        <PageHeader
          title="Aprobaciones"
          description="Revisión y aprobación de ítems solicitados por faena."
          breadcrumb={
            <Breadcrumbs items={[
              { label: "Inicio", href: "/dashboard" },
              { label: "Aprobaciones" },
            ]} />
          }
        />
        <ApprovalPanel
          requests={[]}
          canApproveEpp={false}
          canSetDispatch={false}
          worksiteOptions={worksiteOptions}
          quotationRequests={quotationRequests}
          quotationTotal={quotationTotal}
          ageChart={ageChart}
        />
        <ServerPagination pagination={pagination} hrefForPage={pageHref} />
      </PageContainer>
    )
  }

  const requestIds   = visible.map((r) => r.id)
  const wsIds        = [...new Set(visible.map((r) => r.worksiteId))]
  const requesterIds = [...new Set(visible.map((r) => r.requesterId))]

  // Load pending items first so we can load their attributes in one shot
  const pendingItems = await db
    .select({
      id:                  purchaseRequestItems.id,
      requestId:           purchaseRequestItems.requestId,
      productId:           purchaseRequestItems.productId,
      productNameFree:     purchaseRequestItems.productNameFree,
      quantity:            purchaseRequestItems.quantity,
      unitOfMeasure:       purchaseRequestItems.unitOfMeasure,
      urgency:             purchaseRequestItems.urgency,
      requiredDate:        purchaseRequestItems.requiredDate,
      notes:               purchaseRequestItems.notes,
      status:              purchaseRequestItems.status,
      createdAt:           purchaseRequestItems.createdAt,
      sortOrder:           purchaseRequestItems.sortOrder,
      suggestedSupplierId: purchaseRequestItems.suggestedSupplierId,
      supplierHint:        purchaseRequestItems.supplierHint,
      estimatedUnitPrice:  purchaseRequestItems.estimatedUnitPrice,
    })
    .from(purchaseRequestItems)
    .where(
      and(
        inArray(purchaseRequestItems.requestId, requestIds),
        eq(purchaseRequestItems.status, "requested"),
      ),
    )
    .orderBy(asc(purchaseRequestItems.sortOrder))

  const pendingItemIds = pendingItems.map((i) => i.id)
  const productIds = [...new Set(pendingItems.flatMap((i) => i.productId ? [i.productId] : []))]
  const supplierIds = [...new Set(pendingItems.flatMap((i) => i.suggestedSupplierId ? [i.suggestedSupplierId] : []))]

  // SRE-10: lo que ya hay en la bodega de la faena de cada solicitud, antes de aprobar la compra.
  const worksiteByRequestId = new Map(visible.map((request) => [request.id, request.worksiteId]))
  const stockPairs = pendingItems.flatMap((item) => {
    const worksiteId = worksiteByRequestId.get(item.requestId)
    return item.productId && worksiteId ? [{ worksiteId, productId: item.productId }] : []
  })

  // Batch load everything else in parallel
  const [allAttrs, wsRows, requesterRows, productRows, supplierRows, stockGlance] = await Promise.all([
    pendingItemIds.length > 0
      ? db
          .select({
            requestItemId: requestItemAttributes.requestItemId,
            attributeName: requestItemAttributes.attributeName,
            value:         requestItemAttributes.value,
          })
          .from(requestItemAttributes)
          .where(inArray(requestItemAttributes.requestItemId, pendingItemIds))
      : Promise.resolve([]),

    db
      .select({ id: worksites.id, name: worksites.name })
      .from(worksites)
      .where(inArray(worksites.id, wsIds)),

    requesterIds.length > 0
      ? db
          .select({ id: usersTable.id, name: usersTable.name })
          .from(usersTable)
          .where(inArray(usersTable.id, requesterIds))
      : Promise.resolve([]),

    productIds.length > 0
      ? db
          .select({ id: products.id, sku: products.sku, name: products.name })
          .from(products)
          .where(inArray(products.id, productIds))
      : Promise.resolve([]),

    supplierIds.length > 0
      ? db
          .select({ id: suppliers.id, name: suppliers.name })
          .from(suppliers)
          .where(inArray(suppliers.id, supplierIds))
      : Promise.resolve([]),

    readStockGlance(db, stockPairs),
  ])

  // Build lookup maps
  const wsMap       = Object.fromEntries(wsRows.map((w) => [w.id, w.name]))
  const userMap     = Object.fromEntries(requesterRows.map((u) => [u.id, u.name]))
  const productMap  = Object.fromEntries(productRows.map((p) => [p.id, p]))
  const supplierMap = Object.fromEntries(supplierRows.map((s) => [s.id, s.name]))
  const attrsMap: Record<string, { attributeName: string; value: string }[]> = {}
  for (const a of allAttrs) {
    ;(attrsMap[a.requestItemId] ??= []).push({ attributeName: a.attributeName, value: a.value })
  }

  // Group items by request
  const itemsByRequest: Record<string, typeof pendingItems> = {}
  for (const item of pendingItems) {
    ;(itemsByRequest[item.requestId] ??= []).push(item)
  }

  // Build typed request rows — only requests with at least one pending item
  const rows: ApprovalRequest[] = visible.reduce<ApprovalRequest[]>((result, r) => {
      const items = itemsByRequest[r.id] ?? []
      if (items.length === 0) return result
      const mappedItems: ApprovalItem[] = items.map((item): ApprovalItem => {
        const product = item.productId ? productMap[item.productId] : null
        const amountClp = itemAmountClp(item)
        return {
          id:                    item.id,
          productName:           product?.name ?? item.productNameFree ?? "(sin nombre)",
          productSku:            product?.sku ?? null,
          quantity:              item.quantity,
          unitOfMeasure:         item.unitOfMeasure,
          urgency:               item.urgency ?? "normal",
          requiredDate:          item.requiredDate,
          notes:                 item.notes,
          status:                item.status,
          attributes:            attrsMap[item.id] ?? [],
          suggestedSupplierName: item.suggestedSupplierId ? supplierMap[item.suggestedSupplierId] : null,
          supplierHint:          item.supplierHint,
          amountClp,
          highAmount:            highAmountMark(activeTiers, r.requestType, amountClp, permissions),
          stockAvailable:        item.productId ? (stockGlance.get(stockGlanceKey(r.worksiteId, item.productId)) || null) : null,
        }
      })
      const pricedAmounts = mappedItems.flatMap((item) => item.amountClp === null ? [] : [item.amountClp])
      result.push({
        id:             r.id,
        code:           r.code,
        requestType:    r.requestType,
        worksiteId:     r.worksiteId,
        worksiteName:   wsMap[r.worksiteId]   ?? r.worksiteId,
        requesterName:  userMap[r.requesterId] ?? r.requesterId,
        requestUrgency: r.urgency,
        submittedAt:    r.submittedAt,
        ageDays:        r.ageDays === null ? null : Number(r.ageDays),
        deliveryMode:   r.deliveryMode as "via_oficina" | "directo_faena",
        pendingItems:   mappedItems,
        pendingCount:   mappedItems.length,
        totalClp:       pricedAmounts.length > 0 ? pricedAmounts.reduce((sum, amount) => sum + amount, 0) : null,
        unpricedCount:  mappedItems.length - pricedAmounts.length,
      })
      return result
    }, [])

  const displayedRows = rows
  const totalPending = displayedRows.reduce((n, r) => n + r.pendingCount, 0)
  const uniqueFaenas = new Set(displayedRows.map((r) => r.worksiteName)).size

  function buildDescription() {
    if (displayedRows.length === 0) return "Revisión y aprobación de ítems solicitados por faena."
    // El total de solicitudes sale del count de la consulta, no de las filas de
    // esta página: con 35 en cola y páginas de 20, la cabecera afirmaba
    // "… en 20 solicitudes". Los ítems y faenas sí son de la página visible, y
    // el texto ahora lo dice.
    const totalRequests = totalRequestsRow?.total ?? displayedRows.length
    const reqs = `${totalRequests} solicitud${totalRequests !== 1 ? "es" : ""}`
    if (totalRequests > displayedRows.length) {
      return `${reqs} en cola · ${totalPending} ítem${totalPending !== 1 ? "s" : ""} en esta página`
    }
    const items = `${totalPending} ítem${totalPending !== 1 ? "s" : ""}`
    const faenas = uniqueFaenas > 1 ? ` de ${uniqueFaenas} faenas` : ""
    return `${items} en ${reqs}${faenas}`
  }

  return (
    <PageContainer>
      <PageHeader
        title="Aprobaciones"
        description={buildDescription()}
        breadcrumb={
          <Breadcrumbs items={[
            { label: "Inicio",    href: "/dashboard" },
            { label: "Aprobaciones" },
          ]} />
        }
      />
      <ApprovalPanel
        requests={displayedRows}
        // Fuente única de verdad compartida con el backend (./roles) — evita H-1.
        canApproveEpp={canApproveEpp(session.user.roles)}
        canSetDispatch={canSetDispatch(session.user.roles)}
        worksiteOptions={worksiteOptions}
        quotationRequests={quotationRequests}
        quotationTotal={quotationTotal}
        ageChart={ageChart}
      />
      <ServerPagination pagination={pagination} hrefForPage={pageHref} />
    </PageContainer>
  )
}
