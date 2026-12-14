import { readClientSubmissionId } from "@/lib/services/client-submission"
import { todayInChile } from "@/lib/utils"
import { blankItemForType } from "./request-form.helpers"
import { URGENCY_OPTS } from "./request-form.constants"
import type {
  AttrRow, ItemRow, PrefillItem, ProductOption, SparePartOption, VehicleOption, WorkerOption, WorksiteOption,
} from "./request-form.types"

/**
 * Borrador local de la SOLICITUD NUEVA (OFF-3, D51). Lo tecleado sobrevive a una recarga o a una señal caída, pero no se
 * envía solo. Sólo aplica mientras la solicitud no existe en el servidor (sin `savedId`): un borrador ya guardado allá manda.
 *
 * El almacén local (`lib/pwa/local-form-draft`) guarda texto, números y booleanos: los ítems viajan como un solo texto JSON.
 * Las cotizaciones (archivos) NUNCA entran. Al restaurar se revalida contra lo que hoy ofrece el servidor (faenas, productos,
 * colaboradores, equipos y OT): un vínculo que ya no existe se suelta, no se reconstruye a ciegas.
 */

export interface RequestDraftState {
  worksiteId: string
  requestType: string
  urgency: string
  deliveryMode: string
  requiredDate: string
  /** La persona eligió la fecha (no es la sugerida por la urgencia). */
  requiredDateTouched: boolean
  notes: string
  items: ItemRow[]
  /** Repuestos conocidos: sólo se guardan los que algún ítem referencia. */
  spareParts: SparePartOption[]
}

/** Una clave por apertura: el tipo del enlace y, si lo hay, lo precargado (copia, reposición, OT…) no se pisan entre sí. */
export function requestDraftKey(initialRequestType: string, prefillItems?: PrefillItem[]): string {
  const base = `solicitud-nueva:${initialRequestType}`
  if (!prefillItems || prefillItems.length === 0) return base
  const fingerprint = JSON.stringify(prefillItems.map((item) => [
    item.productId, item.productNameFree, item.quantity, item.workOrderId ?? "", item.vehicleId ?? "", item.partsNoteItemId ?? "",
    item.replenishmentGapKey ?? "",
  ]))
  let hash = 5381
  for (let index = 0; index < fingerprint.length; index++) hash = ((hash << 5) + hash + fingerprint.charCodeAt(index)) | 0
  return `${base}:${(hash >>> 0).toString(36)}`
}

/** Los valores guardables del formulario. Mismos campos en `buildRequestDraftValues` y en el chequeo «¿se tocó algo?». */
export function buildRequestDraftValues(state: RequestDraftState): Record<string, string | number | boolean> {
  const referenced = new Set(state.items.flatMap((item) => (item.productId ? [item.productId] : [])))
  return {
    worksiteId: state.worksiteId,
    requestType: state.requestType,
    urgency: state.urgency,
    deliveryMode: state.deliveryMode,
    requiredDate: state.requiredDate,
    requiredDateTouched: state.requiredDateTouched,
    notes: state.notes,
    // Sin `cotizaciones`: son archivos y no viajan al borrador local.
    items: JSON.stringify(state.items.map(({ cotizaciones: _files, ...item }) => item)),
    quotationFiles: state.items.reduce((total, item) => total + (item.cotizaciones?.length ?? 0), 0),
    spareParts: JSON.stringify(state.spareParts.filter((part) => referenced.has(part.id))),
  }
}

export interface RequestDraftContext {
  worksites: WorksiteOption[]
  requestTypes: string[]
  products: ProductOption[]
  workers?: WorkerOption[]
  vehicles?: VehicleOption[]
  prefillItems?: PrefillItem[]
  /** La faena que muestra el formulario: la efectiva si la guardada ya no se puede elegir. */
  currentWorksiteId?: string
  /** Hoy en hora de Chile; se inyecta en las pruebas. */
  today?: string
}

export interface RestoredRequestDraft {
  /** `null`: la faena guardada ya no está entre las que se pueden elegir; queda la que muestra el formulario. */
  worksiteId: string | null
  requestType: string
  urgency: string
  deliveryMode: string
  /** `null`: la persona no la había elegido; queda la sugerida para la urgencia restaurada. */
  requiredDate: string | null
  notes: string
  items: ItemRow[]
  spareParts: SparePartOption[]
  /** Cotizaciones que había adjuntas y que no se guardaron: hay que adjuntarlas de nuevo. */
  lostQuotationFiles: number
  submissionId: string | null
}

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value)

