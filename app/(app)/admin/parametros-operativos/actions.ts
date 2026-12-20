"use server"

import { revalidatePath } from "next/cache"
import { db } from "@/db"
import { requirePermission } from "@/lib/auth/can"
import {
  updateOperationalSettings,
  updatePdfEngineSettings,
  validatePdfEngineSettings,
} from "@/lib/services/system-settings"
import { PDF_DOCUMENT_LIST } from "@/lib/pdf/engines"
import { setOfficeWorksite } from "@/lib/services/dispatch-guides"
import type { ActionState } from "@/lib/validation/masters"
import { readNumberField, type FieldErrors } from "../parametros/number-field"
import { OPS_NUMBER_FIELDS, OPS_NUMBER_UNITS, type OpsNumberField } from "./ops-fields"

const REVALIDATE = "/admin/parametros-operativos"

function errorState(message: string, fieldErrors?: FieldErrors): ActionState {
  return { ok: false, message, ...(fieldErrors ? { fieldErrors } : {}) }
}

/**
 * Los selectores de motor viajan como `pdfEngine.<documento>`. Se leen aparte de
 * los numéricos porque su validación vive en el catálogo de `lib/pdf/engines.ts`.
 */
function readPdfEngines(form: FormData): Record<string, string> {
  const partial: Record<string, string> = {}
  for (const spec of PDF_DOCUMENT_LIST) {
    const raw = form.get(`pdfEngine.${spec.id}`)
    if (typeof raw !== "string") continue
    const trimmed = raw.trim()
    if (trimmed) partial[spec.id] = trimmed
  }
  return partial
}

export async function saveOperationalSettingsAction(_prev: ActionState, formData: FormData): Promise<ActionState> {
  let session
  try {
    session = await requirePermission("admin:ops_settings")
  } catch {
    return errorState("Sin permisos")
  }

  // Un campo numérico vacío o fuera de rango es un error EN ESE CAMPO, no «Guardado»: antes el lector
  // devolvía `undefined` y el valor anterior se conservaba sin avisar. Los errores de todos los campos
  // vuelven juntos.
  const fieldErrors: FieldErrors = {}
  const numbers = {} as Record<OpsNumberField, number | undefined>
  for (const field of Object.keys(OPS_NUMBER_FIELDS) as OpsNumberField[]) {
    numbers[field] = readNumberField(formData, field, OPS_NUMBER_FIELDS[field], fieldErrors, OPS_NUMBER_UNITS[field])
  }
  if (Object.keys(fieldErrors).length > 0) return errorState("Revisa los valores marcados", fieldErrors)

  try {
    const pdfEngines = readPdfEngines(formData)
    // Valida antes de cualquier escritura; las validaciones de FK y rangos que
    // dependen de la base quedan protegidas por la transacción de abajo.
    validatePdfEngineSettings(pdfEngines)

    await db.transaction(async (tx) => {
      // Los tres grupos comparten una transacción: cualquier validación fallida
      // deja intactos los parámetros anteriores y sus auditorías.
      const officeWorksiteId = formData.get("officeWorksiteId")
      if (typeof officeWorksiteId === "string") {
        await setOfficeWorksite(officeWorksiteId, {
          userId:    session.user.id,
          userEmail: session.user.email ?? undefined,
        }, tx)
      }

      await updateOperationalSettings({
        ...numbers,
        // Las casillas no viajan cuando están desmarcadas: el campo oculto «presente» distingue «apagado» de «no enviado».
        mantencionActionTypeRequired:   formData.has("mantencionActionTypeRequired__present") ? (formData.get("mantencionActionTypeRequired") === "on" ? 1 : 0) : undefined,
        mantencionExcludeTestRows:      formData.has("mantencionExcludeTestRows__present") ? (formData.get("mantencionExcludeTestRows") === "on" ? 1 : 0) : undefined,
      }, {
        userId:    session.user.id,
        userEmail: session.user.email ?? undefined,
      }, tx)

      await updatePdfEngineSettings(pdfEngines, {
        userId:    session.user.id,
        userEmail: session.user.email ?? undefined,
      }, tx)
    })

    revalidatePath(REVALIDATE)
    // La bodega de origen la leen Recepción y Guías, no sólo esta pantalla.
    revalidatePath("/recepcion")
    revalidatePath("/bodega/guias")
    // El motor de PDF no necesita revalidación: las rutas que lo consultan son
    // `force-dynamic` y leen el ajuste en cada petición.
    return { ok: true, message: "Parámetros operativos guardados" }
  } catch (err) {
    return errorState((err as Error).message)
  }
}
