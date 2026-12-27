/**
 * Lo que una persona resuelve de una corrida: explicar una diferencia, aceptar un bloqueo y traer a Chome una ausencia
 * que está sólo en Talana (`docs/rrhh/contrato.md`, § 5).
 */
import { and, desc, eq, gte, inArray, isNull, lte, ne } from "drizzle-orm"
import { db } from "@/db"
import { hrAbsences, hrPeople, hrTransferItems, hrTransferRuns, hrVacationEntries, workers } from "@/db/schema"
import { recordAudit } from "@/lib/audit"
import { absenceLabel, isReservedAbsence } from "@/lib/hr/catalog"
import { absencesOverlap } from "@/lib/hr/days"
import { absencePeriod } from "@/lib/hr/format"
import { HR_TEXT_MAX } from "@/lib/hr/schemas"
import type { AbsenceSpan, AbsenceType, HrActor, LegalKind } from "@/lib/hr/types"
import { nanoid } from "@/lib/id"
import { assertNotSelf, HR_NOT_FOUND, HrError, hrCan, type HrClient } from "@/lib/services/hr/actor"
import { requireTransferManager } from "@/lib/services/hr/talana-outbox"
import type { AbsenceValues, MappedAbsence } from "./hr-mapping"
import { BLOCK_MESSAGES, type TransferBlock } from "./hr-messages"
import { isInOpening } from "./hr-plan"
import type { TransferOutcome } from "./hr-snapshot"
import type { HrTransferMode } from "./hr-transfer"

type ItemRow = typeof hrTransferItems.$inferSelect

const EXPLAINABLE_OUTCOMES: readonly TransferOutcome[] = ["diferencia", "rechazado", "por_resolver"]

/**
 * Lo que puede estar bien aunque no calce. Un cambio o un conflicto ya quedó resuelto en la misma corrida, y lo que no se
 * pudo guardar no se explica: hay que aplicar el traslado otra vez.
 */
export const isExplainable = ({ outcome, reasonCode, fingerprint }: Pick<ItemRow, "outcome" | "reasonCode" | "fingerprint">) =>
  EXPLAINABLE_OUTCOMES.some((other) => other === outcome) && reasonCode !== null && reasonCode !== "error_al_guardar" && fingerprint !== null

const STALE_RUN = "Hay un traslado más nuevo. Actualiza la página."
export const OWN_ITEM_MESSAGE = "Es tuyo: lo revisa otra persona de Recursos Humanos."
export const RESERVED_ITEM_MESSAGE = "Es una ausencia reservada: la trae alguien que pueda ver de qué es."

/** La última corrida que llegó al final: con lo que encontró se trabaja, aunque después otra se haya detenido. */
export async function lastCompletedRun(client: HrClient, mode?: HrTransferMode) {
  const [run] = await client.select().from(hrTransferRuns).where(and(
    eq(hrTransferRuns.scope, "datos"), inArray(hrTransferRuns.status, ["success", "partial"]), mode && eq(hrTransferRuns.mode, mode),
  )).orderBy(desc(hrTransferRuns.startedAt)).limit(1)
  return run
}

async function loadItem(client: HrClient, itemId: string): Promise<ItemRow> {
  const [item] = await client.select().from(hrTransferItems).where(eq(hrTransferItems.id, itemId))
  if (!item) throw new HrError(HR_NOT_FOUND, "not_found")
  return item
}

