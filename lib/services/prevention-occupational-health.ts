import { and, asc, desc, eq, inArray, sql } from "drizzle-orm"
import { z } from "zod"
import { db, type DB, type Tx } from "@/db"
import {
  preventionAdminOrgRequests,
  preventionExposureAgents,
  preventionExposureGroups,
  preventionIncidentDiep,
  preventionIncidentPeople,
  preventionIncidents,
  preventionPositionTransfers,
  workerPositions,
  workers,
} from "@/db/schema"
import { recordModuleHistory } from "@/lib/audit"
import { isUniqueViolation } from "@/lib/action-error"
import { nanoid } from "@/lib/id"
import type { WorksiteScope } from "@/lib/auth/scope"
import {
  ADMIN_ORG_REQUEST_KINDS,
  OCCUPATIONAL_HEALTH_PERMISSIONS,
  canRespondToAdminOrgRequest,
} from "@/lib/prevention/occupational-health"
import { listPublishedRiskOptions } from "@/lib/services/prevention-permit-links"
import { isPublishedRiskEntryOfWorksite } from "@/lib/services/prevention-risk-map"
import { claimPreventionEvidenceUpload, PreventionEvidenceError } from "@/lib/services/prevention-evidence-upload"
import { resolveOccupationalHealthEvidenceFile } from "@/lib/storage/config"
import { todayInChile } from "@/lib/utils"

/* ── Salud ocupacional (RIE-19, INC-07) ─────────────────────────────────────
 * Solicitudes al organismo administrador (arts. 67 y 70 DS 44), traslado de
 * puesto por enfermedad profesional (art. 69) y los datos de la DIEP de un
 * incidente de sospecha de enfermedad profesional.
 *
 * Nada de esto guarda un diagnóstico: el dato clínico vive cifrado en el
 * dominio de salud (`prevention-health`), y acá sólo se sigue el trámite.
 */

type Client = DB | Tx

export interface OccupationalHealthAccess {
  userId: string
  scope: WorksiteScope
  permissions: readonly string[]
}

const NOT_FOUND = "Registro de salud ocupacional no encontrado o fuera de alcance."

function scopeAllows(scope: WorksiteScope, worksiteId: string) {
  return scope.mode === "all" || (scope.mode === "some" && scope.ids.includes(worksiteId))
}

function hasAnyPermission(access: OccupationalHealthAccess, permissions: readonly string[]) {
  return permissions.some((permission) => access.permissions.includes(permission))
}

function requireAccess(access: OccupationalHealthAccess, permissions: readonly string[], worksiteId?: string) {
  if (!hasAnyPermission(access, permissions) || (worksiteId && !scopeAllows(access.scope, worksiteId))) {
    throw new Error(NOT_FOUND)
  }
}

function plainDate(label: string) {
  return z.string().regex(/^\d{4}-\d{2}-\d{2}$/, `${label}: fecha inválida.`)
}

function assertEvidencePath(value: string | null | undefined) {
  if (value && !resolveOccupationalHealthEvidenceFile(value)) {
    throw new Error("La evidencia adjunta no es válida: vuelve a subir el archivo.")
  }
}

/** Liga el archivo a la faena del acto (B2); traduce el rechazo a un error de negocio. */
async function claimEvidence(tx: Tx, path: string | null | undefined, worksiteId: string, userId: string) {
  const value = path?.trim()
  if (!value) return
  try {
    await claimPreventionEvidenceUpload(tx, { path: value, domain: "occupational_health", worksiteId, userId })
  } catch (error) {
    if (error instanceof PreventionEvidenceError) throw new Error(error.message)
    throw error
  }
}

/** ¿Puede ver persona, respuesta y motivo, o sólo el estado del trámite? */
function canSeeSensitive(access: OccupationalHealthAccess) {
  return hasAnyPermission(access, OCCUPATIONAL_HEALTH_PERMISSIONS.sensitive)
}

/* ── Solicitudes al organismo administrador ───────────────────────────────── */

