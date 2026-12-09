"use server"

import { revalidatePath } from "next/cache"
import { guardPermission } from "@/lib/auth/can"
import { resolveWorksiteScope } from "@/lib/auth/scope"
import { readSignatureFromForm } from "@/lib/prevention/signatures"
import { PreventionSignatureError } from "@/lib/services/prevention-signatures"
import type { ActionState } from "@/lib/validation/masters"
import {
  assignDocumentVersionRecipients,
  assignDocumentVersionToWorkforce,
  acknowledgeDocumentVersion,
  exemptDocumentDistributionTarget,
  exemptDocumentDistributionTargets,
} from "@/lib/services/prevention-documents-library"
import { clientCtx, fail, REVALIDATE } from "./shared"

export async function assignSstDocumentRecipientsAction(input: {
  documentId: string
  versionId: string
  userIds: string[]
  assignmentReason: string
  dueAt?: string | null
}) {
  const guard = await guardPermission("prevention:docs:distribute")
  if (guard.error) return guard.error
  try {
    const inserted = await assignDocumentVersionRecipients({
      versionId: input.versionId,
      userIds: input.userIds,
      assignmentReason: input.assignmentReason,
      dueAt: input.dueAt,
      ctx: await clientCtx(guard.session),
      scope: resolveWorksiteScope(guard.session),
      permissions: guard.session.user.permissions,
    })
    revalidatePath(REVALIDATE)
    revalidatePath(`${REVALIDATE}/${input.documentId}`)
    return { ok: true, message: `${inserted.length} destinatario(s) asignado(s).` }
  } catch (error) {
    return fail(error)
  }
}

/**
 * Asigna la versión vigente a toda la dotación de la faena.
 *
 * Existe por el RIOHS, que el DS 44 art. 56 obliga a entregar a todas las
 * personas trabajadoras: hacerlo con el selector nominativo, de a 200 y sacando
 * a mano a quien ya lo tiene, no es un flujo que alguien complete.
 */
export async function assignSstDocumentToWorkforceAction(input: {
  documentId: string
  versionId: string
  assignmentReason: string
  dueAt?: string | null
  /** Documento corporativo: acota la asignación a una faena. */
  worksiteId?: string | null
}) {
  const guard = await guardPermission("prevention:docs:distribute")
  if (guard.error) return guard.error
  try {
    const result = await assignDocumentVersionToWorkforce({
      versionId: input.versionId,
      assignmentReason: input.assignmentReason,
      dueAt: input.dueAt,
      worksiteId: input.worksiteId ?? null,
      ctx: await clientCtx(guard.session),
      scope: resolveWorksiteScope(guard.session),
      permissions: guard.session.user.permissions,
    })
    revalidatePath(REVALIDATE)
    revalidatePath(`${REVALIDATE}/${input.documentId}`)
    return {
      ok: true,
      message: result.assigned === 0
        ? `Toda la dotación ya tenía el documento asignado (${result.alreadyAssigned}).`
        : `${result.assigned} destinatario(s) asignado(s); ${result.alreadyAssigned} ya lo tenían.`,
    }
  } catch (error) {
    return fail(error)
  }
}

export async function acknowledgeSstDocumentVersionAction(input: {
  documentId: string
  versionId: string
}) {
  const guard = await guardPermission("prevention:docs:ack")
  if (guard.error) return guard.error
  try {
    await acknowledgeDocumentVersion({
      versionId: input.versionId,
      method: "digital",
      ctx: await clientCtx(guard.session),
      scope: resolveWorksiteScope(guard.session),
      permissions: guard.session.user.permissions,
    })
    revalidatePath(REVALIDATE)
    revalidatePath(`${REVALIDATE}/${input.documentId}`)
    return { ok: true, message: "Acuse registrado para esta versión y checksum." }
  } catch (error) {
    return fail(error)
  }
}

/**
 * Exime a una persona pendiente. En el RIOHS (GOB-03) exige además el medio de
 * entrega y el archivo de la constancia; el servicio lo valida.
 */
