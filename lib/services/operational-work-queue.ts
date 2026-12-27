/**
 * Cola operacional transversal.
 *
 * Este servicio es la única proyección común de trabajo para dashboard,
 * /pendientes y badges. Cada adaptador filtra por permiso y faena antes de
 * serializar una fila; no hay una lista completa enviada al navegador.
 */
import type { Session } from "next-auth"
import { canActOnQueueSource } from "./work-queue-eligibility"
import { incidentsSourceBranches } from "./operational-work-queue-incidents"
import { ppaSourceBranches } from "./operational-work-queue-ppa"
import { permitsSourceBranches } from "./operational-work-queue-permisos"
import { rrhhSourceBranches } from "./operational-work-queue-rrhh"
import { correctionSourceBranches } from "./operational-work-queue-correcciones"
import { cphsSourceBranches } from "./operational-work-queue-cphs"
import { reservedCasesSourceBranches } from "./operational-work-queue-casos-reservados"
import { capaNextStep } from "@/lib/prevention/capa"
import {
  EMPTY_OWNERSHIP, hasMyWorkOrderSources, loadMantencionQueueOwnership, mantencionRecordsToReviewWhere, mantencionSourceBranches,
  type MantencionQueueOwnership,
} from "./mantencion/work-queue-sources"
import { countPartsNotesForBadge, partsNotesBadgeTier } from "./mantencion/parts-notes/badge-count"
import { withNoteDelivery } from "./mantencion/work-queue-delivery"
import { and, asc, eq, inArray, notInArray, or, sql, type SQL } from "drizzle-orm"
import type { AnyPgColumn } from "drizzle-orm/pg-core"
import { db } from "@/db"
import {
  billingInvoices,
  dispatchGuides,
  mantRecords,
  pdtpActivities,
  pdtpActivitySchedule,
  pdtpActivityWorksiteAssignees,
  pdtpActivityWorksiteExclusions,
  pdtpExecutionDeviations,
  pdtpExecutions,
  pdtpProgramWorksites,
  pdtpPrograms,
  pdtpResponsibleCatalog,
  preventionCapaActions,
  preventionCommitteeMeetings,
  preventionCommitteeProgramActivities,
  preventionCommitteePrograms,
  preventionCommittees,
  preventionInspectionFindings,
  preventionInspectionRuns,
  preventionInspectionTemplates,
  preventionRiskMatrices,
  preventionRiskProgramActions,
  preventionRiskProgramOccurrences,
  preventionRiskPrograms,
  preventionRiskReviewRounds,
  products,
  purchaseOrderInvoiceItems,
  purchaseOrderInvoices,
  purchaseOrderItems,
  purchaseOrders,
  purchaseRequestItems,
  purchaseRequests,
  repuestoQuotations,
  requestItemAttributes,
  suppliers,
  sstDocuments,
  sstEvaluations,
  sstScheduledFollowups,
  users,
  worksiteStock,
  worksites,
} from "@/db/schema"
import { approvalQueueFilter, TERMINAL_REQUEST_STATUSES } from "@/lib/approvals-queue"
import { itemHasNoActiveOrderSql, PENDING_PURCHASE_ITEM_STATUSES, pendingPurchaseWhere } from "@/lib/adquisiciones/pending-purchase"
import { resolveWorksiteScope, type WorksiteScope } from "@/lib/auth/scope"
import { logger } from "@/lib/logger"
import { capaViewIsOwnOnly } from "@/lib/prevention/capa"
import { addDaysToPlainDate } from "@/lib/utils"
import {
  INVOICE_DUE_ORDER_STATUSES,
  orderAwaitsFaenaReceipt,
  orderAwaitsOfficeArrival,
  DEFAULT_QUEUE_SORT,
  OPERATIONAL_MODULE_LABELS,
  requestStatusLabel,
  type OperationalSort,
  type WorkPriority,
} from "@/lib/work-queue"
import {
  GUIDE_STATUSES_TO_CONFIRM,
  LIVE_GUIDE_STATUSES,
  liveGuideIdSql,
  orderAwaitsFaenaFormSql,
  orderAwaitsGuideConfirmSql,
  orderAwaitsGuideDispatchSql,
  orderAwaitsOfficeArrivalSql,
} from "@/lib/services/order-awaits"
import { orderLinesToReceiveLabelSql, receiveInWorksiteTitleSql } from "@/lib/services/order-lines-label"
import { resolvePdtpFulfillmentTarget } from "@/lib/services/pdtp/fulfillment"
import { pdtpExecutableInstancesQueueSql } from "@/lib/services/pdtp/executable-instances"
import type { OperationalModule } from "@/lib/work-queue.types"

const DEFAULT_PAGE_SIZE = 50
const MAX_PAGE_SIZE = 100
const CHILE_DATE_FORMATTER = new Intl.DateTimeFormat("en-CA", {
  timeZone: "America/Santiago",
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
})

// Los mismos verbos que la bandeja de Recepción y el detalle de la OC (ADQ-11,
// `receiptGuideActionLabel` en app/(app)/recepcion/recepcion-table.helpers.ts).
const GUIDE_CTA_CONFIRM_ARRIVAL = "Confirmar llegada a faena"
const GUIDE_CTA_COMPLETE_DISPATCH = "Completar despacho"

/**
 * OC sin ninguna factura adjunta.
 *
 * Lo usan la fuente de la cola, su contador de badge y el filtro del listado de
 * compras. Escrito tres veces, la primera divergencia deja al rail y a la página
 * anunciando cifras distintas — el bug A-03 de la auditoría UI/UX 2026-07-29.
 */
export const orderHasNoInvoice = sql`NOT EXISTS (
  SELECT 1 FROM ${purchaseOrderInvoices}
  WHERE ${purchaseOrderInvoices.purchaseOrderId} = ${purchaseOrders.id}
)`

/** Hay cantidades aceptadas por el proveedor que todavía no tienen factura. */
export const orderHasReceivedUninvoicedQuantity = sql`EXISTS (
  SELECT 1
  FROM ${purchaseOrderItems}
  WHERE ${purchaseOrderItems.purchaseOrderId} = ${purchaseOrders.id}
    AND (
      CASE
        WHEN ${purchaseOrders.deliveryMode} = 'via_oficina'
          THEN ${purchaseOrderItems.quantityOfficeReceived}
        ELSE ${purchaseOrderItems.quantityReceived}
      END
    ) > COALESCE((
      SELECT SUM(${purchaseOrderInvoiceItems.quantity})
      FROM ${purchaseOrderInvoiceItems}
      INNER JOIN ${purchaseOrderInvoices}
        ON ${purchaseOrderInvoiceItems.invoiceId} = ${purchaseOrderInvoices.id}
      WHERE ${purchaseOrderInvoiceItems.purchaseOrderItemId} = ${purchaseOrderItems.id}
        AND ${purchaseOrderInvoices.purchaseOrderId} = ${purchaseOrders.id}
    ), 0) + 0.01
)`

/** Trabajo tributario: falta documento tras recepción o existe conciliación no resuelta. */
export const orderNeedsInvoiceWork = or(
  and(
    inArray(purchaseOrders.status, INVOICE_DUE_ORDER_STATUSES),
    eq(purchaseOrders.invoiceReconciliationStatus, "no_invoices"),
  ),
  eq(purchaseOrders.invoiceReconciliationStatus, "needs_review"),
  and(
    eq(purchaseOrders.invoiceReconciliationStatus, "partially_invoiced"),
    orderHasReceivedUninvoicedQuantity,
  ),
)!

export type { OperationalModule } from "@/lib/work-queue.types"

export type OperationalQuickFilter = "all" | "critical" | "overdue" | "today" | "blocked" | "unassigned" | "mine"
// `OperationalSort` y el orden por defecto viven en `lib/work-queue`: el
// workbench es cliente y no puede importar un valor desde este módulo.
export type { OperationalSort } from "@/lib/work-queue"

/** Responsable propio de la entidad origen (CAPA, inspección, documento SST). */
export interface OperationalAssignee {
  userId: string
  name: string
}

export interface OperationalWorkItem {
  /** Estable para cursores y React; no depende de agrupaciones por faena. */
  id: string
  sourceType: string
  sourceId: string
  actionKey: string
  module: OperationalModule
  code?: string
  title: string
  subtitle: string
  worksiteId: string
  worksiteName: string
  status: string
  statusLabel: string
  priority: WorkPriority
  blocked: boolean
  createdAt: string
  sourceDueAt: string | null
  assignee: OperationalAssignee | null
  href: string
  ctaLabel: string
}

export type OperationalWorkItemBase = Omit<OperationalWorkItem, "id" | "assignee">

export interface OperationalQueueFilters {
  q?: string
  module?: OperationalModule | "all"
  worksiteId?: string | "all"
  status?: string | "all"
  priority?: WorkPriority | "all"
  quick?: OperationalQuickFilter
  sort?: OperationalSort
  cursor?: string
  limit?: number
  /** `mine` (por defecto, D1): sin el trabajo de ejecución asignado a otra persona. `team`: todo. */
  view?: "mine" | "team"
}

export interface OperationalQueueResult {
  items: OperationalWorkItem[]
  total: number
  /**
   * Conteos por filtro rápido, calculados ignorando el chip activo para que cada
   * chip anuncie lo que entregaría al pulsarlo.
   */
  summary: {
    all: number
    critical: number
    overdue: number
    today: number
    blocked: number
    unassigned: number
    mine: number
    /** Filas que le tocan a esta persona, con los filtros explícitos pero sin importar la vista (CQ-2). */
    viewMine: number
    /** Filas de ejecución asignadas a otra persona: el «+M» de «Del equipo». */
    otherCount: number
    moduleCounts: Partial<Record<OperationalModule, number>>
  }
  filterOptions: {
    modules: OperationalModule[]
    worksites: Array<{ id: string; name: string }>
    statuses: Array<{ value: string; label: string }>
  }
  nextCursor: string | null
  sourceErrors: Array<{ module: OperationalModule | "operaciones"; message: string }>
  refreshedAt: string
}

/** Fuentes de abastecimiento que tienen una vista de detalle propia. */
export type OperationalDetailSource =
  | { sourceType: "purchase_request"; sourceId: string }
  | { sourceType: "purchase_order"; sourceId: string }

function emptySummary(): OperationalQueueResult["summary"] {
  return { all: 0, critical: 0, overdue: 0, today: 0, blocked: 0, unassigned: 0, mine: 0, viewMine: 0, otherCount: 0, moduleCounts: {} }
}

function emptyFilterOptions(): OperationalQueueResult["filterOptions"] {
  return { modules: [], worksites: [], statuses: [] }
}

function hasPermission(session: Session, permission: string) {
  return session.user.permissions.includes(permission)
}

function scopeCondition(scope: WorksiteScope, column: AnyPgColumn) {
  if (scope.mode === "all") return undefined
  if (scope.mode === "none" || scope.ids.length === 0) return sql`false`
  return inArray(column, scope.ids)
}

function normalizePriority(value: string | null | undefined): WorkPriority {
  if (value === "critical" || value === "alta") return "critical"
  if (value === "high") return "high"
  if (value === "medium" || value === "media") return "normal"
  if (value === "low" || value === "baja") return "low"
  return "normal"
}

function startOfChileDay(now = new Date()) {
  return CHILE_DATE_FORMATTER.format(now)
}

/**
 * Último día (`YYYY-MM-DD`) de la ventana de «el mandato del comité vence pronto»: 60 días corridos
 * desde HOY en Chile. PAN-14: era `NOW() + INTERVAL '60 days'` en SQL, que toma el día del reloj UTC de
 * la sesión de Postgres; entre las 20:00 y la medianoche chilena el umbral se corría un día.
 */
export function mandateExpiryHorizon(now = new Date()) {
  return addDaysToPlainDate(startOfChileDay(now), 60)
}

function itemId(sourceType: string, sourceId: string, actionKey: string) {
  return `${sourceType}:${sourceId}:${actionKey}`
}

/** Construye la misma proyección que usa la cola para mostrar una etapa en su origen. */
export function buildOperationalWorkItem(base: OperationalWorkItemBase): OperationalWorkItem {
  return {
    ...base,
    id: itemId(base.sourceType, base.sourceId, base.actionKey),
    // Las vistas de origen no proyectan el responsable nativo; la cola sí.
    assignee: null,
  }
}

/**
 * Lee una única etapa desde su entidad origen. Evita reconstruir la cola
 * transversal cuando un detalle sólo necesita mostrar la etapa vigente.
 */
