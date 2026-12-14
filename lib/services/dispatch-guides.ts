/**
 * Guías de Despacho Internas (GDI) — servicio.
 *
 * Documento interno de traslado **Oficina CHOME → Faena**, para control y
 * trazabilidad logística. No es un DTE del SII: sin folio tributario, sin CAF,
 * sin firma electrónica, sin integración con el SII.
 *
 * ## Origen
 * Siempre la faena que representa la bodega de la oficina central. Se resuelve
 * en el backend (`resolveOfficeWorksite`) y nunca viaja en el formulario, así
 * que la dirección del traslado no es un dato de entrada: no existe
 * faena → oficina, faena → faena ni oficina → oficina.
 *
 * ## Integración con Bodega
 * Al despachar, cada línea genera **dos** movimientos de kardex dentro de la
 * misma transacción: `egreso_traslado` en la oficina y `ingreso_traslado` en la
 * faena de destino, ambos con `referenceType = 'dispatch_guide'` y
 * `referenceId = <id de la guía>`. Las dos patas existen porque el stock de
 * esta plataforma es por faena: descontar en la oficina sin abonar en el
 * destino haría desaparecer los bienes del inventario, que es justamente lo
 * que la guía documenta que no pasó.
 *
 * El bloqueo (`SELECT … FOR UPDATE`) sobre la fila de la guía es el punto de
 * serialización: dos despachos simultáneos de la misma guía se ordenan, y el
 * segundo encuentra el estado ya movido y falla sin descontar de nuevo.
 *
 * ## Recepción y diferencias
 * Confirmar la recepción **no** mueve stock: el traslado ya se registró al
 * despachar. Por eso esta versión no implementa recepción parcial ni
 * diferencias despachado/recibido: no hay base arquitectónica para stock "en
 * tránsito" (no existe una ubicación intermedia en `worksite_stock`), y
 * partirla en dos etapas dejaría a los bienes sin dueño mientras viajan. Una
 * diferencia real se regulariza hoy con el ajuste de inventario de Bodega
 * (`AJU-*`), que ya exige motivo y queda en el kardex.
 */

import { and, asc, count, desc, eq, gt, gte, inArray, lte, ne, notInArray, sql, type SQL } from "drizzle-orm"
import { db, type DB, type Tx } from "@/db"
import {
  dispatchGuideItems,
  dispatchGuides,
  fuelVehicles,
  inventoryMovements,
  mantPartsAllocationSources,
  mantPartsAllocations,
  purchaseOrderItems,
  purchaseOrders,
  purchaseRequestItems,
  purchaseRequests,
  products,
  receiptItems,
  receipts,
  systemSettings,
  users,
  workers,
  worksiteStock,
  worksites,
} from "@/db/schema"
import { textSearchSql } from "@/lib/adquisiciones/list-query"
import { nanoid } from "@/lib/id"
import { codeYear, formatQty, requiresWholeQuantity } from "@/lib/utils"
import { fromCents, roundQty, toCents } from "@/lib/stock/quantity"
import { compareLockKeys } from "@/lib/stock/lock-order"
import { isOfficeWorksiteName, OFFICE_WORKSITE_SETTING_KEY } from "@/lib/stock/office-worksite"
import { getProductAttributesByIds } from "@/lib/services/product-sizes"
import { formatVariantProductName } from "@/lib/products/variant-grouping"
import { omittedGuideLinesNotice } from "@/lib/purchasing/guide-omitted-lines"
import { nextCodeTx } from "@/lib/code-sequences"
import { recordAudit, recordStatusChange } from "@/lib/audit"
import { recordOperationalActivity } from "@/lib/services/operational-activity"
import { applyMovementTx } from "@/lib/services/stock"
import { closeOrderTx } from "@/lib/services/purchasing-module/receiving"
import {
  collectRequesterShortfallNoticesTx,
  flushRequesterShortfallNotifications,
  type PendingRequesterNotification,
  type RequesterShortfall,
} from "@/lib/services/requester-shortfall-notify"
import { receiveItemTx } from "@/lib/services/item-state"
import { notifyAfterCommit } from "@/lib/services/notifications"
import { notifyGuideDispatched } from "@/lib/services/purchasing-module/order-notifications"
import { notifyWorkOrderPartsReceived } from "@/lib/services/mantencion/work-orders/notifications"
import { notifyPartsNoteLinesArrived } from "@/lib/services/mantencion/parts-notes/notifications"
import { addToAllocationTx, lockForStockTx, shrinkAllocationsForSourceTx } from "@/lib/services/mantencion/parts"
import {
  lockOrdersOfLinesTx, noteItemIdsOfRequestItemsTx, noteItemIdsOfSourceTx, recalcNotesOfLinesTx,
} from "@/lib/services/mantencion/parts-notes/arrival-reversal"
import type { DispatchGuideInput } from "@/lib/validation/dispatch-guides"
import { isValidReason, reasonRequiredMessage } from "@/lib/validation/reason-thresholds"

/* ── Constantes de dominio ──────────────────────────────────────────────── */

/**
 * Respaldo del rótulo de origen cuando la faena-oficina no se puede resolver.
 * El nombre real sale de `officeWorksiteLabel`; esto es sólo la última carta.
 */

/**
 * Un repuesto viaja en guía sólo si su recepción en oficina le dio stock (`ingreso_oc` de esa
 * recepción y ese producto). Las recepciones anteriores al corte del ADR de mantención 0001
 * registraron cantidad recibida sin ingreso: trasladarlas sacaría stock ajeno de la oficina.
 * Se exige dentro de una consulta que ya une `receipt_items` y `products`.
 */
function sparePartEnteredOfficeStockSql(): SQL {
  return sql`(${products.isSparePart} = false OR EXISTS (
    SELECT 1 FROM ${inventoryMovements} AS office_ingress
    WHERE office_ingress.reference_type = 'receipt'
      AND office_ingress.reference_id = ${receiptItems.receiptId}
      AND office_ingress.product_id = ${products.id}
      AND office_ingress.type = 'ingreso_oc'
  ))`
}
export const OFFICE_ORIGIN_LABEL = "Oficina CHOME"

/** Referencia de kardex que une guía ↔ movimiento en los dos sentidos. */
export const DISPATCH_GUIDE_REFERENCE_TYPE = "dispatch_guide"

export { OFFICE_WORKSITE_SETTING_KEY }

export type DispatchGuideStatus = "draft" | "dispatched" | "partially_received" | "received" | "cancelled"

const CANCELLABLE_STATUSES: DispatchGuideStatus[] = ["draft", "dispatched", "partially_received", "received"]

/* ── Origen: la bodega de la oficina ────────────────────────────────────── */

export interface OfficeWorksite {
  id: string
  name: string
  code: string
}

type Reader = Pick<DB, "select">
type SettingsWriter = Pick<DB, "select" | "insert" | "delete">

/**
 * La bodega de la oficina no está configurada (o el ajuste apunta a una faena que ya no sirve).
 *
 * El mensaje se escribe para quien lo lee en pantalla —Secretaría, bodega—: dice qué no se puede
 * hacer, a quién pedirlo y dónde se arregla, sin nombrar claves de ajuste. Sólo un administrador
 * tiene `admin:ops_settings`. Sigue siendo un `Error`: donde se mueve stock, resolver mal la bodega
 * corrompe el kardex, así que el servicio lanza.
 */
export const OFFICE_WORKSITE_ADMIN_HINT =
  "Pídele a un administrador que la configure en Administración › Parámetros operativos."

export class OfficeWorksiteNotConfiguredError extends Error {
  readonly reason: "missing" | "inactive"

  constructor(reason: "missing" | "inactive") {
    super(
      reason === "inactive"
        ? "La bodega de la oficina configurada no existe o está inactiva, así que no se puede registrar este movimiento. "
          + OFFICE_WORKSITE_ADMIN_HINT
        : "La bodega de la oficina no está configurada, así que no se puede registrar este movimiento. "
          + OFFICE_WORKSITE_ADMIN_HINT,
    )
    this.name = "OfficeWorksiteNotConfiguredError"
    this.reason = reason
  }
}

export type OfficeWorksiteStatus =
  | { ok: true; worksite: OfficeWorksite }
  | { ok: false; reason: "missing" | "inactive"; message: string }

/**
 * Estado de la bodega de la oficina, sin lanzar: para que una pantalla avise antes de que el
 * usuario cargue datos que después no se podrán guardar. `resolveOfficeWorksite` es la misma
 * resolución pero lanza, que es lo que corresponde donde se mueve stock.
 */
export async function officeWorksiteStatus(client: Reader = db): Promise<OfficeWorksiteStatus> {
  const [setting] = await client
    .select({ value: systemSettings.value })
    .from(systemSettings)
    .where(eq(systemSettings.key, OFFICE_WORKSITE_SETTING_KEY))
    .limit(1)

  const configuredId = setting?.value?.trim()
  if (configuredId) {
    const [configured] = await client
      .select({ id: worksites.id, name: worksites.name, code: worksites.code })
      .from(worksites)
      .where(and(eq(worksites.id, configuredId), eq(worksites.isActive, true)))
      .limit(1)
    if (configured) return { ok: true, worksite: configured }
    const error = new OfficeWorksiteNotConfiguredError("inactive")
    return { ok: false, reason: "inactive", message: error.message }
  }

  // El catálogo de faenas es de una decena de filas: filtrar en memoria evita
  // depender de comparaciones sin acentos en SQL (y de que las soporte PGlite).
  const activeWorksites = await client
    .select({ id: worksites.id, name: worksites.name, code: worksites.code })
    .from(worksites)
    .where(eq(worksites.isActive, true))
    .orderBy(asc(worksites.code))

  const office = activeWorksites.find((worksite) => isOfficeWorksiteName(worksite.name))
  if (office) return { ok: true, worksite: office }

  const error = new OfficeWorksiteNotConfiguredError("missing")
  return { ok: false, reason: "missing", message: error.message }
}

/**
 * Resuelve la faena que representa la bodega de la oficina central.
 *
 * 1. `system_settings['warehouse.office_worksite_id']`, si está configurado.
 * 2. Si no, la faena activa cuyo nombre corresponda a la oficina
 *    ("Administración", "Oficina", "Oficina Central", "Casa Matriz").
 *
 * Nunca devuelve un texto: la guía guarda la FK a `worksites`, que es la que
 * permite descontar su stock. Lanza `OfficeWorksiteNotConfiguredError` si no hay
 * ninguna: no hay respaldo seguro donde se mueve stock.
 */
export async function resolveOfficeWorksite(client: Reader = db): Promise<OfficeWorksite> {
  const status = await officeWorksiteStatus(client)
  if (status.ok) return status.worksite
  throw new OfficeWorksiteNotConfiguredError(status.reason)
}

