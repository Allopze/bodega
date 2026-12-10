/**
 * lib/services/prevention-lifting.ts
 *
 * Izaje de la Tanda 3 del plan normativo (CTL-01): plan de izaje del permiso,
 * catálogo de accesorios con su certificado y la compuerta de habilitación.
 * `assertLiftingPlanReady` la llama la línea de permisos (3-B) al habilitar un
 * permiso de categoría `izaje`; este servicio no llama al de permisos.
 *
 * Fuera de la minería el plan de izaje es [MANDANTE]/[BP]: no se cita una ley
 * general que lo exija (art. 184 CT y art. 10 DS 44 son el deber de fondo).
 */

import { and, asc, desc, eq, inArray, isNull, ne, sql } from "drizzle-orm"
import { db, type DB, type Tx } from "@/db"
import {
  fleetVehicleDocuments,
  fuelVehicles,
  preventionLiftingAccessories,
  preventionLiftingAccessoryInspections,
  preventionLiftingPlanAccessories,
  preventionLiftingPlans,
  preventionPermitTypes,
  preventionWorkPermits,
  users,
  workers,
  worksites,
  type PreventionLiftingAccessory,
  type PreventionLiftingPlan,
} from "@/db/schema"
import { worksiteScopeSqlFor, type WorksiteScope } from "@/lib/auth/scope"
import { recordModuleHistory } from "@/lib/audit"
import { nanoid } from "@/lib/id"
import { PERMIT_STATUS_LABELS } from "@/lib/prevention/permits"
import { claimPreventionEvidenceUpload } from "@/lib/services/prevention-evidence-upload"
import {
  LIFTING_PLAN_EDITABLE_PERMIT_STATUSES,
  computeLiftingGaps,
  liftingAccessoryBlockReason,
  liftingUtilizationPct,
} from "@/lib/prevention/lifting"
import {
  liftingAccessoryInspectionSchema,
  liftingAccessoryRetireSchema,
  liftingAccessorySchema,
  liftingCertificateRenewalSchema,
  liftingPlanSchema,
  type LiftingAccessoryInput,
  type LiftingAccessoryInspectionInput,
  type LiftingCertificateRenewalInput,
  type LiftingPlanInput,
} from "@/lib/validation/prevention-lifting"
import { expiryState } from "@/lib/expiry"
import { todayInChile } from "@/lib/utils"

type Client = DB | Tx

export { liftingUtilizationPct }

export const LIFTING_MANAGE_PERMISSION = "prevention:lifting:manage"
export const CRANE_CERTIFICATION_DOCUMENT_TYPE = "Certificación de grúa"

export interface LiftingAccess {
  userId: string
  scope: WorksiteScope
  permissions: readonly string[]
}

const NOT_ALLOWED = "No tienes permiso para administrar el izaje en esa faena."
const PERMIT_NOT_FOUND = "Permiso de trabajo no encontrado o fuera de alcance."
const ACCESSORY_NOT_FOUND = "Accesorio de izaje no encontrado o fuera de alcance."

export class LiftingPlanIncompleteError extends Error {
  constructor(public readonly gaps: string[]) {
    super(`El permiso de izaje no se puede habilitar: ${gaps.join("; ")}.`)
    this.name = "LiftingPlanIncompleteError"
  }
}

function scopeAllows(scope: WorksiteScope, worksiteId: string | null) {
  if (scope.mode === "all") return true
  return worksiteId !== null && scope.mode === "some" && scope.ids.includes(worksiteId)
}

function requireManage(access: LiftingAccess, worksiteId: string | null) {
  if (!access.permissions.includes(LIFTING_MANAGE_PERMISSION) || !scopeAllows(access.scope, worksiteId)) {
    throw new Error(NOT_ALLOWED)
  }
}

function serviceScope(scope: WorksiteScope): string[] | "all" {
  return scope.mode === "all" ? "all" : scope.ids
}

/* ── Plan y compuerta ──────────────────────────────────────────────────── */

export async function getLiftingPlanForPermit(
  permitId: string,
  client: Client = db,
  /** T3-4: `FOR UPDATE` sobre el plan; sólo tiene sentido dentro de una transacción. */
  options: { lock?: boolean } = {},
): Promise<PreventionLiftingPlan | null> {
  const query = client.select().from(preventionLiftingPlans).where(eq(preventionLiftingPlans.permitId, permitId)).limit(1)
  const [row] = await (options.lock ? query.for("update") : query)
  return row ?? null
}