export async function getOperationalDetailWorkItem(
  session: Session,
  source: OperationalDetailSource,
): Promise<OperationalWorkItem | null> {
  const scope = resolveWorksiteScope(session)
  if (scope.mode === "none") return null

  if (source.sourceType === "purchase_request") {
    const canViewOwn = hasPermission(session, "requests:view_own")
    const canViewAll = hasPermission(session, "requests:view_all")
    if (!canViewOwn && !canViewAll) return null

    const [request] = await db
      .select({
        id: purchaseRequests.id,
        code: purchaseRequests.code,
        requesterId: purchaseRequests.requesterId,
        worksiteId: purchaseRequests.worksiteId,
        worksiteName: worksites.name,
        status: purchaseRequests.status,
        urgency: purchaseRequests.urgency,
        requiredDate: purchaseRequests.requiredDate,
        createdAt: purchaseRequests.createdAt,
        submittedAt: purchaseRequests.submittedAt,
      })
      .from(purchaseRequests)
      .innerJoin(worksites, eq(purchaseRequests.worksiteId, worksites.id))
      .where(and(
        eq(purchaseRequests.id, source.sourceId),
        scopeCondition(scope, purchaseRequests.worksiteId),
        inArray(purchaseRequests.status, ["draft", "submitted", "in_review", "partially_approved", "approved", "in_purchasing"]),
      ))
      .limit(1)

    if (!request || (!canViewAll && request.requesterId !== session.user.id)) return null
    const actionKey = request.status === "draft" ? "complete" : "follow_up"
    return buildOperationalWorkItem({
      sourceType: "purchase_request",
      sourceId: request.id,
      actionKey,
      module: "solicitudes",
      code: request.code,
      title: request.code,
      // La faena va en `worksiteName`; repetirla acá la duplicaba en cada fila (I-07).
      subtitle: "",
      worksiteId: request.worksiteId,
      worksiteName: request.worksiteName,
      status: request.status,
      statusLabel: requestStatusLabel(request.status),
      priority: normalizePriority(request.urgency),
      blocked: false,
      createdAt: request.submittedAt ?? request.createdAt,
      sourceDueAt: request.requiredDate ?? null,
      href: `/solicitudes/${request.id}`,
      ctaLabel: actionKey === "complete" ? "Completar solicitud" : "Revisar solicitud",
    })
  }

  const [order] = await db
    .select({
      id: purchaseOrders.id,
      code: purchaseOrders.code,
      worksiteId: purchaseOrders.worksiteId,
      worksiteName: worksites.name,
      supplierName: suppliers.name,
      status: purchaseOrders.status,
      invoiceReconciliationStatus: purchaseOrders.invoiceReconciliationStatus,
      deliveryMode: purchaseOrders.deliveryMode,
      estimatedDelivery: purchaseOrders.estimatedDelivery,
      createdAt: purchaseOrders.createdAt,
      issuedAt: purchaseOrders.issuedAt,
      sentAt: purchaseOrders.sentAt,
      invoiceNeedsWork: sql<boolean>`${orderNeedsInvoiceWork}`,
      // F45: qué llega, para titular «Recibir casco blanco y 2 ítems más en faena» como la rama SQL de la cola.
      linesToReceive: sql<string | null>`${orderLinesToReceiveLabelSql}`,
    })
    .from(purchaseOrders)
    .innerJoin(worksites, eq(purchaseOrders.worksiteId, worksites.id))
    .innerJoin(suppliers, eq(purchaseOrders.supplierId, suppliers.id))
    .where(and(
      eq(purchaseOrders.id, source.sourceId),
      scopeCondition(scope, purchaseOrders.worksiteId),
    ))
    .limit(1)

  if (!order) return null

  // La factura es el último escalón: mientras quede algo por recibir, recibir
  // manda. La proyección evita reimplementar el conciliador en esta lectura.
  const invoicePending = hasPermission(session, "purchasing:send_order") && order.invoiceNeedsWork

  // Misma regla que la rama SQL `receive_worksite` (ver `liveGuideIdSql`): con
  // una guía viva la faena se recibe por la guía, no por el formulario.
  const directFaena = order.deliveryMode === "directo_faena"
  const faenaPending = orderAwaitsFaenaReceipt(order)
  const liveGuides = faenaPending && !directFaena
    ? await db
        .select({ id: dispatchGuides.id, status: dispatchGuides.status })
        .from(dispatchGuides)
        .where(and(
          eq(dispatchGuides.purchaseOrderId, order.id),
          inArray(dispatchGuides.status, [...LIVE_GUIDE_STATUSES]),
        ))
        .orderBy(asc(dispatchGuides.createdAt), asc(dispatchGuides.id))
    : []
  const guideToConfirm = liveGuides.find((guide) => guide.status !== "draft")
  const guideToDispatch = liveGuides.find((guide) => guide.status === "draft")
  const faenaStage = !faenaPending
    ? null
    : liveGuides.length === 0
      ? hasPermission(session, "receiving:register_faena")
        ? { actionKey: "receive_worksite" as const, module: "recepciones" as const, statusLabel: "Pendiente de faena", title: `Recibir ${order.linesToReceive ?? order.code} en faena`, ctaLabel: "Registrar recepción", createdAt: order.sentAt ?? order.createdAt, href: `/recepcion/nueva?oc=${order.id}` }
        : null
      : guideToConfirm && hasPermission(session, "warehouse:receive_guide")
        ? { actionKey: "receive_worksite" as const, module: "recepciones" as const, statusLabel: "Pendiente de faena", title: `Recibir ${order.linesToReceive ?? order.code} en faena`, ctaLabel: GUIDE_CTA_CONFIRM_ARRIVAL, createdAt: order.sentAt ?? order.createdAt, href: `/bodega/guias/${guideToConfirm.id}` }
        : guideToDispatch && hasPermission(session, "warehouse:dispatch_guide")
          ? { actionKey: "dispatch_guide" as const, module: "recepciones" as const, statusLabel: "Guía en borrador", title: `Despachar ${order.code} a faena`, ctaLabel: GUIDE_CTA_COMPLETE_DISPATCH, createdAt: order.sentAt ?? order.createdAt, href: `/bodega/guias/${guideToDispatch.id}` }
          : null

  const stage = order.status === "draft" && hasPermission(session, "purchasing:send_order")
    ? { actionKey: "issue" as const, module: "compras" as const, statusLabel: "OC en borrador", title: `Emitir OC ${order.code}`, ctaLabel: "Emitir OC", createdAt: order.createdAt }
    : orderAwaitsOfficeArrival(order) && hasPermission(session, "receiving:register_office")
        // El href de las etapas de recepción es el formulario, no la OC: quien
        // recibe puede no tener `purchasing:view` (roles de faena), y la rama SQL
        // de la cola ya apuntaba aquí — el detalle mandaba a /compras y por eso
        // el mismo pendiente llevaba a /forbidden al abrirlo.
        ? { actionKey: "receive_office" as const, module: "recepciones" as const, statusLabel: "Recepción en oficina", title: `Registrar llegada de ${order.code}`, ctaLabel: "Registrar llegada", createdAt: order.sentAt ?? order.createdAt, href: `/recepcion/nueva?oc=${order.id}` }
        : faenaStage
          ? faenaStage
          : invoicePending
            ? order.invoiceReconciliationStatus === "needs_review"
              ? { actionKey: "invoice" as const, module: "compras" as const, statusLabel: "Conciliación pendiente", title: `Revisar conciliación de ${order.code}`, ctaLabel: "Revisar conciliación", createdAt: order.sentAt ?? order.createdAt, href: `/compras/${order.id}?tab=facturacion` }
              : order.invoiceReconciliationStatus === "partially_invoiced"
                ? { actionKey: "invoice" as const, module: "compras" as const, statusLabel: "Facturación parcial", title: `Completar facturación de ${order.code}`, ctaLabel: "Completar facturación", createdAt: order.sentAt ?? order.createdAt, href: `/compras/${order.id}?tab=facturacion` }
              : { actionKey: "invoice" as const, module: "compras" as const, statusLabel: "Sin factura", title: `Adjuntar factura de ${order.code}`, ctaLabel: "Adjuntar factura", createdAt: order.sentAt ?? order.createdAt, href: `/compras/${order.id}?tab=facturacion` }
            : null

  if (!stage) return null
  return buildOperationalWorkItem({
    sourceType: "purchase_order",
    sourceId: order.id,
    actionKey: stage.actionKey,
    module: stage.module,
    code: order.code,
    title: stage.title,
    // Proveedor, igual que la rama SQL: la faena ya viaja en `worksiteName` (I-07).
    subtitle: order.supplierName,
    worksiteId: order.worksiteId,
    worksiteName: order.worksiteName,
    status: order.status,
    statusLabel: stage.statusLabel,
    priority: "normal",
    blocked: false,
    createdAt: stage.createdAt,
    sourceDueAt: order.estimatedDelivery ?? null,
    href: ("href" in stage && stage.href) || `/compras/${order.id}`,
    ctaLabel: stage.ctaLabel,
  })
}

const PRIORITY_RANK: Record<WorkPriority, number> = { critical: 0, high: 1, normal: 2, low: 3 }

function compareItems(left: OperationalWorkItem, right: OperationalWorkItem, sort: OperationalSort) {
  if (sort === "priority") {
    const rank = PRIORITY_RANK[left.priority] - PRIORITY_RANK[right.priority]
    if (rank !== 0) return rank
    const leftDue = left.sourceDueAt ?? "9999-12-31"
    const rightDue = right.sourceDueAt ?? "9999-12-31"
    if (leftDue !== rightDue) return leftDue.localeCompare(rightDue)
  }
  if (sort === "due") {
    const leftDue = left.sourceDueAt ?? "9999-12-31"
    const rightDue = right.sourceDueAt ?? "9999-12-31"
    if (leftDue !== rightDue) return leftDue.localeCompare(rightDue)
    // Entre las que vencen el mismo día —y, sobre todo, entre las que no tienen fecha— manda la prioridad antes que la antigüedad:
    // una solicitud de un equipo detenido nace sin fecha requerida (F15) y sin esto quedaba detrás de toda tarea de rutina.
    const rank = PRIORITY_RANK[left.priority] - PRIORITY_RANK[right.priority]
    if (rank !== 0) return rank
  }
  const compareCreated = left.createdAt.localeCompare(right.createdAt)
  if (sort === "newest") return -compareCreated || left.id.localeCompare(right.id)
  return compareCreated || left.id.localeCompare(right.id)
}

function sortItems(items: OperationalWorkItem[], sort: OperationalSort) {
  return [...items].sort((left, right) => compareItems(left, right, sort))
}

type QueueCursor = Pick<OperationalWorkItem, "id" | "priority" | "sourceDueAt" | "createdAt"> & {
  version: 1
  sort: OperationalSort
}

function decodeCursor(cursor: string | undefined): QueueCursor | null {
  if (!cursor) return null
  try {
    const parsed: unknown = JSON.parse(Buffer.from(cursor, "base64url").toString("utf8"))
    if (!parsed || typeof parsed !== "object") return null
    const value = parsed as Partial<QueueCursor>
    if (
      value.version !== 1
      || !value.id
      || !value.priority
      || !value.createdAt
      || !value.sort
      || !["priority", "due", "oldest", "newest"].includes(value.sort)
    ) return null
    return {
      version: 1,
      id: value.id,
      priority: value.priority,
      sourceDueAt: value.sourceDueAt ?? null,
      createdAt: value.createdAt,
      sort: value.sort,
    } as QueueCursor
  } catch { return null }
}

function encodeCursor(item: OperationalWorkItem, sort: OperationalSort) {
  const value: QueueCursor = {
    version: 1,
    sort,
    id: item.id,
    priority: item.priority,
    sourceDueAt: item.sourceDueAt,
    createdAt: item.createdAt,
  }
  return Buffer.from(JSON.stringify(value)).toString("base64url")
}

function compareItemToCursor(item: OperationalWorkItem, cursor: QueueCursor, sort: OperationalSort) {
  // Reconstituimos sólo las claves que participan en el orden, conservando el
  // resto del ítem como soporte de tipo. No dependemos de que el registro de la
  // página previa siga presente en una nueva consulta.
  const cursorItem: OperationalWorkItem = {
    ...item,
    id: cursor.id,
    priority: cursor.priority,
    sourceDueAt: cursor.sourceDueAt,
    createdAt: cursor.createdAt,
  }
  return compareItems(item, cursorItem, sort)
}

/** Página estable para una lista ya autorizada y ordenada en servidor. */
export function paginateOperationalWorkItems(
  items: OperationalWorkItem[],
  input: Pick<OperationalQueueFilters, "cursor" | "limit" | "sort">,
) {
  const sort = input.sort ?? DEFAULT_QUEUE_SORT
  const limit = Math.max(1, Math.min(input.limit ?? DEFAULT_PAGE_SIZE, MAX_PAGE_SIZE))
  const sorted = sortItems(items, sort)
  const cursor = decodeCursor(input.cursor)
  // El cursor conserva las claves de orden, por lo que sigue funcionando si
  // la tarea de la página anterior se resuelve entre dos navegaciones.
  const afterCursor = cursor?.sort === sort
    ? sorted.filter((item) => compareItemToCursor(item, cursor, sort) > 0)
    : sorted
  const page = afterCursor.slice(0, limit)
  return {
    items: page,
    nextCursor: page.length < afterCursor.length ? encodeCursor(page.at(-1)!, sort) : null,
  }
}

/**
 * Proyección SQL única de las etapas operacionales. El `UNION ALL` mantiene la
 * autorización y la faena dentro de cada fuente, para que filtros, conteos y
 * cursor se ejecuten antes de transferir filas al proceso de Next.
 */
export type OperationalSourceBranch = {
  module: OperationalModule
  query: SQL
}

/** Estados de una CAPA que todavía deben trabajo. Único lugar donde se declara. */
const CAPA_OPEN_STATUSES = ["pending", "in_progress", "pending_verification", "reopened"]

/**
 * Estados de inspección que le tocan a ESTE usuario (A-06).
 *
 * Único lugar donde se declara: la fuente de la cola y el contador del badge lo
 * consumen igual. Cuando divergen, el rail dice 7 y la lista muestra 2 — que es
 * exactamente la clase de desajuste que este archivo ya sufrió en otro módulo.
 */
export function inspectionQueueStatuses(session: Session): string[] {
  const statuses: string[] = []
  if (hasPermission(session, "prevention:inspections:execute")) statuses.push("planned", "in_progress")
  if (hasPermission(session, "prevention:inspections:review")) statuses.push("completed")
  return statuses
}

/**
 * Fuente de acciones correctivas para la cola. Las dos ramas —PDTP y CAPA—
 * leen la misma tabla `prevention_capa_actions` y se reparten el universo por
 * `origin`, así que ninguna acción aparece dos veces (D11, 2026-08-12). Sólo
 * cambian el módulo bajo el que se filtra y la pantalla a la que llevan, para
 * que quien gestiona la acción desde el PDTP no aterrice en un módulo cuyo
 * permiso no tiene.
 */
function capaQueueSource(
  session: Session,
  inScope: (column: AnyPgColumn) => SQL,
  opts: { module: OperationalModule; origin: SQL; title: (verb: SQL) => SQL; href: SQL; holdsComplete: boolean; holdsManage: boolean; ownerUserId?: string },
): SQL {
  const capa = preventionCapaActions
  const permissions = session.user.permissions
  const me = session.user.id
  // IC-4 (F70): la fila dice el verbo del paso que sigue (`capaNextStep`, la misma tabla que el botón y que
  // `assertCapaTransition`) y existe sólo para quien puede darlo. Quien ejecuta sin gestionar (jefe de terreno) ve
  // únicamente las acciones que tiene asignadas; en proceso, el responsable o, sin responsable, quien gestiona.
  const verbs = CAPA_OPEN_STATUSES.concat("verified").flatMap((status) => {
    const step = capaNextStep(status)
    return step ? [sql`WHEN ${status} THEN ${step.verb}::text`] : []
  })
  const verb = sql`(CASE ${capa.status} ${sql.join(verbs, sql` `)} ELSE 'Gestionar' END)`
  const mine = sql`${capa.responsibleUserId} = ${me}`
  const canVerify = permissions.includes("prevention:capa:verify")
  const canClose = permissions.includes("prevention:capa:close")
  const canOverride = permissions.includes("prevention:capa:override_segregation")
  const stepAllowed = sql`(
    (${capa.status} IN ('pending', 'reopened') AND ${opts.holdsComplete} AND (${opts.holdsManage} OR ${mine}))
    OR (${capa.status} = 'in_progress' AND ${opts.holdsComplete} AND (${mine} OR (${capa.responsibleUserId} IS NULL AND ${opts.holdsManage})))
    OR (${capa.status} = 'pending_verification' AND ${canVerify} AND (
      ${capa.sourceType} = 'ppa' OR ${canOverride}
      OR (${capa.createdByUserId} IS DISTINCT FROM ${me} AND ${capa.responsibleUserId} IS DISTINCT FROM ${me}
        AND ${capa.completedByUserId} IS DISTINCT FROM ${me})))
    -- Verificar ≠ cerrar (AR-7): quien verificó no ve «Cerrar» de su propia acción (el servidor se lo negaría), salvo excepción.
    -- Una de PPA no tiene «Cerrar» aquí: la cierra el PPA y el motor genérico la rechaza (assertNotPpaDriven).
    OR (${capa.status} = 'verified' AND ${canClose} AND ${capa.sourceType} <> 'ppa' AND (
      ${canOverride} OR ${capa.verifiedByUserId} IS DISTINCT FROM ${me}))
  )`
  return sql`
    SELECT 'capa'::text AS source_type, ${capa.id} AS source_id, 'advance'::text AS action_key,
      ${opts.module}::text AS module, ${capa.code} AS code, ${opts.title(verb)} AS title,
      ''::text AS subtitle, ${capa.worksiteId} AS worksite_id, ${worksites.name} AS worksite_name,
      ${capa.status} AS status,
      -- Espejo de CAPA_STATUS_LABELS (lib/prevention/capa.ts): el REPLACE
      -- anterior mostraba "in progress" en inglés en la cola (UI/UX 2026-08-05, C2).
      CASE ${capa.status}
        WHEN 'pending' THEN 'Pendiente' WHEN 'in_progress' THEN 'En proceso'
        WHEN 'pending_verification' THEN 'Pendiente de verificación' WHEN 'verified' THEN 'Verificada'
        WHEN 'closed' THEN 'Cerrada' WHEN 'reopened' THEN 'Reabierta' WHEN 'cancelled' THEN 'Cancelada'
        ELSE REPLACE(${capa.status}, '_', ' ') END AS status_label,
      CASE ${capa.priority} WHEN 'critical' THEN 'critical' WHEN 'high' THEN 'high' WHEN 'alta' THEN 'critical' WHEN 'low' THEN 'low' WHEN 'baja' THEN 'low' ELSE 'normal' END AS priority,
      (${capa.reconciliationStatus} <> 'reconciled') AS blocked, ${capa.createdAt}::text AS created_at,
      LEFT(${capa.targetDate}::text, 10) AS source_due_at, ${capa.responsibleUserId} AS native_assignee_user_id,
      (SELECT ${users.name} FROM ${users} WHERE ${users.id} = ${capa.responsibleUserId} LIMIT 1) AS native_assignee_name,
      ${opts.href} AS href, ${verb} AS cta_label
    FROM ${capa}
    INNER JOIN ${worksites} ON ${worksites.id} = ${capa.worksiteId}
    WHERE ${inScope(capa.worksiteId)}
      AND ${opts.origin}
      AND ${opts.ownerUserId ? sql`${capa.responsibleUserId} = ${opts.ownerUserId}` : sql`true`}
      AND ${stepAllowed}
  `
}

/**
 * Cada fuente conserva su identidad para poder diagnosticar una caída aislada.
 * En la ruta normal se vuelven a unir en una única consulta global; las probes
 * individuales sólo se ejecutan si esa consulta falla.
 */
