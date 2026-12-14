import { and, asc, eq, inArray } from "drizzle-orm"
import { alias } from "drizzle-orm/pg-core"
import { db } from "@/db"
import { fuelVehicles, mantPartsNoteItems, mantPartsNotes, mantWorkOrders } from "@/db/schema"
import { isPartsNoteOpen } from "@/lib/mantencion/contracts"
import { partsNoteUrgency } from "@/lib/mantencion/parts-note-urgency"
import type { MantViewer } from "../access"
import type { PartsNotePrefill } from "../parts/types"
import { inWorksiteScope, NP_PERMISSIONS, stockWorksiteOf } from "./access"
import { loadPurchases } from "./lines"
import { isResolvableLine } from "./status"

/** Como `vehicleLabel` de `lib/fleet-vehicle-label.ts`, pero sin repetir la patente cuando un equipo sin patente la tiene igual al código. */
const vehicleLabel = (code: string | null, plate: string | null) => (!code ? plate : plate && plate !== code ? `${code} · ${plate}` : code)

/**
 * Lo que `?np=<id>` precarga en la solicitud de repuestos: el equipo y la OT de la NP (si los tiene),
 * la urgencia que dice la NP (equipo detenido: crítica; urgente: alta; el resto: normal, F15), y sólo las líneas que aún nadie
 * resolvió (pendientes, o «en compra» cuyas compras murieron todas). Sin OT, la solicitud se arma sin OT y en la faena de la NP; cada línea lleva
 * su equipo de cargo. `null` si no hay nada que pedir, la NP está cerrada, rechazada, anulada o en espera (sólo «Reabrir»
 * la devuelve), o quien pregunta no puede comprarla: exige `mant:np:manage`, `mant:np:purchase` o `mant:np:approve` Y la faena
 * de la NP (o la actual de su equipo) en su alcance. Ser quien la pidió (`mant:np:view_own`) no basta. `approve` cuenta porque
 * enviar a compra ES aprobar la compra (ADR 0001, D35): quien sólo aprueba (rol «aprobador_np») tiene que poder ver qué líneas
 * salen, o «Aceptar y enviar a compra» aceptaría la nota sin enviar nada.
 */
export async function loadPartsNotePrefill(viewer: MantViewer, noteId: string): Promise<PartsNotePrefill | null> {
  const canBuy = viewer.permissions.includes(NP_PERMISSIONS.manage)
    || viewer.permissions.includes(NP_PERMISSIONS.purchase)
    || viewer.permissions.includes(NP_PERMISSIONS.approve)
  if (!canBuy) return null
  const [note] = await db
    .select({
      id: mantPartsNotes.id,
      code: mantPartsNotes.code,
      status: mantPartsNotes.status,
      worksiteId: mantPartsNotes.worksiteId,
      vehicleId: mantPartsNotes.vehicleId,
      workOrderId: mantPartsNotes.workOrderId,
      workOrderFolio: mantWorkOrders.folio,
      executionWorksiteId: mantWorkOrders.executionWorksiteId,
      equipmentStopped: mantPartsNotes.equipmentStopped,
      urgent: mantPartsNotes.urgent,
      vehicleCode: fuelVehicles.code,
      vehiclePlate: fuelVehicles.plate,
      vehicleWorksiteId: fuelVehicles.worksiteId,
    })
    .from(mantPartsNotes)
    .leftJoin(mantWorkOrders, eq(mantWorkOrders.id, mantPartsNotes.workOrderId))
    .leftJoin(fuelVehicles, eq(fuelVehicles.id, mantPartsNotes.vehicleId))
    .where(eq(mantPartsNotes.id, noteId))
    .limit(1)
  // Una nota en estado final no se compra: las líneas «en compra» sin compra viva de una importada «Cerrada» no cuentan como abiertas.
  if (!note || !isPartsNoteOpen(note.status) || note.status === "en_espera") return null
  // Comprar exige la faena en el alcance, como en `getPartsNote` (`canBuy`): la autoría (`view_own`) sólo sirve para ver.
  const inScope = inWorksiteScope(viewer, note.worksiteId) || (!!note.vehicleWorksiteId && inWorksiteScope(viewer, note.vehicleWorksiteId))
  if (!inScope) return null

  const chargeVehicle = alias(fuelVehicles, "np_prefill_charge_vehicle")
  const items = await db
    .select({
      id: mantPartsNoteItems.id,
      productId: mantPartsNoteItems.productId,
      description: mantPartsNoteItems.description,
      quantity: mantPartsNoteItems.quantity,
      unitOfMeasure: mantPartsNoteItems.unitOfMeasure,
      partNumber: mantPartsNoteItems.partNumber,
      chargeVehicleId: mantPartsNoteItems.chargeVehicleId,
      chargeVehicleCode: chargeVehicle.code,
      chargeVehiclePlate: chargeVehicle.plate,
      resolution: mantPartsNoteItems.resolution,
      sortOrder: mantPartsNoteItems.sortOrder,
    })
    .from(mantPartsNoteItems)
    .leftJoin(chargeVehicle, eq(chargeVehicle.id, mantPartsNoteItems.chargeVehicleId))
    .where(and(eq(mantPartsNoteItems.noteId, noteId), inArray(mantPartsNoteItems.resolution, ["pendiente", "en_compra"])))
    .orderBy(asc(mantPartsNoteItems.sortOrder))
  const purchases = await loadPurchases(db, items.filter((item) => item.resolution === "en_compra").map((item) => item.id))
  const open = items.filter((item) => isResolvableLine(
    item.resolution,
    (purchases.get(item.id) ?? []).map((row) => ({ itemStatus: row.status, requestStatus: row.requestStatus })),
  ))
  if (open.length === 0) return null

  return {
    noteId: note.id,
    noteCode: note.code,
    // La solicitud nace en la faena que abastece la NP: la de ejecución de la OT, si la tiene; si no, la del equipo hoy, y si no
    // hay equipo o faena, la de la NP (`stockWorksiteOf`). Es donde se necesita el repuesto.
    worksiteId: stockWorksiteOf({ executionWorksiteId: note.executionWorksiteId, vehicleWorksiteId: note.vehicleWorksiteId, worksiteId: note.worksiteId }),
    vehicleId: note.vehicleId,
    vehicleLabel: note.vehicleId ? vehicleLabel(note.vehicleCode, note.vehiclePlate) : null,
    workOrderId: note.workOrderId,
    workOrderFolio: note.workOrderFolio,
    urgency: partsNoteUrgency(note).urgency,
    items: open.map((item) => ({
      partsNoteItemId: item.id,
      productId: item.productId,
      description: item.description,
      quantity: Number(item.quantity),
      unitOfMeasure: item.unitOfMeasure,
      partNumber: item.partNumber,
      chargeVehicleId: item.chargeVehicleId,
      chargeVehicleLabel: item.chargeVehicleId ? vehicleLabel(item.chargeVehicleCode, item.chargeVehiclePlate) : null,
    })),
  }
}
