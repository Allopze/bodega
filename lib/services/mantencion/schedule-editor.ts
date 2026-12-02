import { and, eq, inArray, isNull, ne, sql } from "drizzle-orm"
import { db, type Tx } from "@/db"
import {
  mantBrands, mantScheduleBrandRules, mantScheduleGroups, mantScheduleIntervals, mantScheduleItemIntervals,
  mantScheduleItems, mantSchedules,
} from "@/db/schema"
import { isUniqueViolation } from "@/lib/action-error"
import { recordAudit } from "@/lib/audit"
import { nanoid } from "@/lib/id"
import { formatReading, plural } from "@/lib/mantencion/format"
import { cleanName, nameKey } from "@/lib/mantencion/normalize"
import { inheritedIntervalFor } from "@/lib/mantencion/schedule"
import { mantRequiresText, parseMantEquipmentFeatures } from "@/lib/mantencion/features"
import type { MantBrandRuleValue, MantUnit } from "@/lib/mantencion/types"
import type { MantActor } from "./equipment-history"
import { checkScheduleName, MAX_SCHEDULE_INTERVALS } from "./schedules"
import { restoreDraft, scheduleDraftDiff } from "./schedule-draft"
import { buildScheduleSnapshot, getScheduleSnapshot, publishScheduleVersion } from "./schedule-versions"

/**
 * Ediciones finas de una pauta (§10, regla 15), con el modelo «borrador + publicar».
 * Las tablas vivas son el BORRADOR: cada edición corre en UNA transacción que
 * bloquea la pauta (`FOR UPDATE`, así dos ediciones simultáneas se serializan),
 * cambia las tablas y deja auditoría, pero NO publica: el teléfono, el panel y los
 * equipos siguen viendo el snapshot de la versión vigente. `publishSchedule` sube
 * la versión y guarda el snapshot; `discardScheduleDraft` devuelve las tablas a lo
 * publicado. Quitar un ítem o un intervalo lo inactiva (nunca se borra): por eso
 * «Deshacer» lo restituye con su columna intacta. El permiso `mant:schedules:manage`
 * lo exige la acción.
 */

type ScheduleRow = typeof mantSchedules.$inferSelect

/** `draft: true` marca una edición que quedó en el borrador (sin versión nueva). */
export type ScheduleEditResult<T> =
  | { ok: true; message?: string; data: T; draft?: true }
  | { ok: false; message: string; field?: string }

/** `summary: null` = no hubo cambio real: no se audita. */
type Outcome<T> =
  | { ok: true; summary: string | null; message?: string; data: T }
  | { ok: false; message: string; field?: string }

async function editSchedule<T>(
  actor: MantActor,
  scheduleId: string,
  operation: (tx: Tx, schedule: ScheduleRow) => Promise<Outcome<T>>,
): Promise<ScheduleEditResult<T>> {
  try {
    return await db.transaction(async (tx) => {
      const [schedule] = await tx.select().from(mantSchedules)
        .where(and(eq(mantSchedules.id, scheduleId), isNull(mantSchedules.deletedAt))).for("update").limit(1)
      if (!schedule) return { ok: false as const, message: "Esa pauta ya no existe." }
      const outcome = await operation(tx, schedule)
      if (!outcome.ok) return outcome
      if (outcome.summary) {
        await recordAudit({
          userId: actor.userId, userEmail: actor.email ?? undefined, action: "update",
          entityType: "mant_schedule", entityId: scheduleId, entityCode: schedule.name,
          newState: { draft: true, change: outcome.summary },
        }, tx)
      }
      return { ok: true as const, message: outcome.message, data: outcome.data, draft: true as const }
    })
  } catch (error) {
    if (isUniqueViolation(error)) return { ok: false, message: "Ese cambio choca con algo que ya existe en la pauta." }
    throw error
  }
}

/**
 * Publica el borrador como la versión N+1: sube `version` y guarda el snapshot que
 * descarga la app. Sin cambios respecto a lo publicado no hace nada.
 */