function parseJson(value: unknown): unknown {
  if (typeof value !== "string") return null
  try { return JSON.parse(value) } catch { return null }
}

const stringOr = (value: unknown, fallback: string) => (typeof value === "string" ? value : fallback)
const urgencyOr = (value: unknown) =>
  typeof value === "string" && URGENCY_OPTS.some((option) => option.value === value) ? value : "normal"

function parseSparePart(raw: unknown): SparePartOption | null {
  if (!isRecord(raw)) return null
  const { id, sku, name, unitOfMeasure } = raw
  if (typeof id !== "string" || typeof sku !== "string" || typeof name !== "string" || typeof unitOfMeasure !== "string") return null
  return {
    id, sku, name, unitOfMeasure,
    partNumber: typeof raw.partNumber === "string" ? raw.partNumber : null,
    partBrand: typeof raw.partBrand === "string" ? raw.partBrand : null,
    lastPrice: typeof raw.lastPrice === "number" ? raw.lastPrice : null,
    referencePrice: typeof raw.referencePrice === "number" ? raw.referencePrice : null,
    preferredSupplierId: typeof raw.preferredSupplierId === "string" ? raw.preferredSupplierId : null,
    purchasedForVehicleIds: Array.isArray(raw.purchasedForVehicleIds) ? raw.purchasedForVehicleIds.filter((id): id is string => typeof id === "string") : [],
    ...(raw.isInactive === true ? { isInactive: true } : {}),
  }
}

function parseAttributes(raw: unknown): AttrRow[] {
  if (!Array.isArray(raw)) return []
  return raw.flatMap((entry) => {
    if (!isRecord(entry) || typeof entry.attributeName !== "string" || typeof entry.value !== "string") return []
    return [{
      attributeId: typeof entry.attributeId === "string" ? entry.attributeId : null,
      attributeName: entry.attributeName,
      value: entry.value,
      isRequired: entry.isRequired === true,
      type: stringOr(entry.type, "text"),
      options: Array.isArray(entry.options) ? entry.options.filter((option): option is string => typeof option === "string") : [],
      drivesQuantity: entry.drivesQuantity === true,
    }]
  })
}