function operationalSourceBranches(session: Session, scope: WorksiteScope): OperationalSourceBranch[] {
  const inScope = (column: AnyPgColumn) => scopeCondition(scope, column) ?? sql`true`
  const branches: OperationalSourceBranch[] = []
  const add = (module: OperationalModule, query: SQL) => branches.push({ module, query })
  const emptyAssignee = sql`NULL::text`

  // Una fila por solicitud y por acción (CQ-1, F65). La solicitud enviada ya no
  // aparece como «Revisar» a quien la envió: su tarea, si la hay, es terminar un
  // borrador propio. A quien aprueba le toca la fila `approve` de más abajo.
  //
  // El título nombra el primer ítem y resume el resto (antes era el código
  // pelado, repetido en el subtítulo). El LATERAL calcula conteo y primer nombre
  // en una pasada: la versión con subconsultas correlacionadas repetía el mismo
  // COUNT hasta cuatro veces por fila para concordar los plurales.
  const requestItems = sql`
    LEFT JOIN LATERAL (
      SELECT COUNT(*)::int AS item_count,
        (ARRAY_AGG(COALESCE(prod.name, pri.product_name_free, 'ítem sin nombre')
          ORDER BY pri.sort_order, pri.created_at, pri.id))[1] AS first_name
      FROM ${purchaseRequestItems} pri
      LEFT JOIN ${products} prod ON prod.id = pri.product_id
      WHERE pri.request_id = ${purchaseRequests.id}
    ) items ON true
  `
  const requestTitle = (verb: string) => sql`CASE
    WHEN COALESCE(items.item_count, 0) = 0 THEN CONCAT(${verb}::text, ' ', ${purchaseRequests.code}, ' (sin ítems)')
    WHEN items.item_count = 1 THEN CONCAT(${verb}::text, ' ', items.first_name)
    ELSE CONCAT(${verb}::text, ' ', items.first_name, ' y ', items.item_count - 1,
      ' ítem', CASE WHEN items.item_count = 2 THEN '' ELSE 's' END, ' más')
  END`
  // Columnas comunes de las filas por solicitud, en el orden posicional de la unión: la faena va
  // antes del estado y el resto (prioridad, fechas, sin responsable nominal) después.
  const requestWorksite = sql`${purchaseRequests.worksiteId} AS worksite_id, ${worksites.name} AS worksite_name`
  const requestCommon = sql`
    CASE ${purchaseRequests.urgency} WHEN 'critical' THEN 'critical' WHEN 'high' THEN 'high' ELSE 'normal' END AS priority,
    false AS blocked,
    COALESCE(${purchaseRequests.submittedAt}, ${purchaseRequests.createdAt}::text) AS created_at,
    LEFT(${purchaseRequests.requiredDate}::text, 10) AS source_due_at,
    ${emptyAssignee} AS native_assignee_user_id, ${emptyAssignee} AS native_assignee_name`

  // El borrador se completa con el permiso de SU tipo de solicitud, no con uno genérico.
  const canSubmitDraft = (permission: string) => session.user.permissions.includes(permission)
  const draftTypeAllowed = sql`(
    (${purchaseRequests.requestType} = 'repuestos' AND ${canSubmitDraft("repuestos:submit")})
    OR (${purchaseRequests.requestType} = 'servicios' AND ${canSubmitDraft("servicios:submit")})
    OR (${purchaseRequests.requestType} NOT IN ('repuestos', 'servicios') AND ${canSubmitDraft("requests:create")})
  )`
  if (canActOnQueueSource(session.user.permissions, "solicitud_borrador")) add("solicitudes", sql`
    SELECT 'purchase_request'::text AS source_type, ${purchaseRequests.id} AS source_id, 'complete'::text AS action_key,
      'solicitudes'::text AS module, ${purchaseRequests.code} AS code, ${requestTitle("Completar")} AS title,
      ''::text AS subtitle, ${requestWorksite}, ${purchaseRequests.status} AS status, 'Borrador'::text AS status_label,
      ${requestCommon},
      CONCAT('/solicitudes/', ${purchaseRequests.id}) AS href, 'Completar solicitud'::text AS cta_label
    FROM ${purchaseRequests}
    INNER JOIN ${worksites} ON ${worksites.id} = ${purchaseRequests.worksiteId}
    ${requestItems}
    WHERE ${inScope(purchaseRequests.worksiteId)}
      AND ${purchaseRequests.requesterId} = ${session.user.id}
      AND ${purchaseRequests.status} = 'draft'
      AND ${draftTypeAllowed}
  `)

  const itemTitle = sql`COALESCE(${products.name}, ${purchaseRequestItems.productNameFree}, 'Ítem solicitado')`
  const itemPriority = sql`CASE COALESCE(${purchaseRequestItems.urgency}, ${purchaseRequests.urgency}) WHEN 'critical' THEN 'critical' WHEN 'high' THEN 'high' ELSE 'normal' END`
  const itemDue = sql`COALESCE(${purchaseRequestItems.requiredDate}, ${purchaseRequests.requiredDate})`
  // Dos ítems del mismo producto en una misma solicitud (dos tallas del mismo
  // guante) producían dos filas de texto idéntico, y desde la cola no había
  // forma de saber si era data duplicada o trabajo real. La cantidad y los
  // atributos que los distinguen van al subtítulo — y de paso quedan
  // buscables, porque el filtro de texto ya barre `subtitle`.
  const itemQuantity = sql`CASE
    WHEN ${purchaseRequestItems.quantity}::numeric = TRUNC(${purchaseRequestItems.quantity}::numeric)
      THEN TRUNC(${purchaseRequestItems.quantity}::numeric)::text
    ELSE ${purchaseRequestItems.quantity}::numeric::text END`
  const itemAttributes = sql`(
    SELECT STRING_AGG(CONCAT(attr.attribute_name, ' ', attr.value), ' · ' ORDER BY attr.attribute_name)
    FROM ${requestItemAttributes} attr
    WHERE attr.request_item_id = ${purchaseRequestItems.id}
  )`
  const itemSubtitle = sql`CONCAT_WS(' · ',
    CONCAT(${itemQuantity}, ' ', ${purchaseRequestItems.unitOfMeasure}),
    ${itemAttributes}
  )`
  // Una solicitud terminal (rechazada, cerrada o anulada) no genera trabajo
  // pendiente, por más que a alguno de sus ítems le haya quedado un estado
  // intermedio. Sin esta guarda la cola pedía "Entregar …" sobre una solicitud
  // ya cerrada (auditoría UI/UX 2026-07-29, A-13). Va en la base compartida
  // para que valga por igual en aprobaciones, compras y entregas.
  const itemBase = sql`
    FROM ${purchaseRequestItems}
    INNER JOIN ${purchaseRequests} ON ${purchaseRequests.id} = ${purchaseRequestItems.requestId}
    INNER JOIN ${worksites} ON ${worksites.id} = ${purchaseRequests.worksiteId}
    LEFT JOIN ${products} ON ${products.id} = ${purchaseRequestItems.productId}
    WHERE ${inScope(purchaseRequests.worksiteId)}
      AND ${notInArray(purchaseRequests.status, [...TERMINAL_REQUEST_STATUSES])}
  `

  // El predicado canónico de la cola de aprobaciones, el mismo que usan el badge
  // del rail y la página `/aprobaciones`. Sin él esta fuente ofrecía tareas que
  // la página descarta —repuestos y servicios se aprueban por cotizaciones, y la
  // solicitud debe estar enviada— y el CTA aterrizaba en una pantalla vacía
  // (auditoría UI/UX 2026-07-29, A-03). La faena la resuelve `inScope`, así que
  // el scope va neutro.
  const approvalScope = { isGlobal: true, worksiteIds: [] as string[] }

  // Una fila por solicitud (CQ-1): la página de destino decide por ítem, así que
  // diez ítems de una solicitud eran diez filas con el mismo destino.
  if (hasPermission(session, "approvals:approve")) add("aprobaciones", sql`
    SELECT 'purchase_request'::text AS source_type, ${purchaseRequests.id} AS source_id, 'approve'::text AS action_key,
      'aprobaciones'::text AS module, ${purchaseRequests.code} AS code, ${requestTitle("Aprobar")} AS title,
      ''::text AS subtitle, ${requestWorksite}, 'requested'::text AS status, 'Necesita aprobación'::text AS status_label,
      ${requestCommon},
      CONCAT('/aprobaciones?solicitud=', ${purchaseRequests.id}) AS href, 'Aprobar o rechazar'::text AS cta_label
    FROM ${purchaseRequests}
    INNER JOIN ${worksites} ON ${worksites.id} = ${purchaseRequests.worksiteId}
    ${requestItems}
    WHERE ${inScope(purchaseRequests.worksiteId)}
      AND ${approvalQueueFilter(approvalScope)}
  `)

  // UX-5: repuestos/servicios se aprueban seleccionando la cotización
  // ganadora (selectQuotation), no ítem a ítem — por eso quedan excluidos de
  // la fuente de arriba (approvalQueueFilter). Sin esta fuente, esa etapa no
  // aparecía en ninguna cola: la solicitud podía quedar varada sin que nadie
  // tuviera la tarea a la vista.
  for (const [requestType, permission] of [["repuestos", "repuestos:approve"], ["servicios", "servicios:approve"]] as const) {
    if (!hasPermission(session, permission)) continue
    // Bajo el umbral de repuestos (o por la vía rápida) la solicitud se envía sin
    // cotización: no hay ganadora que elegir, se aprueba directo. La fuente no
    // exige una fila de cotización, así que la solicitud ya estaba en la cola;
    // lo que cambia es la acción que se ofrece. Servicios conserva «al menos una
    // cotización» y no se aprueba sin ella.
    const withoutQuotation = requestType === "repuestos"
      ? sql`NOT EXISTS (
          SELECT 1 FROM ${repuestoQuotations}
          WHERE ${repuestoQuotations.requestId} = ${purchaseRequests.id} AND ${repuestoQuotations.status} = 'pending'
        )`
      : sql`false`
    add("aprobaciones", sql`
      SELECT 'purchase_request'::text AS source_type, ${purchaseRequests.id} AS source_id, 'select_quotation'::text AS action_key,
        'aprobaciones'::text AS module, ${purchaseRequests.code} AS code,
        CASE WHEN ${withoutQuotation} THEN CONCAT('Aprobar solicitud — ', ${purchaseRequests.code})
          ELSE CONCAT('Seleccionar cotización — ', ${purchaseRequests.code}) END AS title,
        ''::text AS subtitle, ${purchaseRequests.worksiteId} AS worksite_id,
        ${worksites.name} AS worksite_name, ${purchaseRequests.status} AS status,
        CASE WHEN ${withoutQuotation} THEN 'Esperando aprobación' ELSE 'Esperando cotización ganadora' END AS status_label,
        CASE ${purchaseRequests.urgency} WHEN 'critical' THEN 'critical' WHEN 'high' THEN 'high' ELSE 'normal' END AS priority,
        false AS blocked, COALESCE(${purchaseRequests.submittedAt}, ${purchaseRequests.createdAt}::text) AS created_at,
        LEFT(${purchaseRequests.requiredDate}::text, 10) AS source_due_at,
        ${emptyAssignee} AS native_assignee_user_id, ${emptyAssignee} AS native_assignee_name,
        CONCAT('/solicitudes/', ${purchaseRequests.id}) AS href,
        CASE WHEN ${withoutQuotation} THEN 'Aprobar solicitud' ELSE 'Seleccionar cotización ganadora' END AS cta_label
      FROM ${purchaseRequests}
      INNER JOIN ${worksites} ON ${worksites.id} = ${purchaseRequests.worksiteId}
      WHERE ${inScope(purchaseRequests.worksiteId)}
        AND ${purchaseRequests.requestType} = ${requestType}
        AND ${purchaseRequests.status} IN ('submitted', 'in_review')
    `)
  }

  // Una fila por solicitud (F65), como Aprobar: Compras armaba una OC por solicitud y veía una fila por ítem,
  // cada una con un solo ítem preseleccionado. El LATERAL junta lo que esa solicitud aún tiene por comprar con
  // el predicado canónico de la cola de Compras (`pendingPurchaseWhere`: ítem aprobado, solicitud viva y sin
  // cobertura de una OC activa; sin él el CTA aterrizaba en «no hay nada pendiente»). La fila toma la prioridad
  // y el vencimiento más urgentes de sus ítems; el destino es `?solicitud=`, que preselecciona todos. La guarda
  // de solicitud terminal también va afuera: descarta la solicitud antes de calcular su LATERAL.
  if (hasPermission(session, "purchasing:create_order")) add("compras", sql`
    SELECT 'purchase_request'::text AS source_type, ${purchaseRequests.id} AS source_id, 'create_order'::text AS action_key,
      'compras'::text AS module, ${purchaseRequests.code} AS code,
      CASE WHEN buy.item_count = 1 THEN CONCAT('Comprar ', buy.first_name)
        ELSE CONCAT('Comprar ', buy.first_name, ' y ', buy.item_count - 1,
          ' ítem', CASE WHEN buy.item_count = 2 THEN '' ELSE 's' END, ' más') END AS title,
      -- Con varios ítems el título ya resume la solicitud; con uno, la cantidad y los atributos que
      -- distinguen la talla siguen a la vista (y buscables).
      CASE WHEN buy.item_count = 1 THEN buy.first_subtitle ELSE ''::text END AS subtitle,
      ${requestWorksite}, 'approved'::text AS status, 'Listo para comprar'::text AS status_label,
      CASE buy.priority_rank WHEN 0 THEN 'critical' WHEN 1 THEN 'high' ELSE 'normal' END AS priority,
      false AS blocked, buy.first_created_at AS created_at, LEFT(buy.earliest_due, 10) AS source_due_at,
      ${emptyAssignee} AS native_assignee_user_id, ${emptyAssignee} AS native_assignee_name,
      CONCAT('/compras/nueva?faena=', ${purchaseRequests.worksiteId}, '&solicitud=', ${purchaseRequests.id}) AS href,
      'Crear orden de compra'::text AS cta_label
    FROM ${purchaseRequests}
    INNER JOIN ${worksites} ON ${worksites.id} = ${purchaseRequests.worksiteId}
    INNER JOIN LATERAL (
      SELECT COUNT(*)::int AS item_count,
        (ARRAY_AGG(${itemTitle} ORDER BY ${purchaseRequestItems.sortOrder}, ${purchaseRequestItems.createdAt}, ${purchaseRequestItems.id}))[1] AS first_name,
        (ARRAY_AGG(${itemSubtitle} ORDER BY ${purchaseRequestItems.sortOrder}, ${purchaseRequestItems.createdAt}, ${purchaseRequestItems.id}))[1] AS first_subtitle,
        MIN(CASE ${itemPriority} WHEN 'critical' THEN 0 WHEN 'high' THEN 1 ELSE 2 END) AS priority_rank,
        MIN(${itemDue}) AS earliest_due,
        MIN(${purchaseRequestItems.createdAt}::text) AS first_created_at
      FROM ${purchaseRequestItems}
      LEFT JOIN ${products} ON ${products.id} = ${purchaseRequestItems.productId}
      WHERE ${pendingPurchaseWhere(eq(purchaseRequestItems.requestId, purchaseRequests.id))}
    ) buy ON buy.item_count > 0
    WHERE ${inScope(purchaseRequests.worksiteId)}
      AND ${notInArray(purchaseRequests.status, [...TERMINAL_REQUEST_STATUSES])}
  `)

  if (hasPermission(session, "deliveries:create")) add("entregas", sql`
    SELECT 'purchase_request_item'::text AS source_type, ${purchaseRequestItems.id} AS source_id, 'deliver'::text AS action_key,
      'entregas'::text AS module, ${purchaseRequests.code} AS code, CONCAT('Entregar ', ${itemTitle}) AS title,
      ${itemSubtitle} AS subtitle, ${purchaseRequests.worksiteId} AS worksite_id,
      ${worksites.name} AS worksite_name, ${purchaseRequestItems.status} AS status,
      CASE ${purchaseRequestItems.status}
        WHEN 'partially_received' THEN 'Recibido parcial'
        WHEN 'partially_delivered' THEN 'Entrega parcial'
        ELSE ${purchaseRequestItems.status} END AS status_label, ${itemPriority} AS priority, false AS blocked,
      ${purchaseRequestItems.createdAt}::text AS created_at, LEFT((${itemDue})::text, 10) AS source_due_at,
      ${emptyAssignee} AS native_assignee_user_id, ${emptyAssignee} AS native_assignee_name,
      -- /entregas sólo lista EPP de catálogo: un ítem no-EPP mandaba al usuario
      -- a una página que respondía "Sin EPP pendiente de entrega". Su despacho
      -- real vive en /bodega, así que la tarea apunta ahí.
      CASE WHEN ${products.isEpp} THEN
        CONCAT('/entregas?faena=', ${purchaseRequests.worksiteId}, '&item=', ${purchaseRequestItems.id})
      ELSE CONCAT('/bodega?faena=', ${purchaseRequests.worksiteId}) END AS href,
      CASE WHEN ${products.isEpp} THEN 'Registrar entrega' ELSE 'Despachar desde bodega' END::text AS cta_label
    ${itemBase} AND ${purchaseRequestItems.status} IN ('partially_received', 'partially_delivered')
      -- Un repuesto no se entrega ni se despacha a un trabajador (ADR mantención 0001): ahora que tiene
      -- stock por faena, su saldo no genera la tarea «Entregar».
      AND ${products.isSparePart} IS NOT TRUE
      AND EXISTS (
        SELECT 1 FROM ${worksiteStock}
        WHERE ${worksiteStock.productId} = ${purchaseRequestItems.productId}
          AND ${worksiteStock.worksiteId} = ${purchaseRequests.worksiteId}
          AND ${worksiteStock.quantity} > 0
      )
  `)

  const orderBase = sql`
    FROM ${purchaseOrders}
    INNER JOIN ${worksites} ON ${worksites.id} = ${purchaseOrders.worksiteId}
    INNER JOIN ${suppliers} ON ${suppliers.id} = ${purchaseOrders.supplierId}
    WHERE ${inScope(purchaseOrders.worksiteId)}
  `
  const orderFields = (actionKey: string, module: OperationalModule, title: SQL, statusLabel: string, href: SQL, ctaLabel: string, createdAt: SQL): SQL => sql`
    'purchase_order'::text AS source_type, ${purchaseOrders.id} AS source_id, ${actionKey}::text AS action_key,
    ${module}::text AS module, ${purchaseOrders.code} AS code, ${title} AS title,
    ${suppliers.name} AS subtitle, ${purchaseOrders.worksiteId} AS worksite_id,
    ${worksites.name} AS worksite_name, ${purchaseOrders.status} AS status, ${statusLabel}::text AS status_label,
    'normal'::text AS priority, false AS blocked, ${createdAt} AS created_at, LEFT(${purchaseOrders.estimatedDelivery}::text, 10) AS source_due_at,
    ${emptyAssignee} AS native_assignee_user_id, ${emptyAssignee} AS native_assignee_name,
    ${href} AS href, ${ctaLabel}::text AS cta_label
  `
  if (hasPermission(session, "purchasing:send_order")) add("compras", sql`
    SELECT ${orderFields('issue', 'compras', sql`CONCAT('Emitir OC ', ${purchaseOrders.code})`, 'OC en borrador', sql`CONCAT('/compras/', ${purchaseOrders.id})`, 'Emitir OC', sql`${purchaseOrders.createdAt}::text`)}
    ${orderBase} AND ${purchaseOrders.status} = 'draft'
  `)
  if (hasPermission(session, "receiving:register_office")) add("recepciones", sql`
    SELECT ${orderFields('receive_office', 'recepciones', sql`CONCAT('Registrar llegada de ', ${purchaseOrders.code})`, 'Recepción en oficina', sql`CONCAT('/recepcion/nueva?oc=', ${purchaseOrders.id})`, 'Registrar llegada', sql`COALESCE(${purchaseOrders.sentAt}, ${purchaseOrders.createdAt}::text)`)}
    ${orderBase} AND ${orderAwaitsOfficeArrivalSql}
  `)
  if (hasPermission(session, "receiving:register_faena")) add("recepciones", sql`
    SELECT ${orderFields('receive_worksite', 'recepciones', receiveInWorksiteTitleSql(sql`${purchaseOrders.code}`), 'Pendiente de faena', sql`CONCAT('/recepcion/nueva?oc=', ${purchaseOrders.id})`, 'Registrar recepción', sql`COALESCE(${purchaseOrders.sentAt}, ${purchaseOrders.createdAt}::text)`)}
    ${orderBase} AND ${orderAwaitsFaenaFormSql}
  `)
  // Con una guía viva el mismo pendiente se resuelve en la guía, y lo resuelve
  // quien puede hacer lo que ella pide: confirmar la llegada, o despacharla si
  // sigue en borrador. `actionKey` se conserva en la de faena: es la misma tarea
  // con otro destino, y las asignaciones de la cola se guardan por esa llave.
  if (hasPermission(session, "warehouse:receive_guide")) add("recepciones", sql`
    SELECT ${orderFields('receive_worksite', 'recepciones', receiveInWorksiteTitleSql(sql`${purchaseOrders.code}`), 'Pendiente de faena', sql`CONCAT('/bodega/guias/', ${liveGuideIdSql(GUIDE_STATUSES_TO_CONFIRM)})`, GUIDE_CTA_CONFIRM_ARRIVAL, sql`COALESCE(${purchaseOrders.sentAt}, ${purchaseOrders.createdAt}::text)`)}
    ${orderBase} AND ${orderAwaitsGuideConfirmSql}
  `)
  if (hasPermission(session, "warehouse:dispatch_guide")) add("recepciones", sql`
    SELECT ${orderFields('dispatch_guide', 'recepciones', sql`CONCAT('Despachar ', ${purchaseOrders.code}, ' a faena')`, 'Guía en borrador', sql`CONCAT('/bodega/guias/', ${liveGuideIdSql(["draft"])})`, GUIDE_CTA_COMPLETE_DISPATCH, sql`COALESCE(${purchaseOrders.sentAt}, ${purchaseOrders.createdAt}::text)`)}
    ${orderBase} AND ${orderAwaitsGuideDispatchSql}
  `)
  // Llegó mercadería y la OC sigue sin factura. Sin esta fuente nadie perseguía
  // el adjuntar. Una OC cerrada sólo reaparece si tiene diferencias pendientes.
  if (hasPermission(session, "purchasing:send_order")) add("compras", sql`
    SELECT ${orderFields('invoice', 'compras', sql`CONCAT('Adjuntar factura de ', ${purchaseOrders.code})`, 'Sin factura', sql`CONCAT('/compras/', ${purchaseOrders.id}, '?tab=facturacion')`, 'Adjuntar factura', sql`COALESCE(${purchaseOrders.sentAt}, ${purchaseOrders.createdAt}::text)`)}
    ${orderBase} AND ${inArray(purchaseOrders.status, INVOICE_DUE_ORDER_STATUSES)}
      AND ${purchaseOrders.invoiceReconciliationStatus} = 'no_invoices'
  `)
  if (hasPermission(session, "purchasing:send_order")) add("compras", sql`
    SELECT ${orderFields('invoice', 'compras', sql`CONCAT('Revisar conciliación de ', ${purchaseOrders.code})`, 'Conciliación pendiente', sql`CONCAT('/compras/', ${purchaseOrders.id}, '?tab=facturacion')`, 'Revisar conciliación', sql`COALESCE(${purchaseOrders.sentAt}, ${purchaseOrders.createdAt}::text)`)}
    ${orderBase} AND ${purchaseOrders.invoiceReconciliationStatus} = 'needs_review'
  `)
  if (hasPermission(session, "purchasing:send_order")) add("compras", sql`
    SELECT ${orderFields('invoice', 'compras', sql`CONCAT('Completar facturación de ', ${purchaseOrders.code})`, 'Facturación parcial', sql`CONCAT('/compras/', ${purchaseOrders.id}, '?tab=facturacion')`, 'Completar facturación', sql`COALESCE(${purchaseOrders.sentAt}, ${purchaseOrders.createdAt}::text)`)}
    ${orderBase} AND ${purchaseOrders.invoiceReconciliationStatus} = 'partially_invoiced'
      AND ${orderHasReceivedUninvoicedQuantity}
  `)

  /*
   * E2E-004 (auditoría 2026-09-14): la cola vigilaba la factura pero no el pago.
   *
   * El trabajo tributario que reconocía terminaba en el documento —recepción
   * sin factura, conciliación `needs_review`, facturación parcial—: una factura
   * conciliada y aprobada no generaba ningún pendiente, porque el pago vive en
   * el otro libro (`billing_invoices` con `direction = 'purchase'`, ver
   * `E2E-003`) y la cola no lo miraba. El circuito de compra quedaba
   * operacionalmente cerrado cuando el documento cuadraba, no cuando se pagaba.
   *
   * La fila nace del cruce que `E2E-003` ya definió —RUT del emisor + folio +
   * clase de documento— entre la factura de la OC y su gemela del libro de
   * facturación. Es el único puente que existe hoy, y trae dos cosas que el
   * libro de compras no tiene: vencimiento y estado de pago. La faena sale de
   * la OC, que es lo que permite que esta fila respete el scope como todas las
   * demás (`billing_invoices` no tiene faena).
   *
   * SÓLO VENCIDAS. Una factura dentro de plazo no es trabajo pendiente: es el
   * curso normal. Se emite cuando pasó el vencimiento y sigue sin saldarse.
   *
   * LO QUE NO SE INVENTA: si el documento no tiene gemelo en el libro de
   * facturación, su estado de pago sencillamente no se conoce, y esta fuente
   * calla en vez de afirmar que está impago. Cerrar ese hueco exige unificar
   * los dos libros, que es la decisión de producto que `E2E-003` dejó abierta.
   */
  if (canActOnQueueSource(session.user.permissions, "pago_compra")) add("compras", sql`
    SELECT 'purchase_order_invoice'::text AS source_type, ${purchaseOrderInvoices.id} AS source_id, 'pay'::text AS action_key,
      'compras'::text AS module, ${purchaseOrders.code} AS code,
      CONCAT('Pago vencido de la factura ', ${purchaseOrderInvoices.invoiceNumber}, ' de ', ${purchaseOrders.code}) AS title,
      ${suppliers.name} AS subtitle, ${purchaseOrders.worksiteId} AS worksite_id,
      ${worksites.name} AS worksite_name, ${billingInvoices.paymentStatus} AS status,
      CASE ${billingInvoices.paymentStatus}
        WHEN 'partial' THEN 'Pago parcial vencido'
        ELSE 'Factura vencida sin pago' END AS status_label,
      'high'::text AS priority, false AS blocked,
      ${purchaseOrderInvoices.uploadedAt}::text AS created_at,
      ${billingInvoices.dueDate} AS source_due_at,
      ${emptyAssignee} AS native_assignee_user_id, ${emptyAssignee} AS native_assignee_name,
      CONCAT('/facturacion/facturas/', ${billingInvoices.id}) AS href,
      'Revisar pago'::text AS cta_label
    FROM ${purchaseOrderInvoices}
    INNER JOIN ${purchaseOrders} ON ${purchaseOrders.id} = ${purchaseOrderInvoices.purchaseOrderId}
    INNER JOIN ${worksites} ON ${worksites.id} = ${purchaseOrders.worksiteId}
    INNER JOIN ${suppliers} ON ${suppliers.id} = ${purchaseOrders.supplierId}
    INNER JOIN ${billingInvoices} ON ${billingInvoices.direction} = 'purchase'
      -- Misma identidad tributaria normalizada que la comprobación cruzada de
      -- E2E-003: folio sin ceros ni serie, RUT sin puntos ni guion.
      AND nullif(regexp_replace(${purchaseOrderInvoices.invoiceNumber}, '[^0-9]', '', 'g'), '')::bigint = ${billingInvoices.folio}
      AND upper(regexp_replace(coalesce(${purchaseOrderInvoices.documentSupplierRut}, ''), '[^0-9kK]', '', 'g'))
        = upper(regexp_replace(${billingInvoices.issuerTaxId}, '[^0-9kK]', '', 'g'))
      AND (
        (${purchaseOrderInvoices.documentKind} = 'invoice' AND ${billingInvoices.docType} IN ('33', '34', '46', '56'))
        OR (${purchaseOrderInvoices.documentKind} = 'credit_note' AND ${billingInvoices.docType} = '61')
      )
    WHERE ${inScope(purchaseOrders.worksiteId)}
      -- Una factura anulada a cualquiera de los dos lados no debe nada.
      AND ${purchaseOrderInvoices.voidedAt} IS NULL
      AND ${billingInvoices.documentStatus} <> 'void'
      AND ${billingInvoices.paymentStatus} IN ('unpaid', 'partial')
      AND ${billingInvoices.dueDate} IS NOT NULL
      AND ${billingInvoices.dueDate} < ${startOfChileDay()}
  `)

  // PEND-001: la rama se abre para quien pueda hacer algo en ella, y cada fuente
  // de adentro vuelve a comprobar la suya: ejecutar el programa y gestionar sus
  // acciones correctivas son permisos distintos, en manos distintas.
  if (canActOnQueueSource(session.user.permissions, "pdtp") || canActOnQueueSource(session.user.permissions, "pdtp_capa")) {
    // Actividades programadas que le tocan a ESTE usuario (D1 + D3 del diseño
    // 2026-08-12). Hasta ahora la cola sólo traía obligaciones y acciones
    // correctivas: las 65 actividades `scheduled` del programa no producían
    // tarea en ninguna parte, y la planilla se la mostraba igual a todos, así
    // que un jefe de terreno tenía que buscar a ojo cuáles de las 87 filas
    // eran suyas.
    //
    // El dueño sale de `pdtp_responsible_catalog`, que ya mapeaba cada
    // responsable del programa a un rol RBAC pero sólo se usaba para dibujar
    // chips de colores. Si los roles del usuario no mapean a ningún slug, no
    // ve ninguna actividad — que es lo correcto para una cola de "qué debo yo".
    //
    // La ocurrencia es derivada (D2): misma regla que `deriveActivityStatus`
    // en lib/services/pdtp/period.ts — vencida si hay un mes anterior
    // planificado sin ejecutar, pendiente si es el mes en curso. Se emite una
    // fila por (actividad, faena) anclada al primer mes impago, no una por mes
    // vencido, para no inundar la cola con la misma deuda repetida.
    //
    // ponytail: el cierre sigue siendo compartido — cualquier ejecución saca
    // la actividad de la cola de todos sus responsables. El cierre por
    // responsable que pide D3 necesita resolver antes C5 (el motor de
    // acreditación crea ejecuciones sin dueño).
    if (session.user.roles.length > 0 && canActOnQueueSource(session.user.permissions, "pdtp")) {
      const chileNow = sql`(now() AT TIME ZONE 'America/Santiago')`
      // Día civil chileno: la vigencia de una asignación nominal es por fecha,
      // y medirla en UTC movería su entrada en vigor entre las 20:00 y la
      // medianoche — la fila cambiaría de dueño de noche.
      const chileToday = sql`(now() AT TIME ZONE 'America/Santiago')::date`
      const currentYear = sql`EXTRACT(YEAR FROM ${chileNow})::int`
      const currentMonth = sql`EXTRACT(MONTH FROM ${chileNow})::int`
      add("pdtp", sql`
        SELECT 'pdtp_activity'::text AS source_type,
          CONCAT(${pdtpActivities.id}, ':', ${worksites.id}) AS source_id,
          'execute'::text AS action_key, 'pdtp'::text AS module,
          CONCAT('N°', ${pdtpActivities.n}) AS code,
          LEFT(${pdtpActivities.activity}, 120) AS title,
          ${pdtpActivities.responsibleDisplay} AS subtitle,
          ${worksites.id} AS worksite_id, ${worksites.name} AS worksite_name,
          CASE WHEN impago.mes < ${currentMonth} THEN 'overdue' ELSE 'pending' END AS status,
          CASE WHEN impago.mes < ${currentMonth} THEN 'Vencida' ELSE 'Pendiente' END AS status_label,
          CASE WHEN impago.mes < ${currentMonth} THEN 'high' ELSE 'normal' END AS priority,
          false AS blocked,
          ${pdtpActivities.createdAt}::text AS created_at,
          TO_CHAR((make_date(${currentYear}, impago.mes, 1) + INTERVAL '1 month' - INTERVAL '1 day')::date, 'YYYY-MM-DD') AS source_due_at,
          asignado.user_id AS native_assignee_user_id, asignado.user_name AS native_assignee_name,
          -- D12: la cola avisa, el módulo de destino registra. El destino real
          -- lo decide resolvePdtpFulfillmentTarget, en TypeScript, después de
          -- que la consulta vuelve: depende del contrato anual
          -- (fulfillment-contract-2026.ts), que mapea cada número de actividad a
          -- su módulo, y eso no se puede expresar acá sin arrastrar el mapa al
          -- SQL. Estos dos valores son el fallback y sólo sobreviven si el
          -- resolutor no reconoce la fila.
          --
          -- Antes el CASE decidía acá y se declaraba espejo de esa función.
          -- Dejó de serlo cuando se escribió el contrato: la función mandaba la
          -- n=24 a Inspecciones y esta consulta seguía mandando a la planilla a
          -- todo lo que no fuera constancia. Un espejo que hay que recordar
          -- pulir termina sucio; ahora hay una sola fuente.
          CONCAT('/prevencion/pdtp/actividades?faena=', ${worksites.id}, '&vista=semana') AS href,
          'Registrar cumplimiento'::text AS cta_label
        FROM ${pdtpActivities}
        INNER JOIN ${pdtpPrograms} ON ${pdtpPrograms.id} = ${pdtpActivities.programId}
        -- Misma regla que resolveProgramWorksiteIds: sin membresía declarada el
        -- programa sólo aplica a todas las faenas cuando lo declara de forma
        -- explícita; con membresía, sólo a la intersección. Un INNER JOIN
        -- contra pdtp_program_worksites dejaría la cola muda mientras la
        -- planilla muestra todo, pero un alcance sin declarar debe quedar
        -- cerrado para no inventar cobertura operacional.
        INNER JOIN ${worksites} ON ${worksites.isActive} AND (
          (
            NOT EXISTS (
              SELECT 1 FROM ${pdtpProgramWorksites}
              WHERE ${pdtpProgramWorksites.programId} = ${pdtpPrograms.id} AND ${pdtpProgramWorksites.isActive}
            ) AND ${pdtpPrograms.appliesToAllWorksites}
          ) OR (
            EXISTS (
              SELECT 1 FROM ${pdtpProgramWorksites}
              WHERE ${pdtpProgramWorksites.programId} = ${pdtpPrograms.id} AND ${pdtpProgramWorksites.isActive}
                AND ${pdtpProgramWorksites.worksiteId} = ${worksites.id}
            )
          )
        )
        -- Asignación nominal por faena (Fase 5). Sólo trae AL USUARIO DE LA
        -- SESIÓN: la fila que se le muestra lleva su propio nombre, y el
        -- filtro de más abajo usa la presencia de esta fila como "esta tarea
        -- es mía con nombre y apellido". Traer a todos los asignados acá
        -- duplicaría la fila por cada persona de un turno.
        LEFT JOIN LATERAL (
          SELECT ${pdtpActivityWorksiteAssignees.userId} AS user_id, asignado_user.name AS user_name
          FROM ${pdtpActivityWorksiteAssignees}
          INNER JOIN ${users} AS asignado_user ON asignado_user.id = ${pdtpActivityWorksiteAssignees.userId}
          WHERE ${pdtpActivityWorksiteAssignees.activityId} = ${pdtpActivities.id}
            AND ${pdtpActivityWorksiteAssignees.worksiteId} = ${worksites.id}
            AND ${pdtpActivityWorksiteAssignees.userId} = ${session.user.id}
            AND ${pdtpActivityWorksiteAssignees.validFrom} <= ${chileToday}
            AND (${pdtpActivityWorksiteAssignees.validUntil} IS NULL OR ${pdtpActivityWorksiteAssignees.validUntil} >= ${chileToday})
          LIMIT 1
        ) asignado ON TRUE
        CROSS JOIN LATERAL (
          SELECT MIN(${pdtpActivitySchedule.month}) AS mes
          FROM ${pdtpActivitySchedule}
          WHERE ${pdtpActivitySchedule.activityId} = ${pdtpActivities.id}
            AND ${pdtpActivitySchedule.year} = ${currentYear}
            AND ${pdtpActivitySchedule.month} <= ${currentMonth}
            AND ${pdtpActivitySchedule.plannedQuantity} > 0
            -- El programa no es exigible antes de su semana de activación
            -- (isPdtpPeriodOnOrAfterActivation): sin esto la tarjeta dice
            -- "Vencida · enero" y el formulario no ofrece enero, así que la deuda
            -- no se puede saldar nunca. activatedAt nulo es un programa
            -- importado ya activo: sin filtro, mismo criterio que period.ts.
            AND (
              ${pdtpPrograms.activatedAt} IS NULL
              OR (${pdtpActivitySchedule.year}, ${pdtpActivitySchedule.month}, ${pdtpActivitySchedule.week})
                 >= (
                   EXTRACT(YEAR  FROM (${pdtpPrograms.activatedAt} AT TIME ZONE 'America/Santiago'))::int,
                   EXTRACT(MONTH FROM (${pdtpPrograms.activatedAt} AT TIME ZONE 'America/Santiago'))::int,
                   LEAST(4, CEIL(EXTRACT(DAY FROM (${pdtpPrograms.activatedAt} AT TIME ZONE 'America/Santiago'))::numeric / 7))::int
                 )
            )
            AND NOT EXISTS (
              SELECT 1 FROM ${pdtpExecutions}
              WHERE ${pdtpExecutions.activityId} = ${pdtpActivities.id}
                AND ${pdtpExecutions.worksiteId} = ${worksites.id}
                AND ${pdtpExecutions.year} = ${pdtpActivitySchedule.year}
                AND ${pdtpExecutions.month} = ${pdtpActivitySchedule.month}
                AND ${pdtpExecutions.executedQuantity} > 0
                AND ${pdtpExecutions.status} IN ('submitted', 'approved')
            )
            -- Desvíos por celda (Fase 3). Esta fuente NO pasa por
            -- loadProgramScheduleAndExecutions —arma su propio SQL para poder
            -- resolver el mes impago dentro del motor— así que la exclusión
            -- hay que escribirla acá, correlacionada a la MISMA celda
            -- (actividad × faena × año/mes/semana) y sólo para desvíos
            -- activos:
            --
            --  · not_applicable: esa semana dejó de exigirse.
            --  · reprogrammed:   el trabajo se movió; la deuda ya no está acá.
            --  · not_performed:  sigue debiéndose, pero con motivo declarado;
            --                    volver a pedirlo en la cola es ruido sobre
            --                    algo que el responsable ya respondió.
            --
            -- Limitación conocida y aceptada: la celda DESTINO de una
            -- reprogramación sólo produce tarea si además tiene su propia fila
            -- de planificación. El cálculo de cumplimiento sí la ve (la costura
            -- única la crea); esta cola no la inventa.
            AND NOT EXISTS (
              SELECT 1 FROM ${pdtpExecutionDeviations}
              WHERE ${pdtpExecutionDeviations.activityId} = ${pdtpActivities.id}
                AND ${pdtpExecutionDeviations.worksiteId} = ${worksites.id}
                AND ${pdtpExecutionDeviations.year} = ${pdtpActivitySchedule.year}
                AND ${pdtpExecutionDeviations.month} = ${pdtpActivitySchedule.month}
                AND ${pdtpExecutionDeviations.week} = ${pdtpActivitySchedule.week}
                AND ${pdtpExecutionDeviations.status} = 'active'
            )
        ) impago
        WHERE impago.mes IS NOT NULL
          AND ${pdtpPrograms.status} = 'active'
          AND ${pdtpPrograms.year} = ${currentYear}
          AND ${pdtpActivities.status} = 'active'
          AND ${pdtpActivities.scheduleMode} = 'scheduled'
          AND ${inScope(worksites.id)}
          AND NOT EXISTS (
            SELECT 1 FROM ${pdtpActivityWorksiteExclusions}
            WHERE ${pdtpActivityWorksiteExclusions.activityId} = ${pdtpActivities.id}
              AND ${pdtpActivityWorksiteExclusions.worksiteId} = ${worksites.id}
          )
          -- Visibilidad (Fase 5). El rol responsable es condición NECESARIA
          -- siempre; la asignación nominal sólo ACOTA dentro de él:
          --
          --  · SIN asignado nominal vigente: exactamente el criterio de antes
          --    —le toca a quien tenga el rol responsable (o el que opera por
          --    él, D21)—. Nada cambia para las 87 filas que nadie asignó.
          --  · CON asignado nominal vigente: la ve el asignado (los asignados,
          --    si son dos por turnos) y NADIE MÁS, ni siquiera otros del mismo
          --    rol. Es el punto de asignar, y es la parte delicada: una
          --    asignación equivocada deja la fila fuera de la vista de todos
          --    menos de una persona. Por eso la vista de actividades sigue
          --    mostrándolo todo, con el chip "Asignada a".
          --
          -- Que el rol quede FUERA del OR es deliberado y fue un defecto real:
          -- con la condición de rol anidada bajo la rama "sin asignado", una
          -- fila asignada se le mostraba al asignado aunque su rol no
          -- respondiera por la actividad. Asignar no es una llave que reparta
          -- trabajo: setPdtpActivityAssignees ya sólo acepta candidatos con
          -- el rol responsable (o ejecutores), y esta consulta lo vuelve a
          -- exigir en lectura para que un cambio de rol posterior —o una fila
          -- escrita por fuera del servicio— no amplíe la visibilidad.
          --
          -- Contrapartida aceptada: si la persona asignada pierde el rol, la
          -- fila deja de verse hasta que se corrija la asignación. La vista de
          -- actividades la sigue mostrando, y corregir la nómina es
          -- exactamente lo que corresponde hacer cuando alguien cambia de rol.
          AND EXISTS (
            SELECT 1 FROM jsonb_array_elements_text(${pdtpActivities.responsibleSlugs}) AS slug
            WHERE slug.value IN (
              -- El dueño puede ser el rol del responsable o el rol que opera la
              -- plataforma por él: los conductores y operadores son el
              -- responsable declarado de la N°25 y no tienen cuenta, así que sin
              -- operated_by_role_name esa actividad no producía tarea para
              -- nadie (D21).
              SELECT ${pdtpResponsibleCatalog.slug} FROM ${pdtpResponsibleCatalog}
              WHERE ${pdtpResponsibleCatalog.isActive}
                AND (
                  ${inArray(pdtpResponsibleCatalog.roleName, session.user.roles)}
                  OR ${inArray(pdtpResponsibleCatalog.operatedByRoleName, session.user.roles)}
                )
            )
          )
          AND (
            asignado.user_id IS NOT NULL
            OR NOT EXISTS (
              SELECT 1 FROM ${pdtpActivityWorksiteAssignees}
              WHERE ${pdtpActivityWorksiteAssignees.activityId} = ${pdtpActivities.id}
                AND ${pdtpActivityWorksiteAssignees.worksiteId} = ${worksites.id}
                AND ${pdtpActivityWorksiteAssignees.validFrom} <= ${chileToday}
                AND (${pdtpActivityWorksiteAssignees.validUntil} IS NULL OR ${pdtpActivityWorksiteAssignees.validUntil} >= ${chileToday})
            )
          )
      `)
    }
    // Las actividades configuradas con fecha/recurrencia y las obligaciones
    // comparten una proyección autorizada. Así `/pendientes` y los paneles de
    // los conectores no pueden divergir en permisos, asignaciones, estados ni
    // destinos contextuales.
    if (canActOnQueueSource(session.user.permissions, "pdtp")) {
      add("pdtp", pdtpExecutableInstancesQueueSql(session, scope))
    }
    // D11 (2026-08-12), Fase 0: la acción correctiva del PDTP se lee de CAPA,
    // igual que la rama `capa` de más abajo. Antes esta fuente leía el espejo
    // `pdtp_action_plan` y producía dos consecuencias:
    //
    //  1. La misma acción salía dos veces para quien tuviera los dos permisos.
    //  2. Mostraba el `estado` del espejo, que se congela cuando alguien avanza
    //     la acción desde `/prevencion/capa/[id]` — la sincronización PDTP→CAPA
    //     es unidireccional.
    //
    // No se apaga la rama, se reapunta: `jefe_terreno`, `admin_contrato` y
    // `supervisor_terreno` tienen `prevention:pdtp:view` y
    // `prevention:pdtp:action:manage` pero NO `prevention:capa:view`, así que
    // apagarla les borraría el trabajo. Las dos ramas se reparten el universo
    // por `source_type` para que ninguna acción aparezca dos veces.
    if (canActOnQueueSource(session.user.permissions, "pdtp_capa")) add("pdtp", capaQueueSource(session, inScope, {
      module: "pdtp",
      origin: sql`${preventionCapaActions.sourceType} = 'pdtp'`,
      title: (verb) => sql`CONCAT(${verb}, ' acción correctiva PDTP')`,
      href: sql`'/prevencion/pdtp/acciones'::text`,
      // Quien gestiona las acciones desde el PDTP las ejecuta aunque su rol no traiga `capa:complete`.
      holdsComplete: true, holdsManage: true,
    }))
  }

  // Complemento exacto de la rama `pdtp`: si el usuario ve el PDTP, esa rama ya
  // trajo las de origen `pdtp` y aquí se excluyen. Si no lo ve, aquí entran
  // todas para que no se le pierda ninguna.
  if (canActOnQueueSource(session.user.permissions, "capa")) add("capa", capaQueueSource(session, inScope, {
    module: "capa",
    // PEND-001: el complemento tiene que mirar la MISMA condición con la que la
    // rama PDTP emitió sus filas. Mientras miró el permiso de lectura, quien
    // gestiona CAPA y ve el PDTP sin gestionar sus acciones perdía las de origen
    // `pdtp`: la rama de arriba no las traía y ésta las excluía igual.
    origin: canActOnQueueSource(session.user.permissions, "pdtp_capa")
      ? sql`${preventionCapaActions.sourceType} <> 'pdtp'`
      : sql`true`,
    title: (verb) => sql`CONCAT(${verb}, ' ', ${preventionCapaActions.code})`,
    href: sql`CONCAT('/prevencion/capa/', ${preventionCapaActions.id})`,
    holdsComplete: session.user.permissions.includes("prevention:capa:complete"),
    holdsManage: session.user.permissions.includes("prevention:capa:manage"),
    // AR-6 / D11: quien solo completa (jefe de terreno) ve en la cola las CAPA
    // donde es el responsable, igual que en la lista y la ficha del carril CAPA.
    ownerUserId: capaViewIsOwnOnly(session.user.permissions) ? session.user.id : undefined,
  }))

  // A-06 (auditoría 2026-08-18): la fuente se montaba con sólo `:view` y
  // ofrecía "Ejecutar"/"Revisar" indistintamente, así que un rol de lectura
  // (`cphs`) veía tarjetas cuya acción le iba a ser negada al abrirlas. La
  // bandeja es de acciones pendientes, no de lectura: cada estado entra sólo si
  // el usuario puede actuar sobre él.
  const inspectionStatuses = inspectionQueueStatuses(session)
  if (inspectionStatuses.length > 0) add("inspecciones", sql`
    SELECT 'inspection'::text AS source_type, ${preventionInspectionRuns.id} AS source_id,
      CASE WHEN ${preventionInspectionRuns.status} = 'completed' THEN 'review' ELSE 'execute' END AS action_key,
      'inspecciones'::text AS module, ${preventionInspectionRuns.code} AS code,
      CASE WHEN ${preventionInspectionRuns.status} = 'completed' THEN CONCAT('Revisar ', ${preventionInspectionTemplates.name}) ELSE CONCAT('Ejecutar ', ${preventionInspectionTemplates.name}) END AS title,
      ''::text AS subtitle, ${preventionInspectionRuns.worksiteId} AS worksite_id, ${worksites.name} AS worksite_name,
      ${preventionInspectionRuns.status} AS status,
      CASE ${preventionInspectionRuns.status} WHEN 'planned' THEN 'Planificada' WHEN 'completed' THEN 'Pendiente de revisión' ELSE 'En proceso' END AS status_label,
      CASE
        WHEN EXISTS (
          SELECT 1 FROM ${preventionInspectionFindings} f
          WHERE f.run_id = ${preventionInspectionRuns.id}
            AND f.status <> 'closed' AND f.criticality IN ('high', 'critical')
        ) THEN 'high'
        WHEN ${preventionInspectionRuns.scheduledFor} IS NOT NULL
          AND ${preventionInspectionRuns.scheduledFor} < ${startOfChileDay()} THEN 'high'
        ELSE 'normal'
      END AS priority, false AS blocked, ${preventionInspectionRuns.createdAt}::text AS created_at,
      LEFT(${preventionInspectionRuns.scheduledFor}::text, 10) AS source_due_at, ${preventionInspectionRuns.assignedToUserId} AS native_assignee_user_id,
      (SELECT ${users.name} FROM ${users} WHERE ${users.id} = ${preventionInspectionRuns.assignedToUserId} LIMIT 1) AS native_assignee_name,
      CONCAT('/prevencion/inspecciones/', ${preventionInspectionRuns.id}) AS href,
      CASE WHEN ${preventionInspectionRuns.status} = 'completed' THEN 'Revisar inspección' ELSE 'Abrir inspección' END AS cta_label
    FROM ${preventionInspectionRuns}
    INNER JOIN ${worksites} ON ${worksites.id} = ${preventionInspectionRuns.worksiteId}
    INNER JOIN ${preventionInspectionTemplates} ON ${preventionInspectionTemplates.id} = ${preventionInspectionRuns.templateId}
    WHERE ${inScope(preventionInspectionRuns.worksiteId)} AND ${preventionInspectionRuns.status} IN ${inspectionStatuses}
  `)

  if (canActOnQueueSource(session.user.permissions, "documentacion")) add("documentacion", sql`
    SELECT 'sst_document'::text AS source_type, ${sstDocuments.id} AS source_id,
      CASE WHEN ${sstDocuments.status} = 'en_revision' THEN 'review' ELSE 'renew' END AS action_key,
      'documentacion'::text AS module, ${sstDocuments.internalCode} AS code, ${sstDocuments.title} AS title,
      ''::text AS subtitle, ${sstDocuments.worksiteId} AS worksite_id, ${worksites.name} AS worksite_name,
      ${sstDocuments.status} AS status,
      CASE WHEN ${sstDocuments.status} = 'vencido' THEN 'Documento vencido' ELSE REPLACE(${sstDocuments.status}, '_', ' ') END AS status_label,
      CASE WHEN ${sstDocuments.status} = 'vencido' THEN 'high' ELSE 'normal' END AS priority,
      (${sstDocuments.status} = 'observado') AS blocked, ${sstDocuments.createdAt}::text AS created_at, LEFT(${sstDocuments.expiresAt}::text, 10) AS source_due_at,
      ${sstDocuments.responsibleUserId} AS native_assignee_user_id,
      (SELECT ${users.name} FROM ${users} WHERE ${users.id} = ${sstDocuments.responsibleUserId} LIMIT 1) AS native_assignee_name,
      CONCAT('/prevencion/documentacion/', ${sstDocuments.id}) AS href,
      CASE WHEN ${sstDocuments.status} = 'en_revision' THEN 'Revisar documento' ELSE 'Abrir documento' END AS cta_label
    FROM ${sstDocuments}
    INNER JOIN ${worksites} ON ${worksites.id} = ${sstDocuments.worksiteId}
    WHERE ${inScope(sstDocuments.worksiteId)} AND ${sstDocuments.confidentiality} = 'publico_interno' AND ${sstDocuments.dataClass} = 'operational'
      AND (${sstDocuments.status} IN ('en_revision', 'observado', 'vencido') OR (${sstDocuments.expiresAt} IS NOT NULL AND ${sstDocuments.expiresAt} <= ${startOfChileDay()}))
  `)

  if (canActOnQueueSource(session.user.permissions, "sst")) add("sst", sql`
    SELECT 'sst_followup'::text AS source_type, ${sstScheduledFollowups.id} AS source_id, 'complete'::text AS action_key,
      'sst'::text AS module, NULL::text AS code, 'Seguimiento SST pendiente'::text AS title, ''::text AS subtitle,
      ${sstEvaluations.worksiteId} AS worksite_id, ${worksites.name} AS worksite_name, 'pending'::text AS status,
      CONCAT('Pendiente · ', REPLACE(${sstScheduledFollowups.instancia}, '_', ' ')) AS status_label,
      'normal'::text AS priority, false AS blocked, ${sstEvaluations.createdAt}::text AS created_at, LEFT(${sstScheduledFollowups.fechaProgramada}::text, 10) AS source_due_at,
      ${emptyAssignee} AS native_assignee_user_id, ${emptyAssignee} AS native_assignee_name,
      -- PEND-003 (auditoría 2026-09-14): la fuente conoce el seguimiento y su
      -- evaluación, y descartaba esa identidad para emitir siempre la lista
      -- general agrupada por trabajador (hasta 50 grupos, sin parámetros): la
      -- persona tenía que buscar a mano el caso que la fila ya identificaba.
      -- /prevencion/<evaluationId> es la ficha de la evaluación, que renderiza
      -- el panel de seguimientos con el formulario de registro; el parámetro
      -- 'seguimiento' lleva cuál de ellos originó la tarea. El destino revalida
      -- faena y permiso por su cuenta, así que el enlace no amplía nada.
      CONCAT('/prevencion/', ${sstEvaluations.id}, '?seguimiento=', ${sstScheduledFollowups.id}) AS href,
      'Registrar seguimiento'::text AS cta_label
    FROM ${sstScheduledFollowups}
    INNER JOIN ${sstEvaluations} ON ${sstEvaluations.id} = ${sstScheduledFollowups.evaluationId}
    INNER JOIN ${worksites} ON ${worksites.id} = ${sstEvaluations.worksiteId}
    WHERE ${inScope(sstEvaluations.worksiteId)} AND ${sstScheduledFollowups.realizado} = false
      AND ${sstScheduledFollowups.fechaProgramada} <= ${startOfChileDay()}
  `)

  /* CPHS. Tres deberes del comité que hoy no avisaban en ninguna parte: sesionar
   * cada mes, renovar el mandato antes de que venza y ejecutar su programa de
   * trabajo. Las brechas de acuerdos NO van acá: nacen como CAPA y ya las trae
   * la fuente `capa`. */
  if (canActOnQueueSource(session.user.permissions, "cphs")) {
    add("cphs", sql`
      SELECT 'cphs_cadence'::text AS source_type, ${preventionCommittees.id} AS source_id, 'schedule'::text AS action_key,
        'cphs'::text AS module, NULL::text AS code, 'El comité lleva dos meses o más sin sesionar'::text AS title,
        ${preventionCommittees.name} AS subtitle,
        ${preventionCommittees.worksiteId} AS worksite_id, ${worksites.name} AS worksite_name, 'overdue'::text AS status,
        'Cadencia vencida'::text AS status_label, 'high'::text AS priority, false AS blocked,
        ${preventionCommittees.createdAt}::text AS created_at, NULL::text AS source_due_at,
        ${emptyAssignee} AS native_assignee_user_id, ${emptyAssignee} AS native_assignee_name,
        CONCAT('/prevencion/cphs/', ${preventionCommittees.id}) AS href, 'Convocar sesión'::text AS cta_label
      FROM ${preventionCommittees}
      INNER JOIN ${worksites} ON ${worksites.id} = ${preventionCommittees.worksiteId}
      WHERE ${inScope(preventionCommittees.worksiteId)} AND ${preventionCommittees.status} = 'active'
        AND ${preventionCommittees.mandateEndsOn} >= ${startOfChileDay()}
        AND COALESCE((
          SELECT MAX(m.closed_at) FROM ${preventionCommitteeMeetings} m
          WHERE m.committee_id = ${preventionCommittees.id} AND m.status = 'closed'
        ), ${preventionCommittees.createdAt}) < (NOW() - INTERVAL '2 months')
    `)

    add("cphs", sql`
      SELECT 'cphs_mandate'::text AS source_type, ${preventionCommittees.id} AS source_id, 'renew'::text AS action_key,
        'cphs'::text AS module, NULL::text AS code,
        CASE WHEN ${preventionCommittees.mandateEndsOn} < ${startOfChileDay()}
          THEN 'El mandato del comité está vencido'
          ELSE 'El mandato del comité vence pronto' END AS title,
        ${preventionCommittees.name} AS subtitle,
        ${preventionCommittees.worksiteId} AS worksite_id, ${worksites.name} AS worksite_name, 'pending'::text AS status,
        CASE WHEN ${preventionCommittees.mandateEndsOn} < ${startOfChileDay()} THEN 'Vencido' ELSE 'Por vencer' END AS status_label,
        CASE WHEN ${preventionCommittees.mandateEndsOn} < ${startOfChileDay()} THEN 'critical' ELSE 'high' END AS priority,
        false AS blocked, ${preventionCommittees.createdAt}::text AS created_at,
        ${preventionCommittees.mandateEndsOn} AS source_due_at,
        ${emptyAssignee} AS native_assignee_user_id, ${emptyAssignee} AS native_assignee_name,
        CONCAT('/prevencion/cphs/', ${preventionCommittees.id}) AS href, 'Revisar mandato'::text AS cta_label
      FROM ${preventionCommittees}
      INNER JOIN ${worksites} ON ${worksites.id} = ${preventionCommittees.worksiteId}
      WHERE ${inScope(preventionCommittees.worksiteId)} AND ${preventionCommittees.status} = 'active'
        AND ${preventionCommittees.mandateEndsOn} <= ${mandateExpiryHorizon()}
    `)

    // El plazo de una actividad es su `due_on` o el último día del mes
    // planificado, la misma regla que `activityDeadline` en la lógica pura.
    add("cphs", sql`
      SELECT 'cphs_program_activity'::text AS source_type, ${preventionCommitteeProgramActivities.id} AS source_id,
        'complete'::text AS action_key, 'cphs'::text AS module, NULL::text AS code,
        ${preventionCommitteeProgramActivities.title} AS title,
        CONCAT('Programa ', ${preventionCommitteePrograms.year}, ' · ', ${preventionCommittees.name}) AS subtitle,
        ${preventionCommittees.worksiteId} AS worksite_id, ${worksites.name} AS worksite_name, 'overdue'::text AS status,
        'Actividad atrasada'::text AS status_label, 'normal'::text AS priority, false AS blocked,
        ${preventionCommitteeProgramActivities.createdAt}::text AS created_at,
        COALESCE(${preventionCommitteeProgramActivities.dueOn}, TO_CHAR(
          (MAKE_DATE(${preventionCommitteePrograms.year}, ${preventionCommitteeProgramActivities.plannedMonth}, 1)
            + INTERVAL '1 month' - INTERVAL '1 day'), 'YYYY-MM-DD')) AS source_due_at,
        ${emptyAssignee} AS native_assignee_user_id, ${emptyAssignee} AS native_assignee_name,
        CONCAT('/prevencion/cphs/', ${preventionCommittees.id}, '/programa?programa=', ${preventionCommitteePrograms.id}) AS href,
        'Cerrar actividad'::text AS cta_label
      FROM ${preventionCommitteeProgramActivities}
      INNER JOIN ${preventionCommitteePrograms} ON ${preventionCommitteePrograms.id} = ${preventionCommitteeProgramActivities.programId}
      INNER JOIN ${preventionCommittees} ON ${preventionCommittees.id} = ${preventionCommitteePrograms.committeeId}
      INNER JOIN ${worksites} ON ${worksites.id} = ${preventionCommittees.worksiteId}
      WHERE ${inScope(preventionCommittees.worksiteId)}
        AND ${preventionCommitteePrograms.status} = 'active'
        AND ${preventionCommitteeProgramActivities.status} = 'planned'
        AND COALESCE(${preventionCommitteeProgramActivities.dueOn}, TO_CHAR(
          (MAKE_DATE(${preventionCommitteePrograms.year}, ${preventionCommitteeProgramActivities.plannedMonth}, 1)
            + INTERVAL '1 month' - INTERVAL '1 day'), 'YYYY-MM-DD')) < ${startOfChileDay()}
    `)
  }

  /* MIPER (§9.1, F3). Dos hechos distintos, dos ramas con la misma forma SQL que
   * las demás —la autorización y la faena viven dentro del `SELECT`—: una
   * ocurrencia del Programa de Trabajo que debe trabajo y una matriz esperando
   * firma. La matriz se ve, la ejecución se registra: son permisos distintos y
   * por eso las ramas no se mezclan.
   */
  const canExecuteMiperProgram = hasPermission(session, "prevention:risk:program:execute")
  /* Quien no ejecuta el programa puede igual tener trabajo acá: el RESPONSABLE
   * NOMINAL de una actividad lo registra con `risk:view` sobre su faena
   * (`requireExecute` en lib/services/miper/program-execution.ts). Ofrecerle la
   * fila a cualquiera con `risk:view` sería inventar tareas ajenas; el predicado
   * de abajo acota la excepción a sus propias actividades, igual que el
   * servicio. */
  if (canActOnQueueSource(session.user.permissions, "miper") || hasPermission(session, "prevention:risk:view")) add("miper", sql`
    SELECT 'miper_occurrence'::text AS source_type, ${preventionRiskProgramOccurrences.id} AS source_id,
      'execute'::text AS action_key, 'miper'::text AS module,
      CONCAT('N°', ${preventionRiskProgramActions.actionNumber}) AS code,
      ${preventionRiskProgramActions.description} AS title,
      CONCAT('Programa ', COALESCE(${preventionRiskPrograms.period}::text, ''),
        COALESCE(CONCAT(' · ', ${preventionRiskProgramActions.responsibleSnapshot}), '')) AS subtitle,
      ${preventionRiskPrograms.worksiteId} AS worksite_id, ${worksites.name} AS worksite_name,
      ${preventionRiskProgramOccurrences.outcome} AS status,
      CASE WHEN ${preventionRiskProgramOccurrences.outcome} = 'not_done' THEN 'No se hizo' ELSE 'Vencida' END AS status_label,
      'high'::text AS priority, false AS blocked,
      ${preventionRiskProgramOccurrences.createdAt}::text AS created_at,
      ${preventionRiskProgramOccurrences.dueOn} AS source_due_at,
      ${preventionRiskProgramActions.responsibleUserId} AS native_assignee_user_id,
      (SELECT ${users.name} FROM ${users} WHERE ${users.id} = ${preventionRiskProgramActions.responsibleUserId} LIMIT 1) AS native_assignee_name,
      CONCAT('/prevencion/miper/', ${preventionRiskPrograms.matrixId}, '?tab=programa&ocurrencia=', ${preventionRiskProgramOccurrences.id}) AS href,
      'Registrar ejecución'::text AS cta_label
    FROM ${preventionRiskProgramOccurrences}
    INNER JOIN ${preventionRiskProgramActions} ON ${preventionRiskProgramActions.id} = ${preventionRiskProgramOccurrences.actionId}
    INNER JOIN ${preventionRiskPrograms} ON ${preventionRiskPrograms.id} = ${preventionRiskProgramActions.programId}
    INNER JOIN ${worksites} ON ${worksites.id} = ${preventionRiskPrograms.worksiteId}
    WHERE ${inScope(preventionRiskPrograms.worksiteId)}
      -- Una actividad retirada ya no ejecuta nada: pedirle registro sería ruido.
      AND ${preventionRiskProgramActions.status} = 'active'
      -- Lo que debe trabajo: una pendiente con vencimiento pasado —la misma
      -- regla que deriva el avance, programProgress— o una «No se hizo» ya
      -- registrada. Las superseded quedan fuera solas: su outcome no es
      -- ninguno de los dos.
      AND (
        (${preventionRiskProgramOccurrences.outcome} = 'pending' AND ${preventionRiskProgramOccurrences.dueOn} < ${startOfChileDay()})
        OR ${preventionRiskProgramOccurrences.outcome} = 'not_done'
      )
      AND ${canExecuteMiperProgram ? sql`true` : sql`${preventionRiskProgramActions.responsibleUserId} = ${session.user.id}`}
  `)

  const canReviewMiper = hasPermission(session, "prevention:risk:review")
  const canApproveMiper = hasPermission(session, "prevention:risk:approve_legal")
  if (canReviewMiper || canApproveMiper) {
    /* Las dos etapas de firma no son el mismo acto: la revisión técnica es de la
     * Jefatura del Depto. de Prevención y la aprobación final de Legal y RRHH.
     * Cada estado entra sólo si el usuario puede actuar sobre él (A-06). Tampoco
     * a quien envió la ronda abierta. */
    const reviewStates: string[] = []
    if (canReviewMiper) reviewStates.push("in_review")
    if (canApproveMiper) reviewStates.push("pending_approval")
    add("miper", sql`
      SELECT 'miper_review'::text AS source_type, ${preventionRiskMatrices.id} AS source_id,
        CASE WHEN ${preventionRiskMatrices.reviewState} = 'in_review' THEN 'review' ELSE 'approve' END AS action_key,
        'miper'::text AS module, NULL::text AS code,
        CASE WHEN ${preventionRiskMatrices.reviewState} = 'in_review'
          THEN CONCAT('Revisar la MIPER ', COALESCE(${preventionRiskMatrices.period}::text, ''))
          ELSE CONCAT('Firmar la MIPER ', COALESCE(${preventionRiskMatrices.period}::text, '')) END AS title,
        ${preventionRiskMatrices.title} AS subtitle,
        ${preventionRiskMatrices.worksiteId} AS worksite_id, ${worksites.name} AS worksite_name,
        ${preventionRiskMatrices.reviewState} AS status,
        CASE WHEN ${preventionRiskMatrices.reviewState} = 'in_review'
          THEN 'Pendiente de revisión técnica' ELSE 'Pendiente de firma de Legal y RRHH' END AS status_label,
        'high'::text AS priority, false AS blocked,
        ${preventionRiskMatrices.updatedAt}::text AS created_at, NULL::text AS source_due_at,
        ${emptyAssignee} AS native_assignee_user_id, ${emptyAssignee} AS native_assignee_name,
        CONCAT('/prevencion/miper/', ${preventionRiskMatrices.id}, '?tab=revision') AS href,
        CASE WHEN ${preventionRiskMatrices.reviewState} = 'in_review' THEN 'Revisar' ELSE 'Firmar' END AS cta_label
      FROM ${preventionRiskMatrices}
      INNER JOIN ${worksites} ON ${worksites.id} = ${preventionRiskMatrices.worksiteId}
      WHERE ${inScope(preventionRiskMatrices.worksiteId)}
        AND ${inArray(preventionRiskMatrices.reviewState, reviewStates)}
        -- Quien envió la ronda abierta no la revisa ni la firma (assertNotSubmitter): la misma
        -- regla que miperInboxReason y workspace-mode.ts. Sin esto, la cola le ofrecía una acción
        -- que el servicio rechaza. La ronda de Legal y RRHH conserva a quien envió.
        AND NOT EXISTS (
          SELECT 1 FROM ${preventionRiskReviewRounds}
          WHERE ${preventionRiskReviewRounds.matrixId} = ${preventionRiskMatrices.id}
            AND ${preventionRiskReviewRounds.decision} IS NULL
            AND ${preventionRiskReviewRounds.submittedByUserId} = ${session.user.id}
        )
    `)
  }

  branches.push(...incidentsSourceBranches(session, inScope))
  branches.push(...ppaSourceBranches(session, inScope))
  branches.push(...permitsSourceBranches(session, inScope))
  branches.push(...cphsSourceBranches(session, inScope))
  branches.push(...reservedCasesSourceBranches(session, inScope))

  return branches
}