export async function publishSchedule(actor: MantActor, scheduleId: string): Promise<ScheduleEditResult<{ version: number; changes: string[] }>> {
  return db.transaction(async (tx) => {
    const [schedule] = await tx.select().from(mantSchedules)
      .where(and(eq(mantSchedules.id, scheduleId), isNull(mantSchedules.deletedAt))).for("update").limit(1)
    if (!schedule) return { ok: false as const, message: "Esa pauta ya no existe." }
    const diff = await scheduleDraftDiff(scheduleId, tx)
    if (!diff.dirty) return { ok: false as const, message: "No hay cambios por publicar." }
    // Un intervalo activo sin ningún ítem marcado no se puede hacer: el servidor rechaza el registro
    // («La pauta no tiene ítems para el intervalo…») mientras la app lo sigue sugiriendo.
    const draft = await buildScheduleSnapshot(tx, scheduleId, schedule.version + 1)
    const empty = draft.intervals.filter((_, column) => !draft.groups.some((group) => group.items.some((item) => item.applies[column])))
    if (empty.length > 0) {
      const names = empty.map((value) => formatReading(value, draft.unit)).join(", ")
      return {
        ok: false as const,
        message: `No se puede publicar: ${empty.length === 1 ? "el intervalo" : "los intervalos"} ${names} no ${empty.length === 1 ? "tiene" : "tienen"} ítems. Marca al menos un ítem o quita ${empty.length === 1 ? "el intervalo" : "los intervalos"}.`,
      }
    }
    const version = await publishScheduleVersion(tx, { scheduleId, userId: actor.userId, summary: diff.changes.join(" · ") })
    await recordAudit({
      userId: actor.userId, userEmail: actor.email ?? undefined, action: "update",
      entityType: "mant_schedule", entityId: scheduleId, entityCode: schedule.name,
      oldState: { version: schedule.version }, newState: { version, published: true, changes: diff.changes },
    }, tx)
    return { ok: true as const, message: `Versión ${version} publicada.`, data: { version, changes: diff.changes } }
  })
}

/** Descarta el borrador: las tablas vivas vuelven a lo publicado en la versión vigente. */
export async function discardScheduleDraft(actor: MantActor, scheduleId: string): Promise<ScheduleEditResult<null>> {
  try {
    return await db.transaction(async (tx) => {
      const [schedule] = await tx.select().from(mantSchedules)
        .where(and(eq(mantSchedules.id, scheduleId), isNull(mantSchedules.deletedAt))).for("update").limit(1)
      if (!schedule) return { ok: false as const, message: "Esa pauta ya no existe." }
      const diff = await scheduleDraftDiff(scheduleId, tx)
      if (!diff.dirty) return { ok: false as const, message: "No hay cambios por descartar." }
      const published = await getScheduleSnapshot(scheduleId, schedule.version, tx)
      if (!published) return { ok: false as const, message: "La pauta no tiene una versión publicada a la que volver." }
      await restoreDraft(tx, scheduleId, published)
      const after = await scheduleDraftDiff(scheduleId, tx)
      if (after.dirty) throw new Error(`Descartar el borrador de la pauta ${scheduleId} no dejó el estado publicado: ${after.changes.join("; ")}`)
      await recordAudit({
        userId: actor.userId, userEmail: actor.email ?? undefined, action: "update",
        entityType: "mant_schedule", entityId: scheduleId, entityCode: schedule.name,
        newState: { discardedDraft: true, version: schedule.version, changes: diff.changes },
      }, tx)
      return { ok: true as const, message: `Cambios descartados. La pauta volvió a la versión ${schedule.version}.`, data: null }
    })
  } catch (error) {
    if (isUniqueViolation(error)) return { ok: false, message: "No se pudo volver al nombre publicado: otra pauta ya lo usa." }
    throw error
  }
}

export { scheduleDraftDiff }

const unitOf = (schedule: ScheduleRow) => schedule.unit as MantUnit