/**
 * El nombre de la oficina para mostrar en pantalla.
 *
 * Nunca lanza: un rótulo no puede voltear una página. `resolveOfficeWorksite`
 * sí lanza, y debe seguir haciéndolo donde vamos a mover stock —equivocarse de
 * bodega corrompe el kardex—, pero una lista o un subtítulo prefieren un
 * respaldo antes que un 500.
 */
export async function officeWorksiteLabel(client: Reader = db): Promise<string> {
  try {
    const status = await officeWorksiteStatus(client)
    return status.ok ? status.worksite.name : OFFICE_ORIGIN_LABEL
  } catch {
    return OFFICE_ORIGIN_LABEL
  }
}

/**
 * Fija (o borra) la faena que representa la oficina.
 *
 * Un id vacío borra el ajuste y devuelve el control al calce por nombre. La
 * faena tiene que existir y estar activa: guardar un id muerto convertiría cada
 * despacho en el error que motivó esta pantalla.
 */
export async function setOfficeWorksite(
  worksiteId: string,
  actor: DispatchGuideActor,
  client: SettingsWriter = db,
): Promise<void> {
  const target = worksiteId.trim()
  const now = new Date().toISOString()

  if (target) {
    const [worksite] = await client
      .select({ id: worksites.id, name: worksites.name, isActive: worksites.isActive })
      .from(worksites)
      .where(eq(worksites.id, target))
      .limit(1)
    if (!worksite) throw new Error("La faena indicada no existe")
    if (!worksite.isActive) throw new Error(`La faena "${worksite.name}" no está activa`)
  }

  const [previous] = await client
    .select({ value: systemSettings.value })
    .from(systemSettings)
    .where(eq(systemSettings.key, OFFICE_WORKSITE_SETTING_KEY))
    .limit(1)

  if (target) {
    await client.insert(systemSettings)
      .values({ key: OFFICE_WORKSITE_SETTING_KEY, value: target, updatedAt: now })
      .onConflictDoUpdate({ target: systemSettings.key, set: { value: target, updatedAt: now } })
  } else {
    await client.delete(systemSettings).where(eq(systemSettings.key, OFFICE_WORKSITE_SETTING_KEY))
  }

  await recordAudit({
    userId:     actor.userId,
    userEmail:  actor.userEmail,
    action:     "update",
    entityType: "system_settings",
    entityId:   OFFICE_WORKSITE_SETTING_KEY,
    oldState:   { worksiteId: previous?.value ?? null },
    newState:   { worksiteId: target || null },
  }, client)
}

/** Faenas activas ofrecibles como oficina, y cuál rige hoy. */
export async function officeWorksiteOptions(): Promise<{
  worksites: OfficeWorksite[]
  configuredId: string
  resolvedId: string | null
}> {
  const [rows, setting, resolved] = await Promise.all([
    db.select({ id: worksites.id, name: worksites.name, code: worksites.code })
      .from(worksites).where(eq(worksites.isActive, true)).orderBy(asc(worksites.code)),
    db.select({ value: systemSettings.value }).from(systemSettings)
      .where(eq(systemSettings.key, OFFICE_WORKSITE_SETTING_KEY)).limit(1),
    officeWorksiteStatus(),
  ])
  return { worksites: rows, configuredId: setting[0]?.value?.trim() ?? "", resolvedId: resolved.ok ? resolved.worksite.id : null }
}

/* ── Altas y edición ────────────────────────────────────────────────────── */

export interface DispatchGuideActor {
  userId: string
  userEmail?: string
}

type WorksiteScope = string[] | "all"

function assertWorksiteScope(scope: WorksiteScope, worksiteId: string) {
  if (scope !== "all" && !scope.includes(worksiteId)) {
    throw new Error("No tienes acceso a la faena de destino")
  }
}

async function assertDestination(tx: Tx, officeId: string, destinationWorksiteId: string, scope: WorksiteScope) {
  if (destinationWorksiteId === officeId) {
    throw new Error("El destino debe ser una faena distinta de la bodega de origen")
  }
  const [destination] = await tx
    .select({ id: worksites.id, name: worksites.name, isActive: worksites.isActive })
    .from(worksites)
    .where(eq(worksites.id, destinationWorksiteId))
    .limit(1)
  if (!destination) throw new Error("La faena de destino no existe")
  if (!destination.isActive) throw new Error(`La faena "${destination.name}" no está activa`)
  assertWorksiteScope(scope, destination.id)
  return destination
}

/**
 * Lo que se cuenta viaja entero. La línea trae su propia unidad y el producto
 * la suya, y no siempre coinciden («unidad» contra «caja»): basta que una sea
 * contable para exigir un entero. Así una petición armada a mano no se salta
 * la regla declarando «kg» para un casco.
 */
function assertWholeQuantity(name: string, quantity: number, units: Array<string | null | undefined>) {
  if (Number.isInteger(quantity)) return
  const countedUnit = units.find((unit) => requiresWholeQuantity(unit))
  if (countedUnit === undefined) return
  throw new Error(`${name} se registra en cantidades enteras (${countedUnit}); indicaste ${formatQty(quantity)}.`)
}

async function assertItemProducts(tx: Tx, items: DispatchGuideInput["items"]) {
  const productIds = [...new Set(items.map((item) => item.productId))]
  const rows = await tx
    .select({ id: products.id, name: products.name, isActive: products.isActive, unitOfMeasure: products.unitOfMeasure })
    .from(products)
    .where(inArray(products.id, productIds))

  if (rows.length !== productIds.length) {
    throw new Error("Hay líneas que apuntan a un producto que no existe en el catálogo")
  }
  const inactive = rows.filter((row) => !row.isActive)
  if (inactive.length > 0) {
    throw new Error(`Producto no disponible: ${inactive.map((row) => row.name).join(", ")}`)
  }
  const productById = new Map(rows.map((row) => [row.id, row]))
  for (const item of items) {
    const product = productById.get(item.productId)!
    assertWholeQuantity(product.name, item.quantity, [product.unitOfMeasure, item.unitOfMeasure])
  }
}

async function assertWorkerRefs(tx: Tx, ids: Array<string | null | undefined>) {
  const workerIds = [...new Set(ids.filter((id): id is string => !!id))]
  if (workerIds.length === 0) return
  const rows = await tx
    .select({ id: workers.id, isActive: workers.isActive })
    .from(workers)
    .where(inArray(workers.id, workerIds))
  if (rows.length !== workerIds.length) throw new Error("Un colaborador indicado no existe")
  if (rows.some((row) => !row.isActive)) throw new Error("Un colaborador indicado está inactivo")
}

async function assertVehicleRef(tx: Tx, vehicleId: string | null | undefined) {
  if (!vehicleId) return
  const [vehicle] = await tx
    .select({ id: fuelVehicles.id, isActive: fuelVehicles.isActive })
    .from(fuelVehicles)
    .where(eq(fuelVehicles.id, vehicleId))
    .limit(1)
  if (!vehicle) throw new Error("El vehículo indicado no existe")
  if (!vehicle.isActive) throw new Error("El vehículo indicado está inactivo")
}

function itemRows(guideId: string, items: DispatchGuideInput["items"]) {
  return items.map((item, index) => ({
    id:            nanoid(),
    guideId,
    productId:     item.productId,
    quantity:      item.quantity,
    unitOfMeasure: item.unitOfMeasure,
    notes:         item.notes ?? null,
    sortOrder:     index,
  }))
}

/**
 * F67: una línea recibida en oficina que NO entra a la guía de despacho. Una guía sólo lleva productos del catálogo (mueve stock y
 * el movimiento exige el producto), así que lo que se pidió en texto libre se queda fuera. Antes se omitía sin decirlo: la guía
 * salía con «1 línea · 4 en total» y la otra línea quedaba «Recibido en oficina» sin que nadie supiera por qué ni qué hacer.
 */
export interface OmittedGuideLine {
  receiptItemId: string
  name: string
  quantity: number
  unitOfMeasure: string
}

/**
 * Las líneas de una recepción en oficina que no pueden viajar en guía por no tener producto de catálogo. Es la contraparte exacta
 * de la unión interna con `products` de `prepareDispatchGuideForOfficeReceiptTx`: lo que esa consulta deja fuera por falta de
 * producto es lo que esta lista. Los servicios no cuentan: nunca viajan, no son un faltante. Un servicio del catálogo ya queda fuera
 * porque tiene producto; uno en texto libre no lo tiene, así que se excluye por el tipo de su solicitud (`servicios`).
 */
export async function listOmittedGuideLines(client: Reader, receiptId: string): Promise<OmittedGuideLine[]> {
  const rows = await client
    .select({
      receiptItemId: receiptItems.id,
      name: purchaseOrderItems.productNameFree,
      quantity: receiptItems.quantityReceived,
      unitOfMeasure: purchaseOrderItems.unitOfMeasure,
    })
    .from(receiptItems)
    .innerJoin(purchaseOrderItems, eq(receiptItems.purchaseOrderItemId, purchaseOrderItems.id))
    .leftJoin(purchaseRequestItems, eq(purchaseRequestItems.id, purchaseOrderItems.requestItemId))
    .leftJoin(purchaseRequests, eq(purchaseRequests.id, purchaseRequestItems.requestId))
    .where(and(
      eq(receiptItems.receiptId, receiptId),
      sql`${purchaseOrderItems.productId} IS NULL`,
      gt(receiptItems.quantityReceived, 0),
      sql`${purchaseRequests.requestType} IS DISTINCT FROM 'servicios'`,
    ))
    .orderBy(asc(receiptItems.id))
  return rows.map((row) => ({ ...row, name: row.name?.trim() || "(sin nombre)" }))
}

export interface PreparedDispatchGuide {
  id: string
  code: string
  itemCount: number
  /** Las líneas de la recepción que quedaron fuera de la guía por no tener producto de catálogo (F67). */
  omittedLines: OmittedGuideLine[]
}

/**
 * Prepara la GDI desde una recepción de proveedor ya confirmada en oficina.
 *
 * Esta función corre dentro de la misma transacción que inserta la recepción:
 * si falla, no queda una recepción sin su siguiente paso. Sólo toma bienes de
 * catálogo, omite servicios y usa la cantidad buena de ese comprobante. La
 * faena de la OC es la única destination; los históricos sin estas FK siguen
 * siendo válidos y no entran por este camino.
 */
