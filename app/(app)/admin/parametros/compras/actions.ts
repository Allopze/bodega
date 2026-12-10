"use server"

import { revalidatePath } from "next/cache"
import { db } from "@/db"
import { requirePermission } from "@/lib/auth/can"
import {
  updateOcOverdueDays,
  updateQuotationRules,
} from "@/lib/settings/purchasing"
import {
  createApprovalTier,
  deleteApprovalTier,
  setApprovalTierActive,
  updateApprovalTier,
} from "@/lib/settings/approvals"
import type { ActionState } from "@/lib/validation/masters"

const REVALIDATE = "/admin/parametros/compras"

function errorState(message: string, fieldErrors?: Record<string, string[]>): ActionState {
  return { ok: false, message, ...(fieldErrors ? { fieldErrors } : {}) }
}

/** Entero escrito en el formulario. `undefined` si el campo no vino. */
function readInteger(formData: FormData, key: string): number | undefined {
  const raw = formData.get(key)
  if (typeof raw !== "string") return undefined
  const text = raw.trim()
  if (!text) return undefined
  const value = Number(text)
  if (!Number.isFinite(value)) throw new Error(`«${text}» no es un número válido`)
  return Math.trunc(value)
}

// ── Reglas de cotización y días de OC atrasada ────────────────────────────────

/**
 * Un solo guardado para los tres números de Compras. Comparten transacción: si
 * uno queda fuera de rango, no se escribe ninguno ni se audita a medias.
 */
export async function savePurchasingRulesAction(_prev: ActionState, formData: FormData): Promise<ActionState> {
  let session
  try { session = await requirePermission("admin:ops_settings") }
  catch { return errorState("Sin permisos para editar los parámetros de Compras") }

  const actor = { userId: session.user.id, userEmail: session.user.email ?? undefined }
  const fieldErrors: Record<string, string[]> = {}
  let minCount: number | undefined
  let servicesThresholdClp: number | undefined
  let ocOverdueDays: number | undefined
  try {
    minCount = readInteger(formData, "quotationMinCount")
    servicesThresholdClp = readInteger(formData, "servicesQuotationThresholdClp")
    ocOverdueDays = readInteger(formData, "ocOverdueDays")
  } catch (error) {
    return errorState((error as Error).message)
  }

  if (minCount === undefined) fieldErrors.quotationMinCount = ["Indica cuántas cotizaciones se exigen."]
  if (servicesThresholdClp === undefined) fieldErrors.servicesQuotationThresholdClp = ["Indica el monto (0 = nunca exime)."]
  if (ocOverdueDays === undefined) fieldErrors.ocOverdueDays = ["Indica los días de atraso."]
  if (Object.keys(fieldErrors).length > 0) {
    return errorState("Revisa los campos marcados", fieldErrors)
  }

  try {
    await db.transaction(async (tx) => {
      await updateQuotationRules({ minCount, servicesThresholdClp }, actor, tx)
      await updateOcOverdueDays(ocOverdueDays as number, actor, tx)
    })
    revalidatePath(REVALIDATE)
    // El formulario de nueva solicitud arma su aviso con estos valores.
    revalidatePath("/solicitudes/nueva")
    return {
      ok: true,
      message: `Reglas guardadas: ${minCount} cotización(es), umbral de servicios ${servicesThresholdClp === 0 ? "sin exención" : "configurado"}, OC atrasada a los ${ocOverdueDays} días`,
    }
  } catch (error) {
    return errorState((error as Error).message)
  }
}

// ── Matriz de aprobación (tramos por monto) ───────────────────────────────────

interface TierFormInput {
  id?: string
  requestType: string
  minAmountClp: number
  maxAmountClp: number | null
  requiredPermission: string
  active: boolean
}

function readTierForm(formData: FormData): TierFormInput {
  const requestType = String(formData.get("requestType") ?? "").trim()
  const requiredPermission = String(formData.get("requiredPermission") ?? "").trim()
  const id = formData.get("id")
  const minAmountClp = readInteger(formData, "minAmountClp")
  const maxAmountClp = readInteger(formData, "maxAmountClp")
  if (minAmountClp === undefined) throw new Error("Indica desde qué monto aplica el tramo")
  // El checkbox no viaja cuando está desmarcado: el campo oculto «presente»
  // distingue «apagado» de «no enviado».
  const active = formData.has("active__present") ? formData.get("active") === "on" : true
  return {
    ...(typeof id === "string" && id ? { id } : {}),
    requestType,
    minAmountClp,
    // Vacío = sin tope.
    maxAmountClp: maxAmountClp === undefined ? null : maxAmountClp,
    requiredPermission,
    active,
  }
}

export async function saveApprovalTierAction(_prev: ActionState, formData: FormData): Promise<ActionState> {
  let session
  try { session = await requirePermission("admin:ops_settings") }
  catch { return errorState("Sin permisos para editar la matriz de aprobación") }

  const actor = { userId: session.user.id, userEmail: session.user.email ?? undefined }
  let input: TierFormInput
  try {
    input = readTierForm(formData)
  } catch (error) {
    return errorState((error as Error).message)
  }

  try {
    if (input.id) {
      await updateApprovalTier(input.id, input, actor)
    } else {
      await createApprovalTier(input, actor)
    }
    revalidatePath(REVALIDATE)
    return { ok: true, message: input.id ? "Tramo actualizado" : "Tramo creado" }
  } catch (error) {
    return errorState((error as Error).message)
  }
}

export async function toggleApprovalTierAction(_prev: ActionState, formData: FormData): Promise<ActionState> {
  let session
  try { session = await requirePermission("admin:ops_settings") }
  catch { return errorState("Sin permisos para editar la matriz de aprobación") }

  const id = String(formData.get("id") ?? "")
  if (!id) return errorState("Tramo no especificado")
  const active = formData.get("active") === "true"

  try {
    await setApprovalTierActive(id, active, { userId: session.user.id, userEmail: session.user.email ?? undefined })
    revalidatePath(REVALIDATE)
    return { ok: true, message: active ? "Tramo activado" : "Tramo desactivado" }
  } catch (error) {
    return errorState((error as Error).message)
  }
}

export async function removeApprovalTierAction(_prev: ActionState, formData: FormData): Promise<ActionState> {
  let session
  try { session = await requirePermission("admin:ops_settings") }
  catch { return errorState("Sin permisos para eliminar tramos") }

  const id = String(formData.get("id") ?? "")
  if (!id) return errorState("Tramo no especificado")

  try {
    await deleteApprovalTier(id, { userId: session.user.id, userEmail: session.user.email ?? undefined })
    revalidatePath(REVALIDATE)
    return { ok: true, message: "Tramo eliminado" }
  } catch (error) {
    return errorState((error as Error).message)
  }
}
