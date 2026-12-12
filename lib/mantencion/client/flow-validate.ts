import { formatReading, meterName, plural } from "../format"
import { MIN_JUMP_REASON } from "../milestones"
import { checkItemResults } from "../schedule"
import { parseLocaleNumber } from "../normalize"
import type { MantChecklistItem } from "../types"
import type { FleetRow } from "./fleet-view"
import { analyzeLecture } from "./flow-lecture"

export { analyzeLecture, type LectureAnalysis, type MilestoneAnalysis } from "./flow-lecture"
import { totalHours, type FlowDraft, type FlowErrors, type FlowPart, type FlowStep } from "./flow-types"

/** Litros escritos para un componente: número mayor que cero y hasta 5.000, con coma o punto. `null` si falta o no es válido. */
export function oilLitersOf(draft: Pick<FlowDraft, "oilLiters">, oilId: string): number | null {
  const value = parseLocaleNumber((draft.oilLiters?.[oilId] ?? "").trim())
  return typeof value === "number" && Number.isFinite(value) && value > 0 && value <= 5000 ? Math.round(value * 100) / 100 : null
}

/**
 * Validación por paso y análisis de la lectura. Todo puro: la misma lógica
 * decide si «Continuar» se habilita, qué avisos se muestran y qué se firma.
 */

/** Las listas del catálogo del teléfono contra las que se contrastan las elecciones del borrador. */
export interface FlowCatalogLists {
  drivers: ReadonlyArray<{ id: string; name: string }>
  oils: ReadonlyArray<{ id: string; name: string }>
  mechanics: ReadonlyArray<{ id: string; name: string }>
  workshops: ReadonlyArray<{ id: string; name: string }>
  workTypes: ReadonlyArray<{ id: string; name: string }>
}

export interface FlowCtx {
  row: FleetRow | null
  /** `todayInChile()` del llamador, para que esto siga siendo puro. */
  today: string
  /**
   * El catálogo del teléfono. Con él se detecta lo elegido que jefatura desactivó después (el servidor lo rechaza con
   * «vuelve a elegirlo»). Sin catálogo (aún no bajó) no se juzga nada.
   */
  catalog?: FlowCatalogLists | null
  /** Puede decidir un salto de hito (`mant:schedules:manage`, UI-PAN-6). El control real es del servidor. */
  canAdjustMilestone?: boolean
}

export type StaleKind = "driver" | "oil" | "mechanic" | "workshop" | "workType"

/** Una elección del borrador que ya no está en el catálogo: hay que quitarla o volver a elegir. */
export interface StaleChoice {
  kind: StaleKind
  id: string
  /** El nombre con el que se eligió, si quedó guardado. */
  name: string | null
}

const STALE_NOUN: Record<StaleKind, string> = { driver: "un conductor", oil: "un aceite", mechanic: "un mecánico", workshop: "un taller", workType: "un tipo de trabajo" }

/** Los ids de `ids` que no están en `list`, con el nombre guardado. Sin catálogo (`list` nula) no hay nada «viejo». */
export function staleIds(ids: readonly string[], list: ReadonlyArray<{ id: string }> | null | undefined): string[] {
  if (!list) return []
  return ids.filter((id) => !list.some((item) => item.id === id))
}

/** Todo lo elegido en el paso «Trabajo» que el catálogo ya no tiene. */
export function staleChoices(draft: FlowDraft, lists: FlowCatalogLists | null | undefined): StaleChoice[] {
  if (!lists) return []
  const named = (kind: StaleKind, id: string): StaleChoice => ({ kind, id, name: draft.idNames?.[id] ?? null })
  const out: StaleChoice[] = []
  for (const job of draft.jobs) if (staleIds([job.workTypeId], lists.workTypes).length > 0) out.push(named("workType", job.workTypeId))
  if (draft.executorKind === "otro_mecanico" && draft.executorUserId && staleIds([draft.executorUserId], lists.mechanics).length > 0) out.push(named("mechanic", draft.executorUserId))
  if (draft.executorKind === "externo" && draft.executorWorkshopId && staleIds([draft.executorWorkshopId], lists.workshops).length > 0) out.push(named("workshop", draft.executorWorkshopId))
  if (!draft.noOilChange) for (const id of staleIds(draft.oilIds, lists.oils)) out.push(named("oil", id))
  return out
}

/** Lo que se le dice al mecánico: qué quitar (o qué volver a elegir) y por qué. */
export function staleMessage(choice: StaleChoice): string {
  const label = choice.name ? `“${choice.name}”` : null
  if (choice.kind === "mechanic" || choice.kind === "workshop") {
    const other = choice.kind === "mechanic" ? "mecánico" : "taller"
    return `Elige otro ${other}: ${label ?? "el que habías elegido"} ya no está disponible.`
  }
  return label ? `Quita ${label}: ya no está disponible.` : `Quita ${STALE_NOUN[choice.kind]} que ya no está disponible.`
}

