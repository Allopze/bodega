"use server"

import { promises as fs } from "node:fs"
import { canAccessWorksite, requirePermission } from "@/lib/auth/can"
import { serviceWorksiteScope } from "@/lib/auth/scope"
import { nanoid } from "@/lib/id"
import { logger } from "@/lib/logger"
import { revalidateOperationalViews } from "@/lib/services/operational-cache"
import { getPdfMaxSizeMb } from "@/lib/services/system-settings"
import { registerWorkerStockDeliveryOnce, type DeliveryAttachmentInput } from "@/lib/services/deliveries"
import { readClientSubmissionId } from "@/lib/services/client-submission"
import { voidWorkerStockDelivery } from "@/lib/services/deliveries-void"
import { scheduleGeneratedDocumentDrain } from "@/lib/services/generated-documents/schedule"
import { workerStockDeliverySchema, type ActionState } from "@/lib/validation/operations"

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

  const parsed = workerStockDeliverySchema.safeParse({
    sourceWorksiteId: formData.get("sourceWorksiteId"),
    workerId: formData.get("workerId"),
    deliveredAt: formData.get("deliveredAt") || undefined,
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

  const { sourceWorksiteId, workerId, deliveredAt, receiverName, notes, items: deliveryItems } = parsed.data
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
    const { replayed } = await registerWorkerStockDeliveryOnce({
      sourceWorksiteId,
      workerId,
      deliveredAt,
      deliveredBy: session.user.id,
      userEmail: session.user.email ?? undefined,
      receiverName: receiverName?.trim() || null,
      notes: notes || null,
      proofAttachment: proofResult.attachment,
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
      return { ok: true, message: "Esta entrega ya estaba registrada: no se descontó el stock de nuevo." }
    }

    // PER-T01: la entrega sólo mueve stock y solicitudes de esta faena. Declarar
    // el alcance evita vaciar los badges de las demás faenas (los usuarios con
    // visión global se invalidan igual, por su propia etiqueta).
    revalidateOperationalViews(["/entregas", "/bodega", "/seguimiento", "/solicitudes"], { worksiteId: sourceWorksiteId })
    // El comprobante se imprime con esta sesión después de responder.
    await scheduleGeneratedDocumentDrain(session.user.id)
    const registered = `Entrega registrada: ${deliveryItems.length} ${deliveryItems.length === 1 ? "producto" : "productos"}`
    return {
      ok: true,
      message: inTransitWarning ? `${registered}. ${inTransitWarning}` : registered,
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
