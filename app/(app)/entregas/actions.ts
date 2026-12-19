"use server"

import { promises as fs } from "node:fs"
import { canAccessWorksite, canAny, requirePermission } from "@/lib/auth/can"
import { serviceWorksiteScope } from "@/lib/auth/scope"
import { nanoid } from "@/lib/id"
import { logger } from "@/lib/logger"
import { revalidateOperationalViews } from "@/lib/services/operational-cache"
import { getPdfMaxSizeMb } from "@/lib/services/system-settings"
import { registerWorkerStockDeliveryOnce, type DeliveryAttachmentInput } from "@/lib/services/deliveries"
import { readClientSubmissionId } from "@/lib/services/client-submission"
import { voidWorkerStockDelivery } from "@/lib/services/deliveries-void"
import { scheduleGeneratedDocumentDrain } from "@/lib/services/generated-documents/schedule"
import { isRealIsoDate, workerStockDeliverySchema, type ActionState } from "@/lib/validation/operations"
import { readSignatureFromForm } from "@/lib/prevention/signatures"
import { db } from "@/db"
import { workers } from "@/db/schema"
import { eq } from "drizzle-orm"
import { deliveryAdvisoryMessages, getDeliveryAdvisories } from "@/lib/services/epp-delivery-advisories"
import { INITIAL_LOAD_PERMISSIONS, type DeliveryAdvisoriesResult } from "./delivery-form.types"
import { todayInChile } from "@/lib/utils"

import { createDeliveryAttachmentPath, resolveDeliveriesDir, resolveStorageFile } from "@/lib/storage/config"
import { validateFileBuffer, MimeType } from "@/lib/file-validation"
import { safeActionMessage } from "@/lib/action-error"

