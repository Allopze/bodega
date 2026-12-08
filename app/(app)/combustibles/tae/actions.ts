"use server"

import { safeActionMessage } from "@/lib/action-error"

import { z } from "zod"
import { xlsxToBase64 } from "@/lib/reports/export-module/excel-builder"
import { and, desc, eq, ilike, inArray, isNull, or, sql } from "drizzle-orm"
import { isNetworkError } from "@/lib/network-error"
import { db } from "@/db"
import { fuelStorageLocations, fuelTaeEvidence, fuelTaeLoadingPoints, fuelTaePublicLinks, fuelTaeSubmissions, fuelVehicles } from "@/db/schema"
import { can, guardPermission, requirePermission } from "@/lib/auth/can"
import { canAccessWorksite, worksiteScopeSql } from "@/lib/auth/scope"
import { createTaePublicLink, revokeTaePublicLink, reviewTaeSubmission } from "@/lib/services/fuel-tae"
import { detectTaeAnomaliesInTx } from "@/lib/services/fuel-tae/anomalies"
import { reevaluateSealChainOfNextLoad } from "@/lib/services/fuel-tae/review"
import { retractSealMovements, restoreSealMovements } from "@/lib/combustibles/seal-history"
import { auditResetDecisions } from "@/lib/combustibles/projection-audit"
import { projectTaeSubmissions } from "@/lib/combustibles/control/projection"
import { projectWithStaleDecisions } from "@/lib/combustibles/control/stale-decisions"
import { LOADING_POINT_TYPE_LABELS } from "@/lib/combustibles/control/contracts"
import { taeMeterCorrectionSchema, taeReviewSchema } from "@/lib/validation/fuel-tae"
import { recordAudit, recordStatusChange } from "@/lib/audit"
import { logger } from "@/lib/logger"
import { isValidReason, REASON_MAX_LENGTH, REASON_MIN_LENGTH, reasonSchema } from "@/lib/validation/reason-thresholds"
import { nanoid } from "@/lib/id"
import { addExportMetadataSheet } from "@/lib/reports/export-metadata"
import { resolveExportFilterNames } from "@/lib/combustibles/export-filter-names"
import { taeStatusLabel, taeMeterSourceLabel } from "@/lib/combustibles/labels"
import { formatDateTime, todayInChile} from "@/lib/utils"
import { FUEL_PATHS } from "@/lib/combustibles/routes"
import { taeSourcesForOrigins } from "@/lib/combustibles/fuel-log"
import type { FuelLoadOriginSlug } from "@/lib/combustibles/fuel-log-shared"
import { revalidateFuel } from "@/lib/combustibles/revalidate"

const MAX_TAE_EXPORT_ROWS = 10_000

/**
 * Validar una carga que está bien no pide explicación: «Confirmar sólo lo que no se
 * deshace». Observar y anular sí piden motivo (el esquema compartido pide 4 o más).
 */
const reviewActionSchema = taeReviewSchema
  .extend({ reviewNote: z.string().trim().max(1000).optional().default("") })
  .refine((value) => value.status === "validated" || value.reviewNote.length >= 4, { message: "Indica el motivo o resolución", path: ["reviewNote"] })

export async function createTaePublicLinkAction(input: { worksiteId: string; loadingPointId: string; label: string }) {
  const guard = await guardPermission("combustibles:tae_manage_config", FUEL_PATHS.ajustesPuntos)
  if (guard.error) return guard.error
  if (!canAccessWorksite(guard.session, input.worksiteId)) return { ok: false, message: "No tienes acceso a esta faena" }
  try {
    const link = await createTaePublicLink({
      worksiteId: input.worksiteId,
      loadingPointId: input.loadingPointId,
      label: input.label.trim() || "Acceso TAE",
      createdBy: guard.session.user.id,
    })
    revalidateFuel()
    return { ok: true, data: link }
  } catch (error) {
    logger.error("[createTaePublicLinkAction]", error)
    const msg = error instanceof Error && isNetworkError(error) ? "Sin conexión al servidor. Verifica tu conexión a internet e inténtalo nuevamente." : safeActionMessage(error, "No se pudo generar el enlace")
    return { ok: false, message: msg }
  }
}