/** Accesorios del plan, con su estado y certificado. */
export async function getLiftingPlanAccessories(
  planId: string,
  client: Client = db,
  /** T3-4: `FOR UPDATE` sobre los accesorios; sólo dentro de una transacción. */
  options: { lock?: boolean } = {},
): Promise<PreventionLiftingAccessory[]> {
  const query = client
    .select({ accessory: preventionLiftingAccessories })
    .from(preventionLiftingPlanAccessories)
    .innerJoin(preventionLiftingAccessories, eq(preventionLiftingAccessories.id, preventionLiftingPlanAccessories.accessoryId))
    .where(eq(preventionLiftingPlanAccessories.planId, planId))
    .orderBy(asc(preventionLiftingAccessories.identifier))
  const rows = await (options.lock ? query.for("update", { of: preventionLiftingAccessories }) : query)
  return rows.map((row) => row.accessory)
}

/**
 * Lo que falta para habilitar el permiso: plan inexistente, carga sobre el 100 %
 * de la tabla, sin operador o rigger, y accesorios del plan vencidos o no
 * operativos. Frases en minúscula y sin punto final.
 */
export async function getLiftingPlanGaps(
  permitId: string,
  client: Client = db,
  /**
   * T3-4: con `lock` el plan y sus accesorios se leen `FOR UPDATE`, de modo que
   * retirar o vencer un accesorio en paralelo espera a que termine la
   * habilitación (o la habilitación ve el cambio). Sólo con `client` = tx.
   */
  options: { lock?: boolean } = {},
): Promise<string[]> {
  const plan = await getLiftingPlanForPermit(permitId, client, options)
  const accessories = plan ? await getLiftingPlanAccessories(plan.id, client, options) : []
  // Sólo un equipo de la flota con fecha de certificación vencida bloquea; sin dato se verifica a mano.
  const crane = plan?.craneIdentifier ? await getCraneCertification(plan.craneIdentifier, client) : null
  return computeLiftingGaps({ plan, accessories, today: todayInChile(), craneCertificationExpiresOn: crane?.expiresOn ?? null })
}

/** Compuerta de habilitación. Lanza `LiftingPlanIncompleteError` con la lista de lo que falta. */
export async function assertLiftingPlanReady(
  permitId: string,
  client: Client = db,
  options: { lock?: boolean } = {},
): Promise<void> {
  const gaps = await getLiftingPlanGaps(permitId, client, options)
  if (gaps.length > 0) throw new LiftingPlanIncompleteError(gaps)
}

export interface CraneCertification {
  /** Equipo encontrado en la flota por patente o N° interno. */
  vehicleLabel: string | null
  /** Vencimiento del documento «Certificación de grúa» vigente; null si no hay documento o no trae fecha. */
  expiresOn: string | null
  hasDocument: boolean
}

/**
 * Certificación vigente del equipo de izaje: se busca por patente o N° interno
 * contra la flota. Devuelve `null` si el identificador no calza con ningún equipo
 * (el plan lo dice con texto y no inventa un resultado).
 */
export async function getCraneCertification(identifier: string | null, client: Client = db): Promise<CraneCertification | null> {
  const key = identifier?.trim().toLowerCase()
  if (!key) return null
  const [vehicle] = await client
    .select({ id: fuelVehicles.id, plate: fuelVehicles.plate, code: fuelVehicles.code })
    .from(fuelVehicles)
    .where(and(eq(fuelVehicles.isActive, true), sql`(lower(${fuelVehicles.plate}) = ${key} OR lower(coalesce(${fuelVehicles.code}, '')) = ${key})`))
    .limit(1)
  if (!vehicle) return null
  const [document] = await client
    .select({ expiresAt: fleetVehicleDocuments.expiresAt })
    .from(fleetVehicleDocuments)
    .where(and(
      eq(fleetVehicleDocuments.vehicleId, vehicle.id),
      eq(fleetVehicleDocuments.documentType, CRANE_CERTIFICATION_DOCUMENT_TYPE),
      eq(fleetVehicleDocuments.status, "current"),
      isNull(fleetVehicleDocuments.voidedAt),
    ))
    .orderBy(desc(fleetVehicleDocuments.expiresAt))
    .limit(1)
  return {
    vehicleLabel: vehicle.code ? `${vehicle.code} (${vehicle.plate})` : vehicle.plate,
    expiresOn: document?.expiresAt ?? null,
    hasDocument: Boolean(document),
  }
}

export interface LiftingWorkerOption { id: string; name: string; position: string | null }