export async function renameSchedule(actor: MantActor, scheduleId: string, rawName: string) {
  return editSchedule(actor, scheduleId, async (tx, schedule) => {
    const named = await checkScheduleName(tx, rawName, scheduleId)
    if (!named.ok) return named
    if (named.name === schedule.name) return { ok: true, summary: null, data: { name: named.name } }
    await tx.update(mantSchedules).set({ name: named.name, nameKey: named.key, updatedAt: new Date().toISOString() }).where(eq(mantSchedules.id, scheduleId))
    return { ok: true, summary: `Nombre cambiado: «${schedule.name}» → «${named.name}»`, message: "Nombre guardado.", data: { name: named.name } }
  })
}

/** Marca o desmarca si un ítem aplica en un intervalo. Tocar la columna la da por revisada. */
export async function setScheduleCell(
  actor: MantActor,
  input: { scheduleId: string; itemId: string; intervalId: string; applies: boolean },
) {
  return editSchedule(actor, input.scheduleId, async (tx, schedule) => {
    const [[item], [interval]] = await Promise.all([
      tx.select().from(mantScheduleItems).where(and(eq(mantScheduleItems.id, input.itemId), eq(mantScheduleItems.scheduleId, schedule.id), eq(mantScheduleItems.isActive, true))).limit(1),
      tx.select().from(mantScheduleIntervals).where(and(eq(mantScheduleIntervals.id, input.intervalId), eq(mantScheduleIntervals.scheduleId, schedule.id), eq(mantScheduleIntervals.isActive, true))).limit(1),
    ])
    if (!item || !interval) return { ok: false, message: "Ese ítem o intervalo ya no está en la pauta. Recarga la página." }
    await tx.insert(mantScheduleItemIntervals)
      .values({ itemId: item.id, intervalId: interval.id, applies: input.applies })
      .onConflictDoUpdate({ target: [mantScheduleItemIntervals.itemId, mantScheduleItemIntervals.intervalId], set: { applies: input.applies } })
    if (interval.needsReview) {
      await tx.update(mantScheduleIntervals).set({ needsReview: false, updatedAt: new Date().toISOString() }).where(eq(mantScheduleIntervals.id, interval.id))
    }
    return {
      ok: true,
      summary: `«${item.name}» ${input.applies ? "aplica" : "ya no aplica"} en ${formatReading(interval.value, unitOf(schedule))}`,
      data: { itemId: item.id, intervalId: interval.id, applies: input.applies },
    }
  })
}

/**
 * Agrega un ítem a un sistema existente (`groupId`) o a uno nuevo (`groupName`,
 * que reutiliza el sistema del mismo nombre si ya existe). Nace aplicando en
 * todos los intervalos; se desmarcan los que no correspondan.
 */