export async function revokeTaePublicLinkAction(id: string, reason: string) {
  const guard = await guardPermission("combustibles:tae_manage_config", FUEL_PATHS.ajustesPuntos)
  if (guard.error) return guard.error
  if (!isValidReason(reason)) return { ok: false, message: `Indica el motivo de la revocación (al menos ${REASON_MIN_LENGTH} caracteres)` }
  const link = await db.query.fuelTaePublicLinks.findFirst({ where: eq(fuelTaePublicLinks.id, id) })
  if (!link || !canAccessWorksite(guard.session, link.worksiteId)) return { ok: false, message: "Enlace no encontrado" }
  try {
    await revokeTaePublicLink(id, guard.session.user.id, reason)
  } catch (error) {
    logger.error("[revokeTaePublicLinkAction]", error)
    return { ok: false, message: safeActionMessage(error, "No se pudo revocar el enlace") }
  }
  revalidateFuel()
  return { ok: true, message: "Enlace revocado" }
}

export async function createTaeLoadingPointAction(input: { worksiteId: string; name: string; type: string; storageLocationId?: string | null }) {
  const guard = await guardPermission("combustibles:tae_manage_config", FUEL_PATHS.ajustesPuntos)
  if (guard.error) return guard.error
  if (!canAccessWorksite(guard.session, input.worksiteId)) return { ok: false, message: "No tienes acceso a esta faena" }
  const name = input.name.trim()
  if (name.length < 2) return { ok: false, message: "Indica el nombre del punto de carga" }
  // Los tipos salen del catálogo de etiquetas, el mismo que limita la tabla: un
  // tipo nuevo (bidón, estación con tarjeta) solo se agrega en un lugar.
  if (!Object.hasOwn(LOADING_POINT_TYPE_LABELS, input.type)) return { ok: false, message: "Tipo de punto inválido" }
  try {
    await db.transaction(async (tx) => {
      // Mismo contrato que al reasignar la vasija: sin esto, el alta enlazaba un
      // punto con la estanque de otra faena y el saldo se descontaba allá.
      if (input.storageLocationId) {
        const [location] = await tx
          .select({ worksiteId: fuelStorageLocations.worksiteId, isActive: fuelStorageLocations.isActive })
          .from(fuelStorageLocations).where(eq(fuelStorageLocations.id, input.storageLocationId)).limit(1)
        if (!location || location.worksiteId !== input.worksiteId || !location.isActive) {
          throw new Error("La vasija no pertenece a la misma faena o está inactiva")
        }
      }
      await tx.insert(fuelTaeLoadingPoints).values({ id: nanoid(), worksiteId: input.worksiteId, name, type: input.type, storageLocationId: input.storageLocationId || null })
    })
    revalidateFuel()
    return { ok: true, message: "Punto de carga creado" }
  } catch (error) {
    // El motivo real importa: antes cualquier fallo se reportaba como nombre
    // duplicado, incluida la vasija de otra faena.
    if (error instanceof Error && error.message.startsWith("La vasija")) return { ok: false, message: error.message }
    return { ok: false, message: "No se pudo crear el punto. Revisa que no exista otro con ese nombre." }
  }
}

/** Enlaza (o desvincula) un punto de carga con la vasija de la que reparte.
 *  Sin este enlace, lo que la PWA entrega no se descuenta del saldo de ninguna
 *  vasija concreta: `getFuelStorageBalances` sólo cuenta puntos enlazados. */
export async function setTaeLoadingPointStorageAction(id: string, storageLocationId: string | null) {
  const guard = await guardPermission("combustibles:tae_manage_config", FUEL_PATHS.ajustesPuntos)
  if (guard.error) return guard.error
  const point = await db.query.fuelTaeLoadingPoints.findFirst({ where: eq(fuelTaeLoadingPoints.id, id) })
  if (!point || !canAccessWorksite(guard.session, point.worksiteId)) return { ok: false, message: "Punto de carga no encontrado" }
  if (storageLocationId) {
    const location = await db.query.fuelStorageLocations.findFirst({ where: eq(fuelStorageLocations.id, storageLocationId) })
    if (!location || location.worksiteId !== point.worksiteId || !location.isActive) {
      return { ok: false, message: "La vasija no pertenece a la misma faena o está inactiva" }
    }
  }
  await db.update(fuelTaeLoadingPoints).set({ storageLocationId, updatedAt: new Date().toISOString() }).where(eq(fuelTaeLoadingPoints.id, id))
  await recordAudit({ userId: guard.session.user.id, userEmail: guard.session.user.email ?? undefined, action: "update", entityType: "fuel_tae_loading_point", entityId: id, oldState: { storageLocationId: point.storageLocationId }, newState: { storageLocationId } })
  revalidateFuel()
  return { ok: true, message: storageLocationId ? "Vasija asignada" : "Vasija desvinculada" }
}