export async function prepareDispatchGuideForOfficeReceiptTx(
  tx: Tx,
  input: { receiptId: string; purchaseOrderId: string; preparedBy: string; userEmail?: string },
): Promise<PreparedDispatchGuide | null> {
  const [receipt] = await tx
    .select({
      id: receipts.id,
      locationType: receipts.locationType,
      purchaseOrderId: receipts.purchaseOrderId,
    })
    .from(receipts)
    .where(eq(receipts.id, input.receiptId))
    .limit(1)
  if (!receipt || receipt.purchaseOrderId !== input.purchaseOrderId) {
    throw new Error("La recepción no pertenece a la orden de compra")
  }
  if (receipt.locationType !== "office") return null

  const [order] = await tx
    .select({ id: purchaseOrders.id, deliveryMode: purchaseOrders.deliveryMode, worksiteId: purchaseOrders.worksiteId })
    .from(purchaseOrders)
    .where(eq(purchaseOrders.id, input.purchaseOrderId))
    .limit(1)
  if (!order || order.deliveryMode !== "via_oficina") return null

  const office = await resolveOfficeWorksite(tx)
  if (order.worksiteId === office.id) return null

  // A retried transaction/action must not mint a second document for the same
  // receipt. A later partial dispatch can create another draft explicitly with
  // the remaining quantities; this automatic preparation is idempotent.
  const [existing] = await tx
    .select({ id: dispatchGuides.id, code: dispatchGuides.code })
    .from(dispatchGuides)
    .where(and(eq(dispatchGuides.receiptId, input.receiptId), ne(dispatchGuides.status, "cancelled")))
    .limit(1)
  const omittedLines = await listOmittedGuideLines(tx, input.receiptId)
  if (existing) return { ...existing, itemCount: 0, omittedLines }

  const rows = await tx
    .select({
      purchaseOrderItemId: purchaseOrderItems.id,
      receiptItemId: receiptItems.id,
      productId: products.id,
      quantity: receiptItems.quantityReceived,
      unitOfMeasure: purchaseOrderItems.unitOfMeasure,
      notes: receiptItems.notes,
    })
    .from(receiptItems)
    .innerJoin(receipts, eq(receiptItems.receiptId, receipts.id))
    .innerJoin(purchaseOrders, eq(receipts.purchaseOrderId, purchaseOrders.id))
    .innerJoin(purchaseOrderItems, eq(receiptItems.purchaseOrderItemId, purchaseOrderItems.id))
    .innerJoin(products, eq(purchaseOrderItems.productId, products.id))
    .where(and(
      eq(receiptItems.receiptId, input.receiptId),
      eq(receipts.purchaseOrderId, input.purchaseOrderId),
      eq(purchaseOrderItems.purchaseOrderId, input.purchaseOrderId),
      eq(products.isService, false),
      gt(receiptItems.quantityReceived, 0),
      sparePartEnteredOfficeStockSql(),
    ))
    .orderBy(asc(receiptItems.id))

  if (rows.length === 0) return null

  const id = nanoid()
  const now = new Date().toISOString()
  const code = await nextCodeTx(tx, "GDI")
  await tx.insert(dispatchGuides).values({
    id,
    code,
    status: "draft",
    originWorksiteId: office.id,
    destinationWorksiteId: order.worksiteId,
    purchaseOrderId: input.purchaseOrderId,
    receiptId: input.receiptId,
    issuedBy: input.preparedBy,
    issuedAt: now,
    createdAt: now,
    updatedAt: now,
  })
  await tx.insert(dispatchGuideItems).values(rows.map((row, index) => ({
    id: nanoid(),
    guideId: id,
    productId: row.productId,
    purchaseOrderItemId: row.purchaseOrderItemId,
    receiptItemId: row.receiptItemId,
    quantity: row.quantity,
    unitOfMeasure: row.unitOfMeasure,
    notes: row.notes,
    sortOrder: index,
  })))

  await recordStatusChange({
    entityType: "dispatch_guide",
    entityId: id,
    fromStatus: null,
    toStatus: "draft",
    changedBy: input.preparedBy,
  }, tx)
  await recordAudit({
    userId: input.preparedBy,
    userEmail: input.userEmail,
    action: "create",
    entityType: "dispatch_guide",
    entityId: id,
    entityCode: code,
    newState: {
      source: "office_receipt",
      receiptId: input.receiptId,
      purchaseOrderId: input.purchaseOrderId,
      destinationWorksiteId: order.worksiteId,
      itemCount: rows.length,
    },
  }, tx)

  return { id, code, itemCount: rows.length, omittedLines }
}

/** Crea otra GDI para el saldo de una recepción que se despacha por partes. */
export async function prepareAdditionalDispatchGuideForOfficeReceipt(
  receiptId: string,
  actor: DispatchGuideActor,
  scope: WorksiteScope = "all",
): Promise<PreparedDispatchGuide> {
  return db.transaction(async (tx) => {
    const [receipt] = await tx
      .select({ id: receipts.id, purchaseOrderId: receipts.purchaseOrderId, locationType: receipts.locationType })
      .from(receipts)
      .where(eq(receipts.id, receiptId))
      .for("update")
    if (!receipt || receipt.locationType !== "office") throw new Error("La recepción de origen no es una recepción en oficina")

    const [order] = await tx
      .select({ id: purchaseOrders.id, worksiteId: purchaseOrders.worksiteId, deliveryMode: purchaseOrders.deliveryMode })
      .from(purchaseOrders)
      .where(eq(purchaseOrders.id, receipt.purchaseOrderId))
      .for("update")
    if (!order || order.deliveryMode !== "via_oficina") throw new Error("La OC no requiere traslado Oficina → Faena")
    const office = await resolveOfficeWorksite(tx)
    if (order.worksiteId === office.id) throw new Error("La OC tiene destino final en oficina")
    assertWorksiteScope(scope, order.worksiteId)

    const rows = await tx
      .select({
        receiptItemId: receiptItems.id,
        purchaseOrderItemId: purchaseOrderItems.id,
        productId: products.id,
        quantity: receiptItems.quantityReceived,
        unitOfMeasure: purchaseOrderItems.unitOfMeasure,
        notes: receiptItems.notes,
      })
      .from(receiptItems)
      .innerJoin(purchaseOrderItems, eq(receiptItems.purchaseOrderItemId, purchaseOrderItems.id))
      .innerJoin(products, eq(purchaseOrderItems.productId, products.id))
      .where(and(
        eq(receiptItems.receiptId, receiptId),
        eq(purchaseOrderItems.purchaseOrderId, order.id),
        eq(products.isService, false),
        gt(receiptItems.quantityReceived, 0),
        sparePartEnteredOfficeStockSql(),
      ))
      .orderBy(asc(receiptItems.id))
    const activeIds = rows.map((row) => row.receiptItemId)
    const omittedLines = await listOmittedGuideLines(tx, receiptId)
    if (activeIds.length === 0) {
      throw new Error(omittedLines.length > 0
        ? `Esta recepción no tiene bienes trasladables: ${omittedGuideLinesNotice(omittedLines)}`
        : "Esta recepción no tiene bienes trasladables")
    }

    const allocated = await tx
      .select({ receiptItemId: dispatchGuideItems.receiptItemId, quantity: sql<number>`coalesce(sum(${dispatchGuideItems.quantity}), 0)` })
      .from(dispatchGuideItems)
      .innerJoin(dispatchGuides, eq(dispatchGuideItems.guideId, dispatchGuides.id))
      .where(and(inArray(dispatchGuideItems.receiptItemId, activeIds), ne(dispatchGuides.status, "cancelled")))
      .groupBy(dispatchGuideItems.receiptItemId)
    const allocatedByReceiptItem = new Map(allocated.map((row) => [row.receiptItemId, Number(row.quantity)]))
    const remaining = rows.flatMap((row) => {
      const quantity = row.quantity - (allocatedByReceiptItem.get(row.receiptItemId) ?? 0)
      return quantity > 1e-9 ? [{ ...row, quantity }] : []
    })
    if (remaining.length === 0) throw new Error("No quedan cantidades recibidas disponibles para otro despacho")

    const [existingDraft] = await tx
      .select({ id: dispatchGuides.id, code: dispatchGuides.code })
      .from(dispatchGuides)
      .where(and(eq(dispatchGuides.receiptId, receiptId), eq(dispatchGuides.status, "draft")))
      .limit(1)
    if (existingDraft) return { ...existingDraft, itemCount: 0, omittedLines }

    const id = nanoid()
    const now = new Date().toISOString()
    const code = await nextCodeTx(tx, "GDI")
    await tx.insert(dispatchGuides).values({
      id, code, status: "draft", originWorksiteId: office.id, destinationWorksiteId: order.worksiteId,
      purchaseOrderId: order.id, receiptId, issuedBy: actor.userId, issuedAt: now, createdAt: now, updatedAt: now,
    })
    await tx.insert(dispatchGuideItems).values(remaining.map((row, index) => ({
      id: nanoid(), guideId: id, productId: row.productId, purchaseOrderItemId: row.purchaseOrderItemId,
      receiptItemId: row.receiptItemId, quantity: row.quantity, unitOfMeasure: row.unitOfMeasure,
      notes: row.notes, sortOrder: index,
    })))
    await recordStatusChange({ entityType: "dispatch_guide", entityId: id, fromStatus: null, toStatus: "draft", changedBy: actor.userId }, tx)
    await recordAudit({
      userId: actor.userId, userEmail: actor.userEmail, action: "create", entityType: "dispatch_guide", entityId: id, entityCode: code,
      newState: { source: "office_receipt_remainder", receiptId, purchaseOrderId: order.id, itemCount: remaining.length },
    }, tx)
    return { id, code, itemCount: remaining.length, omittedLines }
  })
}

/**
 * Crea la guía en estado borrador con su correlativo definitivo.
 *
 * El folio se reserva acá (misma convención que OC y solicitudes) usando la
 * SEQUENCE nativa: es atómica y a prueba de concurrencia.
 */
export async function createDispatchGuide(
  input: DispatchGuideInput,
  actor: DispatchGuideActor,
  scope: WorksiteScope = "all",
): Promise<{ id: string; code: string }> {
  return db.transaction(async (tx) => {
    const office = await resolveOfficeWorksite(tx)
    const destination = await assertDestination(tx, office.id, input.destinationWorksiteId, scope)
    await assertItemProducts(tx, input.items)
    await assertWorkerRefs(tx, [input.dispatcherWorkerId, input.receiverWorkerId, input.driverWorkerId])
    await assertVehicleRef(tx, input.vehicleId)

    const id = nanoid()
    const now = new Date().toISOString()
    const code = await nextCodeTx(tx, "GDI")

    await tx.insert(dispatchGuides).values({
      id,
      code,
      status: "draft",
      originWorksiteId:      office.id,
      destinationWorksiteId: destination.id,
      issuedBy:              actor.userId,
      issuedAt:              now,
      dispatcherWorkerId:    input.dispatcherWorkerId ?? null,
      receiverWorkerId:      input.receiverWorkerId ?? null,
      vehicleId:             input.vehicleId ?? null,
      driverWorkerId:        input.driverWorkerId ?? null,
      notes:                 input.notes ?? null,
      createdAt:             now,
      updatedAt:             now,
    })
    await tx.insert(dispatchGuideItems).values(itemRows(id, input.items))

    await recordStatusChange({
      entityType: "dispatch_guide",
      entityId:   id,
      fromStatus: null,
      toStatus:   "draft",
      changedBy:  actor.userId,
    }, tx)
    await recordAudit({
      userId:     actor.userId,
      userEmail:  actor.userEmail,
      action:     "create",
      entityType: "dispatch_guide",
      entityId:   id,
      entityCode: code,
      newState: {
        originWorksiteId:      office.id,
        destinationWorksiteId: destination.id,
        items: input.items.length,
      },
    }, tx)

    return { id, code }
  })
}