export async function addScheduleItem(
  actor: MantActor,
  input: { scheduleId: string; groupId?: string; groupName?: string; name: string },
) {
  return editSchedule(actor, input.scheduleId, async (tx, schedule) => {
    const name = cleanName(input.name)
    if (name.length < 2) return { ok: false, message: "Escribe el nombre del ítem.", field: "name" }
    if (name.length > 120) return { ok: false, message: "El nombre del ítem no puede pasar de 120 caracteres.", field: "name" }

    const groups = await tx.select().from(mantScheduleGroups).where(eq(mantScheduleGroups.scheduleId, schedule.id))
    let group = input.groupId ? groups.find((row) => row.id === input.groupId) : undefined
    if (input.groupId && !group) return { ok: false, message: "Ese sistema ya no está en la pauta. Recarga la página." }
    if (!group) {
      const groupName = cleanName(input.groupName ?? "")
      if (groupName.length < 2) return { ok: false, message: "Escribe el nombre del sistema.", field: "groupName" }
      group = groups.find((row) => nameKey(row.name) === nameKey(groupName))
      if (!group) {
        const [created] = await tx.insert(mantScheduleGroups).values({
          id: nanoid(), scheduleId: schedule.id, name: groupName,
          sortOrder: groups.reduce((max, row) => Math.max(max, row.sortOrder), -1) + 1,
        }).returning()
        group = created!
      }
    }

    const siblings = await tx.select().from(mantScheduleItems).where(eq(mantScheduleItems.groupId, group.id))
    if (siblings.some((item) => item.isActive && nameKey(item.name) === nameKey(name))) {
      return { ok: false, message: `Ese ítem ya está en ${group.name}.`, field: "name" }
    }
    const intervals = await tx.select().from(mantScheduleIntervals)
      .where(and(eq(mantScheduleIntervals.scheduleId, schedule.id), eq(mantScheduleIntervals.isActive, true)))
    const itemId = nanoid()
    await tx.insert(mantScheduleItems).values({
      id: itemId, scheduleId: schedule.id, groupId: group.id,
      itemKey: `x${nanoid(10).replace(/[^A-Za-z0-9]/g, "a")}`, name,
      sortOrder: siblings.reduce((max, item) => Math.max(max, item.sortOrder), -1) + 1,
    })
    if (intervals.length) {
      await tx.insert(mantScheduleItemIntervals).values(intervals.map((interval) => ({ itemId, intervalId: interval.id, applies: true })))
    }
    return {
      ok: true,
      summary: `Ítem agregado en ${group.name}: «${name}»`,
      message: `«${name}» agregado en ${group.name} para todos los intervalos. Desmarca los que no correspondan.`,
      data: { itemId, groupId: group.id },
    }
  })
}

/** Quitar = inactivar (regla 15): el registro firmado conserva su snapshot y «Deshacer» lo restituye. */
export async function setScheduleItemActive(actor: MantActor, input: { scheduleId: string; itemId: string; active: boolean }) {
  return editSchedule(actor, input.scheduleId, async (tx, schedule) => {
    const [item] = await tx.select().from(mantScheduleItems)
      .where(and(eq(mantScheduleItems.id, input.itemId), eq(mantScheduleItems.scheduleId, schedule.id))).limit(1)
    if (!item) return { ok: false, message: "Ese ítem no existe en la pauta." }
    await tx.update(mantScheduleItems).set({ isActive: input.active, updatedAt: new Date().toISOString() }).where(eq(mantScheduleItems.id, item.id))
    return {
      ok: true,
      summary: input.active ? `Ítem restituido: «${item.name}»` : `Ítem quitado: «${item.name}»`,
      data: { itemId: item.id, name: item.name },
    }
  })
}

/**
 * Completa la columna de un intervalo con las celdas que le faltan: todas si el
 * intervalo es nuevo; si es uno que se quitó y vuelve, sólo las de los ítems que
 * nacieron mientras no estaba (las demás conservan lo que ya tenían). Lo que falta
 * hereda de la columna del mayor intervalo activo que lo divide (regla 15).
 */
async function fillMissingCells(
  tx: Tx,
  scheduleId: string,
  interval: { id: string; value: number },
  others: Array<{ id: string; value: number }>,
): Promise<{ filled: number; sourceValue: number | null }> {
  const sourceValue = others.length ? inheritedIntervalFor(others.map((other) => other.value), interval.value) : null
  const source = others.find((other) => other.value === sourceValue)
  const items = await tx.select({ id: mantScheduleItems.id, isActive: mantScheduleItems.isActive })
    .from(mantScheduleItems).where(eq(mantScheduleItems.scheduleId, scheduleId))
  if (items.length === 0) return { filled: 0, sourceValue }
  const own = await tx.select({ itemId: mantScheduleItemIntervals.itemId }).from(mantScheduleItemIntervals)
    .where(and(eq(mantScheduleItemIntervals.intervalId, interval.id), inArray(mantScheduleItemIntervals.itemId, items.map((item) => item.id))))
  const have = new Set(own.map((cell) => cell.itemId))
  const missingItems = items.filter((item) => !have.has(item.id))
  if (missingItems.length === 0) return { filled: 0, sourceValue }

  const missing = missingItems.map((item) => item.id)
  const sourceCells = source
    ? await tx.select().from(mantScheduleItemIntervals)
      .where(and(eq(mantScheduleItemIntervals.intervalId, source.id), inArray(mantScheduleItemIntervals.itemId, missing)))
    : []
  const applies = new Map(sourceCells.map((cell) => [cell.itemId, cell.applies]))
  await tx.insert(mantScheduleItemIntervals)
    .values(missing.map((itemId) => ({ itemId, intervalId: interval.id, applies: applies.get(itemId) ?? false })))
    .onConflictDoNothing()
  // Se completan TODAS las celdas (un ítem inactivo restituido recupera la suya), pero el
  // aviso cuenta sólo los ítems visibles: decir «3 ítems nuevos heredaron» por
  // ítems que no están en la pauta manda a revisar una columna que no cambió.
  return { filled: missingItems.filter((item) => item.isActive).length, sourceValue }
}