/**
 * Renombra un punto de carga (UIUX-211). Antes sólo se podía crear: un nombre
 * mal escrito («Surtidor principa») quedaba para siempre y el operador lo veía
 * así en su QR. El nombre es único por faena, igual que en el alta.
 */
export async function renameTaeLoadingPointAction(input: { id: string; name: string }) {
  const guard = await guardPermission("combustibles:tae_manage_config", FUEL_PATHS.ajustesPuntos)
  if (guard.error) return guard.error
  const point = await db.query.fuelTaeLoadingPoints.findFirst({ where: eq(fuelTaeLoadingPoints.id, input.id) })
  if (!point || !canAccessWorksite(guard.session, point.worksiteId)) return { ok: false, message: "Punto de carga no encontrado" }
  const name = input.name.trim()
  if (name.length < 2) return { ok: false, message: "Indica el nombre del punto de carga", fieldErrors: { name: ["Indica el nombre del punto de carga"] } }
  if (name === point.name) return { ok: true, message: "Sin cambios" }
  const duplicate = await db.query.fuelTaeLoadingPoints.findFirst({ where: and(eq(fuelTaeLoadingPoints.worksiteId, point.worksiteId), eq(fuelTaeLoadingPoints.name, name)) })
  if (duplicate) return { ok: false, message: "Ya hay un punto de carga con ese nombre en la faena", fieldErrors: { name: ["Ya hay un punto de carga con ese nombre en la faena"] } }
  try {
    // El cambio y su auditoría van juntos: antes la bitácora se escribía fuera de
    // la transacción y un fallo ahí dejaba el nombre cambiado sin rastro.
    await db.transaction(async (tx) => {
      await tx.update(fuelTaeLoadingPoints).set({ name, updatedAt: new Date().toISOString() }).where(eq(fuelTaeLoadingPoints.id, input.id))
      await recordAudit({
        userId: guard.session.user.id, userEmail: guard.session.user.email ?? undefined,
        action: "update", entityType: "fuel_tae_loading_point", entityId: input.id,
        oldState: { name: point.name }, newState: { name }, worksiteId: point.worksiteId,
      }, tx)
    })
    revalidateFuel()
    return { ok: true, message: "Nombre actualizado" }
  } catch (error) {
    logger.error("[renameTaeLoadingPointAction]", error)
    return { ok: false, message: "No se pudo renombrar el punto. Revisa que no exista otro con ese nombre." }
  }
}

/**
 * Desactivar exige motivo: revoca los QR al instante y no se deshace (un QR
 * revocado no vuelve). Reactivar no revoca ni reactiva nada, así que el motivo
 * es opcional, y el diálogo no lo pide: con la regla anterior —motivo siempre—
 * reactivar un punto fallaba siempre con «Indica el motivo».
 */
const loadingPointActiveSchema = z.object({
  id: z.string().trim().min(1, "Punto de carga no encontrado"),
  isActive: z.boolean({ error: "Estado del punto inválido" }),
  reason: z.string().trim().max(REASON_MAX_LENGTH, `El motivo no puede superar ${REASON_MAX_LENGTH} caracteres`).default(""),
}).superRefine((value, ctx) => {
  if (value.isActive) return
  const reason = reasonSchema("por qué se desactiva el punto de carga").safeParse(value.reason)
  if (!reason.success) ctx.addIssue({ code: "custom", path: ["reason"], message: reason.error.issues[0]?.message ?? `Indica el motivo (al menos ${REASON_MIN_LENGTH} caracteres)` })
})