/**
 * Empareja cada fila editada de una GDI de adquisiciones con el renglón del
 * borrador del que sale, para conservar sus vínculos a la OC y a la recepción.
 *
 * Se identifica por `sourceGuideItemId`. Si falta —un cliente anterior a este
 * campo—, se acepta sólo cuando el producto tiene un único renglón de origen:
 * con dos líneas del mismo producto no hay forma de saber a cuál va la cantidad.
 */
function resolveLinkedEditSources<T extends { id: string; productId: string }>(
  existing: T[],
  items: Array<{ productId: string; sourceGuideItemId?: string | null }>,
): T[] {
  const byId = new Map(existing.map((item) => [item.id, item]))
  return items.map((item) => {
    if (item.sourceGuideItemId) {
      const source = byId.get(item.sourceGuideItemId)
      if (!source || source.productId !== item.productId) {
        throw new Error("Una GDI de adquisiciones sólo puede usar bienes de su recepción de origen")
      }
      return source
    }
    const candidates = existing.filter((source) => source.productId === item.productId)
    if (candidates.length === 0) {
      throw new Error("Una GDI de adquisiciones sólo puede usar bienes de su recepción de origen")
    }
    if (candidates.length > 1) {
      throw new Error("Este producto viene en más de una línea de la OC: indica la línea de origen de cada cantidad")
    }
    return candidates[0]!
  })
}

/** Edita un borrador: reemplaza cabecera y líneas. Fuera de `draft` falla. */
export async function updateDispatchGuide(
  guideId: string,
  input: DispatchGuideInput,
  actor: DispatchGuideActor,
  scope: WorksiteScope = "all",
): Promise<void> {
  await db.transaction(async (tx) => {
    const guide = await lockGuide(tx, guideId)
    if (guide.status !== "draft") {
      throw new Error("Solo una guía en borrador puede editarse. Una guía despachada es un hecho histórico.")
    }
    assertWorksiteScope(scope, guide.destinationWorksiteId)
    const destination = await assertDestination(tx, guide.originWorksiteId, input.destinationWorksiteId, scope)
    if (guide.purchaseOrderId && destination.id !== guide.destinationWorksiteId) {
      throw new Error("La faena de una GDI de adquisiciones se hereda de la OC y no puede cambiarse")
    }
    await assertItemProducts(tx, input.items)
    await assertWorkerRefs(tx, [input.dispatcherWorkerId, input.receiverWorkerId, input.driverWorkerId])
    await assertVehicleRef(tx, input.vehicleId)

    const now = new Date().toISOString()
    await tx.update(dispatchGuides).set({
      destinationWorksiteId: destination.id,
      dispatcherWorkerId:    input.dispatcherWorkerId ?? null,
      receiverWorkerId:      input.receiverWorkerId ?? null,
      vehicleId:             input.vehicleId ?? null,
      driverWorkerId:        input.driverWorkerId ?? null,
      notes:                 input.notes ?? null,
      updatedAt:             now,
    }).where(and(eq(dispatchGuides.id, guideId), eq(dispatchGuides.status, "draft")))

    if (guide.purchaseOrderId) {
      // Una GDI nacida de una recepción no puede cambiar de OC, faena ni
      // producto. Sí puede seleccionar menos cantidad/líneas para un despacho
      // parcial; las FK hacia OC/recepción se conservan al reemplazar sólo el
      // borrador, antes de que exista un hecho histórico.
      const existingItems = await tx
        .select({
          id: dispatchGuideItems.id,
          productId: dispatchGuideItems.productId,
          purchaseOrderItemId: dispatchGuideItems.purchaseOrderItemId,
          receiptItemId: dispatchGuideItems.receiptItemId,
        })
        .from(dispatchGuideItems)
        .where(eq(dispatchGuideItems.guideId, guideId))
      const sources = resolveLinkedEditSources(existingItems, input.items)
      await tx.delete(dispatchGuideItems).where(eq(dispatchGuideItems.guideId, guideId))
      await tx.insert(dispatchGuideItems).values(input.items.map((item, index) => {
        const source = sources[index]!
        return {
          id: nanoid(),
          guideId,
          productId: item.productId,
          purchaseOrderItemId: source.purchaseOrderItemId,
          receiptItemId: source.receiptItemId,
          quantity: item.quantity,
          unitOfMeasure: item.unitOfMeasure,
          notes: item.notes ?? null,
          sortOrder: index,
        }
      }))

      await recordAudit({
        userId: actor.userId,
        userEmail: actor.userEmail,
        action: "update",
        entityType: "dispatch_guide",
        entityId: guideId,
        entityCode: guide.code,
        oldState: { destinationWorksiteId: guide.destinationWorksiteId, source: "office_receipt" },
        newState: { destinationWorksiteId: destination.id, items: input.items.length, source: "office_receipt" },
      }, tx)
      return
    }

    // Una línea de origen sólo existe en guías de adquisiciones. En una manual
    // permitiría repetir el producto saltándose la regla del schema.
    if (input.items.some((item) => item.sourceGuideItemId)) {
      throw new Error("Una guía manual no tiene líneas de recepción de origen")
    }
    await tx.delete(dispatchGuideItems).where(eq(dispatchGuideItems.guideId, guideId))
    await tx.insert(dispatchGuideItems).values(itemRows(guideId, input.items))

    await recordAudit({
      userId:     actor.userId,
      userEmail:  actor.userEmail,
      action:     "update",
      entityType: "dispatch_guide",
      entityId:   guideId,
      entityCode: guide.code,
      oldState:   { destinationWorksiteId: guide.destinationWorksiteId },
      newState:   { destinationWorksiteId: destination.id, items: input.items.length },
    }, tx)
  })
}

/* ── Transiciones ───────────────────────────────────────────────────────── */

async function lockGuide(tx: Tx, guideId: string) {
  const [guide] = await tx
    .select()
    .from(dispatchGuides)
    .where(eq(dispatchGuides.id, guideId))
    .for("update")
  if (!guide) throw new Error("Guía de despacho no encontrada")
  return guide
}

async function guideItemsTx(tx: Tx, guideId: string) {
  const rows = await tx
    .select({
      id:        dispatchGuideItems.id,
      productId: dispatchGuideItems.productId,
      purchaseOrderItemId: dispatchGuideItems.purchaseOrderItemId,
      receiptItemId: dispatchGuideItems.receiptItemId,
      quantity:  dispatchGuideItems.quantity,
      unitOfMeasure: dispatchGuideItems.unitOfMeasure,
      quantityReceived: dispatchGuideItems.quantityReceived,
      differenceReason: dispatchGuideItems.differenceReason,
      name:      products.name,
      isService: products.isService,
      isSparePart: products.isSparePart,
    })
    .from(dispatchGuideItems)
    .innerJoin(products, eq(dispatchGuideItems.productId, products.id))
    .where(eq(dispatchGuideItems.guideId, guideId))
    .orderBy(asc(dispatchGuideItems.sortOrder))

  // La guía es el documento que viaja con la carga y se coteja en faena: sin la
  // talla, «Zapato SteelPro ×10» no se puede verificar contra lo que llegó.
  const attributesById = await getProductAttributesByIds(rows.map((row) => row.productId), tx)
  return rows.map((row) => ({
    ...row,
    name: formatVariantProductName(row.name, attributesById.get(row.productId)),
  }))
}

/**
 * Serializes each OC line and proves that all active guides together fit inside
 * what arrived in office. Drafts reserve their selected quantity as well, so a
 * second operator cannot prepare two documents for the same units and rely on
 * the stock check alone.
 */
async function assertGuideQuantitiesWithinOfficeReceipt(
  tx: Tx,
  guide: { id: string; purchaseOrderId: string | null; destinationWorksiteId: string },
  items: Array<{
    purchaseOrderItemId: string | null
    quantity: number
    isService: boolean
  }>,
) {
  if (!guide.purchaseOrderId) return
  if (items.some((item) => !item.purchaseOrderItemId)) {
    throw new Error("La guía asociada a adquisiciones tiene una línea sin trazabilidad de OC")
  }

  const poItemIds = items.map((item) => item.purchaseOrderItemId as string)
  const lockedItems = await tx
    .select({
      id: purchaseOrderItems.id,
      quantity: purchaseOrderItems.quantity,
      quantityOfficeReceived: purchaseOrderItems.quantityOfficeReceived,
      productId: purchaseOrderItems.productId,
      purchaseOrderId: purchaseOrderItems.purchaseOrderId,
    })
    .from(purchaseOrderItems)
    .where(inArray(purchaseOrderItems.id, poItemIds))
    .orderBy(asc(purchaseOrderItems.id))
    .for("update")
  if (lockedItems.length !== poItemIds.length || lockedItems.some((item) => item.purchaseOrderId !== guide.purchaseOrderId)) {
    throw new Error("La guía contiene una línea que ya no pertenece a su orden de compra")
  }
  if (lockedItems.some((item) => !item.productId)) {
    throw new Error("Los servicios no pueden formar parte de una guía de despacho interna")
  }

  const allocations = await tx
    .select({
      purchaseOrderItemId: dispatchGuideItems.purchaseOrderItemId,
      quantity: sql<number>`coalesce(sum(${dispatchGuideItems.quantity}), 0)`,
    })
    .from(dispatchGuideItems)
    .innerJoin(dispatchGuides, eq(dispatchGuideItems.guideId, dispatchGuides.id))
    .where(and(
      inArray(dispatchGuideItems.purchaseOrderItemId, poItemIds),
      ne(dispatchGuides.status, "cancelled"),
    ))
    .groupBy(dispatchGuideItems.purchaseOrderItemId)
  const allocatedByItem = new Map(allocations.map((row) => [row.purchaseOrderItemId, Number(row.quantity)]))

  const order = lockedItems[0]
  if (!order || order.purchaseOrderId !== guide.purchaseOrderId) {
    throw new Error("La guía no tiene una OC válida")
  }
  const [purchaseOrder] = await tx
    .select({ worksiteId: purchaseOrders.worksiteId })
    .from(purchaseOrders)
    .where(eq(purchaseOrders.id, guide.purchaseOrderId))
    .limit(1)
  if (!purchaseOrder || purchaseOrder.worksiteId !== guide.destinationWorksiteId) {
    throw new Error("La faena de la guía no coincide con la faena de su orden de compra")
  }

  const shortages = lockedItems.flatMap((poItem) => {
    const allocated = allocatedByItem.get(poItem.id) ?? 0
    const received = poItem.quantityOfficeReceived ?? 0
    return allocated > received + 1e-9
      ? [`OC ${poItem.id}: recibidas ${received}, comprometidas ${allocated}`]
      : []
  })
  if (shortages.length > 0) {
    throw new Error(`No se puede despachar más de lo recibido en oficina: ${shortages.join("; ")}`)
  }
}

