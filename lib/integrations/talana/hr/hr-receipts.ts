/**
 * Comprobantes de vacaciones (`docs/rrhh/contrato.md`, § 8). Cada noche baja de Talana hasta cien de los que faltan y los
 * guarda cifrados entre los documentos de cada persona. Un PDF que falla no detiene los demás.
 */
import { and, desc, eq, inArray, like, ne, notExists, or, sql } from "drizzle-orm"
import { db } from "@/db"
import { hrAbsences, hrDocuments, hrTransferItems, hrTransferRuns, users, workers } from "@/db/schema"
import { absencePeriod } from "@/lib/hr/format"
import { nanoid } from "@/lib/id"
import { logger } from "@/lib/logger"
import { getHrRecipientIds, HrError } from "@/lib/services/hr/actor"
import { storeHrDocument } from "@/lib/services/hr/documents"
import { TalanaClientError } from "../talana-client"
import type { TalanaHrClient } from "./hr-client"
import { errorCodeOf, HrTransferFailure } from "./hr-failure"
import type { TransferReason } from "./hr-snapshot"
import { closeAbandonedRuns, configuredTalanaClient } from "./hr-transfer"

export const HR_RECEIPTS_JOB = "rrhh-comprobantes"

const MAX_PER_RUN = 100
/** Si Talana está lenta se corta antes que el límite de la tarea: lo que quede se baja la noche siguiente. */
const MAX_DURATION_MS = 8 * 60_000
const MAX_FAILURES_IN_A_ROW = 3
/** Noches que se pide el mismo comprobante antes de darlo por no disponible. */
const MAX_ATTEMPTS = 10

export interface HrReceiptsSummary {
  /** Los que faltaban al partir. */
  pending: number
  saved: number
  rejected: number
}

export async function runHrReceipts(options: { client?: TalanaHrClient; now?: Date } = {}): Promise<HrReceiptsSummary> {
  const startedAt = options.now ?? new Date()
  const startedMs = Date.now()
  await closeAbandonedRuns(startedAt)
  const runId = `hrrun-${nanoid()}`
  await db.insert(hrTransferRuns).values({ id: runId, scope: "comprobantes", trigger: "cron", mode: "apply", startedAt: startedAt.toISOString() })

  const summary: HrReceiptsSummary = { pending: 0, saved: 0, rejected: 0 }
  let errorCode: string | null = null
  try {
    const actorUserId = await findSigner()
    if (!actorUserId) throw new HrTransferFailure("HR_NO_SIGNER")
    const client = options.client ?? await configuredTalanaClient()
    const pending = (await listMissing()).filter((receipt) => receipt.attempts < MAX_ATTEMPTS)
    summary.pending = pending.length
    let failuresInARow = 0
    for (const receipt of pending.slice(0, MAX_PER_RUN)) {
      if (Date.now() - startedMs > MAX_DURATION_MS) break
      const failure = await saveReceipt(client, receipt, actorUserId)
      if (!failure) {
        summary.saved++
        failuresInARow = 0
        continue
      }
      // Seguir pidiendo sólo alarga el bloqueo de Talana.
      if (failure.errorCode === "TALANA_RATE_LIMITED") throw new HrTransferFailure(failure.errorCode)
      summary.rejected++
      await db.insert(hrTransferItems).values({
        id: `hritem-${nanoid()}`, runId, entity: "comprobante", outcome: "rechazado", reasonCode: failure.reasonCode,
        workerId: receipt.workerId, externalId: receipt.externalId, detail: { desde: receipt.startsOn, hasta: receipt.endsOn },
      })
      failuresInARow = failure.errorCode ? failuresInARow + 1 : 0
      if (failure.errorCode && failuresInARow >= MAX_FAILURES_IN_A_ROW) throw new HrTransferFailure(failure.errorCode)
    }
  } catch (error) {
    errorCode = error instanceof HrTransferFailure ? error.code : "HR_RECEIPTS_FAILED"
    if (!(error instanceof HrTransferFailure)) {
      logger.error("[rrhh] la descarga de comprobantes falló", { runId, code: errorCodeOf(error) })
    }
  }
  await db.update(hrTransferRuns)
    .set({ status: errorCode ? "failed" : "success", errorCode, summary: { ...summary }, finishedAt: new Date().toISOString() })
    .where(eq(hrTransferRuns.id, runId))
  if (errorCode) throw new HrTransferFailure(errorCode)
  return summary
}

export interface ReceiptProgress {
  saved: number
  pending: number
  /** Los que Talana no entregó en ninguna de las noches que se le pidieron. */
  unavailable: Array<{ name: string; rut: string | null; startsOn: string; endsOn: string }>
  /** Por qué no terminó la de anoche. */
  errorCode: string | null
}