/**
 * Agrega un intervalo. Uno nuevo hereda la columna del MAYOR intervalo existente
 * que lo divide exacto (o la de la base) y queda «por revisar» (regla 15). Si el
 * valor ya existió y se quitó, vuelve con SU columna: no se borran sus celdas ni
 * se copia la de otro intervalo; sólo los ítems que nacieron mientras estaba
 * quitado heredan, y en ese caso la columna queda «por revisar».
 */
export async function addScheduleInterval(actor: MantActor, input: { scheduleId: string; value: number }) {
  return editSchedule(actor, input.scheduleId, async (tx, schedule) => {
    const value = input.value
    if (!Number.isInteger(value) || value <= 0 || value > 9_999_999) {
      return { ok: false, message: "Escribe un número entero mayor que 0.", field: "value" }
    }
    const intervals = await tx.select().from(mantScheduleIntervals).where(eq(mantScheduleIntervals.scheduleId, schedule.id))
    const active = intervals.filter((interval) => interval.isActive)
    if (active.some((interval) => interval.value === value)) return { ok: false, message: "Ese intervalo ya existe.", field: "value" }
    if (active.length >= MAX_SCHEDULE_INTERVALS) return { ok: false, message: `Una pauta admite hasta ${MAX_SCHEDULE_INTERVALS} intervalos.`, field: "value" }

    const unit = unitOf(schedule)
    const label = formatReading(value, unit)
    const dormant = intervals.find((interval) => interval.value === value && !interval.isActive)
    const now = new Date().toISOString()
    let intervalId: string
    if (dormant) {
      intervalId = dormant.id
      await tx.update(mantScheduleIntervals).set({ isActive: true, updatedAt: now }).where(eq(mantScheduleIntervals.id, dormant.id))
    } else {
      intervalId = nanoid()
      await tx.insert(mantScheduleIntervals).values({ id: intervalId, scheduleId: schedule.id, value, needsReview: true })
    }
    const { filled, sourceValue } = await fillMissingCells(tx, schedule.id, { id: intervalId, value }, active)
    const data = { intervalId, value, restored: Boolean(dormant) }

    if (!dormant) {
      return {
        ok: true,
        summary: `Intervalo de ${label} agregado (hereda la columna de ${formatReading(sourceValue ?? value, unit)})`,
        message: `Intervalo de ${label} agregado: copia la columna de ${formatReading(sourceValue ?? value, unit)}. Revísala.`,
        data,
      }
    }
    // Volvió con su columna; si quedaron ítems sin celda (nacieron mientras no estaba) heredaron y hay que mirarlos.
    if (filled > 0 && !dormant.needsReview) {
      await tx.update(mantScheduleIntervals).set({ needsReview: true, updatedAt: now }).where(eq(mantScheduleIntervals.id, dormant.id))
    }
    const inherited = filled > 0 && sourceValue !== null
      ? ` ${plural(filled, "ítem nuevo heredó", "ítems nuevos heredaron")} su valor de la columna de ${formatReading(sourceValue, unit)}. Revisa la columna.`
      : ""
    return {
      ok: true,
      summary: `Intervalo de ${label} restituido con su columna${inherited ? ` (${plural(filled, "ítem nuevo hereda", "ítems nuevos heredan")} la de ${formatReading(sourceValue!, unit)})` : ""}`,
      message: `Intervalo de ${label} restituido con su columna.${inherited}`,
      data,
    }
  })
}