function unionOperationalSourceBranches(branches: OperationalSourceBranch[]): SQL {
  return branches.length > 0 ? sql.join(branches.map((branch) => branch.query), sql` UNION ALL `) : sql`
    SELECT NULL::text AS source_type, NULL::text AS source_id, NULL::text AS action_key, NULL::text AS module,
      NULL::text AS code, NULL::text AS title, NULL::text AS subtitle, NULL::text AS worksite_id, NULL::text AS worksite_name,
      NULL::text AS status, NULL::text AS status_label, NULL::text AS priority, false AS blocked, NULL::text AS created_at,
      NULL::text AS source_due_at, NULL::text AS native_assignee_user_id, NULL::text AS native_assignee_name,
      NULL::text AS href, NULL::text AS cta_label WHERE false
  `
}

/**
 * El módulo como lo lee una persona: «mantención» y no «mantencion» (el id). Las siglas (PDTP, CAPA, SST) conservan
 * sus mayúsculas; el resto va en minúscula, que es como se arma la frase.
 */
function moduleNameForMessage(module: OperationalModule): string {
  const label = OPERATIONAL_MODULE_LABELS[module] ?? module
  return label === label.toUpperCase() ? label : label.toLowerCase()
}

export async function probeOperationalSourceBranches(
  branches: OperationalSourceBranch[],
  execute: (query: SQL) => Promise<unknown> = (query) => db.execute(query),
) {
  const probes = await Promise.all(branches.map(async (branch) => {
    try {
      await execute(sql`SELECT 1 FROM (${branch.query}) AS operational_source_probe LIMIT 1`)
      return { branch, error: null as unknown }
    } catch (error) {
      return { branch, error }
    }
  }))
  const healthy: OperationalSourceBranch[] = []
  const failingModules = new Set<OperationalSourceBranch["module"]>()
  for (const probe of probes) {
    if (probe.error) failingModules.add(probe.branch.module)
    else healthy.push(probe.branch)
  }
  return {
    healthy,
    sourceErrors: [...failingModules].map((module) => ({
      module,
      message: `No fue posible cargar las tareas de ${moduleNameForMessage(module)}. El resto de la cola permanece disponible.`,
    })),
  }
}

