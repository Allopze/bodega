"use server"

import { revalidatePath } from "next/cache"
import { safeActionMessage } from "@/lib/action-error"
import { recordAudit } from "@/lib/audit"
import { requirePermission } from "@/lib/auth/can"
import { setCodeSequenceNextValue } from "@/lib/code-sequences"
import { generateCode, isContinuousCodePrefix } from "@/lib/id"
import type { ActionState } from "@/lib/validation/masters"

const REVALIDATE = "/admin/folios"

function errorState(message: string): ActionState {
  return { ok: false, message }
}

export async function correctCodeSequenceAction(_prev: ActionState, formData: FormData): Promise<ActionState> {
  let session
  try {
    session = await requirePermission("admin:folios")
  } catch {
    return errorState("Sin permisos")
  }
  const prefix = (formData.get("prefix") as string | null)?.trim() ?? ""
  const yearRaw = (formData.get("year") as string | null)?.trim() ?? ""
  const confirmation = (formData.get("confirmation") as string | null)?.trim() ?? ""
  // UIUX-72: una serie continua no lleva año en el código, así que su
  // confirmación es el prefijo solo; pedir «GDI-0» inventaba un año que el
  // emisor no usa.
  const expectedConfirmation = isContinuousCodePrefix(prefix) ? prefix : `${prefix}-${yearRaw}`
  const nextValueRaw = (formData.get("nextValue") as string | null)?.trim() ?? ""
  if (!prefix) return errorState("Prefijo requerido")
  // Las series continuas (SOL, GDI) se guardan con año 0 —así la SEQUENCE es
  // única— y su corrección enviaba «0», que no tiene cuatro dígitos: la acción
  // rechazaba toda corrección de esas series (UIUX-72).
  const continuous = isContinuousCodePrefix(prefix)
  if (!continuous && !/^\d{4}$/.test(yearRaw)) return errorState("El año debe tener 4 dígitos")
  const year = continuous ? 0 : Number(yearRaw)
  const nextValue = Number(nextValueRaw)
  if (!Number.isInteger(nextValue) || nextValue < 1) {
    return errorState("El siguiente folio debe ser un entero mayor o igual a 1")
  }
  if (confirmation !== expectedConfirmation) {
    return errorState(`Para confirmar, escribe exactamente: ${expectedConfirmation}`)
  }
  try {
    const diff = await setCodeSequenceNextValue({ prefix, year, nextValue })

    await recordAudit({
      userId:
      session.user.id,
      userEmail:  session.user.email ?? undefined,
      action:
      "update",
      entityType: "code_sequence",
      entityId:   continuous ? prefix : `${prefix}-${year}`,
      oldState:   { nextValue: diff.before },
      newState:   { nextValue: diff.after },
      reason:
      "Corrección administrativa de un folio desincronizado",
    })

    revalidatePath(REVALIDATE)
    const code = generateCode(prefix, nextValue, year)
    return { ok: true, message: `Serie corregida: el próximo folio será ${code}` }
  } catch (err) {
    // El texto de un error del driver trae el SQL y sus parámetros.
    return { ok: false, message: safeActionMessage(err, "No se pudo corregir la serie. Inténtalo de nuevo.") }
  }
}