/**
 * Desactiva (o reactiva) un punto de carga y revoca sus QR vigentes al
 * desactivarlo (UIUX-211). La tabla ya pintaba «Inactivo» sin ninguna forma de
 * llegar a ese estado, y un QR vigente de un punto retirado seguiría abriendo el
 * formulario de un surtidor que ya no existe.
 *
 * Revocar los QR es deliberado y no se relaja: una carga guardada sin señal en
 * un teléfono con ese QR se rechaza al enviarse (M8). El diálogo lo advierte.
 */
export async function setTaeLoadingPointActiveAction(input: { id: string; isActive: boolean; reason?: string }) {
  const guard = await guardPermission("combustibles:tae_manage_config", FUEL_PATHS.ajustesPuntos)
  if (guard.error) return guard.error
  const parsed = loadingPointActiveSchema.safeParse(input)
  if (!parsed.success) return { ok: false, message: parsed.error.issues[0]?.message ?? "Datos inválidos" }
  const { id, isActive, reason } = parsed.data
  const point = await db.query.fuelTaeLoadingPoints.findFirst({ where: eq(fuelTaeLoadingPoints.id, id) })
  if (!point || !canAccessWorksite(guard.session, point.worksiteId)) return { ok: false, message: "Punto de carga no encontrado" }
  try {
    const revoked = await db.transaction(async (tx) => {
      await tx.update(fuelTaeLoadingPoints).set({ isActive, updatedAt: new Date().toISOString() }).where(eq(fuelTaeLoadingPoints.id, id))
      await recordAudit({
        userId: guard.session.user.id, userEmail: guard.session.user.email ?? undefined,
        action: "update", entityType: "fuel_tae_loading_point", entityId: id,
        oldState: { isActive: point.isActive }, newState: { isActive },
        reason: reason || undefined, worksiteId: point.worksiteId,
      }, tx)
      if (isActive) return 0
      const links = await tx.update(fuelTaePublicLinks)
        .set({ revokedAt: new Date().toISOString() })
        .where(and(eq(fuelTaePublicLinks.loadingPointId, id), isNull(fuelTaePublicLinks.revokedAt)))
        .returning({ id: fuelTaePublicLinks.id })
      return links.length
    })
    revalidateFuel()
    if (isActive) return { ok: true, message: "Punto de carga reactivado" }
    return { ok: true, message: revoked > 0 ? `Punto de carga desactivado. Se revocaron ${revoked} enlace${revoked === 1 ? "" : "s"} QR.` : "Punto de carga desactivado" }
  } catch (error) {
    logger.error("[setTaeLoadingPointActiveAction]", error)
    return { ok: false, message: "No se pudo cambiar el estado del punto de carga" }
  }
}

export async function reviewTaeSubmissionAction(input: { id: string; expectedStatus: "submitted" | "observed" | "validated" | "voided"; status: "observed" | "validated" | "voided"; reviewNote?: string }) {
  const guard = await guardPermission("combustibles:tae_review", FUEL_PATHS.cargas)
  if (guard.error) return guard.error
  const parsed = reviewActionSchema.safeParse(input)
  if (!parsed.success) return { ok: false, message: parsed.error.issues[0]?.message ?? "Datos inválidos" }
  const submission = await db.query.fuelTaeSubmissions.findFirst({ where: eq(fuelTaeSubmissions.id, parsed.data.id) })
  if (!submission || !canAccessWorksite(guard.session, submission.worksiteId)) return { ok: false, message: "Carga no encontrada" }
  try {
    await reviewTaeSubmission({ ...parsed.data, reviewNote: parsed.data.reviewNote || null, userId: guard.session.user.id })
    revalidateFuel()
    const message = parsed.data.status === "validated" ? "Carga validada" : parsed.data.status === "observed" ? "Carga con observación" : "Carga anulada"
    return { ok: true, message }
  } catch (error) {
    logger.error("[reviewTaeSubmissionAction]", error)
    const msg = error instanceof Error && isNetworkError(error) ? "Sin conexión al servidor. Verifica tu conexión a internet e inténtalo nuevamente." : safeActionMessage(error, "No se pudo actualizar la carga")
    return { ok: false, message: msg }
  }
}