const requestSchema = z.object({
  kind: z.enum(ADMIN_ORG_REQUEST_KINDS),
  workerId: z.string().min(1).nullable().optional(),
  exposureGroupId: z.string().min(1).nullable().optional(),
  incidentId: z.string().min(1).nullable().optional(),
  requestedOn: plainDate("Fecha de la solicitud"),
  folio: z.string().trim().max(80).nullable().optional(),
  evidencePath: z.string().trim().max(500).nullable().optional(),
})

/** Faena a la que pertenece lo que se pide: la del incidente, la del GES o la de la persona. */
async function resolveRequestWorksite(client: Client, data: z.infer<typeof requestSchema>): Promise<string> {
  const sites = new Set<string>()
  if (data.incidentId) {
    const [row] = await client.select({ worksiteId: preventionIncidents.worksiteId }).from(preventionIncidents)
      .where(eq(preventionIncidents.id, data.incidentId)).limit(1)
    if (!row) throw new Error(NOT_FOUND)
    sites.add(row.worksiteId)
  }
  if (data.exposureGroupId) {
    const [row] = await client.select({ worksiteId: preventionExposureGroups.worksiteId }).from(preventionExposureGroups)
      .where(eq(preventionExposureGroups.id, data.exposureGroupId)).limit(1)
    if (!row) throw new Error(NOT_FOUND)
    sites.add(row.worksiteId)
  }
  if (data.workerId) {
    const [row] = await client.select({ worksiteId: workers.worksiteId }).from(workers)
      .where(eq(workers.id, data.workerId)).limit(1)
    if (!row) throw new Error(NOT_FOUND)
    sites.add(row.worksiteId)
  }
  if (sites.size === 0) throw new Error("Indica la persona o el grupo de exposición al que se refiere la solicitud.")
  if (sites.size > 1) throw new Error("La persona, el grupo y el incidente deben ser de la misma faena.")
  return [...sites][0]!
}

/** Registra una solicitud al organismo administrador (evaluación, calificación o ingreso a vigilancia). */
export async function createAdminOrgRequest(input: unknown, access: OccupationalHealthAccess) {
  const data = requestSchema.parse(input)
  requireAccess(access, OCCUPATIONAL_HEALTH_PERMISSIONS.request)
  assertEvidencePath(data.evidencePath)
  if (data.requestedOn > todayInChile()) throw new Error("La fecha de la solicitud no puede ser futura.")

  return db.transaction(async (tx) => {
    const worksiteId = await resolveRequestWorksite(tx, data)
    requireAccess(access, OCCUPATIONAL_HEALTH_PERMISSIONS.request, worksiteId)
    await claimEvidence(tx, data.evidencePath, worksiteId, access.userId)
    const [created] = await tx.insert(preventionAdminOrgRequests).values({
      id: `aoreq-${nanoid()}`,
      workerId: data.workerId ?? null,
      exposureGroupId: data.exposureGroupId ?? null,
      incidentId: data.incidentId ?? null,
      kind: data.kind,
      requestedOn: data.requestedOn,
      folio: data.folio?.trim() || null,
      evidencePath: data.evidencePath?.trim() || null,
      createdByUserId: access.userId,
    }).returning()
    if (!created) throw new Error("No se pudo registrar la solicitud.")
    await recordModuleHistory(tx, {
      module: "hygiene", entityType: "admin_org_request", entityId: created.id, worksiteId,
      changeType: "created", reason: `Solicitud al organismo administrador (${created.kind})`,
      afterState: created, actorUserId: access.userId,
    })
    return created
  })
}

const responseSchema = z.object({
  requestId: z.string().min(1),
  status: z.enum(["en_curso", "respondida", "cerrada"]),
  response: z.string().trim().max(4000).nullable().optional(),
  respondedOn: plainDate("Fecha de la respuesta").nullable().optional(),
  evidencePath: z.string().trim().max(500).nullable().optional(),
})

/**
 * Registra la respuesta del organismo administrador. Sus prescripciones son
 * obligatorias (art. 70 DS 44): «respondida» y «cerrada» piden fecha y texto
 * de lo que prescribió.
 */
