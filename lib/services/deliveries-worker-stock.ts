import { and, asc, eq, inArray, isNull, sql } from "drizzle-orm"
import { db, type Tx } from "@/db"
import {
  attachments,
  deliveries,
  deliveryItems,
  products,
  purchaseOrderItems,
  purchaseRequestItems,
  purchaseRequests,
  workers,
  worksites,
  worksiteStock,
} from "@/db/schema"
import { recordAudit } from "@/lib/audit"
import { nextCodeTx } from "@/lib/code-sequences"
import { nanoid } from "@/lib/id"
import { getTraceableDeliveryBalance } from "@/lib/services/delivery-eligibility"
import {
  deliverItemFromStockTx,
  deliverItemTx,
  isStockCoverableItemStatus,
  isStockCoverableRequestType,
  type StockCoverOutcome,
} from "@/lib/services/item-state"
import { lockRequestsForRollupTx } from "@/lib/services/item-state-module/rollup"
import {
  collectStockCoverNoticesTx,
  flushStockCoverNotices,
  type StockCoverNotice,
} from "@/lib/services/stock-cover-notify"
import { enqueueGeneratedDocumentTx } from "@/lib/services/generated-documents/enqueue"
import { onEppDeliveryCompleted } from "@/lib/services/pdtp-adapters/pdtp-accreditation-connectors"
import { pdtpCatalogActivityIdForLegacyNumber } from "@/lib/services/pdtp-adapters/catalog-activities-2026"
import { applyMovementTx } from "@/lib/services/stock"
import { SPARE_PART_FORBIDDEN_MESSAGE } from "@/lib/services/stock-reservations"
import { toCents } from "@/lib/stock/quantity"
import { inTransitDeliveryWarning, readInTransitToWorksite, type InTransitDeliveryLine } from "@/lib/services/dispatch-in-transit"
import { codeYear, todayInChile } from "@/lib/utils"
import { backdatedDeliveryMessage, earliestDeliveryDate, initialLoadWithinWindowMessage } from "@/lib/validation/operations"
import { getWarehouseBackdatingDays } from "@/lib/settings/warehouse"
import { isUniqueViolation } from "@/lib/action-error"
import { CLIENT_SUBMISSION_MISMATCH_MESSAGE } from "@/lib/services/client-submission"
import { captureSignature } from "@/lib/services/prevention-signatures"
import type { SignatureCaptureInput } from "@/lib/prevention/signatures"
import type {
  RegisterWorkerStockDeliveryInput,
  WorkerStockDeliveryItemInput,
} from "./deliveries.types"

const DELIVERY_SUBMISSION_INDEX = "uq_deliveries_client_submission"

export const DELIVERY_SIGNATURE_REQUIRED_MESSAGE =
  "Falta la firma de la persona que recibe: fírmala en pantalla, sube el impreso firmado o indica por qué no pudo firmar."

/**
 * Lo que la entrega suma al contrato de `RegisterWorkerStockDeliveryInput`
 * (PER-09 / FR-14, plan Prevención normativa).
 *
 * - `signature`: firma de la persona que recibe (`captureSignature`, sujeto
 *   `epp_delivery`, rol `trabajador`), que se guarda en la MISMA transacción
 *   que la entrega. `deliveries.signaturePath` (imagen propia de Bodega) queda
 *   sólo para los registros históricos: las entregas nuevas no la escriben y
 *   la firma vigente vive en `prevention_signatures`, donde el resto de
 *   Prevención la lee.
 * - `requireSignature`: la acción de la pantalla lo enciende. Los scripts, la
 *   importación y los tests que llaman al servicio sin firma no cambian de
 *   comportamiento; lo que se exige es lo que se captura en la pantalla.
 * - `initialLoad`: carga histórica del arranque. Marca la entrega, no aplica el
 *   tope de retroactividad, no exige firma (el respaldo es el papel histórico) y
 *   NO mueve inventario ni avanza solicitudes: la entrega es anterior a la plataforma.
 */
export interface WorkerStockDeliveryExtras {
  signature?: SignatureCaptureInput | null
  requireSignature?: boolean
  initialLoad?: boolean
}

/**
 * La entrega que ya registró este envío del formulario, o `null`. Si el id
 * existe pero lo usó otra persona o fue para otro trabajador, rechaza: el id
 * deduplica, no autoriza.
 */
