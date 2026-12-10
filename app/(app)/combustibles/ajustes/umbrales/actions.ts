"use server"

import { revalidatePath } from "next/cache"
import { db } from "@/db"
import { requirePermission } from "@/lib/auth/can"
import {
  FUEL_CYCLE_PCT_MAX,
  FUEL_CYCLE_PCT_MIN,
  saveWorksiteFuelThresholds,
  updateFuelCycleThresholds,
} from "@/lib/settings/fuel"
import type { SettingsClient } from "@/lib/settings/core"
import type { ActionState } from "@/lib/validation/masters"

const PATH = "/combustibles/ajustes/umbrales"
const REVALIDATE = [PATH, "/combustibles/cuadratura/estanques"] as const

/**
 * Acepta coma decimal: la pantalla es chilena y `3,5` es como se escribe un
 * porcentaje. Un campo vacío no es 0 —sería un umbral de cero por accidente—,
 * así que se rechaza.
 */
function readPercent(raw: FormDataEntryValue | null, label: string): number {
  if (typeof raw !== "string" || raw.trim() === "") {
    throw new Error(`Falta ${label}`)
  }
  const normalized = raw.trim().replace(",", ".")
  const value = Number(normalized)
  if (!Number.isFinite(value)) throw new Error(`${label} debe ser un número`)
  if (value < FUEL_CYCLE_PCT_MIN || value > FUEL_CYCLE_PCT_MAX) {
    throw new Error(`${label} debe estar entre ${FUEL_CYCLE_PCT_MIN} y ${FUEL_CYCLE_PCT_MAX}`)
  }
  return value
}

function readOptionalPercent(raw: FormDataEntryValue | null, label: string): number | null {
  if (typeof raw !== "string" || raw.trim() === "") return null
  return readPercent(raw, label)
}

function failed(message: string, fieldErrors?: Record<string, string[]>): ActionState {
  return { ok: false, message, fieldErrors }
}

/**
 * Par global de tolerancia de la cuadratura (`fuel.cycle.normal_pct`,
 * `fuel.cycle.warning_pct`). Gobierno: `combustibles:manage_control`.
 */
export async function saveCycleThresholdsAction(
  _prev: ActionState,
  formData: FormData,
): Promise<ActionState> {
  let session
  try {
    session = await requirePermission("combustibles:manage_control", PATH)
  } catch {
    return failed("Sin permisos para cambiar la tolerancia de la cuadratura")
  }

  let normalPct: number
  let warningPct: number
  try {
    normalPct = readPercent(formData.get("normalPct"), "el umbral normal")
    warningPct = readPercent(formData.get("warningPct"), "el umbral de advertencia")
  } catch (err) {
    const message = (err as Error).message
    const field = message.includes("advertencia") ? "warningPct" : "normalPct"
    return failed(message, { [field]: [message] })
  }

  try {
    await updateFuelCycleThresholds(
      { normalPct, warningPct },
      { userId: session.user.id, userEmail: session.user.email ?? undefined },
    )
    for (const path of REVALIDATE) revalidatePath(path)
    return { ok: true, message: "Tolerancia global guardada" }
  } catch (err) {
    return failed((err as Error).message)
  }
}

/**
 * Tolerancias por faena (`worksite_fuel_settings`). Un campo vacío = «usar el
 * global» para ese umbral; la fila con los dos vacíos se borra.
 *
 * Todo el lote va en una transacción: si una faena tiene la advertencia por
 * debajo de la normal, no se guarda ninguna (ni se audita a medias).
 */
export async function saveWorksiteCycleThresholdsAction(
  _prev: ActionState,
  formData: FormData,
): Promise<ActionState> {
  let session
  try {
    session = await requirePermission("combustibles:manage_control", PATH)
  } catch {
    return failed("Sin permisos para cambiar la tolerancia de la cuadratura")
  }

  interface Row {
    worksiteId: string
    normalPct: number | null
    warningPct: number | null
  }
  const rows = new Map<string, Row>()
  for (const [key, value] of formData.entries()) {
    const match = /^(normal|warning):(.+)$/.exec(key)
    if (!match) continue
    const [, field, worksiteId] = match
    if (!worksiteId) continue
    const row = rows.get(worksiteId) ?? { worksiteId, normalPct: null, warningPct: null }
    try {
      if (field === "normal") row.normalPct = readOptionalPercent(value, "el umbral normal")
      else row.warningPct = readOptionalPercent(value, "el umbral de advertencia")
    } catch (err) {
      return failed((err as Error).message)
    }
    rows.set(worksiteId, row)
  }

  if (rows.size === 0) return failed("No hay faenas que guardar")

  try {
    await db.transaction(async (tx) => {
      for (const row of rows.values()) {
        await saveWorksiteFuelThresholds(
          row,
          { userId: session.user.id, userEmail: session.user.email ?? undefined },
          tx as unknown as SettingsClient,
        )
      }
    })
    for (const path of REVALIDATE) revalidatePath(path)
    return { ok: true, message: "Tolerancias por faena guardadas" }
  } catch (err) {
    return failed((err as Error).message)
  }
}