export async function respondAdminOrgRequest(input: unknown, access: OccupationalHealthAccess) {
  const data = responseSchema.parse(input)
  requireAccess(access, OCCUPATIONAL_HEALTH_PERMISSIONS.request)
  assertEvidencePath(data.evidencePath)
  const closing = data.status === "respondida" || data.status === "cerrada"
  if (closing && !data.respondedOn) throw new Error("Indica la fecha en que respondió el organismo administrador.")
  if (closing && (data.response ?? "").trim().length < 5) throw new Error("Escribe qué respondió o prescribió el organismo administrador.")
  if (data.respondedOn && data.respondedOn > todayInChile()) throw new Error("La fecha de la respuesta no puede ser futura.")

  return db.transaction(async (tx) => {
    const [existing] = await tx.select().from(preventionAdminOrgRequests)
      .where(eq(preventionAdminOrgRequests.id, data.requestId)).for("update").limit(1)
    if (!existing) throw new Error(NOT_FOUND)
    const worksiteId = await resolveRequestWorksite(tx, {
      kind: existing.kind as (typeof ADMIN_ORG_REQUEST_KINDS)[number],
      workerId: existing.workerId, exposureGroupId: existing.exposureGroupId, incidentId: existing.incidentId,
      requestedOn: existing.requestedOn,
    })
    requireAccess(access, OCCUPATIONAL_HEALTH_PERMISSIONS.request, worksiteId)
    if (!canRespondToAdminOrgRequest(existing.status, data.status)) {
      throw new Error("La solicitud ya está cerrada o el estado elegido retrocede el trámite.")
    }
    if (data.respondedOn && data.respondedOn < existing.requestedOn) {
      throw new Error("La respuesta no puede ser anterior a la solicitud.")
    }
    await claimEvidence(tx, data.evidencePath, worksiteId, access.userId)
    const [updated] = await tx.update(preventionAdminOrgRequests).set({
      status: data.status,
      response: data.response?.trim() || null,
      respondedOn: data.respondedOn ?? null,
      evidencePath: data.evidencePath?.trim() || existing.evidencePath,
      updatedAt: new Date().toISOString(),
    }).where(eq(preventionAdminOrgRequests.id, existing.id)).returning()
    if (!updated) throw new Error("No se pudo registrar la respuesta.")
    await recordModuleHistory(tx, {
      module: "hygiene", entityType: "admin_org_request", entityId: updated.id, worksiteId,
      changeType: "responded", reason: `Respuesta del organismo administrador (${updated.status})`,
      beforeState: existing, afterState: updated, actorUserId: access.userId,
    })
    return updated
  })
}

/**
 * Sin permiso de salud el trámite se ve sólo por su estado: sin persona, sin
 * folio, sin respuesta del organismo y sin respaldo (M2).
 */
function redactRequest<T extends { workerName: string | null; folio: string | null; response: string | null; evidencePath: string | null }>(
  row: T,
  sensitive: boolean,
): T {
  return sensitive ? row : { ...row, workerName: null, folio: null, response: null, evidencePath: null }
}

/** Solicitudes del alcance, de la más reciente a la más antigua. */
export async function listAdminOrgRequests(
  access: OccupationalHealthAccess,
  filter: { worksiteId?: string; incidentId?: string } = {},
) {
  requireAccess(access, OCCUPATIONAL_HEALTH_PERMISSIONS.view)
  if (access.scope.mode === "none") return []
  const worksiteExpr = sql<string>`coalesce(${preventionIncidents.worksiteId}, ${preventionExposureGroups.worksiteId}, ${workers.worksiteId})`
  const rows = await db.select({
    request: preventionAdminOrgRequests,
    worksiteId: worksiteExpr,
    workerFirstName: workers.firstName,
    workerLastName: workers.lastName,
    groupName: preventionExposureGroups.name,
  })
    .from(preventionAdminOrgRequests)
    .leftJoin(workers, eq(workers.id, preventionAdminOrgRequests.workerId))
    .leftJoin(preventionExposureGroups, eq(preventionExposureGroups.id, preventionAdminOrgRequests.exposureGroupId))
    .leftJoin(preventionIncidents, eq(preventionIncidents.id, preventionAdminOrgRequests.incidentId))
    .where(and(
      filter.incidentId ? eq(preventionAdminOrgRequests.incidentId, filter.incidentId) : undefined,
      filter.worksiteId ? sql`${worksiteExpr} = ${filter.worksiteId}` : undefined,
      access.scope.mode === "some" ? inArray(worksiteExpr, access.scope.ids) : undefined,
    ))
    .orderBy(desc(preventionAdminOrgRequests.requestedOn), desc(preventionAdminOrgRequests.createdAt))
    .limit(200)
  const sensitive = canSeeSensitive(access)
  return rows.map((row) => redactRequest({
    ...row.request,
    worksiteId: row.worksiteId,
    workerName: row.workerLastName ? `${row.workerLastName}, ${row.workerFirstName}` : null,
    groupName: row.groupName,
  }, sensitive))
}