/** La explicación vale para esa misma diferencia en todas las corridas: también en las que vengan (`saveItems`). Nula la quita. */
async function setExplanation(actor: HrActor, itemId: string, explanation: string | null): Promise<void> {
  requireTransferManager(actor)
  await db.transaction(async (tx) => {
    const item = await loadItem(tx, itemId)
    if (!isExplainable(item)) throw new HrError("Esto no necesita explicación.", "conflict")
    if (item.workerId) assertNotSelf(actor, item.workerId, OWN_ITEM_MESSAGE)
    if (explanation === null && item.explanation === null) throw new HrError("Ya no tiene explicación. Actualiza la página.", "conflict")
    await tx.update(hrTransferItems)
      .set(explanation === null
        ? { explanation, explainedAt: null, explainedByUserId: null }
        : { explanation, explainedAt: new Date().toISOString(), explainedByUserId: actor.userId })
      .where(and(
        eq(hrTransferItems.entity, item.entity), eq(hrTransferItems.reasonCode, item.reasonCode!), eq(hrTransferItems.fingerprint, item.fingerprint!),
        item.externalId ? eq(hrTransferItems.externalId, item.externalId)
          : and(isNull(hrTransferItems.externalId), item.workerId ? eq(hrTransferItems.workerId, item.workerId) : isNull(hrTransferItems.workerId)),
      ))
    // El texto queda en la diferencia: es libre, y en la bitácora lo leería quien no puede saber de salud.
    await recordAudit({
      userId: actor.userId, action: "update", entityType: "hr_transfer_item", entityId: item.id,
      newState: { dato: item.entity, motivo: item.reasonCode, explicada: explanation !== null },
    }, tx)
  })
}

export async function explainTransferItem(actor: HrActor, input: { itemId: string; explanation: string }): Promise<void> {
  const explanation = input.explanation.trim()
  if (explanation.length < 3) throw new HrError("Escribe por qué está bien así.")
  if (explanation.length > HR_TEXT_MAX) throw new HrError(`Usa hasta ${HR_TEXT_MAX} caracteres.`)
  await setExplanation(actor, input.itemId, explanation)
}

/** Se explicó por error: vuelve a la lista de lo pendiente. */
export const withdrawExplanation = (actor: HrActor, itemId: string) => setExplanation(actor, itemId, null)

/** Alguien miró en Talana y la caída es cierta: la próxima corrida pasa. Vale sólo para la última y una vez. */
export async function acceptTransferBlock(actor: HrActor, runId: string): Promise<void> {
  requireTransferManager(actor)
  await db.transaction(async (tx) => {
    const [run] = await tx.select().from(hrTransferRuns).where(and(eq(hrTransferRuns.scope, "datos"), ne(hrTransferRuns.status, "running")))
      .orderBy(desc(hrTransferRuns.startedAt)).limit(1)
    if (run?.id !== runId || run.status !== "blocked") throw new HrError(STALE_RUN, "conflict")
    if (!BLOCK_MESSAGES[run.blockReason as TransferBlock].canAccept) {
      throw new HrError("Este bloqueo no se puede aceptar: hay que volver a leer Talana.", "conflict")
    }
    const accepted = await tx.update(hrTransferRuns).set({ blockAcceptedAt: new Date().toISOString(), blockAcceptedBy: actor.userId })
      .where(and(eq(hrTransferRuns.id, runId), isNull(hrTransferRuns.blockAcceptedAt))).returning({ id: hrTransferRuns.id })
    if (accepted.length === 0) throw new HrError("Ya lo aceptó otra persona.", "conflict")
    await recordAudit({
      userId: actor.userId, action: "status_change", entityType: "hr_transfer", entityId: runId,
      newState: { bloqueo: run.blockReason, aceptado: true },
    }, tx)
  })
}

const spanOf = (row: typeof hrAbsences.$inferSelect): AbsenceSpan => ({
  startsOn: row.startsOn, endsOn: row.endsOn, unit: row.unit as AbsenceSpan["unit"], halfDayPart: row.halfDayPart as AbsenceSpan["halfDayPart"],
  startTime: row.startTime, endTime: row.endTime,
})

