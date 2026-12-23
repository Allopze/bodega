import type { Session } from "next-auth"
import { quotationCompletenessProblems } from "@/lib/validation/quotation-completeness"
import { QUOTATION_TYPES } from "@/lib/request-types"
import { addQuotation, persistRepuestoDraft } from "@/lib/services/repuestos"
import { addServiceQuotation, persistServiceDraft } from "@/lib/services/servicios"
import { getPdfMaxSizeMb } from "@/lib/services/system-settings"
import { validateFileBuffer, MimeType } from "@/lib/file-validation"
import type { ActionState } from "@/lib/validation/operations"
import { logger } from "@/lib/logger"
import { safeActionMessage } from "@/lib/action-error"
import { parseRequestForm } from "./parse-request-form"

export interface RejectedQuotationFile {
  fileName: string
  /** Por qué no se puede cargar, en la voz de quien la adjunta. */
  reason: string
}

interface ReadyQuotationFile {
  file: File
  buffer: Buffer
  totalAmount: number
  supplierId: string | null
  supplierNameFree: string | null
}

/** «cot.pdf»: Indica el proveedor de la cotización. */
export function rejectedQuotationsText(rejected: readonly RejectedQuotationFile[]): string {
  return rejected.map((file) => `«${file.fileName}»: ${file.reason}.`).join(" ")
}

/**
 * Lee las cotizaciones del formulario y separa las que se pueden cargar de las que no, con su motivo. No escribe nada:
 * el borrador guarda lo que sirve y avisa del resto; el envío las revisa ANTES de guardar, para decir la causa real
 * (antes respondía «falta una cotización adjunta» con el archivo adjunto y sin proveedor).
 */
export async function readQuotationFiles(formData: FormData): Promise<{ ready: ReadyQuotationFile[]; rejected: RejectedQuotationFile[] }> {
  const ready: ReadyQuotationFile[] = []
  const rejected: RejectedQuotationFile[] = []
  const reject = (file: File, reason: string) => {
    logger.warn(`[solicitudes] cotización ${file.name} rechazada: ${reason}`)
    rejected.push({ fileName: file.name, reason })
  }
  const maxSizeMb = await getPdfMaxSizeMb()
  for (const [key, value] of formData.entries()) {
    if (!key.startsWith("cotizacion_") || key.startsWith("cotizacion_meta_") || !(value instanceof File)) continue
    if (value.size === 0) continue
    if (value.size > maxSizeMb * 1024 * 1024) {
      reject(value, `El archivo supera el máximo de ${maxSizeMb} MB`)
      continue
    }

    const metaRaw = formData.get(`cotizacion_meta_${key.slice("cotizacion_".length)}`)
    let meta: { totalAmount?: string; supplierId?: string; supplierNameFree?: string } = {}
    try { meta = metaRaw ? JSON.parse(String(metaRaw)) : {} } catch { /* deja meta vacía, se rechaza abajo */ }

    // COT-003: la misma regla que el Server Action del panel. Eran dos
    // puertas con exigencias distintas y la de atrás era la permisiva.
    const totalAmount = Number(meta.totalAmount)
    const problems = quotationCompletenessProblems({
      totalAmount,
      supplierId: meta.supplierId ?? null,
      supplierNameFree: meta.supplierNameFree ?? null,
    })
    if (problems.length > 0) {
      reject(value, problems.join("; "))
      continue
    }

    // Mismo camino de validación que el upload en vivo del panel — sin
    // esto, cualquier archivo (aunque no fuera un PDF/imagen real) pasaba
    // igual (LOG-9).
    const bytes = new Uint8Array(await value.arrayBuffer())
    const validation = validateFileBuffer(bytes, value.size, MimeType.QUOTATION)
    if (validation.error) {
      reject(value, validation.error.replace(/\.$/, ""))
      continue
    }
    ready.push({
      file: value,
      buffer: Buffer.from(bytes),
      totalAmount,
      supplierId: meta.supplierId || null,
      supplierNameFree: meta.supplierNameFree?.trim() || null,
    })
  }
  return { ready, rejected }
}