/** Dotación activa de la faena: de ahí salen operador, rigger y señalero. */
export async function listLiftingWorkers(worksiteId: string, client: Client = db): Promise<LiftingWorkerOption[]> {
  const rows = await client
    .select({ id: workers.id, firstName: workers.firstName, lastName: workers.lastName, position: workers.position })
    .from(workers)
    .where(and(eq(workers.worksiteId, worksiteId), eq(workers.isActive, true)))
    .orderBy(asc(workers.lastName), asc(workers.firstName))
  return rows.map((row) => ({ id: row.id, name: `${row.firstName} ${row.lastName}`.trim(), position: row.position }))
}

/** Accesorios de la faena que se pueden elegir o ya están en el plan (los bloqueados salen marcados). */
export async function listLiftingAccessoriesForWorksite(worksiteId: string, client: Client = db): Promise<PreventionLiftingAccessory[]> {
  return client
    .select()
    .from(preventionLiftingAccessories)
    .where(and(eq(preventionLiftingAccessories.worksiteId, worksiteId), ne(preventionLiftingAccessories.status, "dado_de_baja")))
    .orderBy(asc(preventionLiftingAccessories.kind), asc(preventionLiftingAccessories.identifier))
}

export async function saveLiftingPlan(rawInput: LiftingPlanInput, access: LiftingAccess): Promise<{ planId: string; created: boolean; revertedToPending: boolean }> {
  const input = liftingPlanSchema.parse(rawInput)
  return db.transaction(async (tx) => {
    const [permit] = await tx
      .select({ id: preventionWorkPermits.id, code: preventionWorkPermits.code, worksiteId: preventionWorkPermits.worksiteId, status: preventionWorkPermits.status, category: preventionPermitTypes.category })
      .from(preventionWorkPermits)
      .innerJoin(preventionPermitTypes, eq(preventionPermitTypes.id, preventionWorkPermits.permitTypeId))
      .where(eq(preventionWorkPermits.id, input.permitId))
      .for("update", { of: preventionWorkPermits })
      .limit(1)
    if (!permit || !scopeAllows(access.scope, permit.worksiteId)) throw new Error(PERMIT_NOT_FOUND)
    requireManage(access, permit.worksiteId)
    if (permit.category !== "izaje") throw new Error("Este permiso no es de izaje: no lleva plan de izaje.")
    if (!LIFTING_PLAN_EDITABLE_PERMIT_STATUSES.includes(permit.status)) {
      const label = (PERMIT_STATUS_LABELS[permit.status] ?? permit.status).toLowerCase()
      throw new Error(`El permiso está ${label}: el plan de izaje queda en solo lectura.`)
    }

    // Operador, rigger y señalero: de la dotación activa de la faena del permiso.
    const peopleIds = [...new Set([input.operatorWorkerId, input.riggerWorkerId, input.signalerWorkerId].filter((value): value is string => Boolean(value)))]
    if (peopleIds.length > 0) {
      const found = await tx
        .select({ id: workers.id })
        .from(workers)
        .where(and(inArray(workers.id, peopleIds), eq(workers.worksiteId, permit.worksiteId), eq(workers.isActive, true)))
      if (found.length !== peopleIds.length) {
        throw new Error("El operador, el rigger y el señalero deben ser personas activas de la dotación de la faena del permiso.")
      }
    }

    const existing = await getLiftingPlanForPermit(permit.id, tx)
    const previousAccessoryIds = existing
      ? (await tx.select({ id: preventionLiftingPlanAccessories.accessoryId }).from(preventionLiftingPlanAccessories).where(eq(preventionLiftingPlanAccessories.planId, existing.id))).map((row) => row.id)
      : []

    // Accesorios: de la misma faena; uno nuevo debe estar apto hoy (uno ya elegido que
    // se venció después sigue en el plan, pero la compuerta lo marca como bloqueo).
    const accessoryIds = [...new Set(input.accessoryIds)]
    if (accessoryIds.length > 0) {
      const rows = await tx.select().from(preventionLiftingAccessories).where(inArray(preventionLiftingAccessories.id, accessoryIds))
      if (rows.length !== accessoryIds.length) throw new Error(ACCESSORY_NOT_FOUND)
      const today = todayInChile()
      for (const accessory of rows) {
        if (accessory.worksiteId !== permit.worksiteId) throw new Error(`El accesorio ${accessory.identifier} es de otra faena.`)
        const reason = liftingAccessoryBlockReason(accessory, today)
        if (reason && !previousAccessoryIds.includes(accessory.id)) {
          throw new Error(`El accesorio ${accessory.identifier} ${reason}: no se puede elegir.`)
        }
      }
    }

    const values = {
      craneDescription: input.craneDescription,
      craneIdentifier: input.craneIdentifier,
      loadWeightKg: input.loadWeightKg,
      riggingWeightKg: input.riggingWeightKg,
      radiusM: input.radiusM,
      configuration: input.configuration,
      chartCapacityKg: input.chartCapacityKg,
      maxWindKmh: input.maxWindKmh,
      hasAnemometer: input.hasAnemometer,
      powerLinesNearby: input.powerLinesNearby,
      powerLineClearanceM: input.powerLinesNearby ? input.powerLineClearanceM : null,
      operatorWorkerId: input.operatorWorkerId,
      riggerWorkerId: input.riggerWorkerId,
      signalerWorkerId: input.signalerWorkerId,
      notes: input.notes,
      updatedAt: new Date().toISOString(),
    }
    let planId: string
    if (existing) {
      planId = existing.id
      await tx.update(preventionLiftingPlans)
        .set({ ...values, version: sql`${preventionLiftingPlans.version} + 1` })
        .where(eq(preventionLiftingPlans.id, existing.id))
      await tx.delete(preventionLiftingPlanAccessories).where(eq(preventionLiftingPlanAccessories.planId, existing.id))
    } else {
      planId = nanoid()
      await tx.insert(preventionLiftingPlans).values({ id: planId, permitId: permit.id, createdByUserId: access.userId, ...values })
    }
    if (accessoryIds.length > 0) {
      await tx.insert(preventionLiftingPlanAccessories).values(accessoryIds.map((accessoryId) => ({ planId, accessoryId })))
    }

    // Un permiso ya aprobado cuyo plan cambia vuelve a pendiente de aprobación: quien lo
    // aprobó vio otro plan. (Un plan nuevo no puede estar en `approved`: se crea antes.)
    let revertedToPending = false
    if (existing && permit.status === "approved") {
      const now = new Date().toISOString()
      await tx.update(preventionWorkPermits).set({
        status: "pending_approval", approvedByUserId: null, approvedAt: null,
        version: sql`${preventionWorkPermits.version} + 1`, updatedAt: now,
      }).where(eq(preventionWorkPermits.id, permit.id))
      await recordModuleHistory(tx, {
        module: "permit", entityType: "permit", entityId: permit.id, worksiteId: permit.worksiteId, changeType: "status",
        reason: "El plan de izaje cambió después de la aprobación: el permiso vuelve a pendiente de aprobación.",
        beforeState: { status: "approved" }, afterState: { status: "pending_approval" },
        actorUserId: access.userId, extra: { fromStatus: "approved", toStatus: "pending_approval" },
      })
      revertedToPending = true
    }

    await recordModuleHistory(tx, {
      module: "prevention_lifting",
      entityType: "lifting_plan",
      entityId: planId,
      worksiteId: permit.worksiteId,
      changeType: existing ? "update" : "create",
      reason: existing ? "Plan de izaje actualizado." : "Plan de izaje creado.",
      beforeState: existing ?? undefined,
      afterState: { permitId: permit.id, permitCode: permit.code, ...values, accessoryIds },
      actorUserId: access.userId,
    })
    return { planId, created: !existing, revertedToPending }
  })
}