export async function exemptSstDocumentRecipientAction(input: {
  documentId: string
  targetId: string
  reason: string
  medium?: string | null
  evidencePath?: string | null
}) {
  const guard = await guardPermission("prevention:docs:distribute")
  if (guard.error) return guard.error
  try {
    await exemptDocumentDistributionTarget({
      targetId: input.targetId,
      reason: input.reason,
      medium: input.medium ?? null,
      evidencePath: input.evidencePath ?? null,
      ctx: await clientCtx(guard.session),
      scope: resolveWorksiteScope(guard.session),
      permissions: guard.session.user.permissions,
    })
    revalidatePath(REVALIDATE)
    revalidatePath(`${REVALIDATE}/${input.documentId}`)
    return { ok: true, message: "Exención registrada con motivo y actor." }
  } catch (error) {
    return fail(error)
  }
}

/**
 * Exime en lote a los destinatarios pendientes de un documento. En el RIOHS el
 * servicio lo rechaza (GOB-03): cada exención lleva su medio y su archivo.
 */
export async function exemptSstDocumentRecipientsAction(input: {
  documentId: string
  versionId: string
  targetIds: string[]
  reason: string
}) {
  const guard = await guardPermission("prevention:docs:distribute")
  if (guard.error) return guard.error
  try {
    const result = await exemptDocumentDistributionTargets({
      versionId: input.versionId,
      targetIds: input.targetIds,
      reason: input.reason,
      ctx: await clientCtx(guard.session),
      scope: resolveWorksiteScope(guard.session),
      permissions: guard.session.user.permissions,
    })
    revalidatePath(REVALIDATE)
    revalidatePath(`${REVALIDATE}/${input.documentId}`)
    const closed = result.rolloutsReported > 0
      ? ` La entrega quedó completa en ${result.rolloutsReported} faena(s) y se reportó al programa preventivo.`
      : ""
    return {
      ok: true,
      message: `${result.exempted} destinatario(s) eximido(s)${result.skipped ? `; ${result.skipped} ya no estaban pendientes` : ""}.${closed}`,
    }
  } catch (error) {
    return fail(error)
  }
}

/**
 * Registra la entrega del RIOHS a una persona con la firma de quien lo recibe
 * (GOB-03): en pantalla, en papel o «no pudo firmar». Es el cierre operable
 * para quien no tiene sesión en la plataforma. Los campos de la firma los deja
 * `SignatureCapture` bajo el prefijo `firmaReceptor`.
 */
export async function registerSstDocumentDeliveryAction(_prev: ActionState, formData: FormData): Promise<ActionState> {
  const guard = await guardPermission("prevention:docs:distribute")
  if (guard.error) return guard.error
  const field = (key: string) => {
    const value = formData.get(key)
    return typeof value === "string" ? value : ""
  }
  const documentId = field("documentId")
  const versionId = field("versionId")
  const targetId = field("targetId")
  if (!documentId || !versionId || !targetId) return { ok: false, message: "Faltan el documento, la versión o el destinatario." }
  const signature = readSignatureFromForm(formData, "firmaReceptor")
  if (!signature) return { ok: false, message: "Registra la firma de quien recibe el reglamento." }
  if (!signature.success) return { ok: false, message: signature.error.issues[0]?.message ?? "La firma no es válida." }
  try {
    const result = await acknowledgeDocumentVersion({
      versionId,
      targetId,
      signature: signature.data,
      method: "terreno",
      ctx: await clientCtx(guard.session),
      scope: resolveWorksiteScope(guard.session),
      permissions: guard.session.user.permissions,
    })
    revalidatePath(REVALIDATE)
    revalidatePath(`${REVALIDATE}/${documentId}`)
    const status = "status" in result ? result.status : "acusado"
    return {
      ok: true,
      message: status === "acusado"
        ? "Entrega registrada con la firma de quien recibe."
        : "Quedó registrado que no pudo firmar. La entrega sigue pendiente hasta que firme.",
    }
  } catch (error) {
    if (error instanceof PreventionSignatureError) return { ok: false, message: error.message }
    return fail(error)
  }
}