async function findDeliverySubmission(
  client: Pick<Tx, "select">,
  input: Pick<RegisterWorkerStockDeliveryInput, "clientSubmissionId" | "deliveredBy" | "workerId" | "sourceWorksiteId">,
): Promise<string | null> {
  if (!input.clientSubmissionId) return null
  const [existing] = await client
    .select({
      id: deliveries.id,
      deliveredBy: deliveries.deliveredBy,
      workerId: deliveries.workerId,
      sourceWorksiteId: deliveries.sourceWorksiteId,
    })
    .from(deliveries)
    .where(eq(deliveries.clientSubmissionId, input.clientSubmissionId))
    .limit(1)
  if (!existing) return null
  if (
    existing.deliveredBy !== input.deliveredBy
    || existing.workerId !== input.workerId
    || existing.sourceWorksiteId !== input.sourceWorksiteId
  ) {
    throw new Error(CLIENT_SUBMISSION_MISMATCH_MESSAGE)
  }
  return existing.id
}

/** N°62: "Registrar la entrega de los EPP y dejar documentada su entrega". */
const PDTP_EPP_DELIVERY_ACTIVITY_NUMBER = 62

interface TraceableItemState {
  requestItemId: string
  totalDelivered: number
  /**
   * SRE-2 (D37): la línea cubre con stock de bodega una solicitud de EPP u otro que aún no se
   * compra. No hay recepción en faena que la respalde —la respalda el stock que sale—, y la línea
   * del ítem pasa directo a `delivered` (`deliverItemFromStockTx`).
   */
  stockCover: boolean
}

function normalizeItems(items: WorkerStockDeliveryItemInput[]): WorkerStockDeliveryItemInput[] {
  if (items.length === 0) throw new Error("Agrega al menos un producto a la entrega")
  if (items.length > 50) throw new Error("Máximo 50 productos por entrega")

  const productIds = new Set<string>()
  const requestItemIds = new Set<string>()

  for (const item of items) {
    if (!item.productId) throw new Error("Cada línea debe tener un producto")
    if (!Number.isFinite(item.quantity) || item.quantity <= 0) {
      throw new Error("La cantidad de cada producto debe ser mayor a 0")
    }
    if (productIds.has(item.productId)) {
      throw new Error("No repitas un producto en la misma entrega")
    }
    productIds.add(item.productId)

    if (item.requestItemId) {
      if (requestItemIds.has(item.requestItemId)) {
        throw new Error("No repitas un ítem de solicitud en la misma entrega")
      }
      requestItemIds.add(item.requestItemId)
    }

    /*
     * ENT-002 (auditoría 2026-09-14): las mismas dos reglas que el zod, aquí
     * también. El esquema que las tenía —`workerDeliverySchema`— no lo usaba
     * ninguna acción, y este servicio ya repite las demás invariantes porque lo
     * llaman también la importación y los scripts.
     */
    if (item.returnQuantity != null) {
      if (!Number.isFinite(item.returnQuantity) || item.returnQuantity <= 0) {
        throw new Error("La cantidad devuelta debe ser mayor a 0")
      }
      if (!item.returnProductId && !item.returnProductNameFree?.trim()) {
        throw new Error("Indica qué producto se devuelve")
      }
      if (!item.returnReason?.trim()) {
        throw new Error("Indica el motivo de la devolución del EPP usado")
      }
    }
  }

  // A stable lock order avoids a cross-product deadlock if two operators enter
  // the same lines in different visual orders.
  return [...items].sort((left, right) => left.productId.localeCompare(right.productId))
}