function priorityRank(priority: WorkPriority) {
  return PRIORITY_RANK[priority]
}

function queueOrderSql(sort: OperationalSort): SQL {
  // Mismo orden que `compareItems`: a igual vencimiento (las sin fecha comparten el centinela) va primero la de mayor prioridad.
  if (sort === "due") return sql`due_sort ASC, priority_rank ASC, created_at ASC, id ASC`
  if (sort === "newest") return sql`created_at DESC, id ASC`
  if (sort === "oldest") return sql`created_at ASC, id ASC`
  return sql`priority_rank ASC, due_sort ASC, created_at ASC, id ASC`
}

function queueCursorSql(cursor: QueueCursor | null, sort: OperationalSort): SQL {
  if (!cursor || cursor.sort !== sort) return sql`true`
  const due = cursor.sourceDueAt ?? "9999-12-31"
  if (sort === "due") {
    const dueRank = priorityRank(cursor.priority)
    return sql`
      (due_sort > ${due}
        OR (due_sort = ${due} AND (priority_rank > ${dueRank}
          OR (priority_rank = ${dueRank} AND (created_at > ${cursor.createdAt}
            OR (created_at = ${cursor.createdAt} AND id > ${cursor.id}))))))
    `
  }
  if (sort === "newest") return sql`(created_at < ${cursor.createdAt} OR (created_at = ${cursor.createdAt} AND id > ${cursor.id}))`
  if (sort === "oldest") return sql`(created_at > ${cursor.createdAt} OR (created_at = ${cursor.createdAt} AND id > ${cursor.id}))`
  const rank = priorityRank(cursor.priority)
  return sql`
    (priority_rank > ${rank}
      OR (priority_rank = ${rank} AND (due_sort > ${due}
        OR (due_sort = ${due} AND (created_at > ${cursor.createdAt}
          OR (created_at = ${cursor.createdAt} AND id > ${cursor.id}))))))
  `
}

