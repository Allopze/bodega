import { and, eq, sql } from "drizzle-orm"
import { db } from "@/db"
import { mantEquipmentProfiles, mantRecordMilestones, mantRecords } from "@/db/schema"
import { recordAudit } from "@/lib/audit"
import { formatReading } from "@/lib/mantencion/format"
import { MIN_JUMP_REASON, serviceOfMilestone } from "@/lib/mantencion/milestones"
import { baseInterval } from "@/lib/mantencion/schedule"
import { canActOnRecord, hasMantPermission, recordVisibility, type MantViewer } from "./access"
import { resolveVehicleChain } from "./milestones-chain"
import type { MantActionResult } from "./result"
import { getScheduleSnapshot } from "./schedule-versions"

/**
 * Jefatura confirma el hito de una preventiva que quedó «por confirmar» (UI-PAN-6, plan §3.3): elige
 * cuál cubrió, con su motivo. Queda `confirmada` con quién, cuándo y por qué, más una entrada de
 * auditoría en la MISMA transacción, y se retoma la cadena del equipo (`resolveVehicleChain`: la misma
 * función del backfill) para resolver los registros que ahora quedan determinados. El PDF archivado del
 * registro no se regenera: es el documento firmado.
 */

export const CONFIRM_PERMISSION = "mant:schedules:manage"

/** El mismo mensaje de `record-lifecycle`: un registro fuera del alcance no confirma que exista. */
const NOT_FOUND = "No encontramos ese registro."

const fail = (message: string, field?: string): { ok: false; message: string; field?: string } => ({ ok: false, message, ...(field ? { field } : {}) })

export interface ConfirmMilestoneInput {
  recordId: string
  covered: number
  reason: string
  viewer: MantViewer
}

export async function confirmRecordMilestone(input: ConfirmMilestoneInput): Promise<MantActionResult<{ resolved: number; vehicleId: string }>> {
  if (!hasMantPermission(input.viewer, CONFIRM_PERMISSION)) return fail("No tienes permiso para confirmar el hito de una preventiva.")
  const reason = input.reason.trim()
  if (reason.length < MIN_JUMP_REASON) return fail(`Escribe el motivo (mínimo ${MIN_JUMP_REASON} caracteres).`, "reason")
  if (!Number.isInteger(input.covered) || input.covered <= 0) return fail("Elige el hito que cubrió esta preventiva.", "covered")

  return db.transaction(async (tx): Promise<MantActionResult<{ resolved: number; vehicleId: string }>> => {
    const [record] = await tx
      .select({
        id: mantRecords.id, folio: mantRecords.folio, vehicleId: mantRecords.vehicleId, kind: mantRecords.kind, status: mantRecords.status, worksiteId: mantRecords.worksiteId,
        registeredBy: mantRecords.registeredBy, executorUserId: mantRecords.executorUserId,
        unit: mantRecords.unit, intervalValue: mantRecords.intervalValue, scheduleId: mantRecords.scheduleId, scheduleVersion: mantRecords.scheduleVersion,
      })
      .from(mantRecords)
      .where(eq(mantRecords.id, input.recordId))
      .limit(1)
    // Como observar, revisar y anular: la faena del registro (o lo propio) manda, no sólo el permiso. Tener `mant:schedules:manage`
    // delegado a un rol acotado no abre los registros de otra faena.
    if (!record || !canActOnRecord(recordVisibility(input.viewer), record)) return fail(NOT_FOUND)
    if (record.kind !== "P") return fail("Ese registro no es una preventiva.")
    if (record.status !== "vigente") return fail("Ese registro está anulado: no cuenta en la cadena de hitos.")
    // El mismo candado de `createRecord`: un registro que llegue ahora espera, y ve la cadena ya resuelta.
    await tx.select({ id: mantEquipmentProfiles.vehicleId }).from(mantEquipmentProfiles).where(eq(mantEquipmentProfiles.vehicleId, record.vehicleId)).for("update")

    const [current] = await tx.select().from(mantRecordMilestones).where(eq(mantRecordMilestones.recordId, record.id)).limit(1)
    if (!current || current.basis !== "por_confirmar") return fail("El hito de esta preventiva ya está fijado: no hay nada que confirmar.")

    const snapshot = record.scheduleId && record.scheduleVersion != null ? await getScheduleSnapshot(record.scheduleId, record.scheduleVersion, tx) : null
    if (!snapshot || record.intervalValue == null) return fail("No se encuentra la versión de la pauta con que se firmó: no se puede validar el hito.")
    const base = baseInterval(snapshot.intervals)
    if (input.covered % base !== 0) return fail(`El hito tiene que ser un múltiplo de ${formatReading(base, snapshot.unit)}, el intervalo base de la pauta.`, "covered")
    // El checklist guardado es el de ese servicio: el hito tiene que ser de ese servicio.
    if (serviceOfMilestone(snapshot.intervals, snapshot.cyclic, input.covered) !== record.intervalValue) {
      return fail(`El hito de ${formatReading(input.covered, snapshot.unit)} no corresponde al servicio de ${formatReading(record.intervalValue, snapshot.unit)} que se hizo.`, "covered")
    }

    const now = new Date().toISOString()
    await tx.update(mantRecordMilestones).set({
      basis: "confirmada", covered: input.covered, due: current.due ?? input.covered, reviewCode: null, reason,
      decidedBy: input.viewer.userId, decidedAt: now, updatedAt: sql`now()`,
    }).where(and(eq(mantRecordMilestones.recordId, record.id), eq(mantRecordMilestones.basis, "por_confirmar")))
    await recordAudit({
      userId: input.viewer.userId,
      userEmail: input.viewer.email ?? undefined,
      action: "update",
      entityType: "mant_record_milestone",
      entityId: record.id,
      entityCode: record.folio ?? undefined,
      worksiteId: record.worksiteId,
      reason,
      oldState: { basis: current.basis, covered: current.covered, due: current.due, reviewCode: current.reviewCode },
      newState: { basis: "confirmada", covered: input.covered, due: current.due ?? input.covered, decidedBy: input.viewer.userId },
    }, tx)

    // Retoma la cadena: los registros siguientes que quedaban «cadena interrumpida» y ahora están determinados se resuelven.
    const chain = await resolveVehicleChain(tx, record.vehicleId)
    return { ok: true, data: { resolved: chain.decisions.filter((decision) => decision.basis === "migrada").length, vehicleId: record.vehicleId }, message: "Hito confirmado." }
  })
}
