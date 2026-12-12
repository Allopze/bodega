import type { Tx } from "@/db"
import type { SyncCorrectiveRecord, SyncWarning } from "@/lib/mantencion/contracts"
import { todayInChile } from "@/lib/utils"
import { loadCatalogNames } from "./records-create-context"
import { partField, STOCK_NEEDS_WORK_ORDER } from "./records-create-parts"
import { reject, type Author, type CorrectivePlan, type RecordFailure, type RecordPlan, type Validated } from "./records-create-types"
import { findAppUsers } from "./sync-app-users"

/**
 * Reglas de una correctiva (§8-9) que el servidor revalida: catálogos
 * existentes y activos, exclusiones «no se cambió aceite» / «no se usaron
 * repuestos», litros por componente de aceite, ejecutor, fecha de ingreso a taller y
 * conductores (opcionales desde 2026-12-11).
 */

const HOURS_WARNING_OVER = 12

function unique(ids: readonly string[]): string[] {
  return [...new Set(ids)]
}

export async function validateCorrective(
  tx: Tx,
  input: SyncCorrectiveRecord,
  author: Author,
): Promise<Validated<{ corrective: CorrectivePlan; executor: RecordPlan["executor"]; warnings: SyncWarning[] }>> {
  if (input.noOilChange && input.oilIds.length > 0) {
    return reject("«No se cambió aceite» no puede ir junto con un aceite marcado.", "oilIds")
  }
  if (!input.noOilChange && input.oilIds.length === 0) {
    return reject("Marca el aceite que se cambió o «No se cambió aceite».", "oilIds")
  }
  const oilCheck = checkOilChanges(input)
  if (oilCheck) return oilCheck
  const jobsCheck = checkJobs(input)
  if (jobsCheck) return jobsCheck
  const sourceCheck = checkPartSources(input)
  if (sourceCheck) return sourceCheck

  const today = todayInChile()
  if (input.inWorkshop) {
    if (!input.workshopEntryDate) return reject("Falta la fecha en que el equipo entró a taller.", "workshopEntryDate")
    if (input.workshopEntryDate > today) return reject("La fecha de ingreso a taller no puede ser futura.", "workshopEntryDate")
    if ((input.workshopReason ?? "").trim().length < 5) return reject("Cuenta por qué el equipo sigue en taller (al menos 5 caracteres).", "workshopReason")
  }

  const workTypeIds = input.jobs.map((job) => job.workTypeId)
  const oilIds = unique(input.oilIds)
  const driverIds = unique(input.driverIds)
  const workshopIds = input.executor.kind === "externo" ? [input.executor.workshopId] : []
  const names = await loadCatalogNames(tx, { workTypes: workTypeIds, oils: oilIds, workshops: workshopIds, drivers: driverIds })

  const workTypes = workTypeIds.map((id) => names.workTypes.get(id))
  if (workTypes.some((name) => !name)) return reject("Un tipo de trabajo ya no está disponible. Actualiza la app y vuelve a elegirlo.", "jobs")
  const oils = oilIds.map((id) => names.oils.get(id))
  if (oils.some((name) => !name)) return reject("Un aceite ya no está disponible. Actualiza la app y vuelve a elegirlo.", "oilIds")
  const drivers = driverIds.map((id) => ({ id, name: names.drivers.get(id) }))
  if (drivers.some((driver) => !driver.name)) return reject("Un conductor ya no está disponible. Actualiza la app y vuelve a elegirlo.", "driverIds")

  const executor = await resolveExecutor(tx, input, author, names.workshops)
  if (!executor.ok) return executor

  const warnings: SyncWarning[] = []
  const totalHours = input.jobs.reduce((sum, job) => sum + job.hours, 0)
  if (totalHours > HOURS_WARNING_OVER) {
    warnings.push({ code: "hours_over_12", message: `Se declararon ${totalHours} horas de trabajo: jefatura lo verá marcado.` })
  }

  return {
    ok: true,
    value: {
      warnings,
      executor: executor.value,
      corrective: {
        workTypes: workTypes as string[],
        oils: oils as string[],
        oilChanges: oilIds.map((oilId, index) => ({
          oilId,
          component: oils[index] as string,
          liters: input.oilChanges?.find((change) => change.oilId === oilId)?.liters ?? null,
        })),
        description: input.description,
        noParts: input.jobs.every((job) => job.noParts),
        hours: totalHours,
        jobs: input.jobs.map((job, index) => ({
          workTypeId: job.workTypeId,
          workTypeName: workTypes[index] as string,
          hours: job.hours,
          noParts: job.noParts,
          parts: job.parts.map((part) => ({ quantity: part.quantity, description: part.description })),
        })),
        inWorkshop: input.inWorkshop,
        entryDate: input.inWorkshop ? input.workshopEntryDate : null,
        workshopReason: input.inWorkshop ? (input.workshopReason ?? "").trim() : null,
        workOrder: input.workOrder?.trim() || null,
        drivers: drivers as Array<{ id: string; name: string }>,
      },
    },
  }
}