/**
 * Predicado de un filtro rápido. Vive aparte de `queueFilterSql` porque los
 * contadores de los chips se calculan sobre el conjunto que ignora el chip
 * activo: si se contaran sobre el resultado final, "Vencidas" mostraría su
 * propio total al estar activo y un subconjunto al estar activo otro chip
 * (auditoría UI/UX 2026-07-29, A-05).
 */
function quickFilterSql(quick: OperationalQuickFilter, session: Session): SQL | null {
  switch (quick) {
    // Este filtro es para trabajo que debe tener una persona a cargo, no para
    // etapas compartidas de operación que deliberadamente no guardan dueño.
    // Compras, recepciones, entregas, aprobaciones, pagos y seguimientos se
    // mantienen en la cola general; sólo las fuentes con asignación nominal
    // (y la revisión explícita de conciliación) se consideran sin responsable.
    case "mine":       return sql`assignee_user_id = ${session.user.id}`
    case "unassigned": return sql`assignee_user_id IS NULL AND (
      source_type IN ('capa', 'inspection', 'sst_document', 'pdtp_activity')
      OR (source_type = 'purchase_order' AND action_key = 'invoice' AND status_label = 'Conciliación pendiente')
    )`
    case "critical":   return sql`priority = 'critical'`
    case "blocked":    return sql`blocked = true`
    case "overdue":    return sql`source_due_at IS NOT NULL AND source_due_at < ${startOfChileDay()}`
    case "today":      return sql`source_due_at = ${startOfChileDay()}`
    default:           return null
  }
}