/**
 * Pre-chequeo de saldo con mensaje por producto.
 *
 * No sustituye la validación de `applyMovementTx` (esa es la que gana la
 * carrera y la que impide stock negativo): existe para que el usuario lea
 * *qué* falta en vez de un "disponible 3, solicitado 10" sin nombre.
 */
async function assertEnoughStock(
  tx: Tx,
  worksiteId: string,
  items: Array<{ productId: string; quantity: number; name: string }>,
  buildMessage: (shortages: string[]) => string,
) {
  const stockRows = await tx
    .select({ productId: worksiteStock.productId, quantity: worksiteStock.quantity })
    .from(worksiteStock)
    .where(and(
      eq(worksiteStock.worksiteId, worksiteId),
      inArray(worksiteStock.productId, items.map((item) => item.productId)),
    ))
  const available = new Map(stockRows.map((row) => [row.productId, row.quantity]))

  // Una guía de adquisiciones puede traer el mismo producto en varias líneas
  // (una por línea de OC): el saldo se compara contra la suma, no línea a línea.
  // Todo en centésimas enteras: sumar floats da 0,30000000000000004 y deja fuera un saldo exacto (ADR 0001, NP-2).
  const required = new Map<string, { name: string; quantity: number }>()
  for (const item of items) {
    const current = required.get(item.productId)
    required.set(item.productId, { name: item.name, quantity: roundQty(fromCents(toCents(current?.quantity) + toCents(item.quantity))) })
  }

  const shortages = [...required.entries()]
    .filter(([productId, need]) => toCents(available.get(productId)) < toCents(need.quantity))
    .map(([productId, need]) => `${need.name} (disponible ${available.get(productId) ?? 0}, requerido ${need.quantity})`)

  if (shortages.length > 0) throw new Error(buildMessage(shortages))
}

/**
 * Repuestos de la guía que traen OT (ADR mantención 0001, D11): cada línea con
 * `purchaseOrderItemId` apunta a un ítem de solicitud, y éste a la OT y, si nació de
 * una nota de pedido, a su línea. Es la trazabilidad de la reserva que nace al
 * despachar. Sin OT no hay reserva: el repuesto llega a la faena como stock libre.
 */
async function sparePartTracesTx(
  tx: Tx,
  items: Array<{ purchaseOrderItemId: string | null; isSparePart: boolean }>,
): Promise<Map<string, { requestItemId: string; workOrderId: string; partsNoteItemId: string | null }>> {
  const orderItemIds = items.flatMap((item) => (item.isSparePart && item.purchaseOrderItemId ? [item.purchaseOrderItemId] : []))
  if (orderItemIds.length === 0) return new Map()
  const rows = await tx
    .select({
      orderItemId: purchaseOrderItems.id,
      requestItemId: purchaseRequestItems.id,
      workOrderId: purchaseRequestItems.workOrderId,
      partsNoteItemId: purchaseRequestItems.partsNoteItemId,
    })
    .from(purchaseOrderItems)
    .innerJoin(purchaseRequestItems, eq(purchaseRequestItems.id, purchaseOrderItems.requestItemId))
    .where(inArray(purchaseOrderItems.id, orderItemIds))
  return new Map(rows.flatMap((row) => (row.workOrderId
    ? [[row.orderItemId, { requestItemId: row.requestItemId, workOrderId: row.workOrderId, partsNoteItemId: row.partsNoteItemId }] as const]
    : [])))
}

/**
 * Despacha la guía: descuenta en la oficina, abona en la faena y sella el
 * documento. Todo en una transacción; si algo falla, no queda ni stock movido
 * ni guía despachada.
 */
export async function dispatchDispatchGuide(
  guideId: string,
  actor: DispatchGuideActor,
  scope: WorksiteScope = "all",
): Promise<{ code: string; movements: number }> {
  const dispatched = await db.transaction(async (tx) => {
    const guide = await lockGuide(tx, guideId)
    if (guide.status !== "draft") {
      throw new Error(
        guide.status === "cancelled"
          ? "La guía está anulada y no puede despacharse"
          : "La guía ya fue despachada",
      )
    }
    assertWorksiteScope(scope, guide.destinationWorksiteId)

    const items = await guideItemsTx(tx, guideId)
    if (items.length === 0) throw new Error("La guía no tiene elementos que despachar")
    await assertGuideQuantitiesWithinOfficeReceipt(tx, guide, items)
    if (items.some((item) => item.isService)) {
      throw new Error("Los servicios no pueden formar parte de una guía de despacho interna")
    }

    const [destination] = await tx
      .select({ name: worksites.name })
      .from(worksites)
      .where(eq(worksites.id, guide.destinationWorksiteId))
      .limit(1)
    const destinationName = destination?.name ?? "faena"

    // Regla de bloqueo 3: las OT de las líneas, la faena de destino y las filas de stock de los
    // repuestos se toman ANTES de cualquier movimiento, en el orden global (OT → faena → stock).
    const traces = await sparePartTracesTx(tx, items)
    const spareParts = items.filter((item) => item.isSparePart)
    if (spareParts.length > 0) {
      await lockForStockTx(tx, {
        workOrderIds: [...new Set([...traces.values()].map((trace) => trace.workOrderId))],
        worksiteId: guide.destinationWorksiteId,
        productIds: spareParts.map((item) => item.productId),
      })
      // NP-3: las filas de origen de los repuestos también en el orden global (por product_id), no en el de los ítems:
      // dos guías de la misma oficina con los mismos repuestos en otro orden se bloquearían en cruz.
      await lockForStockTx(tx, {
        worksiteId: guide.originWorksiteId,
        productIds: spareParts.map((item) => item.productId).sort(compareLockKeys),
      })
    }

    await assertEnoughStock(tx, guide.originWorksiteId, items, (shortages) =>
      `Stock insuficiente en ${OFFICE_ORIGIN_LABEL} para: ${shortages.join("; ")}`)

    const now = new Date().toISOString()
    for (const item of items) {
      await applyMovementTx(tx, {
        worksiteId:    guide.originWorksiteId,
        productId:     item.productId,
        type:          "egreso_traslado",
        quantity:      -item.quantity,
        referenceType: DISPATCH_GUIDE_REFERENCE_TYPE,
        referenceId:   guide.id,
        performedBy:   actor.userId,
        userEmail:     actor.userEmail,
        reason:        `Guía ${guide.code} · salida a ${destinationName}`,
      })
      await applyMovementTx(tx, {
        worksiteId:    guide.destinationWorksiteId,
        productId:     item.productId,
        type:          "ingreso_traslado",
        quantity:      item.quantity,
        referenceType: DISPATCH_GUIDE_REFERENCE_TYPE,
        referenceId:   guide.id,
        performedBy:   actor.userId,
        userEmail:     actor.userEmail,
        reason:        `Guía ${guide.code} · ingreso desde ${OFFICE_ORIGIN_LABEL}`,
      })
      // El repuesto que llega a la faena para una OT queda reservado para ella (D5/D11). Si la OT
      // ya cerró o se anuló, `addToAllocationTx` devuelve `null` y el stock queda libre.
      const trace = item.purchaseOrderItemId ? traces.get(item.purchaseOrderItemId) : undefined
      if (trace) {
        await addToAllocationTx(tx, {
          workOrderId: trace.workOrderId,
          worksiteId: guide.destinationWorksiteId,
          productId: item.productId,
          quantity: item.quantity,
          source: "traslado",
          dispatchGuideId: guide.id,
          requestItemId: trace.requestItemId,
          noteItemId: trace.partsNoteItemId,
          actorUserId: actor.userId,
          userEmail: actor.userEmail,
        })
      }
    }

    // Doble cinturón: la fila ya está bloqueada, pero el `WHERE status='draft'`
    // deja el doble despacho imposible incluso si el bloqueo desapareciera.
    const updated = await tx
      .update(dispatchGuides)
      .set({ status: "dispatched", dispatchedAt: now, dispatchedBy: actor.userId, updatedAt: now })
      .where(and(eq(dispatchGuides.id, guideId), eq(dispatchGuides.status, "draft")))
      .returning({ id: dispatchGuides.id })
    if (updated.length === 0) throw new Error("La guía ya fue despachada")

    await recordStatusChange({
      entityType: "dispatch_guide",
      entityId:   guideId,
      fromStatus: "draft",
      toStatus:   "dispatched",
      changedBy:  actor.userId,
    }, tx)
    await recordAudit({
      userId:     actor.userId,
      userEmail:  actor.userEmail,
      action:     "status_change",
      entityType: "dispatch_guide",
      entityId:   guideId,
      entityCode: guide.code,
      oldState:   { status: "draft" },
      newState:   { status: "dispatched", movements: items.length * 2 },
    }, tx)

    return { code: guide.code, movements: items.length * 2 }
  })
  // F16: «va en camino» a quien pidió y «confirma la llegada» a quien recibe en faena, ya con el COMMIT hecho.
  notifyAfterCommit(() => notifyGuideDispatched({ guideId, actorUserId: actor.userId }))
  return dispatched
}

export interface DispatchGuideReceiptLineInput {
  guideItemId: string
  quantityReceived: number
  differenceReason?: string | null
}

interface LinkedGuideReceiptContext {
  order: typeof purchaseOrders.$inferSelect
  guideItems: Awaited<ReturnType<typeof guideItemsTx>>
}

async function loadLinkedGuideReceiptContext(tx: Tx, guide: typeof dispatchGuides.$inferSelect): Promise<LinkedGuideReceiptContext | null> {
  if (!guide.purchaseOrderId) return null
  const [order] = await tx
    .select()
    .from(purchaseOrders)
    .where(eq(purchaseOrders.id, guide.purchaseOrderId))
    .for("update")
  if (!order) throw new Error("La orden de compra de la guía no existe")
  if (order.worksiteId !== guide.destinationWorksiteId || order.deliveryMode !== "via_oficina") {
    throw new Error("La guía no corresponde al destino de su orden de compra")
  }
  const guideItems = await guideItemsTx(tx, guide.id)
  if (guideItems.length === 0 || guideItems.some((item) => !item.purchaseOrderItemId || !item.receiptItemId || item.isService)) {
    throw new Error("La guía no tiene líneas de bienes trazables para cotejar")
  }
  return { order, guideItems }
}