/* ── Accesorios ────────────────────────────────────────────────────────── */

export interface LiftingAccessoryRow extends PreventionLiftingAccessory {
  worksiteName: string | null
  lastInspection: { inspectedOn: string; result: string; inspectorName: string | null } | null
}

/** Catálogo de accesorios dentro del alcance de la persona; sin los dados de baja salvo que se pidan. */
export async function listLiftingAccessories(
  scope: WorksiteScope,
  options: { worksiteId?: string; includeRetired?: boolean } = {},
  client: Client = db,
): Promise<LiftingAccessoryRow[]> {
  const scopeClause = worksiteScopeSqlFor(serviceScope(scope), preventionLiftingAccessories.worksiteId, options.worksiteId)
  const conditions = [scopeClause, options.includeRetired ? undefined : ne(preventionLiftingAccessories.status, "dado_de_baja")]
  const rows = await client
    .select({ accessory: preventionLiftingAccessories, worksiteName: worksites.name })
    .from(preventionLiftingAccessories)
    .leftJoin(worksites, eq(worksites.id, preventionLiftingAccessories.worksiteId))
    .where(and(...conditions.filter((condition) => condition !== undefined)))
    .orderBy(asc(preventionLiftingAccessories.worksiteId), asc(preventionLiftingAccessories.kind), asc(preventionLiftingAccessories.identifier))
  if (rows.length === 0) return []
  const inspections = await client
    .select({
      accessoryId: preventionLiftingAccessoryInspections.accessoryId,
      inspectedOn: preventionLiftingAccessoryInspections.inspectedOn,
      result: preventionLiftingAccessoryInspections.result,
      inspectorName: users.name,
    })
    .from(preventionLiftingAccessoryInspections)
    .leftJoin(users, eq(users.id, preventionLiftingAccessoryInspections.inspectedByUserId))
    .where(inArray(preventionLiftingAccessoryInspections.accessoryId, rows.map((row) => row.accessory.id)))
    .orderBy(desc(preventionLiftingAccessoryInspections.inspectedOn), desc(preventionLiftingAccessoryInspections.createdAt))
  const latest = new Map<string, LiftingAccessoryRow["lastInspection"]>()
  for (const inspection of inspections) {
    if (!latest.has(inspection.accessoryId)) {
      latest.set(inspection.accessoryId, { inspectedOn: inspection.inspectedOn, result: inspection.result, inspectorName: inspection.inspectorName })
    }
  }
  return rows.map((row) => ({ ...row.accessory, worksiteName: row.worksiteName, lastInspection: latest.get(row.accessory.id) ?? null }))
}