/**
 * El trabajo de ejecución que tiene dueño nominal y ese dueño es otra persona (CQ-2, F38).
 *
 * Un solo predicado para la lista, el desglose «Mías / Del equipo» y el contador del menú: así el número del
 * rail es el de «Mías». Sólo cubre filas de EJECUCIÓN (CAPA por hacer, inspección por ejecutar, documento por
 * renovar, MIPER y PDTP); revisar, verificar, aprobar o comprar son etapas de todo el que tenga el permiso y
 * nunca pasan a «Del equipo». `assigneeColumn` cambia según la consulta: la proyección usa `assignee_user_id`
 * y la unión cruda `native_assignee_user_id`.
 */
function teamRowSql(session: Session, assigneeColumn: "assignee_user_id" | "native_assignee_user_id"): SQL {
  const assignee = sql.raw(assigneeColumn)
  // COALESCE: un `status` nulo no debe sacar la fila de «Mías» y de «Del equipo» a la vez (NOT NULL).
  return sql`COALESCE(${assignee} IS NOT NULL AND ${assignee} <> ${session.user.id} AND (
    (source_type = 'capa' AND status IN ('pending', 'in_progress', 'reopened'))
    OR (source_type = 'inspection' AND action_key = 'execute')
    OR (source_type = 'sst_document' AND action_key = 'renew')
    OR source_type IN ('miper_occurrence', 'pdtp_activity', 'pdtp_scheduled_instance', 'pdtp_obligation')
  ), false)`
}

/** Filtros explícitos, sin el chip rápido: la base de los contadores. */
function queueScopeFilterSql(filters: OperationalQueueFilters): SQL {
  const clauses: SQL[] = [sql`true`]
  if (filters.module && filters.module !== "all") clauses.push(sql`module = ${filters.module}`)
  if (filters.worksiteId && filters.worksiteId !== "all") clauses.push(sql`worksite_id = ${filters.worksiteId}`)
  if (filters.status && filters.status !== "all") clauses.push(sql`status = ${filters.status}`)
  if (filters.priority && filters.priority !== "all") clauses.push(sql`priority = ${filters.priority}`)
  const term = filters.q?.trim()
  if (term) {
    const pattern = `%${term}%`
    clauses.push(sql`(
      CONCAT_WS(' ', code, title, subtitle, worksite_name, status_label, module, assignee_name) ILIKE ${pattern}
      OR ${buyRowItemsMatchSql(pattern)}
    )`)
  }
  return sql.join(clauses, sql` AND `)
}

/**
 * La fila «Comprar» es una por solicitud (F65) y su título sólo nombra el primer ítem: buscar «Respirador» no encontraba una
 * solicitud cuyo segundo ítem lo era. Este término de búsqueda NO se muestra: recorre el nombre y los atributos de TODOS los ítems
 * que la fila tiene por comprar (los mismos que cuenta su título: aprobado o por recomprar, sin OC activa). Sólo se evalúa para las
 * filas `purchase_request`/`create_order`; para las demás la condición es falsa sin consultar nada.
 */
function buyRowItemsMatchSql(pattern: string): SQL {
  return sql`(source_type = 'purchase_request' AND action_key = 'create_order' AND EXISTS (
    SELECT 1 FROM ${purchaseRequestItems}
    LEFT JOIN ${products} ON ${products.id} = ${purchaseRequestItems.productId}
    WHERE ${purchaseRequestItems.requestId} = source_id
      AND ${inArray(purchaseRequestItems.status, [...PENDING_PURCHASE_ITEM_STATUSES])}
      AND ${itemHasNoActiveOrderSql}
      AND CONCAT_WS(' ',
        ${products.name}, ${purchaseRequestItems.productNameFree},
        (SELECT STRING_AGG(CONCAT(attr.attribute_name, ' ', attr.value), ' ') FROM ${requestItemAttributes} attr WHERE attr.request_item_id = ${purchaseRequestItems.id})
      ) ILIKE ${pattern}
  ))`
}

function queueFilterSql(filters: OperationalQueueFilters, session: Session): SQL {
  const quick = filters.quick ? quickFilterSql(filters.quick, session) : null
  return quick
    ? sql.join([queueScopeFilterSql(filters), quick], sql` AND `)
    : queueScopeFilterSql(filters)
}

function parseJsonColumn<T>(value: unknown, fallback: T): T {
  if (value === null || value === undefined) return fallback
  if (typeof value === "string") {
    try { return JSON.parse(value) as T } catch { return fallback }
  }
  return value as T
}

type OperationalQueueSqlRow = {
  total: number | string
  all_count: number | string
  critical: number | string
  overdue: number | string
  today: number | string
  blocked: number | string
  unassigned: number | string
  mine: number | string
  view_mine: number | string
  other_count: number | string
  module_counts: unknown
  modules: unknown
  worksites: unknown
  statuses: unknown
  items: unknown
}

/** Consulta global keyset: entrega como máximo `limit + 1` filas al servidor. */
async function getOperationalWorkQueuePage(
  session: Session,
  filters: Required<Pick<OperationalQueueFilters, "quick" | "sort" | "limit">> & OperationalQueueFilters,
  sourceBranches: OperationalSourceBranch[],
): Promise<Omit<OperationalQueueResult, "sourceErrors" | "refreshedAt">> {
  const sources = unionOperationalSourceBranches(sourceBranches)
  // «Mías» por defecto (D1): oculta el trabajo de ejecución asignado a otra persona, en la lista y en los chips.
  const team = teamRowSql(session, "assignee_user_id")
  const viewFilter = filters.view === "team" ? sql`true` : sql`NOT ${team}`
  const filter = sql`${queueFilterSql(filters, session)} AND ${viewFilter}`
  // Los contadores de los chips se cuentan sobre `scoped` (todo menos el chip),
  // así cada chip anuncia lo que entregaría si se lo pulsara.
  const scopeFilter = queueScopeFilterSql(filters)
  const quickCount = (quick: OperationalQuickFilter) => {
    const predicate = quickFilterSql(quick, session)
    return predicate
      ? sql`(SELECT COUNT(*) FILTER (WHERE ${predicate})::int FROM scoped)`
      : sql`(SELECT COUNT(*)::int FROM scoped)`
  }
  const cursor = queueCursorSql(decodeCursor(filters.cursor), filters.sort)
  const order = queueOrderSql(filters.sort)
  const result = await db.execute(sql`
    WITH source_items AS (
      ${sources}
    ), enriched AS (
      SELECT
        source.source_type || ':' || source.source_id || ':' || source.action_key AS id,
        source.source_type, source.source_id, source.action_key, source.module, source.code, source.title, source.subtitle, source.worksite_id, source.worksite_name,
        source.status, source.status_label, source.priority, source.blocked, source.created_at, source.source_due_at, source.href, source.cta_label,
        source.native_assignee_user_id AS assignee_user_id,
        source.native_assignee_name AS assignee_name,
        CASE source.priority WHEN 'critical' THEN 0 WHEN 'high' THEN 1 WHEN 'normal' THEN 2 ELSE 3 END AS priority_rank,
        COALESCE(source.source_due_at, '9999-12-31') AS due_sort
      FROM source_items AS source
    ), scoped AS (
      SELECT * FROM enriched WHERE ${scopeFilter} AND ${viewFilter}
    ), filtered AS (
      SELECT * FROM enriched WHERE ${filter}
    ), paginated AS (
      SELECT * FROM filtered WHERE ${cursor} ORDER BY ${order} LIMIT ${filters.limit + 1}
    )
    SELECT
      (SELECT COUNT(*)::int FROM filtered) AS total,
      ${quickCount("all")} AS all_count,
      ${quickCount("critical")} AS critical,
      ${quickCount("overdue")} AS overdue,
      ${quickCount("today")} AS today,
      ${quickCount("blocked")} AS blocked,
      ${quickCount("unassigned")} AS unassigned,
      ${quickCount("mine")} AS mine,
      (SELECT COUNT(*) FILTER (WHERE NOT ${team})::int FROM enriched WHERE ${scopeFilter}) AS view_mine,
      (SELECT COUNT(*) FILTER (WHERE ${team})::int FROM enriched WHERE ${scopeFilter}) AS other_count,
      COALESCE((SELECT jsonb_object_agg(module, module_count) FROM (SELECT module, COUNT(*)::int AS module_count FROM filtered GROUP BY module) module_summary), '{}'::jsonb) AS module_counts,
      COALESCE((SELECT jsonb_agg(module ORDER BY module) FROM (SELECT DISTINCT module FROM enriched) module_options), '[]'::jsonb) AS modules,
      COALESCE((SELECT jsonb_agg(jsonb_build_object('id', worksite_id, 'name', worksite_name) ORDER BY worksite_name) FROM (SELECT DISTINCT worksite_id, worksite_name FROM enriched) worksite_options), '[]'::jsonb) AS worksites,
      COALESCE((SELECT jsonb_agg(jsonb_build_object('value', status, 'label', status_label) ORDER BY status_label) FROM (SELECT DISTINCT status, status_label FROM enriched) status_options), '[]'::jsonb) AS statuses,
      COALESCE((SELECT jsonb_agg(jsonb_build_object(
        'id', id, 'sourceType', source_type, 'sourceId', source_id, 'actionKey', action_key, 'module', module,
        'code', code, 'title', title, 'subtitle', subtitle, 'worksiteId', worksite_id, 'worksiteName', worksite_name,
        'status', status, 'statusLabel', status_label, 'priority', priority, 'blocked', blocked, 'createdAt', created_at,
        'sourceDueAt', source_due_at,
        'assignee', CASE WHEN assignee_user_id IS NULL OR assignee_name IS NULL THEN NULL ELSE jsonb_build_object('userId', assignee_user_id, 'name', assignee_name) END,
        'href', href, 'ctaLabel', cta_label
      ) ORDER BY ${order}) FROM paginated), '[]'::jsonb) AS items
  `)

  // postgres-js expone el resultado como arreglo; PGlite (usado por la suite
  // de integración) lo envuelve además en `rows`.
  const row = ((result as unknown as { rows?: unknown[] }).rows?.[0] ?? result[0]) as OperationalQueueSqlRow | undefined
  if (!row) return { items: [], total: 0, summary: emptySummary(), filterOptions: emptyFilterOptions(), nextCursor: null }
  const candidates = parseJsonColumn<OperationalWorkItem[]>(row.items, [])
  const items = await withNoteDelivery(await resolvePdtpActivityTargets(candidates.slice(0, filters.limit)))
  return {
    items,
    total: Number(row.total ?? 0),
    summary: {
      all: Number(row.all_count ?? 0),
      critical: Number(row.critical ?? 0),
      overdue: Number(row.overdue ?? 0),
      today: Number(row.today ?? 0),
      blocked: Number(row.blocked ?? 0),
      unassigned: Number(row.unassigned ?? 0),
      mine: Number(row.mine ?? 0),
      viewMine: Number(row.view_mine ?? 0),
      otherCount: Number(row.other_count ?? 0),
      moduleCounts: parseJsonColumn<OperationalQueueResult["summary"]["moduleCounts"]>(row.module_counts, {}),
    },
    filterOptions: {
      modules: parseJsonColumn<OperationalModule[]>(row.modules, []),
      worksites: parseJsonColumn<OperationalQueueResult["filterOptions"]["worksites"]>(row.worksites, []),
      statuses: parseJsonColumn<OperationalQueueResult["filterOptions"]["statuses"]>(row.statuses, []),
    },
    nextCursor: candidates.length > filters.limit && items.length > 0 ? encodeCursor(items.at(-1)!, filters.sort) : null,
  }
}