function parseItem(raw: unknown, index: number, requestType: string, ctx: RequestDraftContext, worksiteId: string | null, spareParts: SparePartOption[]): ItemRow | null {
  if (!isRecord(raw)) return null
  const key = typeof raw._key === "string" && raw._key ? raw._key : `draft-${index}`
  const blank = blankItemForType(key, requestType)
  const text = (field: keyof ItemRow & string) => stringOr(raw[field], blank[field] as string)
  const item: ItemRow = {
    ...blank,
    productNameFree: text("productNameFree"), quantity: text("quantity"), unitOfMeasure: text("unitOfMeasure"),
    urgency: urgencyOr(raw.urgency), suggestedSupplierId: text("suggestedSupplierId"), supplierHint: text("supplierHint"),
    notes: text("notes"), workerId: text("workerId"), workerName: text("workerName"),
    equipmentCode: text("equipmentCode"), equipmentLabel: text("equipmentLabel"),
    emergencyResourceId: text("emergencyResourceId"), emergencyResourceLabel: text("emergencyResourceLabel"),
    vehicleId: text("vehicleId"), vehicleLabel: text("vehicleLabel"),
    workOrderId: text("workOrderId"), workOrderFolio: text("workOrderFolio"),
    estimatedUnitPrice: text("estimatedUnitPrice"), isEpp: raw.isEpp === true, productName: text("productName"),
    showAttrs: raw.showAttrs === true, partNumber: text("partNumber"), location: text("location"),
    equipmentName: text("equipmentName"), patent: text("patent"), brand: text("brand"), model: text("model"),
    productId: typeof raw.productId === "string" ? raw.productId : null,
    attributes: parseAttributes(raw.attributes),
    variantQuantities: isRecord(raw.variantQuantities)
      ? Object.fromEntries(Object.entries(raw.variantQuantities).filter((entry): entry is [string, number] => typeof entry[1] === "number" && Number.isFinite(entry[1])))
      : {},
    cotizaciones: [],
  }

  // El producto tiene que seguir existiendo; si no, el ítem conserva lo demás y la persona vuelve a elegirlo.
  if (item.productId && !ctx.products.some((product) => product.id === item.productId) && !spareParts.some((part) => part.id === item.productId)) {
    item.productId = null
    item.productName = ""
    item.isEpp = false
    item.attributes = []
    item.showAttrs = false
    item.variantQuantities = {}
  }

  // Colaborador: debe seguir en el padrón visible.
  if (item.workerId && !ctx.workers?.some((worker) => worker.id === item.workerId)) {
    item.workerId = ""
    item.workerName = ""
  }

  // Equipo y OT: del equipo vigente y de la faena restaurada; la línea de nota de pedido y la brecha de EPP sólo si la
  // apertura actual las trae (son de un enlace, no de lo tecleado).
  const vehicle = item.vehicleId ? ctx.vehicles?.find((candidate) => candidate.id === item.vehicleId) : undefined
  if (item.vehicleId && (!vehicle || vehicle.worksiteId !== worksiteId)) {
    item.vehicleId = ""
    item.vehicleLabel = ""
    item.workOrderId = ""
    item.workOrderFolio = ""
  } else if (vehicle && item.workOrderId && !vehicle.openWorkOrders.some((order) => order.id === item.workOrderId)) {
    item.workOrderId = ""
    item.workOrderFolio = ""
  }
  if (!item.vehicleId) { item.workOrderId = ""; item.workOrderFolio = "" }
  const partsNoteItemId = typeof raw.partsNoteItemId === "string" ? raw.partsNoteItemId : ""
  if (partsNoteItemId && ctx.prefillItems?.some((prefill) => prefill.partsNoteItemId === partsNoteItemId)) item.partsNoteItemId = partsNoteItemId
  const gapKey = typeof raw.replenishmentGapKey === "string" ? raw.replenishmentGapKey : ""
  if (gapKey && ctx.prefillItems?.some((prefill) => prefill.replenishmentGapKey === gapKey)) item.replenishmentGapKey = gapKey
  return item
}

/** Lo restaurable del borrador, o `null` si no sirve (formato ilegible, tipo ya no permitido, sin ítems). */
export function readRequestDraft(
  values: Record<string, unknown>,
  submissionId: string | null | undefined,
  ctx: RequestDraftContext,
): RestoredRequestDraft | null {
  const requestType = stringOr(values.requestType, "")
  if (!ctx.requestTypes.includes(requestType)) return null
  const rawItems = parseJson(values.items)
  if (!Array.isArray(rawItems) || rawItems.length === 0) return null

  const spareParts = (() => {
    const raw = parseJson(values.spareParts)
    return Array.isArray(raw) ? raw.flatMap((entry) => { const part = parseSparePart(entry); return part ? [part] : [] }) : []
  })()
  const savedWorksite = stringOr(values.worksiteId, "")
  const worksiteId = ctx.worksites.some((worksite) => worksite.id === savedWorksite) ? savedWorksite : null
  // Equipo y OT se validan contra la faena que quedará efectiva: la restaurada o, si ya no se puede elegir, la actual.
  const effectiveWorksiteId = worksiteId ?? ctx.currentWorksiteId ?? null
  const items = rawItems.flatMap((raw, index) => {
    const item = parseItem(raw, index, requestType, ctx, effectiveWorksiteId, spareParts)
    return item ? [item] : []
  })
  if (items.length === 0) return null

  // Una fecha elegida a mano que ya venció (el borrador vive 7 días) no se restaura como elegida: queda la sugerida.
  const requiredDate = values.requiredDateTouched === true && typeof values.requiredDate === "string"
    && values.requiredDate >= (ctx.today ?? todayInChile())
    ? values.requiredDate
    : null
  return {
    worksiteId,
    requestType,
    urgency: urgencyOr(values.urgency),
    deliveryMode: values.deliveryMode === "directo_faena" ? "directo_faena" : "via_oficina",
    requiredDate,
    notes: stringOr(values.notes, ""),
    items,
    spareParts: spareParts.filter((part) => items.some((item) => item.productId === part.id)),
    lostQuotationFiles: typeof values.quotationFiles === "number" && values.quotationFiles > 0 ? Math.floor(values.quotationFiles) : 0,
    submissionId: readClientSubmissionId(submissionId),
  }
}