export async function registerWorkerDeliveryAction(
  _prev: ActionState,
  formData: FormData,
): Promise<ActionState> {
  let session
  try { session = await requirePermission("deliveries:create") }
  catch { return { ok: false, message: "Sin permisos para registrar entregas" } }

  const rawItems = formData.get("itemsJson")
  let items: unknown = []
  if (typeof rawItems === "string") {
    try { items = JSON.parse(rawItems) }
    catch { items = [] }
  }

  // FR-14: la carga inicial (historial real del arranque) no tiene tope de
  // retroactividad ni exige firma. Sólo quien puede gestionar EPP o anular
  // entregas la marca; para el resto, la casilla se ignora y el tope sigue.
  const wantsInitialLoad = formData.get("initialLoad") === "on" || formData.get("initialLoad") === "true"
  if (wantsInitialLoad && !canAny(session, ...INITIAL_LOAD_PERMISSIONS)) {
    return { ok: false, message: "No tienes permiso para registrar una carga inicial" }
  }
  const initialLoad = wantsInitialLoad
  const rawDeliveredAt = formData.get("deliveredAt") || undefined
  if (initialLoad && typeof rawDeliveredAt === "string") {
    if (!isRealIsoDate(rawDeliveredAt)) {
      return { ok: false, message: "Revisa los datos de la entrega", fieldErrors: { deliveredAt: ["Fecha de entrega inválida"] } }
    }
    if (rawDeliveredAt > todayInChile()) {
      return { ok: false, message: "Revisa los datos de la entrega", fieldErrors: { deliveredAt: ["La entrega no puede tener fecha futura"] } }
    }
  }

  // PER-09: firma de la persona que recibe (pantalla, papel o «no pudo firmar»).
  // La carga inicial no la pide: la respalda el papel histórico.
  const signatureResult = initialLoad ? null : readSignatureFromForm(formData, "firmaTrabajador")
  if (signatureResult && !signatureResult.success) {
    return { ok: false, message: signatureResult.error.issues[0]?.message ?? "La firma no es válida.", fieldErrors: { firmaTrabajador: [signatureResult.error.issues[0]?.message ?? "La firma no es válida."] } }
  }
  // Si falta, el servicio decide: sólo la exige cuando la entrega lleva EPP.
  const signature = signatureResult?.success ? signatureResult.data : null

  const parsed = workerStockDeliverySchema.safeParse({
    sourceWorksiteId: formData.get("sourceWorksiteId"),
    workerId: formData.get("workerId"),
    // Con carga inicial el tope de 90 días del esquema no aplica: la fecha ya
    // se validó arriba (real y no futura) y se pasa aparte al servicio.
    deliveredAt: initialLoad ? undefined : rawDeliveredAt,
    receiverName: formData.get("receiverName") || null,
    notes: formData.get("notes"),
    items,
  })

  if (!parsed.success) {
    return {
      ok: false,
      message: "Revisa los datos de la entrega",
      fieldErrors: parsed.error.flatten().fieldErrors as Record<string, string[]>,
    }
  }

  const { sourceWorksiteId, workerId, receiverName, notes, items: deliveryItems } = parsed.data
  const deliveredAt = initialLoad && typeof rawDeliveredAt === "string" ? rawDeliveredAt : parsed.data.deliveredAt
  if (!canAccessWorksite(session, sourceWorksiteId)) {
    return { ok: false, message: "No tienes acceso a la bodega seleccionada" }
  }

  const proofResult = await persistProofFile(formData.get("proofFile"))
  if (!proofResult.ok) return { ok: false, message: proofResult.message }

  // GDI-002 (auditoría 2026-09-14): el traslado interno suma el stock en la
  // faena AL DESPACHAR, así que lo que viene en camino ya figura como
  // disponible y es entregable antes de llegar. El servicio calcula cuánto de
  // esta entrega se apoya en ese saldo en tránsito y lo avisa acá con la cifra
  // — advertir, no bloquear: lo más común es que la mercadería ya llegó y lo
  // que falta es cerrar el cotejo, y bloquear ahí empujaría a entregar el EPP
  // sin registrarlo.
  let inTransitWarning: string | null = null

  try {
    // PER-09 / PER-10: avisos que no bloquean. Se calculan ANTES de registrar:
    // después, la familia ya figura como entregada y «primera entrega» deja de serlo.
    // Sólo informan: si el cálculo falla, la entrega se registra igual y sin aviso.
    const advisories = await getDeliveryAdvisories({
      workerId,
      productIds: deliveryItems.map((item) => item.productId),
    }).then(deliveryAdvisoryMessages).catch((error: unknown) => {
      logger.error("[registerWorkerDeliveryAction] avisos de la entrega", error)
      return [] as string[]
    })

    const { deliveryId, replayed } = await registerWorkerStockDeliveryOnce({
      sourceWorksiteId,
      workerId,
      deliveredAt,
      deliveredBy: session.user.id,
      userEmail: session.user.email ?? undefined,
      receiverName: receiverName?.trim() || null,
      notes: notes || null,
      proofAttachment: proofResult.attachment,
      signature,
      requireSignature: true,
      initialLoad,
      // ENT-002 (auditoría 2026-09-14): el canje del EPP usado viajaba validado
      // en el esquema y se perdía aquí, porque la action no lo reenviaba y el
      // servicio no lo escribía. Ninguna pantalla lo registraba.
      items: deliveryItems.map((item) => ({
        productId: item.productId,
        quantity: item.quantity,
        requestItemId: item.requestItemId || null,
        notes: item.notes || null,
        returnProductId: item.returnProductId || null,
        returnProductNameFree: item.returnProductNameFree || null,
        returnQuantity: item.returnQuantity ?? null,
        returnReason: item.returnReason || null,
        returnNotes: item.returnNotes || null,
      })),
      // Un reintento del mismo formulario (la red se cayó tras guardar) devuelve la entrega ya registrada.
      clientSubmissionId: readClientSubmissionId(formData.get("clientSubmissionId")),
    }, serviceWorksiteScope(session), {
      onInTransitWarning: (warning) => { inTransitWarning = warning },
    })

    if (replayed) {
      // Nada se movió: el comprobante que el reintento volvió a subir sobra.
      if (proofResult.absolutePath) await fs.unlink(proofResult.absolutePath).catch(() => undefined)
      revalidateOperationalViews(["/entregas", "/bodega", "/seguimiento", "/solicitudes"], { worksiteId: sourceWorksiteId })
      return { ok: true, message: "Esta entrega ya estaba registrada: no se descontó el stock de nuevo.", data: { id: deliveryId } }
    }

    // PER-T01: la entrega sólo mueve stock y solicitudes de esta faena. Declarar
    // el alcance evita vaciar los badges de las demás faenas (los usuarios con
    // visión global se invalidan igual, por su propia etiqueta).
    revalidateOperationalViews(["/entregas", "/bodega", "/seguimiento", "/solicitudes"], { worksiteId: sourceWorksiteId })
    // El comprobante se imprime con esta sesión después de responder.
    await scheduleGeneratedDocumentDrain(session.user.id)
    const registered = `Entrega registrada${initialLoad ? " como carga inicial" : ""}: ${deliveryItems.length} ${deliveryItems.length === 1 ? "producto" : "productos"}`
    const notices = [inTransitWarning, ...advisories].filter((notice): notice is string => Boolean(notice))
    return {
      ok: true,
      message: notices.length > 0 ? `${registered}. ${notices.join(" ")}` : registered,
      data: { id: deliveryId },
    }
  } catch (e) {
    if (proofResult.absolutePath) {
      await fs.unlink(proofResult.absolutePath).catch(() => undefined)
    }
    logger.error("[registerWorkerDeliveryAction]", e)
    return { ok: false, message: safeActionMessage(e, "Error al registrar entrega") }
  }
}