/** Obtiene una página de trabajo ya autorizada desde la proyección SQL común. */
/**
 * Reescribe el destino de las filas de actividad del PDTP con el contrato de
 * cumplimiento, que es el único que sabe en qué módulo se cumple cada número.
 *
 * Se hace acá y no en el SQL porque el mapa vive en TypeScript y la proyección
 * es un `UNION ALL` de veinte ramas: meterlo en la consulta obligaría a
 * arrastrar el contrato entero a SQL o a agregarle dos columnas a las veinte.
 * A cambio cuesta una consulta por página, y sólo cuando hay filas del PDTP.
 *
 * `source_id` es `CONCAT(activityId, ':', worksiteId)` —lo arma la propia rama
 * de arriba— así que el id sale de ahí. No se parsea `code`: `'N°' + n` es
 * presentación, y colgar el enrutamiento de un texto que existe para leerse es
 * el mismo error en otra capa.
 */
async function resolvePdtpActivityTargets(items: OperationalWorkItem[]): Promise<OperationalWorkItem[]> {
  const activityIds = new Set<string>()
  for (const item of items) {
    if (item.sourceType !== "pdtp_activity") continue
    const activityId = item.sourceId.split(":")[0]
    if (activityId) activityIds.add(activityId)
  }
  if (activityIds.size === 0) return items

  const rows = await db.select({
    id: pdtpActivities.id,
    programId: pdtpActivities.programId,
    n: pdtpActivities.n,
    mechanism: pdtpActivities.mechanism,
  }).from(pdtpActivities).where(inArray(pdtpActivities.id, [...activityIds]))
  const byId = new Map(rows.map((row) => [row.id, row]))

  return items.map((item) => {
    if (item.sourceType !== "pdtp_activity") return item
    const activity = byId.get(item.sourceId.split(":")[0] ?? "")
    if (!activity) return item
    const target = resolvePdtpFulfillmentTarget({
      id: activity.id,
      mechanism: activity.mechanism,
      n: activity.n,
      programId: activity.programId,
    }, item.worksiteId)
    return { ...item, href: target.href, ctaLabel: target.ctaLabel }
  })
}

/**
 * Lo que la cola y el conteo del menú comparten: las ramas de esta sesión y, aparte, el predicado por registro de lo
 * que debe revisar (el aviso de «Registros firmados» cuenta registros, no filas).
 *
 * Un solo armado para los dos: es lo que evita el desajuste «el rail dice 7 y la página muestra 2».
 */
interface OperationalQueueContext {
  branches: OperationalSourceBranch[]
  /** Registros que esta sesión debe revisar; `null` si no revisa ninguno. */
  recordsToReviewWhere: SQL | null
  /** Fallas de lecturas previas a la unión (hoy, la de los titulares de Mantención). */
  sourceErrors: OperationalQueueResult["sourceErrors"]
}

/**
 * Las fuentes de Mantención reparten una misma faena entre quienes pueden resolverla (`lib/mantencion/queue-owners.ts`),
 * y eso pide una lectura previa de titulares. Si falla, la cola sigue sin Mantención y lo dice, en vez de caerse entera.
 *
 * Una sesión sin faenas (`scope.mode = 'none'`) no recibe ninguna fuente por faena: sólo «sus OT» (4 y 5) del mecánico
 * de Mantención, que ejecuta OT de cualquier faena y no depende de la suya.
 */
async function loadOperationalQueueContext(session: Session, scope: WorksiteScope): Promise<OperationalQueueContext> {
  const generalBranches = scope.mode === "none" ? [] : operationalSourceBranches(session, scope)
  let ownership: MantencionQueueOwnership = EMPTY_OWNERSHIP
  const sourceErrors: OperationalQueueResult["sourceErrors"] = []
  // Aparte y también sin faenas: las ausencias de quienes tienen a esta cuenta como jefatura directa no dependen de una.
  try {
    generalBranches.push(...await rrhhSourceBranches(session))
  } catch (error) {
    logger.warn("Operational queue could not resolve the HR account", {
      event: "operational_queue_rrhh_actor_failed",
      error: error instanceof Error ? error.message : String(error),
    })
    sourceErrors.push({ module: "rrhh", message: `No fue posible cargar las tareas de ${moduleNameForMessage("rrhh")}. El resto de la cola permanece disponible.` })
  }
  if (scope.mode !== "none") {
    try {
      ownership = await loadMantencionQueueOwnership(session)
    } catch (error) {
      logger.warn("Operational queue could not resolve Mantención owners", {
        event: "operational_queue_mantencion_owners_failed",
        error: error instanceof Error ? error.message : String(error),
      })
      sourceErrors.push({ module: "mantencion", message: `No fue posible cargar las tareas de ${moduleNameForMessage("mantencion")}. El resto de la cola permanece disponible.` })
    }
  }
  return {
    branches: [...generalBranches, ...mantencionSourceBranches(session, ownership), ...correctionSourceBranches(session, ownership)],
    recordsToReviewWhere: mantencionRecordsToReviewWhere(session, ownership),
    sourceErrors,
  }
}

/** Una sesión sin faenas sólo puede tener trabajo si es de las OT que ejecuta o de su equipo (`loadOperationalQueueContext`). */
function hasNoQueueScope(session: Session, scope: WorksiteScope): boolean {
  return scope.mode === "none" && !hasMyWorkOrderSources(session) && !canActOnQueueSource(session.user.permissions, "rrhh_absence")
}

export async function getOperationalWorkQueue(session: Session, rawFilters: OperationalQueueFilters = {}): Promise<OperationalQueueResult> {
  const scope = resolveWorksiteScope(session)
  const filters: Required<Pick<OperationalQueueFilters, "quick" | "sort" | "limit">> & OperationalQueueFilters = {
    ...rawFilters,
    quick: rawFilters.quick ?? "all",
    sort: rawFilters.sort ?? DEFAULT_QUEUE_SORT,
    limit: Math.max(1, Math.min(rawFilters.limit ?? DEFAULT_PAGE_SIZE, MAX_PAGE_SIZE)),
  }
  if (hasNoQueueScope(session, scope)) return { items: [], total: 0, summary: emptySummary(), filterOptions: emptyFilterOptions(), nextCursor: null, sourceErrors: [], refreshedAt: new Date().toISOString() }
  const context = await loadOperationalQueueContext(session, scope)
  const sourceBranches = context.branches
  try {
    const result = await getOperationalWorkQueuePage(session, filters, sourceBranches)
    return { ...result, sourceErrors: context.sourceErrors, refreshedAt: new Date().toISOString() }
  } catch (error) {
    logger.warn("Operational queue unified query failed; probing source branches", {
      event: "operational_queue_unified_query_failed",
      sourceCount: sourceBranches.length,
      error: error instanceof Error ? error.message : String(error),
    })
    const recovery = await probeOperationalSourceBranches(sourceBranches)
    if (recovery.sourceErrors.length > 0 && recovery.healthy.length > 0) {
      const failedModules = recovery.sourceErrors.map((entry) => entry.module).join(",")
      logger.warn("Operational queue degraded by source", {
        event: "operational_queue_source_degraded",
        failedModules,
        healthySourceCount: recovery.healthy.length,
      })
      try {
        const result = await getOperationalWorkQueuePage(session, filters, recovery.healthy)
        return { ...result, sourceErrors: [...context.sourceErrors, ...recovery.sourceErrors], refreshedAt: new Date().toISOString() }
      } catch (recoveryError) {
        logger.error("Operational queue recovery query failed", {
          event: "operational_queue_recovery_failed",
          healthySourceCount: recovery.healthy.length,
          error: recoveryError instanceof Error ? recoveryError.message : String(recoveryError),
        })
      }
    }
    return {
      items: [], total: 0, summary: emptySummary(), filterOptions: emptyFilterOptions(), nextCursor: null,
      sourceErrors: [{ module: "operaciones", message: "No fue posible cargar la cola operacional. Intenta actualizar la página." }],
      refreshedAt: new Date().toISOString(),
    }
  }
}

/**
 * Lo que el shell necesita de la cola en cada carga: el total de «Mis pendientes» y el número de los tres avisos de
 * Mantención. Salen del MISMO cálculo que la lista; ningún aviso tiene su propia consulta paralela.
 *
 * - `total`: filas de la cola (acciones). Es el aviso de `/pendientes`.
 * - `ot`: filas de OT de la persona: por asignar, por recibir, por conformidad y sus OT asignadas o en taller.
 * - `notas`: el número de «Notas de pedido», según el rol de mayor rango (D34, `parts-notes/badge-count.ts`): quien las resuelve, las
 *   notas por resolver (la fuente de la cola); quien sólo compra, las «En compra» sin OC; quien sólo ve las suyas, las suyas «En espera».
 * - `registros`: REGISTROS por revisar, no filas: la cola agrupa por faena pero el aviso de «Registros firmados» cuenta
 *   registros. Los dos comparten `reviewableRecordsWhere`.
 */
export interface OperationalWorkCounts {
  total: number
  ot: number
  registros: number
  notas: number
}

const NO_WORK_COUNTS: OperationalWorkCounts = { total: 0, ot: 0, registros: 0, notas: 0 }

type CountRow = { total: number | string; ot: number | string; notas: number | string } | undefined

/** postgres-js devuelve el arreglo directo; PGlite lo envuelve en `rows`. */
function firstRow<T>(result: unknown): T | undefined {
  return ((result as { rows?: unknown[] }).rows?.[0] ?? (result as unknown[])[0]) as T | undefined
}

/**
 * Conteo para los avisos de navegación.
 *
 * Es un conteo sobre **exactamente la misma unión** que arma la cola, no un
 * recuento paralelo. Antes eran ~200 líneas que replicaban a mano el predicado
 * de cada fuente, y esa duplicación derivó tres veces (A-03 aprobaciones, A-06
 * inspecciones, la rama `select_quotation`): cuando el badge y la lista se
 * separan, el rail dice 7 y la página muestra 2. Al momento de unificarlo le
 * faltaban además la fuente de actividades PDTP y las tres de CPHS, que nunca
 * se agregaron al recuento.
 *
 * La resiliencia se conserva sin duplicar nada: si la unión falla se prueban
 * las ramas una a una y se cuenta con las sanas, igual que hace la cola.
 *
 * Devuelve `null` cuando el conteo falla por completo (PAN-4): antes devolvía
 * ceros sin dejar log, y el menú decía «nada pendiente» —con el resultado
 * guardado 30 s en caché— cuando en realidad la base había fallado. El
 * consumidor no pinta el aviso con `null`.
 */
export async function getOperationalWorkCounts(session: Session): Promise<OperationalWorkCounts | null> {
  const scope = resolveWorksiteScope(session)
  // `manage` y `approve` cuentan las notas desde la cola; `purchase` y `view_own` tienen su propio conteo, que no depende de la faena de la cola.
  const notesTier = partsNotesBadgeTier(session.user.permissions ?? [])
  const notesByRole = notesTier === "purchase" || notesTier === "view_own" ? countPartsNotesForBadge(session, notesTier) : null
  if (hasNoQueueScope(session, scope)) return { ...NO_WORK_COUNTS, notas: (await notesByRole) ?? 0 }

  const context = await loadOperationalQueueContext(session, scope)
  const { branches } = context

  const countBranches = async (list: OperationalSourceBranch[]) => {
    const result = await db.execute(sql`
      SELECT COUNT(*)::int AS total,
        COUNT(*) FILTER (WHERE source_type = 'mant_work_order')::int AS ot,
        COUNT(*) FILTER (WHERE source_type = 'mant_parts_note')::int AS notas
      FROM (${unionOperationalSourceBranches(list)}) AS operational_work_count
      WHERE NOT ${teamRowSql(session, "native_assignee_user_id")}
    `)
    const row = firstRow<NonNullable<CountRow>>(result)
    return { total: Number(row?.total ?? 0), ot: Number(row?.ot ?? 0), notas: Number(row?.notas ?? 0) }
  }

  const countUnion = async (): Promise<{ total: number; ot: number; notas: number } | null> => {
    if (branches.length === 0) return { total: 0, ot: 0, notas: 0 }
    try {
      return await countBranches(branches)
    } catch (error) {
      logger.warn("Operational count unified query failed; probing source branches", {
        event: "operational_count_unified_query_failed",
        sourceCount: branches.length,
        error: error instanceof Error ? error.message : String(error),
      })
      try {
        const recovery = await probeOperationalSourceBranches(branches)
        if (recovery.healthy.length === 0) {
          logger.error("Operational count failed: no source branch is healthy", {
            event: "operational_count_no_healthy_branch",
            sourceCount: branches.length,
          })
          return null
        }
        return await countBranches(recovery.healthy)
      } catch (recoveryError) {
        logger.error("Operational count failed after probing source branches", {
          event: "operational_count_failed",
          error: recoveryError instanceof Error ? recoveryError.message : String(recoveryError),
        })
        return null
      }
    }
  }

  const countRecords = async () => {
    if (!context.recordsToReviewWhere) return 0
    try {
      const result = await db.execute(sql`SELECT COUNT(*)::int AS total FROM ${mantRecords} WHERE ${context.recordsToReviewWhere}`)
      return Number(firstRow<{ total: number | string }>(result)?.total ?? 0)
    } catch (error) {
      logger.warn("Operational count of records to review failed", {
        event: "operational_count_records_failed",
        error: error instanceof Error ? error.message : String(error),
      })
      return 0
    }
  }

  const [union, registros, roleNotes] = await Promise.all([countUnion(), countRecords(), notesByRole])
  if (!union) return null
  return { total: union.total, ot: union.ot, notas: roleNotes ?? union.notas, registros }
}

/** El total de la cola. Lo conservan las pruebas que lo comparan con `getOperationalWorkQueue`. */
export async function getOperationalWorkCount(session: Session): Promise<number> {
  return (await getOperationalWorkCounts(session))?.total ?? 0
}

export function parseOperationalQueueFilters(input: Record<string, string | string[] | undefined>): OperationalQueueFilters {
  const take = (key: string) => {
    const value = input[key]
    return Array.isArray(value) ? value[0] : value
  }
  const allowedModules: OperationalModule[] = ["solicitudes", "aprobaciones", "compras", "recepciones", "entregas", "pdtp", "capa", "inspecciones", "documentacion", "ppa", "sst", "cphs", "miper", "incidentes", "permisos", "casos_reservados", "mantencion", "rrhh"]
  const allowedPriorities: WorkPriority[] = ["critical", "high", "normal", "low"]
  // "unassigned" y "mine" ya no tienen chip en /pendientes (decisión de producto
  // 2026-10-05): un ?quick= viejo cae en la vista por defecto, sin error.
  const allowedQuick: OperationalQuickFilter[] = ["all", "critical", "overdue", "today", "blocked"]
  const allowedSort: OperationalSort[] = ["priority", "due", "oldest", "newest"]
  const moduleParam = take("module")
  const priority = take("priority")
  const quick = take("quick")
  const sort = take("sort")
  return {
    q: take("q")?.slice(0, 160),
    module: moduleParam && allowedModules.includes(moduleParam as OperationalModule) ? moduleParam as OperationalModule : "all",
    worksiteId: take("faena") ?? "all",
    status: take("estado") ?? "all",
    priority: priority && allowedPriorities.includes(priority as WorkPriority) ? priority as WorkPriority : "all",
    quick: quick && allowedQuick.includes(quick as OperationalQuickFilter) ? quick as OperationalQuickFilter : "all",
    sort: sort && allowedSort.includes(sort as OperationalSort) ? sort as OperationalSort : DEFAULT_QUEUE_SORT,
    view: take("vista") === "equipo" ? "team" : "mine",
    cursor: take("cursor"),
  }
}