async function rollupOrderAfterGuideReceiptTx(tx: Tx, orderId: string): Promise<string | null> {
  const items = await tx
    .select({ quantity: purchaseOrderItems.quantity, received: purchaseOrderItems.quantityReceived })
    .from(purchaseOrderItems)
    .where(and(eq(purchaseOrderItems.purchaseOrderId, orderId), ne(purchaseOrderItems.status, "cancelled")))
  if (items.length === 0) return null
  const allReceived = items.every((item) => (item.received ?? 0) >= item.quantity)
  const anyReceived = items.some((item) => (item.received ?? 0) > 0)
  const nextStatus = allReceived ? "received" : anyReceived ? "partially_received" : null
  if (!nextStatus) return null
  await tx.update(purchaseOrders).set({ status: nextStatus, updatedAt: new Date().toISOString() }).where(
    and(eq(purchaseOrders.id, orderId), notInArray(purchaseOrders.status, ["closed", "cancelled"])),
  )
  return nextStatus
}

/** Confirma y coteja la llegada a faena. No vuelve a mover stock. */
export async function confirmDispatchGuideReceipt(
  guideId: string,
  input: { receivedByWorkerId?: string | null; items?: DispatchGuideReceiptLineInput[]; notes?: string | null },
  actor: DispatchGuideActor,
  scope: WorksiteScope = "all",
): Promise<{ code: string }> {
  // `E2E-001`: los avisos al solicitante se acumulan dentro de la transacción y
  // se sueltan recién después del COMMIT (ver `notifyAfterCommit`).
  const shortfallNotices: PendingRequesterNotification[] = []
  // Repuestos de una OT que quedaron completos en faena con esta guía: el mismo
  // aviso a mantención que da `registerReceipt` cuando la OC llega directo a
  // faena. Una OC vía oficina llega a faena por acá y antes no avisaba.
  const partsArrivals = new Map<string, Set<string>>()
  // De esas líneas, las que nacieron de una nota de pedido: su autor también recibe aviso.
  const partsNoteLines = new Map<string, Set<string>>()
  // Compras de líneas de nota SIN OT que el cotejo dejó completas en faena: su autor recibe aviso (la nota con OT, el de la OT).
  const noteArrivalsWithoutOt = new Set<string>()
  const partsReceipt: { id: string | null } = { id: null }

  const result = await db.transaction(async (tx) => {
    shortfallNotices.length = 0
    partsArrivals.clear()
    partsNoteLines.clear()
    noteArrivalsWithoutOt.clear()
    partsReceipt.id = null
    const guide = await lockGuide(tx, guideId)
    if (guide.status === "received") throw new Error("La recepción de esta guía ya fue confirmada")
    if (guide.status !== "dispatched" && guide.status !== "partially_received") {
      throw new Error(
        guide.status === "draft"
          ? "La guía todavía no ha sido despachada"
          : "La guía está anulada",
      )
    }
    assertWorksiteScope(scope, guide.destinationWorksiteId)
    await assertWorkerRefs(tx, [input.receivedByWorkerId])
    const now = new Date().toISOString()

    const linked = await loadLinkedGuideReceiptContext(tx, guide)
    if (linked) {
      const lines = input.items ?? []
      const expectedIds = new Set(linked.guideItems.map((item) => item.id))
      if (lines.length !== expectedIds.size || new Set(lines.map((line) => line.guideItemId)).size !== lines.length || lines.some((line) => !expectedIds.has(line.guideItemId))) {
        throw new Error("Debes cotejar todas las líneas de la guía exactamente una vez")
      }

      const poItemIds = linked.guideItems.map((item) => item.purchaseOrderItemId as string)
      const lockedPoItems = await tx
        .select()
        .from(purchaseOrderItems)
        .where(inArray(purchaseOrderItems.id, poItemIds))
        .orderBy(asc(purchaseOrderItems.id))
        .for("update")
      if (lockedPoItems.length !== poItemIds.length) throw new Error("Una línea de la OC ya no está disponible")
      const poItemById = new Map(lockedPoItems.map((item) => [item.id, item]))
      const lineById = new Map(lines.map((line) => [line.guideItemId, line]))
      const normalized = linked.guideItems.map((guideItem) => {
        const line = lineById.get(guideItem.id)!
        const quantityReceived = Number(line.quantityReceived)
        if (!Number.isFinite(quantityReceived) || quantityReceived < 0 || quantityReceived > guideItem.quantity) {
          throw new Error(`La cantidad recibida en faena para ${guideItem.name} no es válida`)
        }
        const poItem = poItemById.get(guideItem.purchaseOrderItemId as string)
        if (!poItem) throw new Error("La línea de la OC no existe")
        // Antes que el motivo de la diferencia: «faltó media unidad» no es un
        // motivo, es una cantidad imposible.
        assertWholeQuantity(guideItem.name, quantityReceived, [guideItem.unitOfMeasure, poItem.unitOfMeasure])
        const alreadyReceived = guideItem.quantityReceived ?? 0
        const remaining = guideItem.quantity - alreadyReceived
        if (quantityReceived > remaining + 1e-9) {
          throw new Error(`La cantidad recibida en faena para ${guideItem.name} supera el saldo pendiente`)
        }
        const nextGuideItemReceived = alreadyReceived + quantityReceived
        const difference = remaining - quantityReceived
        const differenceReason = line.differenceReason?.trim() || null
        if (difference > 1e-9 && (!differenceReason || differenceReason.length < 5)) {
          throw new Error(`Indica el motivo de la diferencia para ${guideItem.name}`)
        }
        const nextReceived = (poItem.quantityReceived ?? 0) + quantityReceived
        if (nextReceived > poItem.quantity + 1e-9) {
          throw new Error(`La recepción en faena excede la cantidad comprada de ${guideItem.name}`)
        }
        return { guideItem, quantityReceived, difference, differenceReason, poItem, nextReceived, nextGuideItemReceived }
      })

      const receiptId = nanoid()
      const receiptCode = await nextCodeTx(tx, "REC", codeYear())
      await tx.insert(receipts).values({
        id: receiptId,
        code: receiptCode,
        purchaseOrderId: linked.order.id,
        receivedBy: actor.userId,
        receivedAt: now,
        locationType: "faena",
        worksiteId: guide.destinationWorksiteId,
        dispatchGuideNo: guide.code,
        status: "closed",
        notes: input.notes ?? null,
        createdAt: now,
      })
      await recordOperationalActivity({
        eventType: "receipt.registered",
        module: "recepciones",
        entityType: "receipt",
        entityId: receiptId,
        entityCode: receiptCode,
        worksiteId: guide.destinationWorksiteId,
        actorUserId: actor.userId,
        payload: {
          stage: "faena",
          dispatchGuideId: guide.id,
          differences: normalized.filter((line) => line.difference > 1e-9).length,
        },
      }, tx)

      for (const line of normalized) {
        await tx.insert(receiptItems).values({
          id: nanoid(),
          receiptId,
          purchaseOrderItemId: line.poItem.id,
          quantityReceived: line.quantityReceived,
          quantityRejected: 0,
          quantityDamaged: 0,
          quantityDifference: line.difference,
          status: line.difference > 1e-9 ? "partially_received" : "received",
          notes: line.differenceReason,
        })
        await tx.update(purchaseOrderItems)
          .set({ quantityReceived: line.nextReceived })
          .where(eq(purchaseOrderItems.id, line.poItem.id))
        if (line.poItem.requestItemId) {
          const fullReceived = line.nextReceived >= line.poItem.quantity
          await receiveItemTx(tx, line.poItem.requestItemId, actor.userId, {
            fullReceived,
            userEmail: actor.userEmail,
          })
          if (fullReceived) {
            const [requestItem] = await tx
              .select({ workOrderId: purchaseRequestItems.workOrderId, partsNoteItemId: purchaseRequestItems.partsNoteItemId })
              .from(purchaseRequestItems)
              .where(eq(purchaseRequestItems.id, line.poItem.requestItemId))
            if (requestItem?.partsNoteItemId && !requestItem.workOrderId) {
              noteArrivalsWithoutOt.add(line.poItem.requestItemId)
              partsReceipt.id = receiptId
            }
            if (requestItem?.workOrderId) {
              const lines = partsArrivals.get(requestItem.workOrderId) ?? new Set<string>()
              lines.add(line.poItem.requestItemId)
              partsArrivals.set(requestItem.workOrderId, lines)
              partsReceipt.id = receiptId
              if (requestItem.partsNoteItemId) {
                const noteLines = partsNoteLines.get(requestItem.workOrderId) ?? new Set<string>()
                noteLines.add(line.poItem.requestItemId)
                partsNoteLines.set(requestItem.workOrderId, noteLines)
              }
            }
          }
        }
        await tx.update(dispatchGuideItems)
          .set({
            quantityReceived: line.nextGuideItemReceived,
            differenceReason: line.differenceReason ?? line.guideItem.differenceReason,
          })
          .where(eq(dispatchGuideItems.id, line.guideItem.id))

      }

      const complete = normalized.every((line) => line.difference <= 1e-9)
      const nextGuideStatus: DispatchGuideStatus = complete ? "received" : "partially_received"
      await tx.update(dispatchGuides).set({
        status: nextGuideStatus,
        receivedAt: now,
        receivedBy: actor.userId,
        receivedByWorkerId: input.receivedByWorkerId ?? guide.receiverWorkerId ?? null,
        updatedAt: now,
      }).where(and(
        eq(dispatchGuides.id, guideId),
        inArray(dispatchGuides.status, ["dispatched", "partially_received"]),
      ))

      /**
       * `E2E-001` (punto 3 de 3): la diferencia al cotejar se documenta con
       * motivo y queda en `receiptItems.quantityDifference`, pero el ítem de
       * solicitud llega igual a `received` —el stock del destino ya se cargó
       * completo al despachar (`GDI-001`)— y el solicitante recibía el aviso de
       * "tu pedido llegó a faena" sin saber que faltaba mercadería. Acá sólo se
       * cierra la brecha de aviso: corregir el stock del destino por la merma
       * sigue siendo una decisión de producto pendiente (`GDI-001`).
       */
      const guideShortfalls: RequesterShortfall[] = normalized.flatMap((line) => (
        line.difference > 1e-9 && line.poItem.requestItemId
          ? [{
            requestItemId: line.poItem.requestItemId,
            missingQuantity: line.difference,
            cause: "cotejo_guia" as const,
            documentCode: guide.code,
          }]
          : []
      ))
      shortfallNotices.push(...await collectRequesterShortfallNoticesTx(tx, guideShortfalls))

      const orderStatus = await rollupOrderAfterGuideReceiptTx(tx, linked.order.id)
      if (orderStatus === "received") {
        shortfallNotices.push(...await closeOrderTx(tx, { ...linked.order, status: "received" }, actor.userId, "Cierre automático: cotejo completo de GDI", { userEmail: actor.userEmail }))
      }

      /**
       * Notas de pedido de lo cotejado (ADR mantención 0001, D20). El cotejo cambió el estado de la compra de cada ítem
       * (`receiveItemTx`), y eso decide si la nota todavía espera su repuesto: se recalcula aquí, en la misma transacción,
       * como en la recepción directa a faena. La diferencia, en cambio, no mueve stock ni reserva (GDI-001): la reserva ya
       * se hizo con lo despachado, así que no hay nada que devolver a una línea. Al final, con la OT tomada antes
       * (`FOR SHARE`) y la nota la última: el orden de `registerReceipt`.
       */
      const noteLineIds = await noteItemIdsOfRequestItemsTx(tx, normalized.flatMap((line) => (line.poItem.requestItemId ? [line.poItem.requestItemId] : [])))
      await lockOrdersOfLinesTx(tx, noteLineIds)
      const noteChanges = await recalcNotesOfLinesTx(tx, {
        noteItemIds: noteLineIds,
        reason: `Cotejo de la guía ${guide.code}`,
        actorUserId: actor.userId,
        userEmail: actor.userEmail,
      })

      if (guide.status !== nextGuideStatus) {
        await recordStatusChange({
          entityType: "dispatch_guide",
          entityId: guideId,
          fromStatus: guide.status,
          toStatus: nextGuideStatus,
          changedBy: actor.userId,
        }, tx)
      }
      await recordAudit({
        userId: actor.userId,
        userEmail: actor.userEmail,
        action: "status_change",
        entityType: "dispatch_guide",
        entityId: guideId,
        entityCode: guide.code,
        oldState: { status: guide.status },
        newState: {
          status: nextGuideStatus,
          receiptId,
          receiptCode,
          complete,
          differences: normalized.filter((line) => line.difference > 1e-9).length,
          shrinkage: normalized.reduce((total, line) => total + (line.difference > 1e-9 ? line.difference : 0), 0),
          ...(noteChanges.length > 0 ? { notesRecalculated: noteChanges } : {}),
        },
      }, tx)
      return { code: guide.code }
    }

    const updated = await tx
      .update(dispatchGuides)
      .set({
        status:             "received",
        receivedAt:         now,
        receivedBy:         actor.userId,
        receivedByWorkerId: input.receivedByWorkerId ?? guide.receiverWorkerId ?? null,
        updatedAt:          now,
      })
      .where(and(eq(dispatchGuides.id, guideId), eq(dispatchGuides.status, "dispatched")))
      .returning({ id: dispatchGuides.id })
    if (updated.length === 0) throw new Error("La recepción de esta guía ya fue confirmada")

    await recordStatusChange({
      entityType: "dispatch_guide",
      entityId:   guideId,
      fromStatus: "dispatched",
      toStatus:   "received",
      changedBy:  actor.userId,
    }, tx)
    await recordAudit({
      userId:     actor.userId,
      userEmail:  actor.userEmail,
      action:     "status_change",
      entityType: "dispatch_guide",
      entityId:   guideId,
      entityCode: guide.code,
      oldState:   { status: "dispatched" },
      newState:   { status: "received", receivedByWorkerId: input.receivedByWorkerId ?? null },
    }, tx)

    return { code: guide.code }
  })

  flushRequesterShortfallNotifications(shortfallNotices)
  const receiptForParts = partsReceipt.id
  if (receiptForParts && noteArrivalsWithoutOt.size > 0) {
    notifyAfterCommit(() => notifyPartsNoteLinesArrived({ receiptId: receiptForParts, actorUserId: actor.userId, requestItemIds: [...noteArrivalsWithoutOt] }))
  }
  if (receiptForParts) {
    for (const [workOrderId, lines] of partsArrivals) {
      const noteLines = partsNoteLines.get(workOrderId)
      notifyAfterCommit(() => notifyWorkOrderPartsReceived({
        workOrderId, receiptId: receiptForParts, actorUserId: actor.userId, itemCount: lines.size,
        ...(noteLines?.size ? { requestItemIds: [...noteLines] } : {}),
      }))
    }
  }
  return result
}