export async function receiptProgress(): Promise<ReceiptProgress> {
  const missing = await listMissing()
  const [all] = await db.select({ total: sql<number>`count(*)::int` }).from(hrAbsences).where(fromTalana())
  const [last] = await db.select({ errorCode: hrTransferRuns.errorCode }).from(hrTransferRuns)
    .where(and(eq(hrTransferRuns.scope, "comprobantes"), ne(hrTransferRuns.status, "running"))).orderBy(desc(hrTransferRuns.startedAt)).limit(1)
  const unavailable = missing.filter((receipt) => receipt.attempts >= MAX_ATTEMPTS)
    .map(({ name, rut, startsOn, endsOn }) => ({ name, rut, startsOn, endsOn }))
  return {
    saved: all!.total - missing.length, pending: missing.length - unavailable.length, unavailable, errorCode: last?.errorCode ?? null,
  }
}

/** Todo archivo guardado lleva quién lo subió: quien aplicó a mano el último traslado o, si no, Recursos Humanos. */
async function findSigner(): Promise<string | null> {
  const [last] = await db.select({ userId: users.id }).from(hrTransferRuns)
    .leftJoin(users, and(eq(users.id, hrTransferRuns.actorUserId), eq(users.isActive, true)))
    .where(and(
      eq(hrTransferRuns.scope, "datos"), eq(hrTransferRuns.trigger, "manual"), eq(hrTransferRuns.mode, "apply"),
      inArray(hrTransferRuns.status, ["success", "partial"]),
    ))
    .orderBy(desc(hrTransferRuns.startedAt)).limit(1)
  return last?.userId ?? (await getHrRecipientIds("rrhh:transfer:manage"))[0] ?? null
}

/** Vacaciones aprobadas que Talana conoce: son las que tienen comprobante allá. */
const fromTalana = () => and(eq(hrAbsences.type, "vacaciones"), eq(hrAbsences.status, "aprobada"), like(hrAbsences.externalId, "vac:%"))

/** Las que no tienen comprobante, bajado o subido a mano. Primero las menos pedidas: las que siempre fallan no tapan a las demás. */
async function listMissing() {
  const asked = db.select({ externalId: hrTransferItems.externalId, times: sql<number>`count(*)::int`.as("times") }).from(hrTransferItems)
    .where(eq(hrTransferItems.entity, "comprobante")).groupBy(hrTransferItems.externalId).as("asked")
  const attempts = sql<number>`coalesce(${asked.times}, 0)`
  const receipts = db.select({ id: hrDocuments.id }).from(hrDocuments).where(or(
    eq(hrDocuments.externalId, sql`'c' || ${hrAbsences.externalId}`),
    and(eq(hrDocuments.absenceId, hrAbsences.id), eq(hrDocuments.kind, "comprobante_vacaciones"), eq(hrDocuments.status, "vigente")),
  ))
  return db.select({
    absenceId: hrAbsences.id, workerId: hrAbsences.workerId, externalId: sql<string>`${hrAbsences.externalId}`,
    startsOn: hrAbsences.startsOn, endsOn: hrAbsences.endsOn, unit: hrAbsences.unit, halfDayPart: hrAbsences.halfDayPart, attempts,
    name: sql<string>`${workers.firstName} || ' ' || ${workers.lastName}`, rut: workers.rut,
  }).from(hrAbsences)
    .innerJoin(workers, eq(workers.id, hrAbsences.workerId))
    .leftJoin(asked, eq(asked.externalId, hrAbsences.externalId))
    .where(and(fromTalana(), notExists(receipts)))
    .orderBy(attempts, desc(hrAbsences.startsOn), hrAbsences.id)
}

type MissingReceipt = Awaited<ReturnType<typeof listMissing>>[number]

/** Baja y guarda uno. Si no se pudo dice por qué; con `errorCode`, la falla no es de ese comprobante. */
async function saveReceipt(
  client: TalanaHrClient, receipt: MissingReceipt, actorUserId: string,
): Promise<{ reasonCode: TransferReason; errorCode: string | null } | null> {
  try {
    const buffer = await client.vacationReceipt(Number(receipt.externalId.slice("vac:".length)))
    if (buffer.toString("latin1", 0, 5) !== "%PDF-") return { reasonCode: "comprobante_invalido", errorCode: null }
    const span = { ...receipt, unit: receipt.unit as "dias" | "medio_dia", halfDayPart: receipt.halfDayPart as "manana" | "tarde" | null }
    await storeHrDocument({
      workerId: receipt.workerId, kind: "comprobante_vacaciones", title: `Comprobante de vacaciones, ${absencePeriod(span)}`,
      absenceId: receipt.absenceId, source: "talana", externalId: `c${receipt.externalId}`, actorUserId,
      file: { fileName: `comprobante-vacaciones-${receipt.startsOn}.pdf`, mimeType: "application/pdf", buffer },
    })
    return null
  } catch (error) {
    if (error instanceof HrError) return { reasonCode: "comprobante_invalido", errorCode: null }
    if (error instanceof TalanaClientError) return { reasonCode: "comprobante_no_disponible", errorCode: error.status === 404 ? null : error.code }
    logger.error("[rrhh] un comprobante no se pudo guardar", { code: errorCodeOf(error) })
    return { reasonCode: "error_al_guardar", errorCode: "HR_RECEIPTS_FAILED" }
  }
}