/** ¿La evidencia está adjunta a una solicitud de una faena del alcance? Igualdad exacta de ruta. */
export async function isAdminOrgEvidenceVisible(path: string, access: OccupationalHealthAccess): Promise<boolean> {
  if (!hasAnyPermission(access, OCCUPATIONAL_HEALTH_PERMISSIONS.sensitive) || access.scope.mode === "none") return false
  const worksiteExpr = sql<string>`coalesce(${preventionIncidents.worksiteId}, ${preventionExposureGroups.worksiteId}, ${workers.worksiteId})`
  const [found] = await db.select({ id: preventionAdminOrgRequests.id })
    .from(preventionAdminOrgRequests)
    .leftJoin(workers, eq(workers.id, preventionAdminOrgRequests.workerId))
    .leftJoin(preventionExposureGroups, eq(preventionExposureGroups.id, preventionAdminOrgRequests.exposureGroupId))
    .leftJoin(preventionIncidents, eq(preventionIncidents.id, preventionAdminOrgRequests.incidentId))
    .where(and(
      eq(preventionAdminOrgRequests.evidencePath, path),
      access.scope.mode === "some" ? inArray(worksiteExpr, access.scope.ids) : undefined,
    ))
    .limit(1)
  return Boolean(found)
}

/* ── Traslado de puesto por enfermedad profesional (art. 69 DS 44) ────────── */

const transferSchema = z.object({
  workerId: z.string().min(1),
  toPositionId: z.string().min(1),
  transferredOn: plainDate("Fecha del traslado"),
  reason: z.string().trim().min(10, "Explica el motivo en al menos 10 caracteres.").max(2000),
  incidentId: z.string().min(1).nullable().optional(),
  adminOrgRequestId: z.string().min(1).nullable().optional(),
})

/**
 * Deja constancia del traslado de una persona a otro puesto por una enfermedad
 * profesional. Registra de qué puesto a cuál, cuándo y por qué; no modifica la
 * ficha de la persona ni guarda diagnóstico. La mantención de la remuneración
 * (art. 69) la verifica quien administra el personal.
 */