/** Quitar o restituir un intervalo (inactivar). La pauta conserva al menos uno. */
export async function setScheduleIntervalActive(actor: MantActor, input: { scheduleId: string; intervalId: string; active: boolean }) {
  return editSchedule(actor, input.scheduleId, async (tx, schedule) => {
    const [interval] = await tx.select().from(mantScheduleIntervals)
      .where(and(eq(mantScheduleIntervals.id, input.intervalId), eq(mantScheduleIntervals.scheduleId, schedule.id))).limit(1)
    if (!interval) return { ok: false, message: "Ese intervalo no existe en la pauta." }
    if (!input.active) {
      const [{ n } = { n: 0 }] = await tx.select({ n: sql<number>`count(*)::int` }).from(mantScheduleIntervals)
        .where(and(eq(mantScheduleIntervals.scheduleId, schedule.id), eq(mantScheduleIntervals.isActive, true)))
      if (n <= 1) return { ok: false, message: "La pauta necesita al menos un intervalo." }
    }
    await tx.update(mantScheduleIntervals).set({ isActive: input.active, updatedAt: new Date().toISOString() }).where(eq(mantScheduleIntervals.id, interval.id))
    const label = formatReading(interval.value, unitOf(schedule))
    if (input.active && !interval.isActive) {
      // «Deshacer» también devuelve la columna entera; si un ítem nació mientras estaba quitado, hereda y la columna queda por revisar.
      const others = await tx.select({ id: mantScheduleIntervals.id, value: mantScheduleIntervals.value }).from(mantScheduleIntervals)
        .where(and(eq(mantScheduleIntervals.scheduleId, schedule.id), eq(mantScheduleIntervals.isActive, true), ne(mantScheduleIntervals.id, interval.id)))
      const { filled } = await fillMissingCells(tx, schedule.id, { id: interval.id, value: interval.value }, others)
      if (filled > 0 && !interval.needsReview) {
        await tx.update(mantScheduleIntervals).set({ needsReview: true, updatedAt: new Date().toISOString() }).where(eq(mantScheduleIntervals.id, interval.id))
      }
    }
    return {
      ok: true,
      summary: input.active ? `Intervalo restituido: ${label}` : `Intervalo quitado: ${label}`,
      data: { intervalId: interval.id, value: interval.value },
    }
  })
}

/** Da por revisada la columna de un intervalo (o de todos, sin `intervalId`). */
export async function clearIntervalReview(actor: MantActor, input: { scheduleId: string; intervalId?: string }) {
  return editSchedule(actor, input.scheduleId, async (tx, schedule) => {
    const rows = await tx.update(mantScheduleIntervals)
      .set({ needsReview: false, updatedAt: new Date().toISOString() })
      .where(and(
        eq(mantScheduleIntervals.scheduleId, schedule.id),
        eq(mantScheduleIntervals.needsReview, true),
        input.intervalId ? eq(mantScheduleIntervals.id, input.intervalId) : undefined,
      ))
      .returning({ id: mantScheduleIntervals.id })
    return { ok: true, summary: "Columnas dadas por revisadas", data: { cleared: rows.length } }
  })
}