export async function updateTaeMeterReadingAction(input: {
  id: string
  expectedStatus: "submitted" | "observed" | "validated" | "voided"
  meterReading: number
  meterType: "odometer" | "hour_meter"
  reason: string
  /** Cambio de tablero o de equipo: la lectura inicia una serie nueva. */
  meterReset?: boolean
}) {
  const guard = await guardPermission("combustibles:tae_review", FUEL_PATHS.cargas)
  if (guard.error) return guard.error
  const parsed = taeMeterCorrectionSchema.safeParse(input)
  if (!parsed.success) return { ok: false, message: parsed.error.issues[0]?.message ?? "Datos inválidos" }
  const submission = await db.query.fuelTaeSubmissions.findFirst({ where: eq(fuelTaeSubmissions.id, parsed.data.id) })
  if (!submission || !canAccessWorksite(guard.session, submission.worksiteId)) return { ok: false, message: "Carga no encontrada" }
  if (submission.status !== parsed.data.expectedStatus) return { ok: false, message: "La carga cambió mientras la editabas. Actualiza la página e inténtalo nuevamente." }
  if (submission.status === "voided") return { ok: false, message: "Una carga anulada no admite correcciones" }
  // El tipo de medidor lo fija el equipo (igual que en el alta): corregirlo a mano
  // mezclaría odómetro y horómetro en una misma serie y dejaría mal el rendimiento.
  const vehicle = submission.vehicleId
    ? await db.query.fuelVehicles.findFirst({ where: eq(fuelVehicles.id, submission.vehicleId), columns: { meterType: true } })
    : null
  const expectedMeterType = vehicle && vehicle.meterType !== "none" ? vehicle.meterType : submission.meterType
  if (parsed.data.meterType !== expectedMeterType) {
    return { ok: false, message: `El tipo de lectura debe ser ${expectedMeterType === "hour_meter" ? "horómetro" : "odómetro"}, el que tiene el equipo.` }
  }
  const now = new Date().toISOString()
  const nextStatus = submission.status === "validated" ? "observed" : submission.status
  try {
    await db.transaction(async (tx) => {
      const updated = await tx.update(fuelTaeSubmissions).set({
        meterReading: parsed.data.meterReading,
        meterReadingSource: "manual",
        meterType: parsed.data.meterType,
        // Contrato con la proyección: `raw_row.meterReset === true` marca esta carga
        // como inicio de serie (`fuel_equipment_loads.meter_reset`). Se guarda en el
        // jsonb porque la tabla no tiene columna propia; el motivo queda aquí y en
        // la auditoría. Una corrección posterior sin la marca la retira.
        rawRow: sql`(case when jsonb_typeof(${fuelTaeSubmissions.rawRow}) = 'object' then ${fuelTaeSubmissions.rawRow} else '{}'::jsonb end) ${
          parsed.data.meterReset
            ? sql`|| ${JSON.stringify({ meterReset: true, meterResetReason: parsed.data.reason, meterResetBy: guard.session.user.id, meterResetAt: now })}::jsonb`
            : sql`- 'meterReset' - 'meterResetReason' - 'meterResetBy' - 'meterResetAt'`
        }`,
        status: nextStatus,
        reviewNote: submission.status === "validated" ? `Lectura corregida: ${parsed.data.reason}` : submission.reviewNote,
        reviewedBy: submission.status === "validated" ? guard.session.user.id : submission.reviewedBy,
        reviewedAt: submission.status === "validated" ? now : submission.reviewedAt,
        updatedAt: now,
      }).where(and(eq(fuelTaeSubmissions.id, parsed.data.id), eq(fuelTaeSubmissions.status, parsed.data.expectedStatus))).returning({ id: fuelTaeSubmissions.id })
      if (updated.length === 0) throw new Error("La carga cambió mientras la editabas. Actualiza la página e inténtalo nuevamente.")
      await recordAudit({
        userId: guard.session.user.id,
        action: "update",
        entityType: "fuel_tae_submission",
        entityId: parsed.data.id,
        oldState: { meterReading: submission.meterReading, meterType: submission.meterType, meterReadingSource: submission.meterReadingSource, ocrSuggestedReading: submission.ocrSuggestedReading, status: submission.status },
        newState: { meterReading: parsed.data.meterReading, meterType: parsed.data.meterType, meterReadingSource: "manual", meterReset: parsed.data.meterReset, status: nextStatus },
        reason: parsed.data.meterReset ? `Cambio de tablero o de equipo (inicia serie nueva): ${parsed.data.reason}` : parsed.data.reason,
        worksiteId: submission.worksiteId,
      }, tx)
      if (nextStatus !== submission.status) {
        await recordStatusChange({ entityType: "fuel_tae_submission", entityId: parsed.data.id, fromStatus: submission.status, toStatus: nextStatus, changedBy: guard.session.user.id, reason: parsed.data.reason }, tx)
      }
      /*
       * Auditoría 2026-11-05 (5.5): la corrección cambia la lectura y puede
       * degradar la carga a `observed`, pero no llamaba al detector de
       * anomalías: un caso que la corrección debía abrir o cerrar quedaba
       * intacto. Se evalúa con la lectura ya corregida.
       */
      await detectTaeAnomaliesInTx(
        { ...submission, meterReading: parsed.data.meterReading, meterType: parsed.data.meterType, status: nextStatus },
        tx,
        guard.session.user.id,
        nextStatus,
      )
      /*
       * 2.7/5.4: los movimientos de sello siguen al estado de la carga. Si la
       * corrección la devuelve a `observed`, sus sellos dejan de contar (se
       * marcan, no se borran); si sigue validada, se reactivan.
       */
      const wasValidated = submission.status === "validated"
      const sealMovements = wasValidated
        ? await restoreSealMovements(tx, [parsed.data.id])
        : await retractSealMovements(tx, [parsed.data.id], { userId: guard.session.user.id, reason: `Lectura corregida: ${parsed.data.reason}`, now })
      for (const movementId of sealMovements) {
        await recordAudit({
          userId: guard.session.user.id,
          action: "update",
          entityType: "fuel_seal_movement",
          entityId: movementId,
          oldState: { revertedAt: wasValidated ? now : null },
          newState: { revertedAt: wasValidated ? null : now, status: nextStatus },
          reason: wasValidated
            ? "La lectura corregida mantiene la carga validada: el movimiento de sello se reactiva"
            : "La lectura corregida devolvió la carga a observada: el movimiento de sello se retracta",
          worksiteId: submission.worksiteId,
        }, tx)
      }
      // La serie de la carga sigue a la lectura corregida (y a la marca de reinicio).
      //
      // Hallazgo 3.1 (carril A): la corrección cambia la serie, así que las
      // decisiones ya tomadas sobre cargas posteriores se reabren si su base
      // cambió — con su auditoría. `projectWithStaleDecisions` toma la foto antes
      // del trabajo y reinicia después, en la misma transacción.
      await projectWithStaleDecisions(
        tx,
        submission.vehicleId,
        submission.loadedAt,
        { userId: guard.session.user.id, userEmail: guard.session.user.email ?? undefined },
        async () => {
          const projection = await projectTaeSubmissions(tx, [parsed.data.id])
          await auditResetDecisions(tx, projection.resetLoadIds, { userId: guard.session.user.id }, submission.worksiteId)
        },
      )
      // 5.4: la «carga anterior» de la siguiente no cambió, pero su lectura sí
      // puede haber cambiado de serie; la cadena de sellos se recalcula con la
      // carga anterior real (idempotente si nada cambió).
      if (submission.vehicleId) {
        await reevaluateSealChainOfNextLoad(tx, {
          vehicleId: submission.vehicleId,
          afterLoadedAt: submission.loadedAt,
          actorId: guard.session.user.id,
          reason: `Se corrigió la lectura de la carga ${submission.loadedAt}: se reevaluó la cadena de sellos de la siguiente`,
        })
      }
    })
  } catch (error) {
    logger.error("[updateTaeMeterReadingAction]", error)
    const msg = error instanceof Error && isNetworkError(error) ? "Sin conexión al servidor. Verifica tu conexión a internet e inténtalo nuevamente." : safeActionMessage(error, "No se pudo corregir la lectura")
    return { ok: false, message: msg }
  }
  revalidateFuel()
  return { ok: true, message: nextStatus === "observed" && submission.status === "validated" ? "Lectura actualizada; la carga volvió a observada" : "Lectura actualizada" }
}

