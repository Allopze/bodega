"use server"

import { revalidatePath } from "next/cache"
import { z } from "zod"
import { actionErrorResult } from "@/lib/actions/action-error-result"
import { guardPermission } from "@/lib/auth/can"
import { equipmentScope, viewerFromSession } from "@/lib/services/mantencion/access"
import { MANT_EQUIPMENT_FEATURES } from "@/lib/mantencion/features"
import { assignEquipment, assignEquipmentChanges, type AssignSummary } from "@/lib/services/mantencion/schedule-assign"
import {
  addScheduleInterval, addScheduleItem, clearIntervalReview, discardScheduleDraft, publishSchedule, renameSchedule,
  setScheduleBrandRule, setScheduleBrandRuleNote, setScheduleCell, setScheduleIntervalActive, setScheduleItemActive, setScheduleItemDetail,
  setScheduleItemRequires, type ScheduleEditResult,
} from "@/lib/services/mantencion/schedule-editor"

/**
 * Ediciones del editor de pautas. Cada una pide `mant:schedules:manage` en el
 * servidor, valida la forma de lo que llega y delega en el servicio. Las ediciones
 * quedan en el borrador; sólo `publishScheduleAction` sube la versión (regla 15).
 * Todas devuelven el resultado del servicio tal cual (ya redactado en español) y
 * revalidan la pauta y la lista.
 */

const PATH = "/mantencion/pautas"
const id = z.string().trim().min(1).max(64)
const actor = (session: { user: { id: string; email?: string | null } }) => ({ userId: session.user.id, email: session.user.email ?? null })

type Failure = { ok: false; message: string }
const FAILED = "No se pudo guardar el cambio. Inténtalo de nuevo."

async function edit<S extends z.ZodType, T>(
  schema: S,
  input: unknown,
  run: (data: z.infer<S>, who: ReturnType<typeof actor>) => Promise<ScheduleEditResult<T>>,
  extraRevalidate: string[] = [],
): Promise<ScheduleEditResult<T> | Failure> {
  const guard = await guardPermission("mant:schedules:manage", PATH)
  if (guard.error) return guard.error
  const parsed = schema.safeParse(input)
  if (!parsed.success) return { ok: false, message: "Los datos del cambio no son válidos. Recarga la página e inténtalo de nuevo." }
  try {
    const result = await run(parsed.data, actor(guard.session))
    if (result.ok) {
      const scheduleId = (parsed.data as { scheduleId: string }).scheduleId
      revalidatePath(`${PATH}/${scheduleId}`)
      revalidatePath(PATH)
      for (const path of extraRevalidate) revalidatePath(path)
    }
    return result
  } catch (error) {
    return actionErrorResult(error, FAILED)
  }
}

export async function renameScheduleAction(input: { scheduleId: string; name: string }) {
  return edit(z.object({ scheduleId: id, name: z.string().max(200) }), input, (d, who) => renameSchedule(who, d.scheduleId, d.name))
}

export async function setScheduleCellAction(input: { scheduleId: string; itemId: string; intervalId: string; applies: boolean }) {
  return edit(z.object({ scheduleId: id, itemId: id, intervalId: id, applies: z.boolean() }), input, (d, who) => setScheduleCell(who, d))
}

export async function addScheduleItemAction(input: { scheduleId: string; groupId?: string; groupName?: string; name: string }) {
  return edit(
    z.object({ scheduleId: id, groupId: id.optional(), groupName: z.string().max(120).optional(), name: z.string().max(200) }),
    input,
    (d, who) => addScheduleItem(who, d),
  )
}

export async function setScheduleItemActiveAction(input: { scheduleId: string; itemId: string; active: boolean }) {
  return edit(z.object({ scheduleId: id, itemId: id, active: z.boolean() }), input, (d, who) => setScheduleItemActive(who, d))
}

export async function addScheduleIntervalAction(input: { scheduleId: string; value: number }) {
  return edit(z.object({ scheduleId: id, value: z.number().int().positive().max(9_999_999) }), input, (d, who) => addScheduleInterval(who, d))
}

export async function setScheduleIntervalActiveAction(input: { scheduleId: string; intervalId: string; active: boolean }) {
  return edit(z.object({ scheduleId: id, intervalId: id, active: z.boolean() }), input, (d, who) => setScheduleIntervalActive(who, d))
}

export async function clearIntervalReviewAction(input: { scheduleId: string; intervalId?: string }) {
  return edit(z.object({ scheduleId: id, intervalId: id.optional() }), input, (d, who) => clearIntervalReview(who, d))
}

export async function setBrandRuleAction(input: { scheduleId: string; activity: string; brandId: string; value: "A" | "W" | "X" }) {
  return edit(
    z.object({ scheduleId: id, activity: z.string().min(1).max(300), brandId: id, value: z.enum(["A", "W", "X"]) }),
    input,
    (d, who) => setScheduleBrandRule(who, d),
  )
}