/**
 * Anula la guía. Nunca borra la fila.
 *
 * Si ya había salida de stock, la reversa son dos movimientos nuevos (sale de
 * la faena, vuelve a la oficina): el kardex conserva el despacho original y
 * suma su corrección. Si la faena ya consumió los bienes, la anulación se
 * rechaza antes de tocar nada — dejar stock negativo o "arreglar" el histórico
 * no son opciones.
 */
export async function cancelDispatchGuide(
  guideId: string,
  input: { reason: string },
  actor: DispatchGuideActor,
  scope: WorksiteScope = "all",
): Promise<{ code: string; reversedMovements: number }> {
  const reason = input.reason.trim()
  // GDI-003 (auditoría 2026-09-14), patrón P6: eran cinco caracteres mientras
  // anular una entrega —un acto de la misma naturaleza— exigía diez.
  if (!isValidReason(reason)) throw new Error(reasonRequiredMessage("por qué se anula la guía"))

  return db.transaction(async (tx) => {
    const guide = await lockGuide(tx, guideId)
    if (guide.status === "cancelled") throw new Error("La guía ya está anulada")
    if (!CANCELLABLE_STATUSES.includes(guide.status as DispatchGuideStatus)) {
      throw new Error("La guía no puede anularse en su estado actual")
    }
    assertWorksiteScope(scope, guide.destinationWorksiteId)

    // Una GDI enlazada ya cotejada también puede estar parcialmente recibida,
    // pero anularla en ese punto dejaría desfasados los acumuladores de la OC.
    // El histórico se conserva y la corrección se realiza mediante un ajuste
    // explícito, no borrando ni retrocediendo eventos de recepción.
    if (guide.purchaseOrderId && (guide.status === "partially_received" || guide.status === "received")) {
      throw new Error("Una guía enlazada no puede anularse después del cotejo; registra una corrección de recepción")
    }

    const hadStockEgress = guide.status === "dispatched" || guide.status === "partially_received" || guide.status === "received"
    const items = hadStockEgress ? await guideItemsTx(tx, guideId) : []

    if (hadStockEgress) {
      // Repuestos (ADR mantención 0001): lo que esta guía reservó para una OT se rebaja ANTES de
      // revertir el stock, para que la guarda del motor ya vea la reserva achicada. Si el repuesto
      // ya se usó, `shrinkAllocationsForSourceTx` lanza con el registro y la OT, y la anulación se
      // bloquea. Bloqueo en el orden global: OT → faena de destino → filas de stock.
      const spareParts = items.filter((item) => item.isSparePart)
      if (spareParts.length > 0) {
        const reservedFor = await tx
          .select({ workOrderId: mantPartsAllocations.workOrderId })
          .from(mantPartsAllocationSources)
          .innerJoin(mantPartsAllocations, eq(mantPartsAllocations.id, mantPartsAllocationSources.allocationId))
          .where(eq(mantPartsAllocationSources.dispatchGuideId, guide.id))
        await lockForStockTx(tx, {
          workOrderIds: [...new Set(reservedFor.map((row) => row.workOrderId))],
          worksiteId: guide.destinationWorksiteId,
          productIds: spareParts.map((item) => item.productId),
        })
        for (const item of spareParts) {
          await shrinkAllocationsForSourceTx(tx, {
            dispatchGuideId: guide.id,
            productId: item.productId,
            quantity: item.quantity,
            source: "anulacion_guia",
            actorUserId: actor.userId,
            reason: `Anulación de la guía ${guide.code}: ${reason}`,
          })
        }
      }

      await assertEnoughStock(tx, guide.destinationWorksiteId, items, (shortages) =>
        "No se puede anular: la faena ya consumió parte de lo despachado " +
        `(${shortages.join("; ")}). Regulariza con un ajuste de inventario en Bodega.`)

      for (const item of items) {
        await applyMovementTx(tx, {
          worksiteId:    guide.destinationWorksiteId,
          productId:     item.productId,
          type:          "egreso_traslado",
          quantity:      -item.quantity,
          referenceType: DISPATCH_GUIDE_REFERENCE_TYPE,
          referenceId:   guide.id,
          performedBy:   actor.userId,
          userEmail:     actor.userEmail,
          reason:        `Anulación guía ${guide.code} · reverso del ingreso en faena`,
          notes:         reason,
        })
        await applyMovementTx(tx, {
          worksiteId:    guide.originWorksiteId,
          productId:     item.productId,
          type:          "ingreso_traslado",
          quantity:      item.quantity,
          referenceType: DISPATCH_GUIDE_REFERENCE_TYPE,
          referenceId:   guide.id,
          performedBy:   actor.userId,
          userEmail:     actor.userEmail,
          reason:        `Anulación guía ${guide.code} · reintegro a ${OFFICE_ORIGIN_LABEL}`,
          notes:         reason,
        })
      }
    }

    const now = new Date().toISOString()
    const updated = await tx
      .update(dispatchGuides)
      .set({
        status:             "cancelled",
        cancelledAt:        now,
        cancelledBy:        actor.userId,
        cancellationReason: reason,
        updatedAt:          now,
      })
      .where(and(eq(dispatchGuides.id, guideId), eq(dispatchGuides.status, guide.status)))
      .returning({ id: dispatchGuides.id })
    if (updated.length === 0) throw new Error("La guía cambió de estado; vuelve a intentarlo")

    await recordStatusChange({
      entityType: "dispatch_guide",
      entityId:   guideId,
      fromStatus: guide.status,
      toStatus:   "cancelled",
      changedBy:  actor.userId,
      reason,
    }, tx)

    // Notas de pedido de lo que esta guía había dejado reservado (ADR mantención 0001, D19). La rebaja de la reserva ya lleva
    // su línea (`shrinkAllocationsForSourceTx`): una nota que figuraba «cerrada» porque su repuesto había llegado vuelve a
    // esperarlo (la compra sigue viva: el ítem sigue en oficina). Las OT ya están tomadas `FOR SHARE` por `lockForStockTx`;
    // la nota va la última, como en el despacho.
    const noteChanges = hadStockEgress
      ? await recalcNotesOfLinesTx(tx, {
        noteItemIds: await noteItemIdsOfSourceTx(tx, { dispatchGuideId: guide.id }),
        reason: `Anulación de la guía ${guide.code}: ${reason}`,
        actorUserId: actor.userId,
        userEmail: actor.userEmail,
      })
      : []

    await recordAudit({
      userId:     actor.userId,
      userEmail:  actor.userEmail,
      action:     "cancel",
      entityType: "dispatch_guide",
      entityId:   guideId,
      entityCode: guide.code,
      oldState:   { status: guide.status },
      newState:   { status: "cancelled", reversedMovements: items.length * 2, ...(noteChanges.length > 0 ? { notesRecalculated: noteChanges } : {}) },
      reason,
    }, tx)

    return { code: guide.code, reversedMovements: items.length * 2 }
  })
}