export async function recordPositionTransfer(input: unknown, access: OccupationalHealthAccess) {
  const data = transferSchema.parse(input)
  requireAccess(access, OCCUPATIONAL_HEALTH_PERMISSIONS.transfer)
  if (data.transferredOn > todayInChile()) throw new Error("La fecha del traslado no puede ser futura.")

  try {
    return await db.transaction(async (tx) => {
      const [worker] = await tx.select().from(workers).where(eq(workers.id, data.workerId)).limit(1)
      if (!worker) throw new Error(NOT_FOUND)
      requireAccess(access, OCCUPATIONAL_HEALTH_PERMISSIONS.transfer, worker.worksiteId)
      const [target] = await tx.select().from(workerPositions)
        .where(and(eq(workerPositions.id, data.toPositionId), eq(workerPositions.isActive, true))).limit(1)
      if (!target) throw new Error("El puesto de destino no existe o está inactivo.")
      if (worker.positionId === target.id) throw new Error("La persona ya está en ese puesto.")
      let fromLabel = worker.position?.trim() || "Sin puesto registrado"
      if (worker.positionId) {
        const [from] = await tx.select({ name: workerPositions.name }).from(workerPositions)
          .where(eq(workerPositions.id, worker.positionId)).limit(1)
        if (from) fromLabel = from.name
      }
      if (data.incidentId) {
        const [incident] = await tx.select({ worksiteId: preventionIncidents.worksiteId }).from(preventionIncidents)
          .where(eq(preventionIncidents.id, data.incidentId)).limit(1)
        if (!incident || incident.worksiteId !== worker.worksiteId) throw new Error("El incidente no es de la faena de la persona.")
      }
      if (data.adminOrgRequestId) {
        const [request] = await tx.select().from(preventionAdminOrgRequests)
          .where(eq(preventionAdminOrgRequests.id, data.adminOrgRequestId)).limit(1)
        // Mismo mensaje si no existe o es de otra persona o faena: no filtra existencia entre faenas.
        const LINK_ERROR = "La solicitud al organismo administrador no corresponde a esta persona."
        if (!request || request.workerId !== worker.id) throw new Error(LINK_ERROR)
        const requestSite = await resolveRequestWorksite(tx, {
          kind: request.kind as (typeof ADMIN_ORG_REQUEST_KINDS)[number],
          workerId: request.workerId, exposureGroupId: request.exposureGroupId, incidentId: request.incidentId,
          requestedOn: request.requestedOn,
        }).catch(() => null)
        if (requestSite !== worker.worksiteId) throw new Error(LINK_ERROR)
      }
      const [created] = await tx.insert(preventionPositionTransfers).values({
        id: `postr-${nanoid()}`,
        workerId: worker.id,
        fromPositionId: worker.positionId ?? null,
        toPositionId: target.id,
        fromPositionLabel: fromLabel,
        toPositionLabel: target.name,
        transferredOn: data.transferredOn,
        reason: data.reason,
        incidentId: data.incidentId ?? null,
        adminOrgRequestId: data.adminOrgRequestId ?? null,
        createdByUserId: access.userId,
      }).returning()
      if (!created) throw new Error("No se pudo registrar el traslado.")
      await recordModuleHistory(tx, {
        module: "hygiene", entityType: "position_transfer", entityId: created.id, worksiteId: worker.worksiteId,
        changeType: "created", reason: `Traslado de puesto por enfermedad profesional (art. 69 DS 44)`,
        afterState: { id: created.id, from: fromLabel, to: target.name, transferredOn: created.transferredOn },
        actorUserId: access.userId,
      })
      return created
    })
  } catch (error) {
    if (isUniqueViolation(error)) throw new Error("Ya hay un traslado de esa persona registrado en esa fecha.")
    throw error
  }
}

export async function listPositionTransfers(access: OccupationalHealthAccess, filter: { workerIds?: readonly string[] } = {}) {
  requireAccess(access, OCCUPATIONAL_HEALTH_PERMISSIONS.view)
  if (access.scope.mode === "none") return []
  if (filter.workerIds && filter.workerIds.length === 0) return []
  const rows = await db.select({
    transfer: preventionPositionTransfers,
    firstName: workers.firstName,
    lastName: workers.lastName,
  })
    .from(preventionPositionTransfers)
    .innerJoin(workers, eq(workers.id, preventionPositionTransfers.workerId))
    .where(and(
      filter.workerIds ? inArray(preventionPositionTransfers.workerId, [...filter.workerIds]) : undefined,
      access.scope.mode === "some" ? inArray(workers.worksiteId, access.scope.ids) : undefined,
    ))
    .orderBy(desc(preventionPositionTransfers.transferredOn))
    .limit(200)
  const sensitive = canSeeSensitive(access)
  return rows.map((row) => ({
    ...row.transfer,
    workerName: sensitive ? `${row.lastName}, ${row.firstName}` : null,
    reason: sensitive ? row.transfer.reason : null,
  }))
}

export async function listActivePositionOptions() {
  return db.select({ id: workerPositions.id, name: workerPositions.name }).from(workerPositions)
    .where(eq(workerPositions.isActive, true)).orderBy(asc(workerPositions.name))
}

/* ── DIEP del incidente (INC-07) ──────────────────────────────────────────── */

