"use server"

import { revalidatePath } from "next/cache"
import { sql } from "drizzle-orm"
import { logger } from "@/lib/logger"
import { db } from "@/db"
import { requirePermission } from "@/lib/auth/can"
import { getOperationalSettings, updateOperationalSettings } from "@/lib/services/system-settings"
import { getMantNextThresholdPct, MANT_NEXT_THRESHOLD_MAX_PCT, MANT_NEXT_THRESHOLD_MIN_PCT, updateMantSettings } from "@/lib/settings/maintenance"
import {
  getWarehouseBackdatingDays, updateWarehouseBackdatingDays, WAREHOUSE_BACKDATING_DAYS_MAX, WAREHOUSE_BACKDATING_DAYS_MIN,
} from "@/lib/settings/warehouse"
import type { ActionState } from "@/lib/validation/masters"
import { PURCHASE_FIELDS } from "../parametros-operativos/ops-fields"
import { formatInt, readNumberField, type FieldErrors } from "./number-field"

export async function saveOperationAction(_prev: ActionState, form: FormData): Promise<ActionState> {
  let session
  try {
    session = await requirePermission("admin:ops_settings", "/admin/parametros/bodega")
  } catch {
    return { ok: false, message: "Sin permisos para modificar los parámetros de negocio" }
  }

  const errors: FieldErrors = {}
  const days = readNumberField(form, "deliveryBackdatingDays", {
    min: WAREHOUSE_BACKDATING_DAYS_MIN, max: WAREHOUSE_BACKDATING_DAYS_MAX,
  }, errors, "días")
  const pct = readNumberField(form, "nextThresholdPct", {
    min: MANT_NEXT_THRESHOLD_MIN_PCT, max: MANT_NEXT_THRESHOLD_MAX_PCT,
  }, errors, "%")
  const tolerance = readNumberField(form, "purchasingClpTolerance", PURCHASE_FIELDS.purchasingClpTolerance, errors)
  const threshold = readNumberField(form, "repuestosQuotationThresholdClp", PURCHASE_FIELDS.repuestosQuotationThresholdClp, errors)
  if (days === undefined || pct === undefined || tolerance === undefined || threshold === undefined) {
    return { ok: false, message: "Revisa los valores marcados", fieldErrors: errors }
  }

  const proposed = {
    deliveryBackdatingDays: days, nextThresholdPct: pct,
    purchasingClpTolerance: tolerance, repuestosQuotationThresholdClp: threshold,
  }
  const names = Object.keys(proposed) as Array<keyof typeof proposed>
  const originals = new Map<keyof typeof proposed, number>()
  for (const name of names) {
    const raw = form.get(`original.${name}`)
    if (typeof raw !== "string" || !/^\d+(?:\.\d+)?$/.test(raw) || !Number.isFinite(Number(raw))) {
      return { ok: false, message: "No se pudo verificar la versión inicial. Copia tus cambios y recarga la página." }
    }
    originals.set(name, Number(raw))
  }

  const actor = { userId: session.user.id, userEmail: session.user.email ?? undefined }
  try {
    const conflict = await db.transaction(async (tx) => {
      // Serializa la comparación y las escrituras incluso si aún no existen filas de configuración.
      await tx.execute(sql`select pg_advisory_xact_lock(hashtext('admin:operation-settings'))`)
      const ops = await getOperationalSettings(tx)
      const current = {
        deliveryBackdatingDays: await getWarehouseBackdatingDays(tx),
        nextThresholdPct: await getMantNextThresholdPct(tx),
        purchasingClpTolerance: ops.purchasingClpTolerance,
        repuestosQuotationThresholdClp: ops.repuestosQuotationThresholdClp,
      }
      const conflicts: Record<string, number> = {}
      const changes: Partial<typeof proposed> = {}
      for (const name of names) {
        const original = originals.get(name)
        if (proposed[name] === original || proposed[name] === current[name]) continue
        if (current[name] !== original && form.get(`confirm.${name}`) !== String(current[name])) {
          conflicts[name] = current[name]
          errors[name] = [`Otra persona cambió el valor a ${formatInt(current[name])}. Escribe ese valor para conservarlo o confirma el reemplazo.`]
        } else {
          changes[name] = proposed[name]
        }
      }
      if (Object.keys(conflicts).length) {
        return { ok: false, message: "No se guardó ningún cambio. Revisa los valores que cambiaron mientras editabas.", fieldErrors: errors, data: { conflicts } }
      }
      const { deliveryBackdatingDays, nextThresholdPct, ...purchases } = changes
      if (deliveryBackdatingDays !== undefined) await updateWarehouseBackdatingDays(deliveryBackdatingDays, actor, tx)
      if (nextThresholdPct !== undefined) await updateMantSettings({ nextThresholdPct }, actor, tx)
      if (Object.keys(purchases).length) await updateOperationalSettings(purchases, actor, tx)
    })
    if (conflict) return conflict
  } catch (err) {
    logger.error("Error al guardar los parámetros de operación", { error: String(err) })
    return { ok: false, message: "No se guardó ningún cambio. Conservamos lo que escribiste. Vuelve a intentarlo." }
  }
  for (const path of ["/admin/parametros/bodega", "/admin/parametros/mantencion", "/entregas", "/mantencion", "/mantencion/panel", "/solicitudes/nueva", "/compras"]) {
    revalidatePath(path)
  }
  return { ok: true, message: "Parámetros de operación guardados" }
}
