/**
 * lib/services/prevention-risk-information-triggers.ts
 *
 * Abre registros `pendiente` de información de riesgos (art. 15 DS 44) cuando
 * ocurre un hecho que la hace exigible: alta, traslado o reactivación de una
 * persona, y una MIPER nueva que cambia el proceso de sus puestos.
 *
 * Vive aparte del servicio del registro para que el conector del ciclo de vida
 * de la dotación pueda importarlo sin ciclo (el servicio importa el conector
 * para acreditar el PDTP). No lanza al llamador de la dotación: cuando corre,
 * la escritura de la persona ya está confirmada.
 */
import { and, eq, inArray } from "drizzle-orm"
import { db, type DB, type Tx } from "@/db"
import {
  preventionRiskInformationRecords,
  preventionRiskMatrices,
  talanaContracts,
  talanaWorkerLinks,
  workers,
} from "@/db/schema"
import { nanoid } from "@/lib/id"
import { logger } from "@/lib/logger"
import { todayInChile } from "@/lib/utils"
import {
  entryTriggerRef,
  miperTriggerRef,
  reasonForEntry,
  resolveWorkStart,
  type RiskInfoReason,
  type WorkStart,
} from "@/lib/prevention/risk-information"
import { workerPositionIdsForMatrix } from "@/lib/services/miper/positions"

type Client = DB | Tx

/** Inicio de labores de una persona: contrato de Talana (`startsOn ?? hiredOn`) o, sin él, el alta. */
export async function loadWorkStart(client: Client, workerId: string, altaOn: string | null): Promise<WorkStart> {
  const [link] = await client.select({ rut: talanaWorkerLinks.rut }).from(talanaWorkerLinks).where(eq(talanaWorkerLinks.workerId, workerId)).limit(1)
  let talanaStartsOn: string | null = null
  let talanaHiredOn: string | null = null
  if (link) {
    const contracts = await client.select({ startsOn: talanaContracts.startsOn, hiredOn: talanaContracts.hiredOn, listedActive: talanaContracts.listedActive })
      .from(talanaContracts).where(eq(talanaContracts.rut, link.rut))
    // El contrato vigente manda; sin él, el más reciente.
    const current = [...contracts].sort((a, b) => Number(b.listedActive) - Number(a.listedActive) || (b.startsOn ?? b.hiredOn ?? "").localeCompare(a.startsOn ?? a.hiredOn ?? ""))[0]
    talanaStartsOn = current?.startsOn ?? null
    talanaHiredOn = current?.hiredOn ?? null
  }
  return resolveWorkStart({ talanaStartsOn, talanaHiredOn, altaOn })
}

export type PendingRecordInput = {
  workerId: string
  worksiteId: string
  reason: RiskInfoReason
  triggerRef: string
  dueOn: string | null
  workStart: WorkStart
  createdByUserId?: string | null
}

/** Crea el registro pendiente; si el mismo hecho ya lo abrió, no hace nada. Devuelve si se creó. */
export async function createPendingRiskInformation(client: Client, input: PendingRecordInput): Promise<boolean> {
  const [worker] = await client.select({ positionId: workers.positionId }).from(workers).where(eq(workers.id, input.workerId)).limit(1)
  const now = new Date().toISOString()
  const rows = await client.insert(preventionRiskInformationRecords).values({
    id: `rir-${nanoid(16)}`,
    workerId: input.workerId,
    worksiteId: input.worksiteId,
    workerPositionId: worker?.positionId ?? null,
    reason: input.reason,
    status: "pendiente",
    dueOn: input.dueOn,
    workStartedOn: input.workStart?.date ?? null,
    workStartedSource: input.workStart?.source ?? null,
    triggerRef: input.triggerRef,
    createdByUserId: input.createdByUserId ?? null,
    createdAt: now,
    updatedAt: now,
  }).onConflictDoNothing().returning({ id: preventionRiskInformationRecords.id })
  return rows.length > 0
}

/**
 * Alta, traslado o reactivación: abre el registro pendiente, vencido el día del
 * ingreso. Sólo en el ingreso se usa el contrato de Talana como inicio de
 * labores; en un traslado o una reactivación el inicio en la faena es el día del
 * hecho, no el del contrato original.
 */
export async function openRiskInformationOnEntry(
  event: { workerId: string; worksiteId: string; kind: "alta" | "traslado" | "reactivacion"; occurredAt: string },
  userId: string | null,
  client: Client = db,
): Promise<void> {
  try {
    const occurredOn = todayInChile(event.occurredAt)
    const workStart = event.kind === "alta"
      ? await loadWorkStart(client, event.workerId, occurredOn)
      : { date: occurredOn, source: "alta" as const }
    await createPendingRiskInformation(client, {
      workerId: event.workerId,
      worksiteId: event.worksiteId,
      reason: reasonForEntry(event.kind),
      triggerRef: entryTriggerRef(event.kind, occurredOn),
      dueOn: workStart?.date ?? occurredOn,
      workStart,
      createdByUserId: userId,
    })
  } catch (error) {
    logger.error({ err: error, workerId: event.workerId, kind: event.kind }, "[risk-information] No se pudo abrir el registro pendiente de información de riesgos.")
  }
}

export type InformAffectedResult = { matrixId: string; positions: number; workers: number; created: number; alreadyOpen: number }

/**
 * Una MIPER nueva cambió el proceso de los puestos que describe: abre un
 * registro pendiente (`cambio_proceso`) para cada persona activa de la faena
 * cuyo cargo corresponde a uno de esos puestos. Idempotente por versión de la
 * matriz.
 */
export async function informAffectedPositions(matrixId: string, userId: string, client: Client = db): Promise<InformAffectedResult> {
  const [matrix] = await client.select({ id: preventionRiskMatrices.id, worksiteId: preventionRiskMatrices.worksiteId, matrixVersion: preventionRiskMatrices.matrixVersion })
    .from(preventionRiskMatrices).where(eq(preventionRiskMatrices.id, matrixId)).limit(1)
  if (!matrix) return { matrixId, positions: 0, workers: 0, created: 0, alreadyOpen: 0 }

  // Mismo criterio que la vista «Por puesto» de la MIPER: clave explícita, nombre o sinónimo.
  const { positions, workerPositionIds: positionIds } = await workerPositionIdsForMatrix(client, matrixId)
  if (positions === 0) return { matrixId, positions: 0, workers: 0, created: 0, alreadyOpen: 0 }
  if (positionIds.length === 0) return { matrixId, positions, workers: 0, created: 0, alreadyOpen: 0 }

  const people = await client.select({ id: workers.id }).from(workers)
    .where(and(eq(workers.worksiteId, matrix.worksiteId), eq(workers.isActive, true), inArray(workers.positionId, positionIds)))

  const today = todayInChile()
  let created = 0
  for (const person of people) {
    const opened = await createPendingRiskInformation(client, {
      workerId: person.id,
      worksiteId: matrix.worksiteId,
      reason: "cambio_proceso",
      triggerRef: miperTriggerRef(matrixId),
      dueOn: today,
      workStart: null,
      createdByUserId: userId,
    })
    if (opened) created += 1
  }
  return { matrixId, positions, workers: people.length, created, alreadyOpen: people.length - created }
}