async function getTraceableItemState(
  tx: Parameters<Parameters<typeof db.transaction>[0]>[0],
  item: WorkerStockDeliveryItemInput,
  workerId: string,
  workerWorksiteId: string,
  sourceWorksiteId: string,
): Promise<TraceableItemState | null> {
  if (!item.requestItemId) return null

  if (sourceWorksiteId !== workerWorksiteId) {
    throw new Error("Un ítem trazable debe entregarse desde el stock de la faena del trabajador")
  }

  const [requestItem] = await tx
    .select()
    .from(purchaseRequestItems)
    .where(eq(purchaseRequestItems.id, item.requestItemId))
    .for("update")
  if (!requestItem) throw new Error("Ítem de solicitud no encontrado")
  // SRE-2 (D37): una línea de EPP u otro que aún no se compra (por aprobar, aprobada o por
  // comprar) también se puede entregar contra, si esta entrega la cubre entera.
  const stockCover = isStockCoverableItemStatus(requestItem.status)
  if (!stockCover && ![
    "partially_received",
    "received",
    "partially_delivered",
  ].includes(requestItem.status)) {
    throw new Error(
      "Solo puedes asociar ítems recibidos pendientes de entrega, o una solicitud de EPP u otro que todavía no entra a una orden de compra",
    )
  }
  if (requestItem.productId !== item.productId) {
    throw new Error("El ítem trazable no coincide con el producto")
  }
  if (requestItem.workerId && requestItem.workerId !== workerId) {
    throw new Error("El producto fue solicitado para otro trabajador")
  }

  const request = await tx.query.purchaseRequests.findFirst({
    where: eq(purchaseRequests.id, requestItem.requestId),
  })
  if (!request || request.worksiteId !== workerWorksiteId) {
    throw new Error("El ítem no pertenece a la faena del trabajador")
  }

  // Una entrega anulada no entregó nada: contarla dejaría saldo bloqueado que
  // ya no corresponde a ninguna entrega vigente.
  const previousDeliveries = await tx
    .select({ quantity: deliveryItems.quantity })
    .from(deliveryItems)
    .innerJoin(deliveries, eq(deliveryItems.deliveryId, deliveries.id))
    .where(and(
      eq(deliveryItems.requestItemId, item.requestItemId),
      isNull(deliveries.voidedAt),
    ))
  const alreadyDelivered = previousDeliveries.reduce((sum, delivery) => sum + delivery.quantity, 0)

  if (stockCover) {
    if (!isStockCoverableRequestType(request.requestType)) {
      throw new Error(`${request.code} no es una solicitud de EPP u otro: no se puede cubrir con el stock de bodega`)
    }
    // Un ítem que todavía no se compra no tiene entregas vigentes. Si las tiene, el dato está
    // inconsistente y entregar encima duplicaría lo entregado: se aborta, no se corrige en silencio.
    if (alreadyDelivered > 0) {
      throw new Error(`${request.code} ya tiene entregas registradas pese a no estar recibida: revisa su trazabilidad antes de entregar`)
    }
    // Cobertura TOTAL: una entrega parcial no cierra nada y deja la línea en compra. Lo dice aquí,
    // antes de mover stock, con las cantidades a la vista.
    if (toCents(item.quantity) !== toCents(requestItem.quantity)) {
      throw new Error(
        `Para cubrir ${request.code} con esta entrega la cantidad debe ser exactamente la pedida (${requestItem.quantity}). `
        + "Si entregas otra cantidad, no la asocies a la solicitud.",
      )
    }
    return { requestItemId: item.requestItemId, totalDelivered: item.quantity, stockCover: true }
  }

  const [receivedRow] = await tx
    .select({ received: sql<number>`coalesce(sum(${purchaseOrderItems.quantityReceived}), 0)` })
    .from(purchaseOrderItems)
    .where(eq(purchaseOrderItems.requestItemId, item.requestItemId))
  const receivedAtFaena = Number(receivedRow?.received ?? 0)
  const pending = getTraceableDeliveryBalance({
    requestedQuantity: requestItem.quantity,
    receivedAtFaena,
    deliveredQuantity: alreadyDelivered,
  })

  if (pending <= 0) throw new Error("No hay saldo recibido en faena pendiente de entregar")
  if (item.quantity > pending) {
    throw new Error(`La cantidad excede el saldo pendiente de entrega (${pending})`)
  }

  return {
    requestItemId: item.requestItemId,
    totalDelivered: alreadyDelivered + item.quantity,
    stockCover: false,
  }
}

/**
 * Bloquea de una vez los ítems de solicitud que la entrega enlaza y después sus solicitudes, en el
 * orden de la máquina de estados (ítems por id, padres por id: `bulkApproveItems`, `receiveItemTx`).
 *
 * Sin esto cada línea tomaba su ítem cuando le tocaba, en el orden de producto con que se
 * normalizan las líneas: una entrega que cubre dos solicitudes y una aprobación masiva de esas
 * mismas dos podían esperarse una a la otra y Postgres abortaba una. Con el orden común, se
 * serializan. Las filas son las mismas que cada línea bloquea después: sólo cambia cuándo.
 *
 * Es el MISMO orden que sigue la anulación (`voidWorkerStockDelivery`): ítems → padres → stock. Sin
 * él, anular la entrega D1 de un ítem mientras se registra otra contra ese mismo ítem y producto se
 * esperaban en círculo (la anulación tenía el stock y pedía el ítem; el registro tenía el ítem y
 * pedía el stock) y Postgres abortaba una con 40P01. Cualquier camino nuevo que mueva stock y toque
 * líneas de solicitud en la misma transacción tiene que pasar por aquí antes de mover el stock.
 */