/** Cambia la regla por marca de un ítem (A aplica · W revisar · X no aplica). */
export async function setScheduleBrandRule(
  actor: MantActor,
  input: { scheduleId: string; activity: string; brandId: string; value: MantBrandRuleValue },
) {
  return editSchedule(actor, input.scheduleId, async (tx, schedule) => {
    if (!["A", "W", "X"].includes(input.value)) return { ok: false, message: "Valor de regla no válido." }
    const existing = await tx.select().from(mantScheduleBrandRules)
      .where(and(eq(mantScheduleBrandRules.scheduleId, schedule.id), eq(mantScheduleBrandRules.sheetActivity, input.activity)))
    if (existing.length === 0) return { ok: false, message: "Ese ítem no tiene reglas por marca en la pauta." }
    const [brand] = await tx.select().from(mantBrands).where(eq(mantBrands.id, input.brandId)).limit(1)
    if (!brand) return { ok: false, message: "Esa marca no existe." }
    const itemId = existing.find((rule) => rule.itemId)?.itemId ?? null
    await tx.insert(mantScheduleBrandRules)
      .values({ id: nanoid(), scheduleId: schedule.id, itemId, sheetActivity: input.activity, brandId: brand.id, value: input.value })
      .onConflictDoUpdate({
        target: [mantScheduleBrandRules.scheduleId, mantScheduleBrandRules.sheetActivity, mantScheduleBrandRules.brandId],
        set: { value: input.value, updatedAt: new Date().toISOString() },
      })
    const label = { A: "aplica", W: "revisar con el fabricante", X: "no aplica" }[input.value]
    return {
      ok: true,
      summary: `Regla por marca: «${input.activity}» en ${brand.name} → ${label}`,
      data: { activity: input.activity, brandId: brand.id, value: input.value },
    }
  })
}

/** Largo máximo del detalle de un punto y de la nota de una marca (matrices de pautas, 2026-12). */
export const MAX_ITEM_DETAIL = 300
export const MAX_BRAND_NOTE = 300

/** Ítem activo de la pauta, o `null` si ya no está (otra persona lo quitó o es de otra pauta). */
async function activeItem(tx: Tx, scheduleId: string, itemId: string) {
  const [item] = await tx.select().from(mantScheduleItems)
    .where(and(eq(mantScheduleItems.id, itemId), eq(mantScheduleItems.scheduleId, scheduleId), eq(mantScheduleItems.isActive, true)))
    .limit(1)
  return item ?? null
}

/**
 * Detalle del punto para este tipo de equipo (matrices de pautas, 2026-12): «Subchasis y bastidor del equipo». Vacío = sin
 * detalle. Cambia el borrador; se publica con la pauta y lo firma cada registro que la usa.
 */
export async function setScheduleItemDetail(actor: MantActor, input: { scheduleId: string; itemId: string; detail: string }) {
  return editSchedule(actor, input.scheduleId, async (tx, schedule) => {
    const detail = cleanName(input.detail ?? "")
    if (detail.length > MAX_ITEM_DETAIL) return { ok: false, message: `El detalle no puede pasar de ${MAX_ITEM_DETAIL} caracteres.`, field: "detail" }
    const item = await activeItem(tx, schedule.id, input.itemId)
    if (!item) return { ok: false, message: "Ese ítem ya no está en la pauta. Recarga la página." }
    const next = detail || null
    if ((item.detail ?? null) === next) return { ok: true, summary: null, data: { itemId: item.id, detail: next } }
    await tx.update(mantScheduleItems).set({ detail: next, updatedAt: new Date().toISOString() }).where(eq(mantScheduleItems.id, item.id))
    return {
      ok: true,
      summary: next ? `Detalle de «${item.name}»: «${next}»` : `Detalle quitado de «${item.name}»`,
      data: { itemId: item.id, detail: next },
    }
  })
}

/**
 * Condición del punto: las características que el equipo tiene que tener para que aplique (cualquiera de ellas). Lista vacía =
 * aplica siempre. Se guarda en el orden del catálogo, así la comparación con el borrador publicado no depende del orden de los clics.
 */