/**
 * Detalle del punto (matrices de pautas, 2026-12). El largo lo fija el servicio (300 caracteres, con su error de campo);
 * aquí sólo se acota lo que llega para no aceptar un cuerpo desmedido.
 */
export async function setScheduleItemDetailAction(input: { scheduleId: string; itemId: string; detail: string }) {
  return edit(z.object({ scheduleId: id, itemId: id, detail: z.string().max(1000) }), input, (d, who) => setScheduleItemDetail(who, d))
}

/** Condición del punto: características del catálogo cerrado; lista vacía = aplica siempre. */
export async function setScheduleItemRequiresAction(input: { scheduleId: string; itemId: string; requires: string[] }) {
  return edit(
    z.object({ scheduleId: id, itemId: id, requires: z.array(z.enum(MANT_EQUIPMENT_FEATURES)).max(MANT_EQUIPMENT_FEATURES.length) }),
    input,
    (d, who) => setScheduleItemRequires(who, d),
  )
}

/** Nota por marca de un punto (norma de aceite, scanner…). Vacía = se quita la nota. */
export async function setScheduleBrandRuleNoteAction(input: { scheduleId: string; itemId: string; brandId: string; note: string }) {
  return edit(
    z.object({ scheduleId: id, itemId: id, brandId: id, note: z.string().max(1000) }),
    input,
    (d, who) => setScheduleBrandRuleNote(who, d),
  )
}

/** Publica el borrador como la versión N+1; el teléfono, el panel y los equipos pasan a ver lo nuevo. */
export async function publishScheduleAction(input: { scheduleId: string }) {
  return edit(z.object({ scheduleId: id }), input, (d, who) => publishSchedule(who, d.scheduleId), ["/mantencion/equipos", "/mantencion/panel"])
}

/** Descarta los cambios sin publicar: la pauta vuelve a la versión vigente. */
export async function discardScheduleDraftAction(input: { scheduleId: string }) {
  return edit(z.object({ scheduleId: id }), input, (d, who) => discardScheduleDraft(who, d.scheduleId))
}

/**
 * Aplica lo que el diálogo cambió (UI-PAU-9): los equipos que marcó (con la pauta que mostró la lista) y los que
 * desmarcó. No envía el conjunto completo, así que una selección vieja no suelta a los equipos que otra persona asignó.
 */
export async function assignEquipmentChangesAction(input: {
  scheduleId: string
  added: Array<{ vehicleId: string; fromScheduleId: string | null }>
  removed: string[]
}): Promise<{ ok: true; message: string; data: AssignSummary } | { ok: false; message: string }> {
  const guard = await guardPermission("mant:schedules:manage", PATH)
  if (guard.error) return guard.error
  const parsed = z.object({
    scheduleId: id,
    added: z.array(z.object({ vehicleId: id, fromScheduleId: id.nullable() })).max(5000),
    removed: z.array(id).max(5000),
  }).safeParse(input)
  if (!parsed.success) return { ok: false, message: "La selección de equipos no es válida. Recarga la página e inténtalo de nuevo." }
  try {
    // Mismo alcance que la asignación completa: sólo se cambian equipos de las faenas de quien guarda (UI-PAU-2).
    const scope = equipmentScope(viewerFromSession(guard.session))
    const result = await assignEquipmentChanges({ ...actor(guard.session), scope }, parsed.data)
    if (result.ok) {
      revalidatePath(`${PATH}/${parsed.data.scheduleId}`)
      revalidatePath(PATH)
      revalidatePath("/mantencion/equipos")
      revalidatePath("/mantencion/panel")
    }
    return result
  } catch (error) {
    return actionErrorResult(error, "No se pudo guardar la asignación. No se cambió ningún equipo.")
  }
}

/** Deja `vehicleIds` como el conjunto de equipos con esta pauta; el servidor recalcula el resumen. */
export async function assignEquipmentAction(input: { scheduleId: string; vehicleIds: string[] }): Promise<
  { ok: true; message: string; data: AssignSummary } | { ok: false; message: string }
> {
  const guard = await guardPermission("mant:schedules:manage", PATH)
  if (guard.error) return guard.error
  const parsed = z.object({ scheduleId: id, vehicleIds: z.array(id).max(5000) }).safeParse(input)
  if (!parsed.success) return { ok: false, message: "La selección de equipos no es válida. Recarga la página e inténtalo de nuevo." }
  try {
    // El alcance por faena viaja con el actor: sólo se asigna a equipos que administra quien asigna (EQ-4).
    const scope = equipmentScope(viewerFromSession(guard.session))
    const result = await assignEquipment({ ...actor(guard.session), scope }, parsed.data)
    if (result.ok) {
      revalidatePath(`${PATH}/${parsed.data.scheduleId}`)
      revalidatePath(PATH)
      revalidatePath("/mantencion/equipos")
      revalidatePath("/mantencion/panel")
    }
    return result
  } catch (error) {
    return actionErrorResult(error, "No se pudo guardar la asignación. No se cambió ningún equipo.")
  }
}
