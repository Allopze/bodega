import { and, asc, desc, eq, gte, inArray, or, sql } from "drizzle-orm"
import { db } from "@/db"
import {
  mantRecordCorrectives, mantRecordItems, mantRecordJobs, mantRecordMilestones, mantRecordOilChanges, mantRecordParts, mantRecords, mantRecordVoids,
} from "@/db/schema"
import { CORRECTION_SEEDS_DAYS, type CorrectionSeed, type CorrectionSeedExecutor, type CorrectionSeedJob } from "@/lib/mantencion/contracts"
import { MANT_EQUIPMENT_FEATURES, type MantEquipmentFeature } from "@/lib/mantencion/features"
import type { MantItemValue, MantRecordKind } from "@/lib/mantencion/types"

/**
 * Registros de corrección precargados (MEC-COR-3, A5, decisión D28): los datos de los registros PROPIOS que la jefatura anuló en los
 * últimos 14 días y que todavía no tienen su corrección, para que el mecánico los rehaga cambiando sólo lo que estaba mal. Una sola
 * lectura por descarga del catálogo, acotada a `CORRECTION_SEEDS_LIMIT` registros.
 *
 * SIN fotos (D28), sin firma, sin dispositivo, sin folio de recepción: el registro nuevo es otro documento. Ver `CorrectionSeed`.
 * «Propio» es lo mismo que en el resto de la app (`loadOwnRecords`): lo que el mecánico firmó o ejecutó. «Sin su corrección»: ningún
 * otro registro apunta a éste con `corrects_record_id` (ni vigente ni anulado: si el segundo también se anuló, el seed ya no se ofrece
 * sobre el primero; jefatura vuelve a anularlo con su propio motivo y el nuevo es el que se corrige).
 */

/** Tope de registros anulados que viajan: un mecánico no acumula decenas en dos semanas, y el seed pesa lo que su registro. */
export const CORRECTION_SEEDS_LIMIT = 10

const iso = (value: string) => new Date(value).toISOString()

function featuresOf(values: readonly string[] | null): MantEquipmentFeature[] | null {
  if (!values) return null
  const known = new Set<string>(MANT_EQUIPMENT_FEATURES)
  return values.filter((value): value is MantEquipmentFeature => known.has(value))
}

