import { and, eq, inArray } from "drizzle-orm"
import { db } from "@/db"
import { fuelVehicles, purchaseRequests, purchaseRequestItems } from "@/db/schema"
import { recordAudit, recordStatusChange } from "@/lib/audit"
import { submitItemTx } from "@/lib/services/item-state"
import { getOperationalSettings } from "@/lib/services/system-settings"
import { getQuotationRules } from "@/lib/settings/purchasing"
import { inactiveRequestProductsMessage } from "../inactive-request-products"
import {
  estimatedRequestTotal,
  evaluateQuotationRequirement,
  fastPathCoversRequest,
  quotationRequirementMessage,
} from "../quotation-requirement"
import { assertLinkedWorkOrderOpen, fleetVehicleProblem } from "./linked-work-order"
import { assertNoteLinesNotBoughtElsewhereTx } from "@/lib/services/mantencion/parts-notes/request-link"
import { assertPartsNoteLineBuyable } from "./linked-parts-note"
import type { RequestModuleConfig, SubmitRequestInput } from "../request-config"

export async function submitRequest(
  config: Pick<RequestModuleConfig, "requestType" | "quotationsTable">,
  input: SubmitRequestInput,
): Promise<void> {
  const now = new Date().toISOString()
  const qt = config.quotationsTable

  await db.transaction(async (tx) => {
    // DAT-3: lockeado — sin esto, dos envíos concurrentes (o un envío en
    // carrera con un editDraft) podían pisarse: el UPDATE final no llevaba
    // ninguna guarda de estado.
    const [request] = await tx
      .select()
      .from(purchaseRequests)
      .where(and(
        eq(purchaseRequests.id, input.requestId),
        eq(purchaseRequests.requestType, config.requestType),
      ))
      .for("update")
    if (!request) throw new Error(`Solicitud de ${config.requestType === "repuestos" ? "repuestos" : "servicios"} no encontrada`)
    if (request.status !== "draft") {
      throw new Error("Solo se pueden enviar solicitudes en borrador")
    }

    // Se lee todo lo que la regla necesita ANTES de transicionar los ítems: el
    // estimado sale de los ítems `draft` y deja de existir una vez enviados.
    const quotations = await tx
      .select({ id: qt.id, totalAmount: qt.totalAmount })
      .from(qt)
      .where(and(
        eq(qt.requestId, input.requestId),
        eq(qt.status, "pending"),
      ))

    const items = await tx
      .select({
        id: purchaseRequestItems.id,
        quantity: purchaseRequestItems.quantity,
        estimatedUnitPrice: purchaseRequestItems.estimatedUnitPrice,
        vehicleId: purchaseRequestItems.vehicleId,
        workOrderId: purchaseRequestItems.workOrderId,
        partsNoteItemId: purchaseRequestItems.partsNoteItemId,
        productId: purchaseRequestItems.productId,
      })
      .from(purchaseRequestItems)
      .where(and(
        eq(purchaseRequestItems.requestId, input.requestId),
        eq(purchaseRequestItems.status, "draft"),
      ))

    // Un producto dado de baja no entra a aprobación. Se mira aquí, bajo el
    // bloqueo de la solicitud y sobre los ítems que se van a enviar: mirarlo
    // antes en la acción dejaba una ventana para editar el borrador entre la
    // revisión y el envío.
    const inactiveMessage = await inactiveRequestProductsMessage(items.map((item) => item.productId), tx)
    if (inactiveMessage) throw new Error(inactiveMessage)

    /*
     * Regla única de cotizaciones (`quotation-requirement.ts`), con los ajustes
     * de negocio leídos DENTRO de esta transacción y con su `tx`: la lectura
     * tiene que ver lo mismo que la escritura (y con PGlite de una sola conexión,
     * leer con `db` aquí colgaría). El umbral de repuestos sigue viviendo en
     * Parámetros operativos; el de servicios y el mínimo de cotizaciones son
     * claves nuevas (`lib/settings/purchasing.ts`).
     */
    const quotationRules = await getQuotationRules(tx)
    const isRepuestos = config.requestType === "repuestos"
    // La vía rápida es sólo de repuestos: en servicios el umbral puede eximir,
    // pero ni la OT vinculada ni el equipo detenido rebajan las cotizaciones.
    const allowFastPath = isRepuestos
    const thresholdClp = isRepuestos
      ? (await getOperationalSettings(tx)).repuestosQuotationThresholdClp
      : quotationRules.servicesThresholdClp

    // La OT vinculada se valida al guardar el borrador, pero puede haberse
    // cerrado o anulado desde entonces: la vía rápida cuelga de que siga abierta.
    const linkedOrders = new Map<string, string>()
    for (const item of items) {
      if (item.workOrderId && item.vehicleId) linkedOrders.set(item.workOrderId, item.vehicleId)
      else if (item.workOrderId) throw new Error("La OT exige elegir el equipo de flota")
    }
    // Un ítem que compra una línea de nota de pedido no puede «elegir otra OT»: la línea es
    // de esa OT, así que el aviso le dice que quite el ítem.
    const noteOrderIds = new Set(items.flatMap((item) => (item.partsNoteItemId && item.workOrderId ? [item.workOrderId] : [])))
    for (const [workOrderId, vehicleId] of linkedOrders) {
      await assertLinkedWorkOrderOpen(tx, { workOrderId, vehicleId }, noteOrderIds.has(workOrderId)
        ? ": quita ese ítem de la solicitud antes de enviarla"
        : ": quita el vínculo o elige otra OT antes de enviar la solicitud")
    }
    // Y la línea de la nota tiene que seguir siendo comprable: jefatura pudo rechazarla o
    // anular la nota después de que se guardó el borrador.
    // Una línea sin OT (nota de pedido sin OT, ADR 0001 2026-11-27) se compra sin OT, en la faena de su nota.
    for (const item of items) {
      if (!item.partsNoteItemId) continue
      const linked = await assertPartsNoteLineBuyable(tx, { partsNoteItemId: item.partsNoteItemId, workOrderId: item.workOrderId ?? null, worksiteId: request.worksiteId })
      // El equipo de un ítem de línea sin OT es el de cargo de la línea y no se impone si dejó de servir desde que se guardó
      // el borrador (se dio de baja o se trasladó): el ítem va sin equipo y el cargo se conserva en la nota (misma regla que al guardar).
      if (linked.workOrderId === null && item.vehicleId && await fleetVehicleProblem(tx, request.worksiteId, item.vehicleId)) {
        await tx.update(purchaseRequestItems).set({ vehicleId: null, updatedAt: now }).where(eq(purchaseRequestItems.id, item.id))
        item.vehicleId = null
      }
    }
    // Y ninguna de esas líneas puede estar comprándose ya en OTRA solicitud (doble compra): un borrador guardado antes no se envía
    // si entretanto otra solicitud cubrió lo pedido. Comprar en partes sigue permitido mientras lo vivo no cubra la cantidad.
    await assertNoteLinesNotBoughtElsewhereTx(tx, { requestId: request.id, noteItemIds: items.flatMap((item) => (item.partsNoteItemId ? [item.partsNoteItemId] : [])) })

    // Aceptar una nota de pedido es aprobar su compra (ADR mantención 0001, D30/D31): la nota nace sin precio y la
    // jefatura de mantención ya decidió, así que la regla de cotización no se evalúa. La opción la fija sólo un llamador
    // de servidor (`sendPartsNoteLinesToPurchase`) y vale únicamente si TODOS los ítems a enviar compran una línea de
    // nota: una solicitud normal, o con algún ítem suelto, sigue sujeta a la regla.
    const skipsQuotationRule = input.partsNoteAcceptance === true
      && config.requestType === "repuestos"
      && items.length > 0
      && items.every((item) => !!item.partsNoteItemId)
    if (!skipsQuotationRule) {
      // Vía rápida: una OT vinculada, o un equipo que no está operativo. Por ítem:
      // una línea de vía rápida no exime a las demás (`fastPathCoversRequest`).
      // Sólo se consulta la flota cuando la respuesta puede cambiar algo (sólo
      // repuestos: en servicios la vía rápida no existe).
      const nonOperationalVehicles = new Set<string>()
      const vehicleIds = allowFastPath
        ? [...new Set(items.flatMap((item) => (item.vehicleId && !item.workOrderId ? [item.vehicleId] : [])))]
        : []
      if (vehicleIds.length > 0) {
        const vehicles = await tx
          .select({ id: fuelVehicles.id, operationalStatus: fuelVehicles.operationalStatus })
          .from(fuelVehicles)
          .where(inArray(fuelVehicles.id, vehicleIds))
        for (const vehicle of vehicles) if (vehicle.operationalStatus !== "operativo") nonOperationalVehicles.add(vehicle.id)
      }
      const fastPathEligible = allowFastPath && fastPathCoversRequest(items.map((item) => ({
        quantity: item.quantity,
        estimatedUnitPrice: item.estimatedUnitPrice,
        fastPath: !!item.workOrderId || (!!item.vehicleId && nonOperationalVehicles.has(item.vehicleId)),
      })), thresholdClp)

      const verdict = evaluateQuotationRequirement({
        quotationTotals: quotations.map((quotation) => Number(quotation.totalAmount)),
        estimatedTotal: estimatedRequestTotal(items),
        thresholdClp,
        minQuotations: quotationRules.minCount,
        allowFastPath,
        urgency: request.urgency,
        fastPathEligible,
        hasJustification: !!request.notes?.trim(),
      })
      if (!verdict.ok) throw new Error(quotationRequirementMessage(verdict.reason, thresholdClp, quotationRules.minCount))
    }

    for (const item of items) {
      await submitItemTx(tx, item.id, input.userId, { userEmail: input.userEmail })
    }

    const [updated] = await tx.update(purchaseRequests).set({
      status:      "submitted",
      submittedAt: now,
      updatedAt:   now,
    }).where(and(eq(purchaseRequests.id, input.requestId), eq(purchaseRequests.status, request.status)))
      .returning({ id: purchaseRequests.id })
    if (!updated) throw new Error("La solicitud ya no está disponible: posible concurrencia")

    await recordStatusChange({
      entityType: "purchase_request",
      entityId:   input.requestId,
      fromStatus: request.status,
      toStatus:   "submitted",
      changedBy:  input.userId,
    }, tx)

    await recordAudit({
      userId:     input.userId,
      userEmail:  input.userEmail,
      action:     "status_change",
      entityType: "purchase_request",
      entityId:   input.requestId,
      entityCode: request.code,
      oldState:   { status: request.status },
      newState:   {
        status: "submitted",
        quotationCount: quotations.length,
        // La regla que dejó pasar la solicitud queda en la traza: sin estos dos
        // números, un cambio posterior del ajuste haría inexplicable el envío.
        quotationMinCount: quotationRules.minCount,
        quotationThresholdClp: thresholdClp,
        ...(skipsQuotationRule ? { quotationRuleSkipped: true } : {}),
      },
    }, tx)
  })
}