/** Cuántos accesorios vigentes están vencidos o por vencer (30 días), para la alerta de la pantalla. */
export function summarizeAccessoryCertificates(rows: Pick<PreventionLiftingAccessory, "status" | "certificateExpiresOn">[], today: string) {
  let expired = 0
  let expiring = 0
  for (const row of rows) {
    if (row.status === "dado_de_baja") continue
    const state = expiryState(row.certificateExpiresOn, today, 30).state
    if (state === "vencido") expired += 1
    else if (state === "por_vencer") expiring += 1
  }
  return { expired, expiring }
}

export async function createLiftingAccessory(rawInput: LiftingAccessoryInput, access: LiftingAccess): Promise<{ id: string }> {
  const input = liftingAccessorySchema.parse(rawInput)
  requireManage(access, input.worksiteId)
  return db.transaction(async (tx) => {
    await claimPreventionEvidenceUpload(tx, { path: input.certificatePath, domain: "lifting", worksiteId: input.worksiteId, userId: access.userId })
    const id = nanoid()
    await tx.insert(preventionLiftingAccessories).values({
      id,
      worksiteId: input.worksiteId,
      kind: input.kind,
      identifier: input.identifier,
      description: input.description,
      workingLoadLimitKg: input.workingLoadLimitKg,
      certificatePath: input.certificatePath,
      certificateExpiresOn: input.certificateExpiresOn,
      status: "operativo",
      createdByUserId: access.userId,
    })
    await recordModuleHistory(tx, {
      module: "prevention_lifting", entityType: "lifting_accessory", entityId: id, worksiteId: input.worksiteId,
      changeType: "create", reason: "Accesorio de izaje registrado.",
      afterState: { kind: input.kind, identifier: input.identifier, workingLoadLimitKg: input.workingLoadLimitKg, certificateExpiresOn: input.certificateExpiresOn },
      actorUserId: access.userId,
    })
    return { id }
  })
}

async function loadAccessoryForUpdate(tx: Tx, accessoryId: string, access: LiftingAccess): Promise<PreventionLiftingAccessory> {
  const [accessory] = await tx.select().from(preventionLiftingAccessories).where(eq(preventionLiftingAccessories.id, accessoryId)).for("update").limit(1)
  if (!accessory || !scopeAllows(access.scope, accessory.worksiteId)) throw new Error(ACCESSORY_NOT_FOUND)
  requireManage(access, accessory.worksiteId)
  if (accessory.status === "dado_de_baja") throw new Error("El accesorio está dado de baja: ya no admite cambios.")
  return accessory
}

