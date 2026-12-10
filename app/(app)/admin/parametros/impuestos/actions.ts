"use server"

import { revalidatePath } from "next/cache"
import { requirePermission } from "@/lib/auth/can"
import { isTaxKind, saveTaxVersion, taxRateSpec } from "@/lib/settings/taxes"
import { formatDate } from "@/lib/utils"
import type { ActionState } from "@/lib/validation/masters"

const REVALIDATE = "/admin/parametros/impuestos"

/**
 * Alta de una vigencia de IVA o IEC.
 *
 * Sólo hacia adelante: `saveTaxVersion` delega en `addRateVersion`, que rechaza
 * fechas pasadas y duplicados y deja la auditoría (`setting_rate_version`). La
 * pantalla no ofrece corregir una vigencia ya vigente porque hacerlo cambiaría
 * los totales de documentos emitidos.
 *
 * El formulario teclea el IVA en **porcentaje** (19) y el IEC en **CLP/litro**;
 * la tabla guarda el IVA como factor (0,19). La conversión vive acá para que la
 * persona escriba el número que ve en la ley.
 */
export async function saveTaxVersionAction(_prev: ActionState, formData: FormData): Promise<ActionState> {
  let session
  try {
    session = await requirePermission("admin:config")
  } catch {
    return { ok: false, message: "Sin permisos para editar impuestos" }
  }

  const kind = String(formData.get("kind") ?? "").trim()
  if (!isTaxKind(kind)) return { ok: false, message: "Impuesto desconocido" }

  const spec = taxRateSpec(kind)
  const effectiveFrom = String(formData.get("effectiveFrom") ?? "").trim()
  const note = String(formData.get("note") ?? "").trim()
  // Un teclado numérico en es-CL escribe coma decimal.
  const rawValue = String(formData.get("value") ?? "").trim().replace(",", ".")

  const fieldErrors: Record<string, string[]> = {}
  if (!effectiveFrom) fieldErrors.effectiveFrom = ["Indica desde qué fecha rige la tasa"]
  if (!note) {
    // La nota no es obligatoria para el servicio, pero sin ella el historial no
    // explica por qué cambió el impuesto dentro de dos años.
    fieldErrors.note = ["Escribe el motivo del cambio"]
  }
  let tecleado = Number.NaN
  if (!rawValue) {
    fieldErrors.value = ["Indica el valor de la tasa"]
  } else {
    tecleado = Number(rawValue)
    if (!Number.isFinite(tecleado) || tecleado < 0) {
      fieldErrors.value = ["El valor debe ser un número mayor o igual a 0"]
    } else if (spec.unit === "factor" && tecleado > 100) {
      fieldErrors.value = ["El IVA se escribe en porcentaje: 19 equivale a 0,19"]
    }
  }
  if (Object.keys(fieldErrors).length > 0) {
    return { ok: false, message: "Revisa los datos", fieldErrors }
  }

  const value = spec.unit === "factor" ? tecleado / 100 : tecleado

  try {
    await saveTaxVersion(
      { kind, effectiveFrom, value, note },
      { userId: session.user.id, userEmail: session.user.email ?? undefined },
    )
    revalidatePath(REVALIDATE)
    return {
      ok: true,
      message: `${spec.label}: ${spec.unit === "factor" ? `${tecleado} %` : `$${tecleado} por litro`} desde el ${formatDate(effectiveFrom)}`,
    }
  } catch (error) {
    return { ok: false, message: (error as Error).message }
  }
}