export type TaeExportFilters = { q?: string; from?: string; to?: string; worksiteId?: string; loadingPointId?: string; status?: string; seal?: string; evidence?: string; origins?: FuelLoadOriginSlug[] }

export async function exportTaeSubmissionsXlsxAction(filters: TaeExportFilters = {}) {
  let session
  try { session = await requirePermission("combustibles:tae_export", FUEL_PATHS.cargas) }
  catch { return { ok: false as const, message: "Sin permisos" } }
  // P-01: nombres de conductor y supervisor solo con `view_personal`. Sin él ni
  // se exportan ni se pueden sondear buscando por nombre en `q`.
  const canSeePersonal = can(session, "combustibles:view_personal")
  const status = ["submitted", "observed", "validated", "voided"].includes(filters.status ?? "") ? filters.status : undefined
  const q = filters.q?.trim().slice(0, 120)
  const where = and(
    worksiteScopeSql(session, fuelTaeSubmissions.worksiteId),
    filters.worksiteId ? eq(fuelTaeSubmissions.worksiteId, filters.worksiteId) : undefined,
    filters.loadingPointId ? eq(fuelTaeSubmissions.loadingPointId, filters.loadingPointId) : undefined,
    status ? eq(fuelTaeSubmissions.status, status) : undefined,
    // 6.5: el Excel debe respetar «Cómo llegó». Las filas TAE sólo pertenecen a
    // los orígenes de terreno; si el filtro no incluye ninguno, no se exporta
    // ninguna (la lista tampoco las muestra).
    filters.origins?.length ? inArray(fuelTaeSubmissions.source, taeSourcesForOrigins(filters.origins)) : undefined,
    filters.seal === "missing" ? sql`(${fuelTaeSubmissions.removedSealNumber} is null or btrim(${fuelTaeSubmissions.removedSealNumber}) = '' or ${fuelTaeSubmissions.installedSealNumber} is null or btrim(${fuelTaeSubmissions.installedSealNumber}) = '')` : undefined,
    // Una carga registrada después (fecha pasada) tiene las fotos opcionales: «sin fotos» no es un defecto en ella.
    filters.evidence === "missing" ? sql`(${fuelTaeSubmissions.loadedAtSource} <> 'backdated' and (select count(distinct ${fuelTaeEvidence.kind}) from ${fuelTaeEvidence} where ${fuelTaeEvidence.submissionId} = ${fuelTaeSubmissions.id}) < 4)` : undefined,
    /^\d{4}-\d{2}-\d{2}$/.test(filters.from ?? "") ? sql`(${fuelTaeSubmissions.loadedAt} at time zone 'America/Santiago')::date >= ${filters.from}::date` : undefined,
    /^\d{4}-\d{2}-\d{2}$/.test(filters.to ?? "") ? sql`(${fuelTaeSubmissions.loadedAt} at time zone 'America/Santiago')::date <= ${filters.to}::date` : undefined,
    q ? or(
      ilike(fuelTaeSubmissions.equipmentCodeSnapshot, `%${q}%`),
      ilike(fuelTaeSubmissions.plateSnapshot, `%${q}%`),
      ...(canSeePersonal ? [ilike(fuelTaeSubmissions.supervisorNameSnapshot, `%${q}%`), ilike(fuelTaeSubmissions.driverNameSnapshot, `%${q}%`)] : []),
    ) : undefined,
  )
  const rows = await db.query.fuelTaeSubmissions.findMany({
    where,
    with: { worksite: { columns: { name: true } }, loadingPoint: { columns: { name: true } } },
    orderBy: [desc(fuelTaeSubmissions.loadedAt)],
    limit: MAX_TAE_EXPORT_ROWS + 1,
  })
  const truncated = rows.length > MAX_TAE_EXPORT_ROWS
  const exportRows = truncated ? rows.slice(0, MAX_TAE_EXPORT_ROWS) : rows
  const ExcelJS = await import("exceljs")
  const wb = new ExcelJS.Workbook()
  const ws = wb.addWorksheet("Cargas en terreno")
  ws.columns = [
    { header: "Fecha carga", key: "loadedAt", width: 20 },
    { header: "Faena", key: "worksite", width: 20 },
    { header: "Punto de carga", key: "loadingPoint", width: 22 },
    { header: "Equipo", key: "equipment", width: 12 },
    { header: "Patente", key: "plate", width: 12 },
    ...(canSeePersonal ? [
      { header: "Supervisor / líder", key: "supervisor", width: 22 },
      { header: "Conductor", key: "driver", width: 22 },
    ] : []),
    { header: "Tipo medidor", key: "meterType", width: 14 },
    { header: "Lectura", key: "meterReading", width: 12 },
    { header: "Fuente lectura", key: "meterReadingSource", width: 14 },
    { header: "Litros", key: "liters", width: 12 },
    { header: "Sello retirado", key: "removedSeal", width: 14 },
    { header: "Sello instalado", key: "installedSeal", width: 14 },
    { header: "Identidad manual", key: "manualIdentity", width: 16 },
    { header: "Estado", key: "status", width: 12 },
    { header: "Observaciones", key: "notes", width: 30 },
  ]
  ws.getRow(1).font = { bold: true, color: { argb: "FFFFFFFF" } }
  ws.getRow(1).fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FF2563EB" } }
  for (const row of exportRows) {
    ws.addRow({
      loadedAt: formatDateTime(row.loadedAt),
      worksite: row.worksite?.name ?? "",
      loadingPoint: row.loadingPoint?.name ?? "",
      equipment: row.equipmentCodeSnapshot,
      plate: row.plateSnapshot ?? "",
      ...(canSeePersonal ? { supervisor: row.supervisorNameSnapshot, driver: row.driverNameSnapshot } : {}),
      meterType: row.meterType === "hour_meter" ? "Horómetro" : "Odómetro",
      meterReading: row.meterReading ?? "",
      meterReadingSource: taeMeterSourceLabel(row.meterReadingSource),
      liters: row.liters,
      removedSeal: row.removedSealNumber ?? "",
      installedSeal: row.installedSealNumber ?? "",
      manualIdentity: row.manualIdentity ? "Sí" : "No",
      status: taeStatusLabel(row.status),
      notes: row.notes ?? "",
    })
  }
  ws.getColumn("liters").numFmt = "#,##0.000"
  ws.views = [{ state: "frozen", ySplit: 1 }]
  const names = await resolveExportFilterNames({ worksiteId: filters.worksiteId, loadingPointId: filters.loadingPointId })
  await addExportMetadataSheet(wb, session, {
    filters: {
      Búsqueda: q || undefined,
      Faena: filters.worksiteId ? (names.worksiteId ?? filters.worksiteId) : undefined,
      "Punto de carga": filters.loadingPointId ? (names.loadingPointId ?? filters.loadingPointId) : undefined,
      Estado: status ? taeStatusLabel(status) : undefined,
      "Cómo llegó": filters.origins?.length ? filters.origins.join(", ") : undefined,
      Sello: filters.seal === "missing" ? "Sello incompleto" : undefined,
      Fotos: filters.evidence === "missing" ? "Le faltan fotos" : undefined,
    },
    rowCount: exportRows.length,
    from: filters.from,
    to: filters.to,
  })
  const base64 = await xlsxToBase64(wb)
  await recordAudit({
    userId: session.user.id, userEmail: session.user.email ?? undefined, action: "export",
    entityType: "fuel_tae_export", entityId: nanoid(),
    newState: { rowCount: exportRows.length, truncated, filters: filters as Record<string, unknown> },
  })
  return {
    ok: true as const,
    data: {
      base64,
      filename: `cargas_en_terreno_${todayInChile()}.xlsx`,
      truncated,
      rowLimit: MAX_TAE_EXPORT_ROWS,
    },
  }
}

// ponytail: replaceEvidenceAction (reemplazo de evidencia TAE) se borró aquí
// — sin llamadores en todo el repo, y recibía metadatos de archivo (ruta,
// MIME, SHA-256) crudos del cliente sin recibir ni validar el archivo real.
// Si se necesita, reconstruir sobre el patrón de app/api/tae/submit/route.ts
// (recibe el File, valida con validateFileBuffer, escribe con writeBuffer y
// recalcula el SHA-256 en el servidor) — no revivir la firma anterior.