/** Reemplaza el certificado del accesorio (renovación). No cambia su estado: lo cambia una inspección. */
export async function renewLiftingCertificate(rawInput: LiftingCertificateRenewalInput, access: LiftingAccess): Promise<void> {
  const input = liftingCertificateRenewalSchema.parse(rawInput)
  await db.transaction(async (tx) => {
    const accessory = await loadAccessoryForUpdate(tx, input.accessoryId, access)
    if (!accessory.worksiteId) throw new Error(ACCESSORY_NOT_FOUND)
    await claimPreventionEvidenceUpload(tx, { path: input.certificatePath, domain: "lifting", worksiteId: accessory.worksiteId, userId: access.userId })
    await tx.update(preventionLiftingAccessories)
      .set({ certificatePath: input.certificatePath, certificateExpiresOn: input.certificateExpiresOn, updatedAt: new Date().toISOString() })
      .where(eq(preventionLiftingAccessories.id, accessory.id))
    await recordModuleHistory(tx, {
      module: "prevention_lifting", entityType: "lifting_accessory", entityId: accessory.id, worksiteId: accessory.worksiteId,
      changeType: "certificate_renewed", reason: "Certificado del accesorio renovado.",
      beforeState: { certificatePath: accessory.certificatePath, certificateExpiresOn: accessory.certificateExpiresOn },
      afterState: { certificatePath: input.certificatePath, certificateExpiresOn: input.certificateExpiresOn },
      actorUserId: access.userId,
    })
  })
}

/**
 * Inspección del accesorio. Rechazado lo deja fuera de servicio; observado lo
 * deja observado; conforme repone uno observado o fuera de servicio (la propia
 * inspección es el respaldo de la reposición, con su fecha y quién la hizo).
 */
export async function recordLiftingInspection(rawInput: LiftingAccessoryInspectionInput, access: LiftingAccess): Promise<{ status: string }> {
  const input = liftingAccessoryInspectionSchema.parse(rawInput)
  if (input.inspectedOn > todayInChile()) throw new Error("La fecha de la inspección no puede ser futura.")
  return db.transaction(async (tx) => {
    const accessory = await loadAccessoryForUpdate(tx, input.accessoryId, access)
    await tx.insert(preventionLiftingAccessoryInspections).values({
      id: nanoid(),
      accessoryId: accessory.id,
      inspectedOn: input.inspectedOn,
      result: input.result,
      notes: input.notes,
      inspectedByUserId: access.userId,
    })
    let status = accessory.status
    if (input.result === "rechazado") status = "fuera_de_servicio"
    else if (input.result === "observado" && accessory.status === "operativo") status = "observado"
    else if (input.result === "conforme" && (accessory.status === "observado" || accessory.status === "fuera_de_servicio")) status = "operativo"
    if (status !== accessory.status) {
      await tx.update(preventionLiftingAccessories).set({ status, updatedAt: new Date().toISOString() }).where(eq(preventionLiftingAccessories.id, accessory.id))
    }
    await recordModuleHistory(tx, {
      module: "prevention_lifting", entityType: "lifting_accessory", entityId: accessory.id, worksiteId: accessory.worksiteId,
      changeType: "inspection", reason: input.notes ?? "Inspección conforme.",
      beforeState: { status: accessory.status },
      afterState: { status, result: input.result, inspectedOn: input.inspectedOn },
      actorUserId: access.userId,
    })
    return { status }
  })
}

/** Baja definitiva (no se borra: queda en el historial y en los planes que lo usaron). */
export async function retireLiftingAccessory(rawInput: { accessoryId: string; reason: string }, access: LiftingAccess): Promise<void> {
  const input = liftingAccessoryRetireSchema.parse(rawInput)
  await db.transaction(async (tx) => {
    const accessory = await loadAccessoryForUpdate(tx, input.accessoryId, access)
    await tx.update(preventionLiftingAccessories).set({ status: "dado_de_baja", updatedAt: new Date().toISOString() }).where(eq(preventionLiftingAccessories.id, accessory.id))
    await recordModuleHistory(tx, {
      module: "prevention_lifting", entityType: "lifting_accessory", entityId: accessory.id, worksiteId: accessory.worksiteId,
      changeType: "retire", reason: input.reason,
      beforeState: { status: accessory.status }, afterState: { status: "dado_de_baja" },
      actorUserId: access.userId,
    })
  })
}

/** Accesorio que referencia este archivo de certificado, para servirlo sólo si es de uno registrado y de la faena de quien lo pide. */
export async function findAccessoryByCertificatePath(path: string, client: Client = db): Promise<Pick<PreventionLiftingAccessory, "id" | "worksiteId"> | null> {
  const [row] = await client
    .select({ id: preventionLiftingAccessories.id, worksiteId: preventionLiftingAccessories.worksiteId })
    .from(preventionLiftingAccessories)
    .where(eq(preventionLiftingAccessories.certificatePath, path))
    .limit(1)
  return row ?? null
}