const dieSchema = z.object({
  incidentId: z.string().min(1),
  causalAgent: z.string().trim().min(3, "Escribe el agente causal.").max(300),
  exposureAgentId: z.string().min(1).nullable().optional(),
  exposureGroupId: z.string().min(1).nullable().optional(),
  workerPositionId: z.string().min(1).nullable().optional(),
  symptomsStartedOn: plainDate("Inicio de síntomas").nullable().optional(),
  exposureYears: z.number().min(0).max(80).nullable().optional(),
  riskEntryId: z.string().min(1).nullable().optional(),
  notes: z.string().trim().max(2000).nullable().optional(),
})

async function loadDiepIncident(client: Client, incidentId: string, access: OccupationalHealthAccess) {
  const [incident] = await client.select({
    id: preventionIncidents.id,
    worksiteId: preventionIncidents.worksiteId,
    eventType: preventionIncidents.eventType,
  }).from(preventionIncidents).where(eq(preventionIncidents.id, incidentId)).limit(1)
  if (!incident || !scopeAllows(access.scope, incident.worksiteId)) throw new Error(NOT_FOUND)
  return incident
}

/**
 * Guarda los datos de la DIEP de un incidente de sospecha de enfermedad
 * profesional: agente causal, agente de exposición, puesto, inicio de síntomas,
 * años de exposición, GES y riesgo de la MIPER. Una fila por incidente.
 */
export async function saveIncidentDiep(input: unknown, access: OccupationalHealthAccess) {
  const data = dieSchema.parse(input)
  requireAccess(access, OCCUPATIONAL_HEALTH_PERMISSIONS.diep)
  if (data.symptomsStartedOn && data.symptomsStartedOn > todayInChile()) {
    throw new Error("El inicio de síntomas no puede ser futuro.")
  }

  return db.transaction(async (tx) => {
    const incident = await loadDiepIncident(tx, data.incidentId, access)
    if (incident.eventType !== "suspected_occupational_disease") {
      throw new Error("La DIEP sólo se registra en un incidente de presunta enfermedad profesional.")
    }
    if (data.exposureAgentId) {
      const [agent] = await tx.select({ id: preventionExposureAgents.id }).from(preventionExposureAgents)
        .where(eq(preventionExposureAgents.id, data.exposureAgentId)).limit(1)
      if (!agent) throw new Error("El agente de exposición no existe.")
    }
    if (data.exposureGroupId) {
      const [group] = await tx.select({ worksiteId: preventionExposureGroups.worksiteId }).from(preventionExposureGroups)
        .where(eq(preventionExposureGroups.id, data.exposureGroupId)).limit(1)
      if (!group || group.worksiteId !== incident.worksiteId) throw new Error("El grupo de exposición debe ser de la faena del incidente.")
    }
    if (data.riskEntryId && !(await isPublishedRiskEntryOfWorksite(tx, data.riskEntryId, incident.worksiteId))) {
      throw new Error("El riesgo debe pertenecer a la MIPER vigente de la faena del incidente.")
    }
    let positionSnapshot: string | null = null
    if (data.workerPositionId) {
      const [position] = await tx.select({ name: workerPositions.name }).from(workerPositions)
        .where(eq(workerPositions.id, data.workerPositionId)).limit(1)
      if (!position) throw new Error("El puesto no existe.")
      positionSnapshot = position.name
    }
    const values = {
      causalAgent: data.causalAgent,
      exposureAgentId: data.exposureAgentId ?? null,
      exposureGroupId: data.exposureGroupId ?? null,
      workerPositionId: data.workerPositionId ?? null,
      positionSnapshot,
      symptomsStartedOn: data.symptomsStartedOn ?? null,
      exposureYears: data.exposureYears ?? null,
      riskEntryId: data.riskEntryId ?? null,
      notes: data.notes?.trim() || null,
      updatedByUserId: access.userId,
      updatedAt: new Date().toISOString(),
    }
    const [existing] = await tx.select().from(preventionIncidentDiep)
      .where(eq(preventionIncidentDiep.incidentId, data.incidentId)).for("update").limit(1)
    const [saved] = existing
      ? await tx.update(preventionIncidentDiep).set(values).where(eq(preventionIncidentDiep.incidentId, data.incidentId)).returning()
      : await tx.insert(preventionIncidentDiep).values({ incidentId: data.incidentId, ...values }).returning()
    if (!saved) throw new Error("No se pudo guardar la DIEP.")
    await recordModuleHistory(tx, {
      module: "hygiene", entityType: "incident_diep", entityId: data.incidentId, worksiteId: incident.worksiteId,
      changeType: existing ? "updated" : "created", reason: "Datos de la DIEP del incidente",
      beforeState: existing, afterState: saved, actorUserId: access.userId,
    })
    return saved
  })
}