export async function lockLinkedRequestItems(
  tx: Parameters<Parameters<typeof db.transaction>[0]>[0],
  items: ReadonlyArray<{ requestItemId?: string | null }>,
): Promise<void> {
  const itemIds = [...new Set(items.flatMap((item) => (item.requestItemId ? [item.requestItemId] : [])))]
  if (itemIds.length === 0) return
  const locked = await tx
    .select({ requestId: purchaseRequestItems.requestId })
    .from(purchaseRequestItems)
    .where(inArray(purchaseRequestItems.id, itemIds))
    .orderBy(asc(purchaseRequestItems.id))
    .for("update")
  await lockRequestsForRollupTx(tx, locked.map((row) => row.requestId))
}

/**
 * `GDI-002` (auditoría 2026-09-14): el aviso de tránsito viaja por un callback
 * en vez de por el valor de retorno a propósito. Este servicio lo llaman
 * también la importación y los scripts, que no tienen a quién avisarle, y el
 * aviso NO es una condición de la escritura: la entrega se registra igual.
 * Devolverlo cambiaría el contrato de todos los llamadores para un dato que
 * sólo la pantalla usa, mientras que la traza —que sí debe existir siempre—
 * queda escrita en la auditoría de la entrega pase lo que pase.
 */
export interface RegisterWorkerStockDeliveryOptions {
  /** Recibe el aviso cuando parte de lo entregado todavía viaja hacia la faena. */
  onInTransitWarning?: (warning: string) => void
}

/**
 * Registers a physical stock delivery to one worker.
 *
 * The header, all delivery lines and all stock movements share one database
 * transaction. `applyMovementTx` performs the conditional stock decrement, so
 * a stale screen can never produce negative stock.
 */
export async function registerWorkerStockDelivery(
  input: RegisterWorkerStockDeliveryInput & WorkerStockDeliveryExtras,
  worksiteIds: string[] | "all" = "all",
  options: RegisterWorkerStockDeliveryOptions = {},
): Promise<string> {
  return (await registerWorkerStockDeliveryOnce(input, worksiteIds, options)).deliveryId
}

/**
 * `registerWorkerStockDelivery` que además dice si el envío era un reintento ya
 * registrado (`replayed`): entonces no se movió nada, no se acreditó nada y la
 * acción descarta el comprobante que se volvió a subir.
 */