/** Está aprobada en Talana y falta en Chome. Entra aprobada, y se descuenta de su saldo si el inicial no la traía. */
export async function bringAbsenceToChome(actor: HrActor, itemId: string): Promise<void> {
  requireTransferManager(actor)
  await db.transaction(async (tx) => {
    const item = await loadItem(tx, itemId)
    if (item.reasonCode !== "solo_en_talana" || !item.workerId || !item.externalId) throw new HrError("Esta ausencia ya está en Chome.", "conflict")
    if ((await lastCompletedRun(tx))?.id !== item.runId) throw new HrError(STALE_RUN, "conflict")
    const { workerId, externalId } = item
    const { ausencia: values, requestedAt, decidedAt } = item.detail as unknown as { ausencia: AbsenceValues } & Pick<MappedAbsence, "requestedAt" | "decidedAt">
    assertNotSelf(actor, workerId, OWN_ITEM_MESSAGE)
    const canSeeReserved = hrCan(actor, "rrhh:health:view")
    if (isReservedAbsence(values) && !canSeeReserved) throw new HrError(RESERVED_ITEM_MESSAGE, "forbidden")

    const [person] = await tx.select({ source: hrPeople.absencesSource }).from(hrPeople).where(eq(hrPeople.workerId, workerId)).for("update")
    if (person?.source !== "chome") throw new HrError("Las ausencias de esta persona todavía se registran en Talana.", "conflict")

    const rows = await tx.select().from(hrAbsences).where(and(
      eq(hrAbsences.workerId, workerId), inArray(hrAbsences.status, ["aprobada", "solicitada"]),
      lte(hrAbsences.startsOn, values.endsOn), gte(hrAbsences.endsOn, values.startsOn),
    ))
    const clash = rows.find((row) => absencesOverlap(spanOf(row), values))
    if (clash) {
      const kind = { type: clash.type as AbsenceType, legalKind: clash.legalKind as LegalKind | null, vacationBucket: clash.vacationBucket }
      const label = !canSeeReserved && isReservedAbsence(kind) ? "" : `${absenceLabel(kind)}, `
      throw new HrError(
        `Choca con otra ${clash.status === "aprobada" ? "aprobada" : "sin resolver"} en Chome: ${label}${absencePeriod(spanOf(clash))}. `
        + (clash.status === "aprobada" ? "Anula o acorta esa, o corrige la de Talana." : "Resuelve ésa primero."), "conflict",
      )
    }

    const now = new Date().toISOString()
    const [previous] = await tx.select().from(hrAbsences).where(eq(hrAbsences.externalId, externalId))
    if (previous && (previous.status === "aprobada" || previous.status === "solicitada")) throw new HrError("Esta ausencia ya está en Chome.", "conflict")
    // La que tenía ese número se anuló o se rechazó: queda como historia de Chome y lo suelta.
    if (previous) {
      await tx.update(hrAbsences).set({
        externalId: null, source: "chome", updatedAt: now, ...(previous.status === "rechazada" && { decisionReason: previous.decisionReason ?? "Rechazada en Talana" }),
      }).where(eq(hrAbsences.id, previous.id))
    }
    const id = `hrabs-${nanoid()}`
    // Si se había aprobado antes de fijar el saldo inicial, ya viene descontada ahí.
    const inOpening = isInOpening(await tx.select().from(hrVacationEntries).where(eq(hrVacationEntries.workerId, workerId)), { values, decidedAt })
    await tx.insert(hrAbsences).values({ id, workerId, source: "talana", externalId, ...values, requestedAt, decidedAt, inOpening, lastSeenRunId: item.runId })
    // Deja de ser una diferencia. No se explica: si algún día vuelve a estar sólo en Talana, tiene que verse.
    await tx.update(hrTransferItems).set({ outcome: "creado", reasonCode: null }).where(eq(hrTransferItems.id, item.id))
    const [worker] = await tx.select({ worksiteId: workers.worksiteId }).from(workers).where(eq(workers.id, workerId))
    await recordAudit({
      userId: actor.userId, action: "create", entityType: "hr_absence", entityId: id, worksiteId: worker!.worksiteId, reason: "Traída de Talana",
      newState: {
        status: values.status, startsOn: values.startsOn, endsOn: values.endsOn,
        ...(!isReservedAbsence(values) && { type: values.type, legalKind: values.legalKind }),
      },
    }, tx)
  })
}