/**
 * Litros del cambio de aceite (2026-12-11): si vienen (app nueva), uno por componente marcado, sin repetir ni sobrar. Si no vienen
 * (teléfono viejo) se acepta: el cambio queda sin litros. Con «No se cambió aceite» no puede venir ninguno.
 */
function checkOilChanges(input: SyncCorrectiveRecord): RecordFailure | null {
  const changes = input.oilChanges
  if (!changes) return null
  if (input.noOilChange && changes.length > 0) return reject("«No se cambió aceite» no puede ir con litros de aceite.", "oilChanges")
  const marked = new Set(input.oilIds)
  const given = changes.map((change) => change.oilId)
  if (new Set(given).size !== given.length) return reject("Indica los litros de cada componente una sola vez.", "oilChanges")
  if (given.some((oilId) => !marked.has(oilId))) return reject("Hay litros de un componente que no marcaste como cambiado.", "oilChanges")
  if ([...marked].some((oilId) => !given.includes(oilId))) return reject("Indica cuántos litros se pusieron en cada componente.", "oilChanges")
  return null
}

/**
 * Reglas de la lista de trabajos (regla 9): sin tipos repetidos, horas de 0,5 a 72 en pasos de
 * 0,5 por trabajo, total ≤ 72 y, por trabajo, repuestos o «No se usaron repuestos» (no ambos).
 * El contrato ya lo exige, pero el servidor no confía en quien lo llame.
 */
function checkJobs(input: SyncCorrectiveRecord): RecordFailure | null {
  if (input.jobs.length === 0) return reject("Agrega al menos un trabajo.", "jobs")
  if (unique(input.jobs.map((job) => job.workTypeId)).length !== input.jobs.length) {
    return reject("No repitas el mismo tipo de trabajo.", "jobs")
  }
  for (const job of input.jobs) {
    if (!(job.hours >= 0.5 && job.hours <= 72) || !Number.isInteger(job.hours * 2)) {
      return reject("Las horas de cada trabajo van de 0,5 a 72, en pasos de 0,5.", "jobs")
    }
    if (job.noParts && job.parts.length > 0) {
      return reject("«No se usaron repuestos» no puede ir junto con repuestos agregados.", "jobs")
    }
    if (!job.noParts && job.parts.length === 0) {
      return reject("En cada trabajo agrega los repuestos usados o marca «No se usaron repuestos».", "jobs")
    }
  }
  if (input.jobs.reduce((sum, job) => sum + job.hours, 0) > 72) return reject("El total de horas no puede pasar de 72.", "jobs")
  return null
}

/**
 * D12 (ADR mantención 0001): una línea `source: "stock"` descuenta de la bodega POR una OT (la
 * reserva y el kárdex cuelgan de ella), así que exige un registro enlazado a una. El teléfono nunca
 * arma ese caso; el servidor tampoco confía en quien lo llame. Los demás campos de la línea
 * (`productId`, `allocationId`) los resuelve el descuento, bajo bloqueo: ver `records-create-parts.ts`.
 * Sin `source` es el texto libre de siempre y no se toca.
 */
function checkPartSources(input: SyncCorrectiveRecord): RecordFailure | null {
  if (input.workOrderId) return null
  for (const [jobIndex, job] of input.jobs.entries()) {
    const partIndex = job.parts.findIndex((part) => part.source === "stock")
    if (partIndex >= 0) return reject(STOCK_NEEDS_WORK_ORDER, partField(jobIndex, partIndex, "source"))
  }
  return null
}

/** Quién hizo el trabajo (regla 10): yo, otro mecánico de la app o un taller externo del catálogo. */
async function resolveExecutor(
  tx: Tx,
  input: SyncCorrectiveRecord,
  author: Author,
  workshops: Map<string, string>,
): Promise<Validated<RecordPlan["executor"]>> {
  const executor = input.executor
  if (executor.kind === "yo") {
    return { ok: true, value: { kind: "yo", userId: author.userId, workshopId: null, name: author.name } }
  }
  if (executor.kind === "externo") {
    const name = workshops.get(executor.workshopId)
    if (!name) return reject("El taller externo ya no está disponible. Actualiza la app y vuelve a elegirlo.", "executor")
    return { ok: true, value: { kind: "externo", userId: null, workshopId: executor.workshopId, name } }
  }
  if (executor.userId === author.userId) {
    return reject("Si el trabajo lo hiciste tú, elige «Yo» en vez de «Otro mecánico».", "executor")
  }
  const [mechanic] = await findAppUsers(tx, { ids: [executor.userId] })
  if (!mechanic) return reject("Ese mecánico no existe o no tiene la app habilitada.", "executor")
  return { ok: true, value: { kind: "otro_mecanico", userId: mechanic.id, workshopId: null, name: mechanic.name } }
}