export const MIN_NOTE = 3
export const MIN_DESCRIPTION = 5
export const MIN_REASON = 5
export const HOURS_WARNING = 12
export const HOURS_MIN = 0.5
export const HOURS_MAX = 72

export function groupDone(draft: Pick<FlowDraft, "marks" | "reasons">, items: readonly MantChecklistItem[]): boolean {
  return items.every((item) => {
    const mark = draft.marks[item.key]
    return Boolean(mark) && (mark !== "NR" || (draft.reasons[item.key] ?? "").trim().length >= MIN_NOTE)
  })
}

export function checklistCounts(draft: Pick<FlowDraft, "checklist" | "marks" | "reasons">) {
  const total = draft.checklist.length
  const done = draft.checklist.filter((item) => draft.marks[item.key]).length
  const missingReason = draft.checklist.filter((item) => draft.marks[item.key] === "NR" && (draft.reasons[item.key] ?? "").trim().length < MIN_NOTE).length
  return { total, done, missingReason }
}

/** «Falta 1 ítem» / «Faltan 3 ítems»: el verbo concuerda con la cantidad. */
export function faltaText(count: number, one: string, many: string): string {
  return `${count === 1 ? "Falta" : "Faltan"} ${plural(count, one, many)}`
}

export function partsFilled(job: { parts: readonly FlowPart[] }) {
  return job.parts.filter((part) => part.description.trim())
}

/**
 * «1,5», «1.5» → 1,5; «8.100» → 8100 (punto de miles, como en el PC). Mismo parser es-CL que
 * la nota de pedido y el consumo del servidor. Una cantidad ilegible o vacía vale 0 (y no pasa la validación).
 */
export function parseQuantity(text: string): number {
  const value = parseLocaleNumber(text.trim())
  return typeof value === "number" && Number.isFinite(value) ? value : 0
}

/** La primera línea de repuesto con descripción y sin cantidad válida (la que el servidor rechaza en inglés). */
export function invalidPart(job: { parts: readonly FlowPart[] }): FlowPart | null {
  return partsFilled(job).find((part) => parseQuantity(part.quantity) <= 0) ?? null
}

export function partQuantityMessage(part: FlowPart): string {
  return `Escribe la cantidad de «${part.description.trim()}» o bórralo.`
}

function validateLectura(draft: FlowDraft, ctx: FlowCtx, errors: FlowErrors): void {
  const row = ctx.row
  if (!row) { errors.vehicle = "Elige un equipo."; return }
  const analysis = analyzeLecture(draft, row)
  if (analysis.value === null || analysis.value <= 0) errors.reading = `Ingresa la lectura del ${meterName(row.eq.unit)}.`
  else if (analysis.check && !analysis.check.ok) errors.reading = analysis.check.message
  if (!draft.workDate) errors.workDate = "Indica la fecha del trabajo."
  else if (draft.workDate > ctx.today) errors.workDate = "La fecha no puede ser futura."

  if (draft.kind === "P") {
    if (!analysis.schedule || analysis.schedule.intervals.length === 0) errors.schedule = "Este equipo no tiene pauta asignada: no se puede registrar una preventiva."
    else if (analysis.milestone?.skipping) {
      const { covered, pending } = analysis.milestone
      if (!ctx.canAdjustMilestone) errors.ivReason = "Sólo jefatura puede hacer el hito siguiente al que toca."
      else if (draft.intervalReason.trim().length < MIN_JUMP_REASON) {
        errors.ivReason = `Explica por qué se hace la de ${formatReading(covered, row.eq.unit)} en vez de la de ${formatReading(pending ?? covered, row.eq.unit)} (mínimo ${MIN_JUMP_REASON} caracteres).`
      }
    } else if (analysis.manual && draft.intervalReason.trim().length < MIN_NOTE) errors.ivReason = "Explica por qué eliges otra mantención."
  }
  if (Object.keys(errors).length > 0 || analysis.value === null) return
  // Avisos que se confirman una vez: el salto de lectura (regla 3) y la preventiva repetida (regla 7).
  if (analysis.jump && !(draft.ackJump?.reading === analysis.value && draft.ackJump.workDate === draft.workDate)) errors.jump = analysis.jump.question
  if (analysis.duplicate && draft.ackDuplicate !== analysis.duplicate.id) errors.duplicate = "Ya hay una preventiva parecida de este equipo."
}