/**
 * Núcleo del borrador de solicitud, **sin** `"use server"` (UIUX-42).
 *
 * Recibe la sesión como argumento, así que exportarlo desde un archivo de
 * acciones lo registraba como Server Action con un id alcanzable: el primer
 * argumento lo controla quien invoca, y un `session` armado con permisos,
 * faenas o `isGlobal` a gusto pasaba `parseRequestForm` y las comprobaciones
 * del servicio. Aquí sólo lo importan `saveDraft` y `submitRequest`, que
 * derivan la sesión con `requireAuth()`.
 */
export async function persistDraftCore(
  session: Session,
  formData: FormData,
): Promise<ActionState & { requestId?: string }> {
  const parsed = parseRequestForm(session, formData)
  if (!parsed.ok) return parsed.error
  const d = parsed.data

  if (!QUOTATION_TYPES.has(d.requestType)) {
    return { ok: false, message: "Las solicitudes de EPP y otros se crean y envían en un solo paso" }
  }

  // Sólo repuestos ofrece catálogo: el servidor del borrador valida que el
  // producto sea un repuesto activo. En servicios `productId` no se usa.
  const isRepuestos = d.requestType === "repuestos"
  const items = d.items.map((item, i) => ({
    id:            item.id,
    productId:     isRepuestos ? (item.productId || null) : null,
    description:   item.productNameFree?.trim() || (isRepuestos ? "" : item.productId || ""),
    quantity:      item.quantity,
    unitOfMeasure: item.unitOfMeasure,
    sortOrder:     i,
    notes:         item.notes || null,
    partNumber:    item.partNumber || null,
    location:      item.location || null,
    equipmentName: item.equipmentName || null,
    patent:        item.patent || null,
    brand:         item.brand || null,
    model:         item.model || null,
    vehicleId:     item.vehicleId || null,
    workOrderId:   item.workOrderId || null,
    // Sólo repuestos compra líneas de nota de pedido (el servicio lo verifica contra la OT).
    partsNoteItemId: isRepuestos ? (item.partsNoteItemId || null) : null,
    estimatedUnitPrice: item.estimatedUnitPrice ?? null,
  }))
  const requestInput = {
    id:            d.id,
    worksiteId:    d.worksiteId,
    urgency:       d.urgency,
    deliveryMode:  d.deliveryMode,
    requiredDate:  d.requiredDate,
    justification: d.notes || null,
    items,
  }
  const factory = d.requestType === "repuestos" ? persistRepuestoDraft : persistServiceDraft
  try {
    const reqId = await factory(session, requestInput)

    const { ready, rejected } = await readQuotationFiles(formData)
    const addFn = d.requestType === "repuestos" ? addQuotation : addServiceQuotation
    const failed: RejectedQuotationFile[] = [...rejected]
    for (const { file, buffer, totalAmount, supplierId, supplierNameFree } of ready) {
      try {
        await addFn({
          requestId: reqId,
          totalAmount,
          supplierId,
          supplierNameFree,
          notes: null,
          fileName: file.name,
          fileSize: file.size,
          mimeType: file.type,
          fileBuffer: buffer,
          uploadedBy: session.user.id,
        })
      } catch (e) {
        logger.error(`[persistDraft] Error subiendo cotización ${file.name}`, e)
        failed.push({ fileName: file.name, reason: "No se pudo guardar el archivo" })
      }
    }

    if (failed.length > 0) {
      // `failedFiles` viaja aparte para que el cliente pueda conservar esas
      // cotizaciones en el formulario (antes las vaciaba todas y los archivos
      // rechazados desaparecían sin dejar rastro) y avisar con un toast de
      // error, no de éxito.
      return {
        ok: true,
        requestId: reqId,
        message: `Borrador guardado, pero no se ${failed.length === 1 ? "subió una cotización" : `subieron ${failed.length} cotizaciones`}. ${rejectedQuotationsText(failed)}`,
        data: { failedFiles: failed.map((file) => file.fileName) },
      }
    }

    return { ok: true, message: "Borrador guardado", requestId: reqId }
  } catch (e) {
    logger.error("[persistDraft:quotation]", e)
    return { ok: false, message: safeActionMessage(e, "Error al guardar la solicitud") }
  }
}