async function persistProofFile(value: FormDataEntryValue | null): Promise<{
  ok: true
  attachment: DeliveryAttachmentInput | null
  absolutePath?: string
} | {
  ok: false
  message: string
}> {
  if (!(value instanceof File) || value.size === 0) {
    return { ok: true, attachment: null }
  }

  const maxMb = await getPdfMaxSizeMb()
  const maxBytes = maxMb * 1024 * 1024
  if (value.size > maxBytes) {
    return { ok: false, message: `El comprobante supera el límite de ${maxMb} MB` }
  }

  // Read file once, validate magic bytes, then write to disk
  const fileBuf = new Uint8Array(await value.arrayBuffer())
  const validation = validateFileBuffer(fileBuf, value.size, MimeType.PROOF)
  if (validation.error) {
    return { ok: false, message: validation.error }
  }

  const safeName = sanitizeFileName(value.name || "comprobante")
  const storageName = `${Date.now()}-${nanoid()}-${safeName}`
  const storageDir = resolveDeliveriesDir()
  const relativePath = createDeliveryAttachmentPath(storageName)
  const absolutePath = resolveStorageFile(storageDir, storageName)

  await fs.mkdir(storageDir, { recursive: true })
  await fs.writeFile(absolutePath, Buffer.from(fileBuf))

  return {
    ok: true,
    absolutePath,
    attachment: {
      fileName: safeName,
      filePath: relativePath,
      fileSize: value.size,
      mimeType: validation.mimeType,
    },
  }
}

function sanitizeFileName(name: string) {
  return name
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^a-zA-Z0-9._-]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 120) || "comprobante"
}

export async function voidDeliveryAction(
  _prev: ActionState,
  formData: FormData,
): Promise<ActionState> {
  let session
  try { session = await requirePermission("deliveries:void") }
  catch { return { ok: false, message: "Sin permisos para anular entregas" } }

  const deliveryId = formData.get("deliveryId")
  const reason = formData.get("reason")
  if (typeof deliveryId !== "string" || !deliveryId) {
    return { ok: false, message: "Entrega no indicada" }
  }
  if (typeof reason !== "string" || reason.trim().length < 10) {
    return {
      ok: false,
      message: "Explica por qué se anula (mínimo 10 caracteres)",
      fieldErrors: { reason: ["Mínimo 10 caracteres"] },
    }
  }

  try {
    await voidWorkerStockDelivery({
      deliveryId,
      reason,
      voidedBy: session.user.id,
      userEmail: session.user.email ?? undefined,
    }, serviceWorksiteScope(session))

    // La anulación no tiene la faena a mano (llega sólo el id de la entrega):
    // sin alcance declarado se invalida a todos, que es el default seguro.
    revalidateOperationalViews(["/entregas", "/bodega", "/seguimiento", "/solicitudes"])
    await scheduleGeneratedDocumentDrain(session.user.id)
    return { ok: true, message: "Entrega anulada y stock repuesto" }
  } catch (e) {
    logger.error("[voidDeliveryAction]", e)
    return { ok: false, message: safeActionMessage(e, "Error al anular la entrega") }
  }
}

/**
 * Avisos de la entrega en curso, para mostrarlos ANTES de registrar (PER-09 y
 * PER-10) y para saber si quien entrega puede marcar «Carga inicial». Sólo
 * informa: no escribe nada.
 */
export async function deliveryAdvisoriesAction(input: { workerId?: string | null; productIds?: string[] }): Promise<DeliveryAdvisoriesResult> {
  let session
  try { session = await requirePermission("deliveries:create") }
  catch { return { ok: false, canInitialLoad: false, messages: [], trainingPending: false } }

  const canInitialLoad = canAny(session, ...INITIAL_LOAD_PERMISSIONS)
  const workerId = typeof input.workerId === "string" && input.workerId ? input.workerId : null
  const productIds = Array.isArray(input.productIds) ? input.productIds.filter((id): id is string => typeof id === "string").slice(0, 50) : []
  if (workerId) {
    const [worker] = await db.select({ worksiteId: workers.worksiteId }).from(workers).where(eq(workers.id, workerId)).limit(1)
    if (!worker || !canAccessWorksite(session, worker.worksiteId)) return { ok: true, canInitialLoad, messages: [], trainingPending: false }
  }
  try {
    const advisories = await getDeliveryAdvisories({ workerId, productIds })
    return { ok: true, canInitialLoad, messages: deliveryAdvisoryMessages(advisories), trainingPending: advisories.trainingPending }
  } catch (e) {
    logger.error("[deliveryAdvisoriesAction]", e)
    return { ok: true, canInitialLoad, messages: [], trainingPending: false }
  }
}