function validateTrabajo(draft: FlowDraft, ctx: FlowCtx, errors: FlowErrors): void {
  const stale = staleChoices(draft, ctx.catalog)
  const staleOf = (kind: StaleKind, id?: string) => stale.find((choice) => choice.kind === kind && (id === undefined || choice.id === id))
  if (draft.jobs.length === 0) errors.workTypes = "Agrega al menos un trabajo."
  for (const job of draft.jobs) {
    const gone = staleOf("workType", job.workTypeId)
    if (gone) errors[`job:${job.workTypeId}`] = staleMessage(gone)
    else if (job.hours < HOURS_MIN || job.hours > HOURS_MAX) errors[`job:${job.workTypeId}`] = `Las horas van entre ${HOURS_MIN} y ${HOURS_MAX}.`
    else if (!job.noParts) {
      // Cada línea con descripción necesita su cantidad: si no, el esquema del servidor
      // responde «Too small» en inglés, sin decir cuál repuesto.
      const incomplete = invalidPart(job)
      if (incomplete) errors[`job:${job.workTypeId}`] = partQuantityMessage(incomplete)
      else if (partsFilled(job).length === 0) errors[`job:${job.workTypeId}`] = "Agrega los repuestos con su cantidad, o marca «No se usaron repuestos»."
    }
  }
  if (totalHours(draft.jobs) > HOURS_MAX) errors.hours = `El total de horas no puede pasar de ${HOURS_MAX}.`
  if (draft.executorKind === "otro_mecanico" && !draft.executorUserId) errors.executor = "Elige qué mecánico hizo el trabajo."
  if (draft.executorKind === "externo" && !draft.executorWorkshopId) errors.executor = "Elige el taller externo."
  const goneExecutor = staleOf("mechanic") ?? staleOf("workshop")
  if (goneExecutor) errors.executor = staleMessage(goneExecutor)
  if (!draft.noOilChange && draft.oilIds.length === 0) errors.oil = "Marca qué aceite se cambió, o «No se cambió aceite»."
  // Litros por componente (2026-12-11): obligatorios, numéricos y positivos, como los exige el servidor.
  if (!draft.noOilChange && !errors.oil) {
    const missing = draft.oilIds.find((oilId) => oilLitersOf(draft, oilId) === null)
    if (missing) errors.oil = `Indica los litros de ${draft.idNames?.[missing] ?? "cada componente"} (mayor que cero).`
  }
  const goneOil = staleOf("oil")
  if (goneOil) errors.oil = staleMessage(goneOil)
  if (draft.description.trim().length < MIN_DESCRIPTION) errors.description = "Describe el trabajo realizado."
  // Con una OT, el taller lo lleva la OT (ingreso y salida): no se pregunta de nuevo.
  if (draft.workOrderId) return
  if (draft.inWorkshop === null) errors.workshop = "Indica si el equipo sigue en taller."
  else if (draft.inWorkshop) {
    if (!draft.workshopEntryDate) errors.workshop = "Indica cuándo entró a taller."
    else if (draft.workshopEntryDate > ctx.today) errors.workshop = "La fecha de ingreso no puede ser futura."
    if (draft.workshopReason.trim().length < MIN_REASON) errors.workshopReason = "Cuenta por qué el equipo sigue en taller."
  }
}

export function validateStep(draft: FlowDraft, step: FlowStep, ctx: FlowCtx): FlowErrors {
  const errors: FlowErrors = {}
  switch (step) {
    case "equipo":
      if (!draft.vehicleId || !ctx.row) errors.vehicle = "Elige un equipo."
      break
    case "lectura":
      validateLectura(draft, ctx, errors)
      break
    case "pauta": {
      const counts = checklistCounts(draft)
      const results = draft.checklist.map((item) => ({ itemKey: item.key, value: draft.marks[item.key] ?? "", reason: draft.reasons[item.key] }))
      const left = counts.total - counts.done
      if (left > 0) errors.pauta = `${faltaText(left, "ítem", "ítems")} por marcar.`
      else if (counts.missingReason > 0) errors.pauta = `Falta el motivo de ${plural(counts.missingReason, "ítem no realizado", "ítems no realizados")}.`
      else if (!checkItemResults(draft.checklist, results).ok) errors.pauta = "Completa todos los ítems."
      break
    }
    case "fotos":
      // Preventiva: las dos fotos con nombre y las notas. Correctiva: de 1 a 3 fotos del trabajo.
      if (draft.kind === "P") {
        if (!draft.photos.filtros) errors.photo_filtros = "Falta la foto de los filtros usados."
        if (!draft.photos.sticker) errors.photo_sticker = "Falta la foto del sticker de mantención."
        if (draft.notes.trim().length < MIN_NOTE) errors.notes = "Escribe tus notas, o toca «Sin novedad» si no hay nada que anotar."
      } else if (draft.photos.correctiva.length === 0) errors.photos = "Falta al menos una foto."
      break
    case "trabajo":
      validateTrabajo(draft, ctx, errors)
      break
    case "revisar":
      break
  }
  return errors
}

/** Todos los pasos a la vez: lo que se revisa antes de firmar. */
export function validateAll(draft: FlowDraft, steps: readonly FlowStep[], ctx: FlowCtx): { step: FlowStep; errors: FlowErrors } | null {
  for (const step of steps) {
    const errors = validateStep(draft, step, ctx)
    // El salto y el duplicado son avisos que ya se confirmaron o se confirman en su pantalla: no bloquean la firma.
    delete errors.jump
    delete errors.duplicate
    if (Object.keys(errors).length > 0) return { step, errors }
  }
  return null
}