export async function setScheduleItemRequires(actor: MantActor, input: { scheduleId: string; itemId: string; requires: readonly string[] }) {
  return editSchedule(actor, input.scheduleId, async (tx, schedule) => {
    const parsed = parseMantEquipmentFeatures(input.requires)
    if (!parsed.ok) return { ok: false, message: parsed.message, field: "requires" }
    const item = await activeItem(tx, schedule.id, input.itemId)
    if (!item) return { ok: false, message: "Ese ítem ya no está en la pauta. Recarga la página." }
    const next = parsed.features
    if (item.requires.length === next.length && item.requires.every((feature, index) => feature === next[index])) {
      return { ok: true, summary: null, data: { itemId: item.id, requires: next } }
    }
    await tx.update(mantScheduleItems).set({ requires: next, updatedAt: new Date().toISOString() }).where(eq(mantScheduleItems.id, item.id))
    return {
      ok: true,
      summary: next.length ? `Condición de «${item.name}»: ${mantRequiresText(next)}` : `Condición quitada de «${item.name}»: aplica siempre`,
      data: { itemId: item.id, requires: next },
    }
  })
}

/**
 * Nota de la marca para un punto (norma de aceite, scanner…). La regla por marca de ese punto se busca por ítem; si la marca no
 * tenía regla para él, se crea con «Aplica» (el valor por defecto) para llevar la nota. Vacía = se quita la nota.
 */
export async function setScheduleBrandRuleNote(
  actor: MantActor,
  input: { scheduleId: string; itemId: string; brandId: string; note: string },
) {
  return editSchedule(actor, input.scheduleId, async (tx, schedule) => {
    const note = cleanName(input.note ?? "") || null
    if (note && note.length > MAX_BRAND_NOTE) return { ok: false, message: `La nota no puede pasar de ${MAX_BRAND_NOTE} caracteres.`, field: "note" }
    const item = await activeItem(tx, schedule.id, input.itemId)
    if (!item) return { ok: false, message: "Ese ítem ya no está en la pauta. Recarga la página." }
    const [brand] = await tx.select().from(mantBrands).where(eq(mantBrands.id, input.brandId)).limit(1)
    if (!brand) return { ok: false, message: "Esa marca no existe." }
    const now = new Date().toISOString()
    const rules = await tx.select().from(mantScheduleBrandRules).where(and(
      eq(mantScheduleBrandRules.scheduleId, schedule.id),
      eq(mantScheduleBrandRules.itemId, item.id),
      eq(mantScheduleBrandRules.brandId, brand.id),
    ))
    if (rules.length === 0) {
      if (!note) return { ok: true, summary: null, data: { itemId: item.id, brandId: brand.id, note } }
      // Una fila de otro punto con el mismo nombre de actividad no se toma: sería cambiarle su regla.
      const [clash] = await tx.select().from(mantScheduleBrandRules).where(and(
        eq(mantScheduleBrandRules.scheduleId, schedule.id),
        eq(mantScheduleBrandRules.sheetActivity, item.name),
        eq(mantScheduleBrandRules.brandId, brand.id),
      )).limit(1)
      if (clash?.itemId && clash.itemId !== item.id) {
        return { ok: false, message: `Ya hay otra regla de ${brand.name} con el nombre «${item.name}». Renombra el punto o revisa esa regla.` }
      }
      await tx.insert(mantScheduleBrandRules)
        .values({ id: nanoid(), scheduleId: schedule.id, itemId: item.id, sheetActivity: item.name, brandId: brand.id, value: "A", note })
        .onConflictDoUpdate({
          target: [mantScheduleBrandRules.scheduleId, mantScheduleBrandRules.sheetActivity, mantScheduleBrandRules.brandId],
          set: { itemId: item.id, note, updatedAt: now },
        })
    } else {
      if (rules.every((rule) => (rule.note ?? null) === note)) return { ok: true, summary: null, data: { itemId: item.id, brandId: brand.id, note } }
      await tx.update(mantScheduleBrandRules).set({ note, updatedAt: now }).where(and(
        eq(mantScheduleBrandRules.scheduleId, schedule.id),
        eq(mantScheduleBrandRules.itemId, item.id),
        eq(mantScheduleBrandRules.brandId, brand.id),
      ))
    }
    return {
      ok: true,
      summary: note ? `Nota por marca: «${item.name}» en ${brand.name} → «${note}»` : `Nota por marca quitada: «${item.name}» en ${brand.name}`,
      data: { itemId: item.id, brandId: brand.id, note },
    }
  })
}