export async function registerWorkerStockDeliveryOnce(
  input: RegisterWorkerStockDeliveryInput & WorkerStockDeliveryExtras,
  worksiteIds: string[] | "all" = "all",
  options: RegisterWorkerStockDeliveryOptions = {},
): Promise<{ deliveryId: string; replayed: boolean }> {
  if (!input.sourceWorksiteId) throw new Error("Selecciona la bodega de origen")
  if (!input.workerId) throw new Error("Selecciona un trabajador")

  const items = normalizeItems(input.items)
  const deliveryId = nanoid()
  const now = new Date().toISOString()
  const today = todayInChile()

  /*
   * ENT-003 (auditoría 2026-09-14): la cota de retroactividad no puede vivir
   * sólo en el zod de la action. Este servicio lo llaman también la importación
   * y los scripts, y ya repite aquí las demás invariantes de negocio (producto
   * activo, cantidad entera de EPP, pertenencia a la faena).
   *
   * El plazo es un ajuste (`warehouse.delivery_backdating_days`) y se lee acá,
   * en el servidor: los llamadores que no pasan por el formulario (importación,
   * scripts) también quedan sujetos al valor vigente.
   */
  const initialLoad = input.initialLoad === true
  // FR-14: la carga inicial no tiene tope hacia atrás (el historial real es
  // anterior al plazo de retroactividad), pero sigue sin poder fecharse en el futuro.
  if (initialLoad && input.deliveredAt && input.deliveredAt > today) {
    throw new Error("La carga inicial no puede tener fecha futura")
  }
  const backdatingDays = await getWarehouseBackdatingDays()
  /*
   * La carga inicial no descuenta stock. Dentro del plazo de retroactividad la
   * entrega normal sí puede registrarse —con firma en papel o «no pudo firmar»
   * si el trabajador ya no está—, así que ahí la carga inicial sólo sirve para
   * saltarse el kardex: 2026-12-11, ENT-2026-0292/0294/0295/0296 en Biodiversa.
   */
  if (initialLoad && (input.deliveredAt ?? today) >= earliestDeliveryDate(today, backdatingDays)) {
    throw new Error(initialLoadWithinWindowMessage(today, backdatingDays))
  }
  if (!initialLoad && input.deliveredAt) {
    if (input.deliveredAt < earliestDeliveryDate(today, backdatingDays)) {
      throw new Error(backdatedDeliveryMessage(today, backdatingDays))
    }
  }
  // La fecha civil retroactiva se ancla al mediodía UTC (08:00–09:00 en Chile):
  // con T00:00:00Z el timestamp cae en las 20:00 del día anterior chileno y
  // `formatDate` —que renderiza en America/Santiago— mostraría un día menos.
  // Si la fecha elegida es hoy se conserva `now`, para no perder la hora real ni
  // el orden intradía de las entregas del día.
  const deliveredAt = input.deliveredAt && input.deliveredAt !== today
    ? `${input.deliveredAt}T12:00:00.000Z`
    : now
  /*
   * ENT-003: el desfase entre el hecho y su registro tiene que quedar escrito.
   * Antes la fila sólo guardaba `deliveredAt` y nada explicaba por qué una
   * entrega de hace dos meses aparecía hoy —ni en la auditoría ni en la
   * acreditación PDTP que cuelga de esa misma fecha—.
   */
  const backdatedDays = input.deliveredAt && input.deliveredAt !== today
    ? Math.round((Date.parse(`${today}T12:00:00.000Z`) - Date.parse(`${input.deliveredAt}T12:00:00.000Z`)) / 86_400_000)
    : 0
  const year = codeYear()

  let deliveredEpp = false
  let proofStoragePath: string | undefined
  let inTransitWarning: string | null = null
  // SRE-2: avisos de las solicitudes que esta entrega cubrió con stock. Se resuelven dentro de la
  // transacción y se emiten después del commit; un reintento ya registrado no deja ninguno.
  let stockCoverNotices: StockCoverNotice[] = []

  const replayOf = await db.transaction(async (tx): Promise<string | null> => {
    const [sourceWorksite, worker] = await Promise.all([
      tx.query.worksites.findFirst({ where: eq(worksites.id, input.sourceWorksiteId) }),
      tx.query.workers.findFirst({ where: eq(workers.id, input.workerId) }),
    ])

    if (!sourceWorksite || !sourceWorksite.isActive) throw new Error("Bodega de origen no disponible")
    if (!worker || !worker.isActive) throw new Error("Trabajador no disponible")
    if (worksiteIds !== "all" && (
      !worksiteIds.includes(sourceWorksite.id) || !worksiteIds.includes(worker.worksiteId)
    )) {
      throw new Error("No tienes acceso a la bodega o faena de esta entrega")
    }
    if (worker.worksiteId !== sourceWorksite.id) {
      throw new Error("El trabajador no pertenece a la faena seleccionada")
    }
    // El reintento de un envío ya registrado (la red se cayó después del COMMIT)
    // devuelve esa entrega. Dos envíos simultáneos no se ven acá; el índice único
    // hace fallar al segundo y el `.catch` de abajo lo resuelve igual.
    const replayed = await findDeliverySubmission(tx, input)
    if (replayed) return replayed

    // La carga inicial es historia anterior a la plataforma: no enlaza ni avanza solicitudes.
    if (!initialLoad) await lockLinkedRequestItems(tx, items)

    const targetWorksite = sourceWorksite

    const code = await nextCodeTx(tx, "ENT", year)
    const workerName = `${worker.firstName} ${worker.lastName}`.trim()
    const receiverName = input.receiverName?.trim() || workerName
    const notes = input.notes?.trim() || null

    await tx.insert(deliveries).values({
      id: deliveryId,
      code,
      deliveredBy: input.deliveredBy,
      deliveredAt,
      destinationType: "worker",
      sourceWorksiteId: sourceWorksite.id,
      worksiteId: targetWorksite.id,
      workerId: worker.id,
      receiverName,
      // Signature evidence is only preserved on historical records. New
      // deliveries do not collect or persist one.
      signaturePath: null,
      notes,
      initialLoad,
      clientSubmissionId: input.clientSubmissionId ?? null,
      createdAt: now,
    })

    // PER-09: la firma de la persona que recibe, en la misma transacción que la
    // entrega. Si falta, nada se guarda. La carga inicial no la exige: lo que
    // la respalda es el papel histórico.
    let signatureMethod: string | null = null
    if (input.signature) {
      const signature = await captureSignature(tx, {
        subjectType: "epp_delivery",
        subjectId: deliveryId,
        role: "trabajador",
        signature: input.signature,
        signerWorkerId: worker.id,
        worksiteId: sourceWorksite.id,
        capturedByUserId: input.deliveredBy,
        signedAt: now,
      })
      signatureMethod = signature.method
    } else if (input.requireSignature && !initialLoad) {
      // La firma respalda la entrega de EPP (art. 13 DS 44). Una entrega sin
      // ningún EPP (herramientas, insumos) no la pide: sería un paso más sin
      // respaldo normativo en cada salida de bodega.
      const [eppLine] = await tx.select({ id: products.id }).from(products)
        .where(and(inArray(products.id, items.map((item) => item.productId)), eq(products.isEpp, true)))
        .limit(1)
      if (eppLine) throw new Error(DELIVERY_SIGNATURE_REQUIRED_MESSAGE)
    }

    const auditItems: Array<Record<string, unknown>> = []
    const stockCovers: Array<StockCoverOutcome & { deliveryId: string; deliveryCode: string; actorUserId: string; quantity: number }> = []
    // GDI-002: se acumulan acá y se resuelven en UNA consulta después del
    // bucle, ya con las líneas escritas y el stock descontado.
    const inTransitCandidates: Array<{ productId: string; productName: string; quantity: number }> = []
    for (const item of items) {
      const product = await tx.query.products.findFirst({ where: eq(products.id, item.productId) })
      if (!product || !product.isActive) throw new Error("Producto no disponible")
      if (product.isService) throw new Error("Los servicios no se entregan desde bodega")
      // Un repuesto sólo sale de la bodega al usarse en una OT (ADR mantención 0001, D8): el motor de
      // stock también lo bloquea, pero acá se dice antes de escribir la línea de la entrega.
      if (product.isSparePart) throw new Error(SPARE_PART_FORBIDDEN_MESSAGE)
      if (product.isEpp && !Number.isInteger(item.quantity)) {
        throw new Error("Los EPP se entregan en cantidades enteras")
      }
      if (product.isEpp) deliveredEpp = true

      // La carga inicial es historia anterior a la plataforma: no está atada a una
      // solicitud de compra abierta, así que no la avanza.
      const traceableState = initialLoad
        ? null
        : await getTraceableItemState(
          tx,
          item,
          worker.id,
          targetWorksite.id,
          sourceWorksite.id,
        )

      /*
       * ENT-002: la devolución del EPP usado se escribe en la misma línea del
       * EPP nuevo, que es donde `delivery_items` ya tiene las columnas y donde
       * la impresión del comprobante y la trazabilidad ya las leían. Hasta
       * ahora este `insert` —el único de la tabla— las dejaba siempre en NULL.
       */
      const returnQuantity = item.returnQuantity ?? null
      const returnProductId = returnQuantity ? item.returnProductId?.trim() || null : null
      const returnProductNameFree = returnQuantity ? item.returnProductNameFree?.trim() || null : null

      if (returnProductId) {
        const returnedProduct = await tx.query.products.findFirst({ where: eq(products.id, returnProductId) })
        if (!returnedProduct) throw new Error("El producto devuelto no existe en el catálogo")
      }

      await tx.insert(deliveryItems).values({
        id: nanoid(),
        deliveryId,
        requestItemId: traceableState?.requestItemId ?? null,
        productId: product.id,
        productNameFree: null,
        quantity: item.quantity,
        unitOfMeasure: product.unitOfMeasure,
        notes: item.notes?.trim() || null,
        returnQuantity,
        returnProductId,
        returnProductNameFree,
        returnReason: returnQuantity ? item.returnReason?.trim() || null : null,
        returnNotes: returnQuantity ? item.returnNotes?.trim() || null : null,
      })

      /*
       * A3: una carga inicial registra algo que salió de bodega ANTES de la
       * plataforma. Descontar hoy el stock lo descontaría dos veces (o haría
       * fallar el historial por «stock insuficiente»), así que no mueve el kardex.
       */
      if (!initialLoad) {
        await applyMovementTx(tx, {
          worksiteId: sourceWorksite.id,
          productId: product.id,
          type: "egreso_entrega",
          quantity: -item.quantity,
          referenceType: "delivery",
          referenceId: deliveryId,
          performedBy: input.deliveredBy,
          userEmail: input.userEmail,
          reason: `Entrega ${code} a ${workerName}`,
          notes: notes ?? undefined,
        })
      }

      /*
       * ENT-002: `retiro_epp_trabajador` estaba implementado en `applyMovementTx`
       * y contemplado en el detector de integridad, pero **ningún llamador lo
       * emitía**. Es el emisor que faltaba.
       *
       * No mueve saldo —la unidad original ya se descontó al entregarla— y por
       * eso el motor lo trata como movimiento de sólo auditoría: es la
       * evidencia de que el EPP usado volvió, no un ingreso a bodega. Sólo se
       * emite con producto catalogado: el kardex se lleva por `productId`, y un
       * nombre libre no tiene fila donde anotarse.
       */
      if (returnQuantity && returnProductId && !initialLoad) {
        await applyMovementTx(tx, {
          worksiteId: sourceWorksite.id,
          productId: returnProductId,
          type: "retiro_epp_trabajador",
          quantity: returnQuantity,
          referenceType: "delivery",
          referenceId: deliveryId,
          performedBy: input.deliveredBy,
          userEmail: input.userEmail,
          reason: `Retiro de EPP usado en entrega ${code} a ${workerName}`,
          notes: item.returnReason?.trim() || undefined,
        })
      }

      if (traceableState?.stockCover) {
        // SRE-2: el stock que sale cubre la solicitud entera; la línea pasa directo a `delivered`.
        const outcome = await deliverItemFromStockTx(tx, traceableState.requestItemId, input.deliveredBy, {
          productId: product.id,
          deliveryCode: code,
          deliveredQuantity: item.quantity,
          userEmail: input.userEmail,
        })
        stockCovers.push({ ...outcome, deliveryId, deliveryCode: code, actorUserId: input.deliveredBy, quantity: item.quantity })
      } else if (traceableState) {
        await deliverItemTx(tx, traceableState.requestItemId, input.deliveredBy, {
          userEmail: input.userEmail,
          deliveredQuantity: item.quantity,
          totalDelivered: traceableState.totalDelivered,
        })
      }

      if (!initialLoad) inTransitCandidates.push({ productId: product.id, productName: product.name, quantity: item.quantity })

      auditItems.push({
        productId: product.id,
        quantity: item.quantity,
        requestItemId: traceableState?.requestItemId ?? null,
        ...(traceableState?.stockCover ? { cubreSolicitudConStock: true } : {}),
        ...(returnQuantity
          ? {
            devolucion: {
              productId: returnProductId,
              productNameFree: returnProductNameFree,
              quantity: returnQuantity,
              reason: item.returnReason?.trim() || null,
            },
          }
          : {}),
      })
    }

    // SRE-2: los datos de los avisos se leen aquí, con la entrega y las líneas ya escritas; los
    // destinatarios se resuelven y se emiten después del commit.
    stockCoverNotices = await collectStockCoverNoticesTx(tx, stockCovers)

    /*
     * GDI-002: la faena "tiene" lo despachado desde el despacho, no desde el
     * cotejo, así que `worksite_stock` —y con él `applyMovementTx`, que es
     * quien autoriza este egreso— cuenta como disponible mercadería que
     * todavía viaja en un camión. Acá se calcula cuánto de lo entregado se
     * apoya en ese saldo que aún no llega.
     *
     * Se lee DENTRO de la misma transacción: el saldo con el que se compara es
     * el que este egreso acaba de dejar, no una foto anterior.
     */
    const inTransitByProduct = await readInTransitToWorksite(
      tx,
      sourceWorksite.id,
      inTransitCandidates.map((candidate) => candidate.productId),
    )
    if (inTransitByProduct.size > 0) {
      const stockRows = await tx
        .select({ productId: worksiteStock.productId, quantity: worksiteStock.quantity })
        .from(worksiteStock)
        .where(and(
          eq(worksiteStock.worksiteId, sourceWorksite.id),
          inArray(worksiteStock.productId, [...inTransitByProduct.keys()]),
        ))
      const onHandByProduct = new Map(stockRows.map((row) => [row.productId, Number(row.quantity ?? 0)]))
      const lines: InTransitDeliveryLine[] = inTransitCandidates.flatMap((candidate) => {
        const inTransit = inTransitByProduct.get(candidate.productId) ?? 0
        if (inTransit <= 0) return []
        // El saldo ya viene descontado por este mismo egreso; se le vuelve a
        // sumar para razonar sobre el saldo del que salió la entrega.
        const onHand = (onHandByProduct.get(candidate.productId) ?? 0) + candidate.quantity
        return [{ productName: candidate.productName, quantity: candidate.quantity, onHand, inTransit }]
      })
      inTransitWarning = inTransitDeliveryWarning(lines)
    }

    if (input.proofAttachment) {
      const filePath = input.proofAttachment.filePath
      await tx.insert(attachments).values({
        id: nanoid(),
        entityType: "delivery",
        entityId: deliveryId,
        fileName: input.proofAttachment.fileName,
        filePath,
        fileSize: input.proofAttachment.fileSize,
        mimeType: input.proofAttachment.mimeType,
        uploadedBy: input.deliveredBy,
        uploadedAt: now,
      })
      proofStoragePath = filePath
    }

    await recordAudit({
      userId: input.deliveredBy,
      userEmail: input.userEmail,
      action: "create",
      entityType: "delivery",
      entityId: deliveryId,
      entityCode: code,
      newState: {
        sourceWorksiteId: sourceWorksite.id,
        worksiteId: targetWorksite.id,
        workerId: worker.id,
        receiverName,
        items: auditItems,
        proofFileName: input.proofAttachment?.fileName ?? null,
        deliveredAt,
        ...(initialLoad ? { cargaInicial: true } : {}),
        ...(signatureMethod ? { firmaMetodo: signatureMethod } : {}),
        // GDI-002: si la entrega se apoyó en mercadería que todavía viaja, eso
        // queda escrito. El detector `DELIVERY_BEFORE_FAENA_RECEIPT` lo veía
        // después; acá queda dicho en el momento y con la cifra.
        ...(inTransitWarning ? { entregadoConStockEnTransito: inTransitWarning } : {}),
        ...(backdatedDays > 0
          ? { registradaEl: now, diasDeRetroactividad: backdatedDays }
          : {}),
      },
    }, tx)

    // El comprobante de una entrega de EPP queda en Cloudreve en el momento
    // del hecho. Una entrega sin EPP no es un registro de Prevención.
    if (deliveredEpp) {
      await enqueueGeneratedDocumentTx(tx, {
        kind: "entrega",
        entityId: deliveryId,
        milestone: "registrada",
        worksiteId: targetWorksite.id,
        occurredAt: now,
        actorUserId: input.deliveredBy,
      })
    }
    return null
  }).catch(async (error: unknown) => {
    if (input.clientSubmissionId && isUniqueViolation(error, DELIVERY_SUBMISSION_INDEX)) {
      const existing = await findDeliverySubmission(db, input)
      if (existing) return existing
    }
    throw error
  })

  if (replayOf) return { deliveryId: replayOf, replayed: true }

  // SRE-2: a quien pidió el EPP (y a Compras, si ya lo tenía en su lista) se les avisa que el stock lo cubrió.
  flushStockCoverNotices(stockCoverNotices)

  // N°62 del PDTP. Va fuera de la transacción y no propaga: la entrega ya está
  // registrada y `recordPdtpFulfillmentEvent` deja el intento en el libro
  // durable para que el reconciliador lo retome.
  //
  // El conector vivía en `deliveries-worker-epp.ts`, un servicio sin llamador,
  // así que la actividad nunca acreditó. `worksiteId` es la faena de origen: el
  // servicio ya exige que el trabajador pertenezca a ella, así que es también
  // la faena de la persona equipada.
  if (deliveredEpp) {
    await onEppDeliveryCompleted({
      actorUserId: input.deliveredBy,
      deliveryId,
      worksiteId: input.sourceWorksiteId,
      deliveredAt,
      workerCount: 1,
      catalogActivityIds: [pdtpCatalogActivityIdForLegacyNumber(PDTP_EPP_DELIVERY_ACTIVITY_NUMBER)],
      // Sin un artefacto real, el motor marca la ejecución
      // `evidenceStatus: "not_required"` y la N°62 —"dejar documentada su
      // entrega"— quedaría acreditada sin documento.
      evidenceRef: proofStoragePath ?? undefined,
    })
  }

  if (inTransitWarning) options.onInTransitWarning?.(inTransitWarning)

  return { deliveryId, replayed: false }
}