/**
 * Todo lo que necesita la sección DIEP de un incidente: sus datos, las
 * solicitudes al organismo administrador y las opciones de los selectores.
 * Devuelve `null` si el incidente no es de una presunta enfermedad profesional
 * o queda fuera del alcance.
 */
export async function getIncidentDiepBundle(incidentId: string, access: OccupationalHealthAccess) {
  requireAccess(access, OCCUPATIONAL_HEALTH_PERMISSIONS.diepView)
  const [incident] = await db.select({
    id: preventionIncidents.id,
    worksiteId: preventionIncidents.worksiteId,
    eventType: preventionIncidents.eventType,
    status: preventionIncidents.status,
  }).from(preventionIncidents).where(eq(preventionIncidents.id, incidentId)).limit(1)
  if (!incident || incident.eventType !== "suspected_occupational_disease" || !scopeAllows(access.scope, incident.worksiteId)) return null

  const canEdit = hasAnyPermission(access, OCCUPATIONAL_HEALTH_PERMISSIONS.diep) && incident.status !== "closed"
  const [diep] = await db.select().from(preventionIncidentDiep).where(eq(preventionIncidentDiep.incidentId, incidentId)).limit(1)
  const requests = await db.select().from(preventionAdminOrgRequests)
    .where(eq(preventionAdminOrgRequests.incidentId, incidentId))
    .orderBy(desc(preventionAdminOrgRequests.requestedOn))
  const people = await db.select({ workerId: preventionIncidentPeople.workerId }).from(preventionIncidentPeople)
    .where(eq(preventionIncidentPeople.incidentId, incidentId))
  const workerIds = [...new Set(people.map((row) => row.workerId).filter((id): id is string => Boolean(id)))]
  const options = canEdit
    ? await Promise.all([
      db.select({ id: preventionExposureAgents.id, name: preventionExposureAgents.name })
        .from(preventionExposureAgents).where(eq(preventionExposureAgents.isActive, true)).orderBy(asc(preventionExposureAgents.name)),
      db.select({ id: preventionExposureGroups.id, code: preventionExposureGroups.code, name: preventionExposureGroups.name })
        .from(preventionExposureGroups)
        .where(and(eq(preventionExposureGroups.worksiteId, incident.worksiteId), eq(preventionExposureGroups.isActive, true)))
        .orderBy(asc(preventionExposureGroups.name)),
      listActivePositionOptions(),
      listPublishedRiskOptions(incident.worksiteId),
    ])
    : null
  // Quien edita la DIEP (investigar el incidente) o gestiona la salud ve el detalle; el resto, el trámite (M2).
  const sensitive = canSeeSensitive(access) || hasAnyPermission(access, OCCUPATIONAL_HEALTH_PERMISSIONS.diep)
  return {
    incident,
    diep: diep && !sensitive
      ? { ...diep, symptomsStartedOn: null, exposureYears: null, notes: null }
      : diep ?? null,
    requests: requests.map((row) => sensitive ? row : { ...row, folio: null, response: null, evidencePath: null }),
    canEdit,
    workerIds,
    agents: options?.[0] ?? [],
    groups: options?.[1] ?? [],
    positions: options?.[2] ?? [],
    risks: (options?.[3] ?? []).map((risk) => ({ id: risk.id, label: `${risk.rowNumber ? `N° ${risk.rowNumber} · ` : ""}${risk.hazard}` })),
  }
}
