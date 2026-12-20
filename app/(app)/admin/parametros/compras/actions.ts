"use server"

import { revalidatePath } from "next/cache"
import { db } from "@/db"
import { requirePermission } from "@/lib/auth/can"
import {
  OC_OVERDUE_DAYS_RANGE,
  QUOTATION_RULES_RANGES,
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
import { countOf } from "@/lib/utils"
import { REQUIRED_FIELD_MESSAGE } from "@/lib/validation/zod-locale"
import { readNumberField, type FieldErrors } from "../number-field"

const REVALIDATE = "/admin/parametros/compras"

function errorState(message: string, fieldErrors?: FieldErrors): ActionState {
  return { ok: false, message, ...(fieldErrors ? { fieldErrors } : {}) }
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
  // Cada campo vacío o fuera de rango deja su error y los tres vuelven juntos.
  const fieldErrors: FieldErrors = {}
  const minCount = readNumberField(formData, "quotationMinCount", QUOTATION_RULES_RANGES.minCount, fieldErrors)
  const servicesThresholdClp = readNumberField(formData, "servicesQuotationThresholdClp", QUOTATION_RULES_RANGES.servicesThresholdClp, fieldErrors)
  const ocOverdueDays = readNumberField(formData, "ocOverdueDays", OC_OVERDUE_DAYS_RANGE, fieldErrors, "días")
  if (minCount === undefined || servicesThresholdClp === undefined || ocOverdueDays === undefined) {
    return errorState("Revisa los campos marcados", fieldErrors)
  }

  try {
    await db.transaction(async (tx) => {
      await updateQuotationRules({ minCount, servicesThresholdClp }, actor, tx)
      await updateOcOverdueDays(ocOverdueDays, actor, tx)
    })
    revalidatePath(REVALIDATE)
    // El formulario de nueva solicitud arma su aviso con estos valores.
    revalidatePath("/solicitudes/nueva")
    return {
      ok: true,
      message: `Reglas guardadas: ${countOf(minCount, "cotización")}, umbral de servicios ${servicesThresholdClp === 0 ? "sin exención" : "configurado"}, OC atrasada a los ${countOf(ocOverdueDays, "día")}`,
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

const TIER_REQUEST_TYPES = ["repuestos", "servicios", "*"]

/**
 * Lee el tramo del formulario. Un campo mal llenado deja su error en `fieldErrors` (todos a la vez);
 * `input` sólo viene cuando no hay ninguno.
 */
function readTierForm(formData: FormData): { input?: TierFormInput; fieldErrors: FieldErrors } {
  const fieldErrors: FieldErrors = {}
  const requestType = String(formData.get("requestType") ?? "").trim()
  const requiredPermission = String(formData.get("requiredPermission") ?? "").trim()
  const id = formData.get("id")
  if (!requestType) fieldErrors.requestType = [REQUIRED_FIELD_MESSAGE]
  else if (!TIER_REQUEST_TYPES.includes(requestType)) fieldErrors.requestType = ["Elige un tipo de solicitud"]
  if (!requiredPermission) fieldErrors.requiredPermission = [REQUIRED_FIELD_MESSAGE]

  const minAmountClp = readNumberField(formData, "minAmountClp", { min: 0 }, fieldErrors)
  // Vacío = sin tope: es el único campo opcional.
  const maxText = String(formData.get("maxAmountClp") ?? "").trim()
  let maxAmountClp: number | null = null
  if (maxText) {
    const max = readNumberField(formData, "maxAmountClp", { min: 0 }, fieldErrors)
    if (max !== undefined) {
      if (minAmountClp !== undefined && max < minAmountClp) {
        fieldErrors.maxAmountClp = ["El tope no puede ser menor que el monto inicial"]
      } else {
        maxAmountClp = max
      }
    }
  }
  if (Object.keys(fieldErrors).length > 0 || minAmountClp === undefined) return { fieldErrors }

  // El checkbox no viaja cuando está desmarcado: el campo oculto «presente»
  // distingue «apagado» de «no enviado».
  const active = formData.has("active__present") ? formData.get("active") === "on" : true
  return {
    fieldErrors,
    input: {
      ...(typeof id === "string" && id ? { id } : {}),
      requestType,
      minAmountClp,
      maxAmountClp,
      requiredPermission,
      active,
    },
  }
}

export async function saveApprovalTierAction(_prev: ActionState, formData: FormData): Promise<ActionState> {
  let session
  try { session = await requirePermission("admin:ops_settings") }
  catch { return errorState("Sin permisos para editar la matriz de aprobación") }

  const actor = { userId: session.user.id, userEmail: session.user.email ?? undefined }
  const { input, fieldErrors } = readTierForm(formData)
  if (!input) return errorState("Revisa los campos marcados", fieldErrors)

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
