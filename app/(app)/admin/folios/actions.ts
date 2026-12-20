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
  if (!prefix) return errorState("Falta indicar la serie que se quiere corregir.")
  // Las series continuas (SOL, GDI) se guardan con año 0 —así la SEQUENCE es
  // única— y su corrección enviaba «0», que no tiene cuatro dígitos: la acción
  // rechazaba toda corrección de esas series (UIUX-72).
  const continuous = isContinuousCodePrefix(prefix)
  if (!continuous && !/^\d{4}$/.test(yearRaw)) return errorState("El año de la serie debe tener 4 dígitos.")
  const year = continuous ? 0 : Number(yearRaw)
  const nextValue = Number(nextValueRaw)
  // Los dos campos se validan a la vez: cada error va bajo su campo (D2).
  const fieldErrors: Record<string, string[]> = {}
  if (nextValueRaw === "") fieldErrors.nextValue = ["Completa este campo"]
  else if (!Number.isInteger(nextValue) || nextValue < 1) {
    fieldErrors.nextValue = ["El próximo folio debe ser un número entero mayor o igual a 1."]
  }
  if (confirmation === "") fieldErrors.confirmation = ["Completa este campo"]
  else if (confirmation !== expectedConfirmation) {
    fieldErrors.confirmation = [`Para confirmar, escribe exactamente: ${expectedConfirmation}`]
  }
  if (Object.keys(fieldErrors).length > 0) {
    return { ok: false, message: "Revisa los campos marcados.", fieldErrors }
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
    const message = safeActionMessage(err, "No se pudo corregir la serie. Inténtalo de nuevo.")
    // El piso de la serie (ya se emitió un folio mayor) es un problema del valor escrito: va bajo ese campo.
    if (/siguiente folio debe ser/.test(message)) return { ok: false, message, fieldErrors: { nextValue: [message] } }
    return { ok: false, message }
  }
}