/* ── Consultas ──────────────────────────────────────────────────────────── */

export interface DispatchGuideListFilters {
  /** Predicado de faena ya resuelto por el llamador (`worksiteScopeSql`). */
  scopeSql?: SQL | undefined
  /**
   * Búsqueda por folio. Server-side desde que `/bodega` tomó el buscador de la
   * shell: `ROUTES_WITH_OWN_SEARCH` matchea por prefijo, así que registrar
   * `/bodega` apagó también el input en memoria del que dependía esta lista.
   * La faena de destino ya tiene su propio select al lado, así que el texto
   * busca sólo el código.
   */
  q?: string
  status?: DispatchGuideStatus
  destinationWorksiteId?: string
  from?: string
  to?: string
  /**
   * Tramo de antigüedad de las guías despachadas (CHART-037), ya resuelto por el
   * llamador con `guideAgeFilterSql`. Implica `status = 'dispatched'`: sólo ésas
   * tienen una espera que medir.
   */
  dispatchedAgeSql?: SQL | undefined
  limit?: number
  offset?: number
}

/**
 * `type` y no `interface`: el `DataTable` restringe sus filas a
 * `Record<string, unknown>` y TypeScript no considera que una `interface`
 * cumpla ese índice (sí un alias de tipo).
 */
export type DispatchGuideListRow = {
  id: string
  code: string
  status: string
  issuedAt: string
  destinationWorksiteId: string
  destinationWorksiteName: string
  dispatcherName: string
  itemCount: number
  totalQuantity: number
}

function listWhere(filters: DispatchGuideListFilters) {
  return and(
    filters.scopeSql,
    textSearchSql(filters.q ?? "", [dispatchGuides.code]),
    filters.status ? eq(dispatchGuides.status, filters.status) : undefined,
    filters.destinationWorksiteId ? eq(dispatchGuides.destinationWorksiteId, filters.destinationWorksiteId) : undefined,
    filters.from ? gte(dispatchGuides.issuedAt, `${filters.from}T00:00:00.000Z`) : undefined,
    filters.to ? lte(dispatchGuides.issuedAt, `${filters.to}T23:59:59.999Z`) : undefined,
    filters.dispatchedAgeSql,
  )
}

export async function countDispatchGuides(filters: DispatchGuideListFilters): Promise<number> {
  const [row] = await db.select({ total: count() }).from(dispatchGuides).where(listWhere(filters))
  return row?.total ?? 0
}

export async function listDispatchGuides(filters: DispatchGuideListFilters): Promise<DispatchGuideListRow[]> {
  const rows = await db
    .select({
      id:            dispatchGuides.id,
      code:          dispatchGuides.code,
      status:        dispatchGuides.status,
      issuedAt:      dispatchGuides.issuedAt,
      destinationWorksiteId: dispatchGuides.destinationWorksiteId,
      destinationWorksiteName: worksites.name,
      dispatcherFirstName: workers.firstName,
      dispatcherLastName:  workers.lastName,
      issuedByName:  users.name,
      issuedByEmail: users.email,
    })
    .from(dispatchGuides)
    .innerJoin(worksites, eq(dispatchGuides.destinationWorksiteId, worksites.id))
    .innerJoin(users, eq(dispatchGuides.issuedBy, users.id))
    .leftJoin(workers, eq(dispatchGuides.dispatcherWorkerId, workers.id))
    .where(listWhere(filters))
    .orderBy(desc(dispatchGuides.issuedAt))
    .limit(filters.limit ?? 25)
    .offset(filters.offset ?? 0)

  if (rows.length === 0) return []

  const totals = await db
    .select({
      guideId:  dispatchGuideItems.guideId,
      itemCount: count(),
      totalQuantity: sql<number>`coalesce(sum(${dispatchGuideItems.quantity}), 0)`,
    })
    .from(dispatchGuideItems)
    .where(inArray(dispatchGuideItems.guideId, rows.map((row) => row.id)))
    .groupBy(dispatchGuideItems.guideId)
  const totalsByGuide = new Map(totals.map((row) => [row.guideId, row]))

  return rows.map((row) => {
    const totalsRow = totalsByGuide.get(row.id)
    return {
      id:       row.id,
      code:     row.code,
      status:   row.status,
      issuedAt: row.issuedAt,
      destinationWorksiteId:   row.destinationWorksiteId,
      destinationWorksiteName: row.destinationWorksiteName,
      dispatcherName: row.dispatcherFirstName
        ? `${row.dispatcherFirstName} ${row.dispatcherLastName ?? ""}`.trim()
        : row.issuedByName ?? row.issuedByEmail ?? "—",
      itemCount:     Number(totalsRow?.itemCount ?? 0),
      totalQuantity: Number(totalsRow?.totalQuantity ?? 0),
    }
  })
}

export type AcquisitionDispatchGuideSummary = {
  id: string
  code: string
  status: string
  destinationWorksiteId: string
  destinationWorksiteName: string
  receiptId: string | null
  purchaseOrderId: string | null
  issuedAt: string
  itemCount: number
  totalQuantity: number
  receivedQuantity: number
}

async function listAcquisitionGuidesWhere(predicate: SQL) {
  return db
    .select({
      id: dispatchGuides.id,
      code: dispatchGuides.code,
      status: dispatchGuides.status,
      destinationWorksiteId: dispatchGuides.destinationWorksiteId,
      destinationWorksiteName: worksites.name,
      receiptId: dispatchGuides.receiptId,
      purchaseOrderId: dispatchGuides.purchaseOrderId,
      issuedAt: dispatchGuides.issuedAt,
      itemCount: count(dispatchGuideItems.id),
      totalQuantity: sql<number>`coalesce(sum(${dispatchGuideItems.quantity}), 0)`,
      receivedQuantity: sql<number>`coalesce(sum(${dispatchGuideItems.quantityReceived}), 0)`,
    })
    .from(dispatchGuides)
    .innerJoin(worksites, eq(dispatchGuides.destinationWorksiteId, worksites.id))
    .leftJoin(dispatchGuideItems, eq(dispatchGuideItems.guideId, dispatchGuides.id))
    .where(predicate)
    .groupBy(
      dispatchGuides.id,
      dispatchGuides.code,
      dispatchGuides.status,
      dispatchGuides.destinationWorksiteId,
      worksites.name,
      dispatchGuides.receiptId,
      dispatchGuides.purchaseOrderId,
      dispatchGuides.issuedAt,
    )
    .orderBy(desc(dispatchGuides.issuedAt))
}

export function listDispatchGuidesForReceipt(receiptId: string): Promise<AcquisitionDispatchGuideSummary[]> {
  return listAcquisitionGuidesWhere(eq(dispatchGuides.receiptId, receiptId))
}

export function listDispatchGuidesForPurchaseOrder(purchaseOrderId: string): Promise<AcquisitionDispatchGuideSummary[]> {
  return listAcquisitionGuidesWhere(eq(dispatchGuides.purchaseOrderId, purchaseOrderId))
}

/** Ficha completa: cabecera con relaciones, líneas y movimientos de kardex. */
export async function getDispatchGuideDetail(guideId: string) {
  const guide = await db.query.dispatchGuides.findFirst({
    where: eq(dispatchGuides.id, guideId),
    with: {
      originWorksite:      true,
      destinationWorksite: true,
      issuedByUser:        { columns: { id: true, name: true, email: true } },
      dispatchedByUser:    { columns: { id: true, name: true, email: true } },
      receivedByUser:      { columns: { id: true, name: true, email: true } },
      cancelledByUser:     { columns: { id: true, name: true, email: true } },
      dispatcherWorker:    true,
      receiverWorker:      true,
      receivedByWorker:    true,
      driverWorker:        true,
      vehicle:             true,
      purchaseOrder:       {
        columns: { id: true, code: true, status: true, deliveryMode: true },
        with: {
          items: {
            columns: { id: true, requestItemId: true },
            with: { requestItem: { columns: { requestId: true }, with: { request: { columns: { id: true, code: true } } } } },
          },
        },
      },
      receipt:             { columns: { id: true, code: true, locationType: true, receivedAt: true } },
      items: {
        orderBy: (item, { asc: ascending }) => [ascending(item.sortOrder)],
        with: { product: { columns: { id: true, sku: true, name: true, unitOfMeasure: true } } },
      },
    },
  })
  if (!guide) return null

  const movements = await db
    .select({
      id:          inventoryMovements.id,
      worksiteId:  inventoryMovements.worksiteId,
      worksiteName: worksites.name,
      productName: products.name,
      productId: products.id,
      productSku:  products.sku,
      type:        inventoryMovements.type,
      quantity:    inventoryMovements.quantity,
      stockBefore: inventoryMovements.stockBefore,
      stockAfter:  inventoryMovements.stockAfter,
      performedAt: inventoryMovements.performedAt,
      reason:      inventoryMovements.reason,
    })
    .from(inventoryMovements)
    .innerJoin(worksites, eq(inventoryMovements.worksiteId, worksites.id))
    .innerJoin(products, eq(inventoryMovements.productId, products.id))
    .where(and(
      eq(inventoryMovements.referenceType, DISPATCH_GUIDE_REFERENCE_TYPE),
      eq(inventoryMovements.referenceId, guideId),
    ))
    .orderBy(asc(inventoryMovements.performedAt))

  const attrs = await getProductAttributesByIds([...guide.items.map((i) => i.productId), ...movements.map((m) => m.productId)])
  return {
    guide: { ...guide, items: guide.items.map((item) => ({ ...item,
      product: item.product ? { ...item.product, name: formatVariantProductName(item.product.name, attrs.get(item.productId)) } : item.product,
    })) },
    movements: movements.map((movement) => ({ ...movement, productName: formatVariantProductName(movement.productName, attrs.get(movement.productId)) })),
  }
}

export interface OfficeStockOption {
  productId: string
  sku: string
  name: string
  unitOfMeasure: string
  available: number
}

/** Catálogo del formulario: sólo lo que la oficina tiene en stock hoy. */
export async function listOfficeStockOptions(officeWorksiteId: string): Promise<OfficeStockOption[]> {
  const rows = await db
    .select({
      productId:     products.id,
      sku:           products.sku,
      name:          products.name,
      unitOfMeasure: products.unitOfMeasure,
      available:     worksiteStock.quantity,
    })
    .from(worksiteStock)
    .innerJoin(products, eq(worksiteStock.productId, products.id))
    .where(and(
      eq(worksiteStock.worksiteId, officeWorksiteId),
      eq(products.isActive, true),
      sql`${worksiteStock.quantity} > 0`,
    ))
    .orderBy(asc(products.name))
  const attrs = await getProductAttributesByIds(rows.map((row) => row.productId))
  return rows.map((row) => ({ ...row, name: formatVariantProductName(row.name, attrs.get(row.productId)) }))
}