export async function loadCorrectionSeeds(userId: string): Promise<CorrectionSeed[]> {
  const since = new Date(Date.now() - CORRECTION_SEEDS_DAYS * 86_400_000).toISOString()
  const rows = await db
    .select({ record: mantRecords, voidedAt: mantRecordVoids.createdAt, voidReason: mantRecordVoids.reason })
    .from(mantRecords)
    .innerJoin(mantRecordVoids, eq(mantRecordVoids.recordId, mantRecords.id))
    .where(and(
      eq(mantRecords.status, "anulado"),
      or(eq(mantRecords.registeredBy, userId), eq(mantRecords.executorUserId, userId)),
      gte(mantRecordVoids.createdAt, since),
      sql`NOT EXISTS (SELECT 1 FROM ${mantRecords} AS fixed WHERE fixed.corrects_record_id = ${mantRecords.id})`,
    ))
    .orderBy(desc(mantRecordVoids.createdAt), asc(mantRecords.id))
    .limit(CORRECTION_SEEDS_LIMIT)
  if (rows.length === 0) return []

  const ids = rows.map((row) => row.record.id)
  const preventiveIds = rows.filter((row) => row.record.kind === "P").map((row) => row.record.id)
  const correctiveIds = rows.filter((row) => row.record.kind === "C").map((row) => row.record.id)
  const [items, milestones, correctives, jobs, parts, oils] = await Promise.all([
    preventiveIds.length
      ? db.select({ recordId: mantRecordItems.recordId, itemKey: mantRecordItems.itemKey, value: mantRecordItems.value, reason: mantRecordItems.reason })
        .from(mantRecordItems).where(inArray(mantRecordItems.recordId, preventiveIds)).orderBy(asc(mantRecordItems.recordId), asc(mantRecordItems.sortOrder))
      : Promise.resolve([]),
    preventiveIds.length
      ? db.select({ recordId: mantRecordMilestones.recordId, covered: mantRecordMilestones.covered, due: mantRecordMilestones.due })
        .from(mantRecordMilestones).where(inArray(mantRecordMilestones.recordId, preventiveIds))
      : Promise.resolve([]),
    correctiveIds.length
      ? db.select().from(mantRecordCorrectives).where(inArray(mantRecordCorrectives.recordId, correctiveIds))
      : Promise.resolve([]),
    correctiveIds.length
      ? db.select({ id: mantRecordJobs.id, recordId: mantRecordJobs.recordId, workTypeId: mantRecordJobs.workTypeId, hours: mantRecordJobs.hours, noParts: mantRecordJobs.noParts })
        .from(mantRecordJobs).where(inArray(mantRecordJobs.recordId, correctiveIds)).orderBy(asc(mantRecordJobs.recordId), asc(mantRecordJobs.sortOrder))
      : Promise.resolve([]),
    correctiveIds.length
      ? db.select({
        recordId: mantRecordParts.recordId, jobId: mantRecordParts.jobId, quantity: mantRecordParts.quantity, description: mantRecordParts.description,
        source: mantRecordParts.source, productId: mantRecordParts.productId, allocationId: mantRecordParts.allocationId,
      }).from(mantRecordParts).where(inArray(mantRecordParts.recordId, correctiveIds)).orderBy(asc(mantRecordParts.recordId), asc(mantRecordParts.sortOrder))
      : Promise.resolve([]),
    db.select({ recordId: mantRecordOilChanges.recordId, oilId: mantRecordOilChanges.oilId, liters: mantRecordOilChanges.liters })
      .from(mantRecordOilChanges).where(inArray(mantRecordOilChanges.recordId, ids)).orderBy(asc(mantRecordOilChanges.recordId), asc(mantRecordOilChanges.component)),
  ])

  const by = <T extends { recordId: string }>(list: readonly T[]) => {
    const map = new Map<string, T[]>()
    for (const row of list) map.set(row.recordId, [...(map.get(row.recordId) ?? []), row])
    return map
  }
  const itemsBy = by(items)
  const jobsBy = by(jobs)
  const partsBy = by(parts)
  const oilsBy = by(oils)
  const milestoneBy = new Map(milestones.map((row) => [row.recordId, row]))
  const correctiveBy = new Map(correctives.map((row) => [row.recordId, row]))

  return rows.map(({ record, voidedAt, voidReason }): CorrectionSeed => {
    const base = {
      recordId: record.id,
      folio: record.folio,
      kind: record.kind as MantRecordKind,
      vehicleId: record.vehicleId,
      workOrderId: record.workOrderId ?? null,
      voidedAt: iso(voidedAt),
      voidReason,
      reading: record.reading,
      workDate: record.workDate,
    }
    if (record.kind === "P") {
      const milestone = milestoneBy.get(record.id)
      return {
        ...base,
        preventive: record.scheduleId && record.scheduleVersion != null && record.intervalValue != null && record.suggestedIntervalValue != null
          ? {
            scheduleId: record.scheduleId,
            scheduleVersion: record.scheduleVersion,
            intervalValue: record.intervalValue,
            suggestedIntervalValue: record.suggestedIntervalValue,
            manualScheduleReason: record.manualScheduleReason,
            milestone: milestone?.covered ?? null,
            dueMilestone: milestone?.due ?? null,
            features: featuresOf(record.checklistFeatures),
            items: (itemsBy.get(record.id) ?? []).map((item) => ({ itemKey: item.itemKey, value: item.value as MantItemValue, reason: item.reason })),
            notes: record.notes ?? "",
          }
          : null,
        corrective: null,
      }
    }
    const corrective = correctiveBy.get(record.id)
    const recordParts = partsBy.get(record.id) ?? []
    const seedJobs: CorrectionSeedJob[] = (jobsBy.get(record.id) ?? []).map((job) => ({
      workTypeId: job.workTypeId,
      hours: job.hours,
      noParts: job.noParts,
      parts: recordParts.filter((part) => part.jobId === job.id).map((part) => ({
        quantity: part.quantity,
        description: part.description,
        // `texto` es el texto libre de siempre: sin `source`.
        ...(part.source === "stock" || part.source === "externo" ? { source: part.source, productId: part.productId, allocationId: part.allocationId } : {}),
      })),
    }))
    const executor: CorrectionSeedExecutor = record.executorKind === "otro_mecanico" && record.executorUserId
      ? { kind: "otro_mecanico", userId: record.executorUserId }
      : record.executorKind === "externo" && record.executorWorkshopId
        ? { kind: "externo", workshopId: record.executorWorkshopId }
        : { kind: "yo" }
    return {
      ...base,
      preventive: null,
      corrective: corrective
        ? {
          jobs: seedJobs,
          oilChanges: (oilsBy.get(record.id) ?? []).map((oil) => ({ oilId: oil.oilId, liters: oil.liters })),
          executor,
          description: corrective.description,
          inWorkshop: corrective.inWorkshop,
          workshopEntryDate: corrective.workshopEntryDate,
          workshopReason: corrective.workshopReason,
          workOrder: corrective.workOrder,
        }
        : null,
    }
  })
}
