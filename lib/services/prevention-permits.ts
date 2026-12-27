import { createHash } from "node:crypto"
import { and, asc, desc, eq, inArray, sql } from "drizzle-orm"
import { alias, type AnyPgColumn } from "drizzle-orm/pg-core"
import { z } from "zod"
import { db, type DB, type Tx } from "@/db"
import {
  preventionJsaSteps,
  preventionPermitControls,
  preventionPermitCrew,
  preventionPermitIsolations,
  preventionPermitMeasurements,
  preventionPermitRiskLinks,
  preventionPermitTypes,
  preventionWorkPermits,
  auditLog,
  users,
  workers,
  worksites,
} from "@/db/schema"
import type { WorksiteScope } from "@/lib/auth/scope"
import { recordAudit, recordModuleHistory } from "@/lib/audit"
import { nextCodeTx } from "@/lib/code-sequences"
import { nanoid } from "@/lib/id"
import { logger } from "@/lib/logger"
import { getUserIdsWithPermissionForWorksite } from "@/lib/services/notification-targeting"
import { resolveWorksiteOwners } from "@/lib/services/notification-owners"
import { notifyManyUser } from "@/lib/services/notifications"
import {
  assertLiftingPlanReady,
  getLiftingPlanForPermit,
  getLiftingPlanGaps,
  LiftingPlanIncompleteError,
} from "@/lib/services/prevention-lifting"
import {
  assertPtsUsable,
  getPermitCrewCompetence,
  getPermitLinks,
  listPtsOptions,
  listPublishedRiskOptions,
  loadRiskEntriesForPermit,
} from "@/lib/services/prevention-permit-links"
import { getCompanyProfile, getPreventionCompanyProfile } from "@/lib/services/system-settings"
import { checkPreventionAckToken, PREVENTION_ACK_EXPIRED_MESSAGE } from "@/lib/services/prevention-ack-token"
import {
  assessPermitActivation,
  buildJsaStepsFromRisks,
  CHOME_PERMIT_TYPES,
  isPermitExpired,
  mergePermitControls,
  permitCategoryRequiresRiskLink,
  PERMIT_CONTROLS_BATCH_DECLARATION,
  permitCrewAckWindow,
  permitTransitionReasonRule,
  plannedDurationHours,
  PERMIT_TRANSITIONS,
  type PermitBlocker,
  type PermitCrewRow,
} from "@/lib/prevention/permits"
import {
  jsaStepSchema,
  permitControlsBatchSchema,
  permitControlVerificationSchema,
  permitCrewAckSchema,
  permitExtensionSchema,
  permitIsolationApplySchema,
  permitIsolationRemoveSchema,
  permitIsolationSchema,
  permitMeasurementSchema,
  permitTransitionSchema,
  permitTypeSchema,
  workPermitSchema,
} from "@/lib/validation/prevention-module/permits"
import { codeYear } from "@/lib/utils"
import { permitAstDigest, type PermitAstSource } from "@/lib/prevention/permit-ast"

type Client = DB | Tx

export interface PermitAccess {
  userId: string
  scope: WorksiteScope
  permissions: readonly string[]
}

const NOT_FOUND = "Permiso de trabajo no encontrado o fuera de alcance."

function nowIso() {
  return new Date().toISOString()
}

function scopeAllows(scope: WorksiteScope, worksiteId: string) {
  return scope.mode === "all" || (scope.mode === "some" && scope.ids.includes(worksiteId))
}

function requireAccess(access: PermitAccess, permission: string, worksiteId?: string) {
  if (!access.permissions.includes(permission) || (worksiteId && !scopeAllows(access.scope, worksiteId))) {
    throw new Error(NOT_FOUND)
  }
}

function scopeCondition(scope: WorksiteScope, column: AnyPgColumn) {
  if (scope.mode === "all") return undefined
  if (scope.mode === "none" || scope.ids.length === 0) return sql`false`
  return inArray(column, scope.ids)
}

async function history(client: Client, args: {
  permitId: string
  changeType: string
  fromStatus?: string | null
  toStatus?: string | null
  reason: string
  beforeState?: unknown
  afterState?: unknown
  actorUserId?: string | null
}) {
  await recordModuleHistory(client, {
    module: "permit",
    entityType: "permit",
    entityId: args.permitId,
    changeType: args.changeType,
    reason: args.reason,
    beforeState: args.beforeState,
    afterState: args.afterState,
    actorUserId: args.actorUserId ?? null,
    /* La transición viaja tipada dentro del estado: el permiso de trabajo es
     * una máquina de estados y "de dónde a dónde" es su dato más consultado. */
    extra: { fromStatus: args.fromStatus ?? null, toStatus: args.toStatus ?? null },
  })
}

/**
 * Toda mutación hija (controles, aislamientos, mediciones) es una entrada de la
 * habilitación: si no mueve `version`, el CAS de `transitionWorkPermit` no ve el
 * cambio y activa el permiso con una evaluación ya obsoleta.
 *
 * Se incrementa en SQL, no con `version + 1` leído en memoria, para no perder el
 * bump si dos mutaciones hijas corren a la vez.
 */
async function bumpPermitVersion(client: Client, permitId: string, now: string) {
  await client.update(preventionWorkPermits)
    .set({ version: sql`${preventionWorkPermits.version} + 1`, updatedAt: now })
    .where(eq(preventionWorkPermits.id, permitId))
}

type PermitRow = typeof preventionWorkPermits.$inferSelect

/**
 * Avisos del flujo (#63). Van después del commit: si el aviso fallara dentro de
 * la transacción, el permiso no cambiaría de estado por un problema de correo.
 *
 * - Enviar a aprobación → quienes pueden aprobar EN ESA faena. Sin esto el
 *   aprobador descubría el permiso abriendo la bandeja.
 * - Aprobado → quienes pueden habilitarlo (`permits:activate`, D8: Prevención) y, aparte,
 *   solicitante y supervisor, que lo llevan a terreno pero no lo habilitan: a ellos el aviso
 *   les dice quién lo habilita, no que lo habiliten ellos (A14).
 * - Suspendido → lo mismo: solicitante y supervisor saben que el trabajo debe detenerse y
 *   quienes pueden reanudarlo (F83) reciben su propio aviso. Incluye la suspensión
 *   automática por vencimiento (`actorUserId` nulo).
 *
 * Nunca se avisa a quien ejecutó el acto: ya lo sabe.
 */
async function notifyPermitTransition(permit: PermitRow, toStatus: string, actorUserId: string | null) {
  const exceptActor = (ids: (string | null)[]) => withoutActor(ids, actorUserId)
  const base = {
    type: "system_alert" as const,
    entityType: "work_permit",
    entityId: permit.id,
    entityHref: `/prevencion/permisos/${permit.id}`,
  }

  if (toStatus === "pending_approval") {
    // Quien solicitó no puede aprobar su propio permiso (segregación) y quien lo envió ya lo sabe: ninguno
    // cuenta como titular al elegir nivel. Si el único titular local era uno de ellos, el aviso sube al global.
    // Un fallo de lectura no tumba la transición ya confirmada: sin destinatarios, no hay aviso.
    const targets = await resolveWorksiteOwners("permit_approve", permit.worksiteId, {
      excludeBeforeLevel: [permit.requestedByUserId, actorUserId],
    }).catch((error) => { logger.error({ err: error }, "[permits] no se pudo notificar (permiso por aprobar)"); return [] as string[] })
    await notifyManyUser(targets, {
      ...base,
      title: "Permiso de trabajo por aprobar",
      body: `${permit.code} · ${permit.location}: ${permit.taskDescription}`,
      dedupeKey: `permit:pending_approval:${permit.id}:${permit.version}`,
    })
  }
  if (toStatus === "approved") {
    const activators = await permitActivators(permit, actorUserId)
    const carriers = exceptActor([permit.requestedByUserId, permit.supervisorUserId]).filter((id) => !activators.includes(id))
    await notifyManyUser(carriers, {
      ...base,
      title: "Permiso de trabajo aprobado",
      body: `${permit.code} · ${permit.location}. Aprobado: lo habilita Prevención antes de iniciar.`,
      dedupeKey: `permit:approved:${permit.id}:${permit.version}`,
    })
    await notifyManyUser(activators, {
      ...base,
      title: "Permiso de trabajo por habilitar",
      body: `${permit.code} · ${permit.location}: aprobado. Falta habilitarlo (controles, acuses y mediciones) antes de iniciar.`,
      dedupeKey: `permit:approved-activate:${permit.id}:${permit.version}`,
    })
  }
  if (toStatus === "suspended") {
    const activators = await permitActivators(permit, actorUserId)
    const carriers = exceptActor([permit.requestedByUserId, permit.supervisorUserId]).filter((id) => !activators.includes(id))
    const reason = permit.suspensionReason ?? "sin motivo declarado"
    await notifyManyUser(carriers, {
      ...base,
      title: "Permiso de trabajo suspendido",
      // Por vencimiento (sin actor) no hay reanudación posible: no se promete.
      body: `${permit.code} · ${permit.location}: ${reason}. El trabajo debe detenerse.${actorUserId === null ? "" : " Lo reanuda Prevención."}`,
      dedupeKey: `permit:suspended:${permit.id}:${permit.version}`,
      // El trabajo debe parar (D4): suena en el teléfono de quien lo lleva a terreno.
      push: "permit_stopped",
    })
    await notifyManyUser(activators, {
      ...base,
      title: "Permiso de trabajo detenido",
      // Un permiso suspendido por vencimiento ya no se puede habilitar (la ventana venció y no se extiende desde
      // suspendido): decirle a Prevención «reanúdalo» sería mandarla a un bloqueo.
      body: actorUserId === null
        ? `${permit.code} · ${permit.location}: venció su ventana autorizada y se detuvo solo. Ya no se puede reanudar: ciérralo o, si el trabajo sigue, pide un permiso nuevo.`
        : `${permit.code} · ${permit.location}: ${reason}. El trabajo está detenido; reanúdalo desde la ficha cuando se resuelva la causa.`,
      dedupeKey: `permit:suspended-activate:${permit.id}:${permit.version}`,
      push: "permit_stopped",
    })
  }
}

/** Destinatarios sin repetir y sin quien ejecutó el acto: ya lo sabe. */
function withoutActor(ids: readonly (string | null)[], actorUserId: string | null): string[] {
  return [...new Set(ids.filter((id): id is string => Boolean(id) && id !== actorUserId))]
}

/**
 * Quiénes pueden habilitar o reanudar el permiso en su faena (D8, D3): los titulares locales de `permits:activate` y,
 * si no hay, los globales (`resolveWorksiteOwners`, la regla de dueño de todos los avisos de traspaso). Quien ejecutó el
 * acto se saca después de resolver. Un fallo de lectura no tumba la transición ya confirmada: sin destinatarios, no hay aviso.
 */
async function permitActivators(permit: PermitRow, actorUserId: string | null): Promise<string[]> {
  return resolveWorksiteOwners("permit_activate", permit.worksiteId, { exclude: actorUserId ? [actorUserId] : [] })
    .catch((error) => { logger.error({ err: error }, "[permits] no se pudo resolver quién habilita el permiso"); return [] as string[] })
}

/**
 * PV-8 (F87): cuando acusa el ÚLTIMO integrante de la cuadrilla, quien armó el permiso se entera. Antes el acuse
 * quedaba en silencio: el solicitante y el supervisor tenían que abrir la ficha a mirar el contador, y Prevención no sabía
 * que un permiso aprobado ya tenía a toda la cuadrilla enterada.
 *
 * Va después del commit y con `dedupeKey` por versión del permiso: el acuse no sube la versión, así que un reintento no
 * duplica el aviso, y si luego se cambia la cuadrilla (otra versión) y vuelven a acusar todos, avisa de nuevo. Un permiso
 * `approved` suma a quienes pueden habilitarlo (`permits:activate`): es lo que sigue.
 */
async function notifyCrewAcknowledged(permit: PermitRow, crewCount: number, actorUserId: string | null) {
  const base = {
    type: "system_alert" as const,
    entityType: "work_permit",
    entityId: permit.id,
    entityHref: `/prevencion/permisos/${permit.id}`,
    dedupeKey: `permit:crew-acked:${permit.id}:v${permit.version}`,
  }
  const activators = permit.status === "approved" ? await permitActivators(permit, actorUserId) : []
  const carriers = withoutActor([permit.requestedByUserId, permit.supervisorUserId], actorUserId).filter((id) => !activators.includes(id))
  const crew = crewCount === 1 ? "el integrante de la cuadrilla ya acusó" : `los ${crewCount} integrantes de la cuadrilla ya acusaron`
  await notifyManyUser(carriers, {
    ...base,
    title: "Cuadrilla completa: todos acusaron el AST",
    body: `${permit.code} · ${permit.location}: ${crew} el AST.${permit.status === "approved" ? " Falta que Prevención lo habilite." : ""}`,
  })
  await notifyManyUser(activators, {
    ...base,
    title: "Permiso de trabajo: cuadrilla completa",
    body: `${permit.code} · ${permit.location}: toda la cuadrilla acusó el AST. Revisa los demás controles y habilítalo.`,
  })
}

/** El acuse ya está guardado: un fallo del aviso queda en el log y no lo convierte en error (ver `acuse/actions.ts`). */
async function notifyCrewAcknowledgedSafely(permit: PermitRow, crewCount: number, actorUserId: string | null) {
  try {
    await notifyCrewAcknowledged(permit, crewCount, actorUserId)
  } catch (error) {
    logger.error({ err: error }, "[permits] no se pudo avisar que la cuadrilla completó el acuse")
  }
}

/* ── Catálogo ─────────────────────────────────────────────────────────────── */

/**
 * Tanda 3: lo que el tipo suma al esquema base (`permitTypeSchema`, que vive en
 * `lib/validation` y no es de esta línea). Zod descarta las claves que no
 * conoce, así que cada esquema lee lo suyo del mismo `input`.
 */
const permitTypeExtraSchema = z.object({
  category: z.enum(["altura", "caliente", "confinado", "bloqueo", "izaje", "otro"]).default("otro"),
  minimumControls: z.array(z.string().trim().min(3).max(1000)).max(20).default([]),
})

export async function createPermitType(input: unknown, access: PermitAccess) {
  requireAccess(access, "prevention:permits:manage")
  const data = permitTypeSchema.parse(input)
  const extra = permitTypeExtraSchema.parse(input)
  return db.transaction(async (tx) => {
    const [created] = await tx.insert(preventionPermitTypes).values({
      id: `pmtype-${nanoid()}`,
      code: data.code,
      name: data.name,
      description: data.description ?? null,
      requiresIsolation: data.requiresIsolation,
      requiresMeasurement: data.requiresMeasurement,
      requiresJsa: data.requiresJsa,
      requiresCrewAcknowledgement: data.requiresCrewAcknowledgement,
      measurementValidityMinutes: data.measurementValidityMinutes ?? null,
      measurementCalibrationValidityDays: data.measurementCalibrationValidityDays ?? null,
      maxDurationHours: data.maxDurationHours,
      legalBasis: data.legalBasis,
      category: extra.category,
      minimumControls: extra.minimumControls,
      createdByUserId: access.userId,
    }).returning()
    if (!created) throw new Error("No se pudo crear el tipo de permiso.")
    // Como en `seedChomePermitTypes`: el alta del catálogo deja auditoría en la
    // misma transacción.
    await recordAudit({
      userId: access.userId, action: "create", entityType: "prevention_permit_type", entityId: created.id, entityCode: created.code,
      newState: { code: created.code, name: created.name, category: created.category },
      reason: "Alta de tipo de permiso.",
    }, tx)
    return created
  })
}

/**
 * CTL-15: carga los tipos de permiso de Chome (altura, caliente, espacio
 * confinado, bloqueo e izaje) con sus controles mínimos. Idempotente por código:
 * un código que ya existe no se toca —ni se pisan los ajustes que Prevención le
 * hizo ni se reactiva uno que se desactivó a propósito—, así que correrla dos
 * veces no duplica nada.
 */
export async function seedChomePermitTypes(access: PermitAccess): Promise<{ created: string[]; existing: string[] }> {
  requireAccess(access, "prevention:permits:manage")
  return db.transaction(async (tx) => {
    const created: string[] = []
    const existing: string[] = []
    // Categorías que ya cubre un tipo activo (típicamente creado a mano con otro código):
    // sembrar «IZA» al lado de un «Izaje» propio dejaría dos tipos para lo mismo.
    const activeRows = await tx.select({ category: preventionPermitTypes.category }).from(preventionPermitTypes)
      .where(eq(preventionPermitTypes.isActive, true))
    const coveredCategories = new Set(activeRows.map((row) => row.category))
    for (const seed of CHOME_PERMIT_TYPES) {
      if (coveredCategories.has(seed.category)) {
        existing.push(seed.code)
        continue
      }
      const [row] = await tx.insert(preventionPermitTypes).values({
        id: `pmtype-${nanoid()}`,
        code: seed.code,
        name: seed.name,
        description: seed.description,
        requiresIsolation: seed.requiresIsolation,
        requiresMeasurement: seed.requiresMeasurement,
        requiresJsa: seed.requiresJsa,
        requiresCrewAcknowledgement: seed.requiresCrewAcknowledgement,
        measurementValidityMinutes: seed.measurementValidityMinutes,
        maxDurationHours: seed.maxDurationHours,
        legalBasis: seed.legalBasis,
        category: seed.category,
        minimumControls: [...seed.minimumControls],
        createdByUserId: access.userId,
      }).onConflictDoNothing({ target: preventionPermitTypes.code }).returning({ id: preventionPermitTypes.id, code: preventionPermitTypes.code })
      if (row) {
        created.push(row.code)
        coveredCategories.add(seed.category)
        await recordAudit({
          userId: access.userId, action: "create", entityType: "prevention_permit_type", entityId: row.id, entityCode: row.code,
          newState: { code: row.code, category: seed.category }, reason: "Carga de tipos de Chome.",
        }, tx)
      } else existing.push(seed.code)
    }
    return { created, existing }
  })
}

const permitTypeUpdateSchema = z.object({
  permitTypeId: z.string().min(1),
  category: z.enum(["altura", "caliente", "confinado", "bloqueo", "izaje", "otro"]),
  minimumControls: z.array(z.string().trim().min(3).max(1000)).max(20).default([]),
})

/**
 * Corrige la categoría y los controles mínimos de un tipo existente (los tipos
 * creados antes de la Tanda 3 quedaron en «Otro» y sin compuertas). Sólo con el
 * permiso de configurar tipos; deja auditoría con el antes y el después.
 */
export async function updatePermitTypeCategory(input: unknown, access: PermitAccess) {
  requireAccess(access, "prevention:permits:manage")
  const data = permitTypeUpdateSchema.parse(input)
  return db.transaction(async (tx) => {
    const [current] = await tx.select().from(preventionPermitTypes)
      .where(eq(preventionPermitTypes.id, data.permitTypeId)).for("update").limit(1)
    if (!current) throw new Error("El tipo de permiso no existe.")
    const [updated] = await tx.update(preventionPermitTypes)
      .set({ category: data.category, minimumControls: data.minimumControls })
      .where(eq(preventionPermitTypes.id, current.id)).returning()
    if (!updated) throw new Error("No se pudo actualizar el tipo de permiso.")
    await recordAudit({
      userId: access.userId, action: "update", entityType: "prevention_permit_type", entityId: current.id, entityCode: current.code,
      oldState: { category: current.category, minimumControls: current.minimumControls },
      newState: { category: updated.category, minimumControls: updated.minimumControls },
      reason: "Categoría y controles mínimos del tipo de permiso.",
    }, tx)
    return updated
  })
}

/* ── Permiso ──────────────────────────────────────────────────────────────── */

/** Tanda 3 (CTL-14): peligros de la MIPER y PTS que el permiso controla. */
const permitLinksSchema = z.object({
  riskEntryIds: z.array(z.string().min(1)).max(30).default([]),
  ptsDocumentId: z.string().min(1).nullish(),
  /** Precarga el AST con los peligros y controles de los riesgos elegidos (se edita después). */
  preloadJsa: z.boolean().default(true),
})

export async function createWorkPermit(input: unknown, access: PermitAccess) {
  const data = workPermitSchema.parse(input)
  const links = permitLinksSchema.parse(input)
  requireAccess(access, "prevention:permits:request", data.worksiteId)

  // #21: el supervisor es quien verifica los controles en terreno, así que debe
  // poder hacerlo en ESTA faena. Antes se guardaba cualquier id de usuario y el
  // permiso quedaba a cargo de alguien que no podía verificar nada.
  const supervisors = await getUserIdsWithPermissionForWorksite("prevention:permits:verify", data.worksiteId)
  if (!supervisors.includes(data.supervisorUserId)) {
    throw new Error("El supervisor debe tener permiso para verificar permisos de trabajo en esta faena.")
  }

  return db.transaction(async (tx) => {
    // #21: los peligros de origen son de la MIPER vigente de la misma faena
    // (misma regla que el marcador del mapa de riesgos). `riskEntryId` es el
    // principal y va primero; los demás son los vínculos de CTL-14.
    const riskIds = [...new Set([...(data.riskEntryId ? [data.riskEntryId] : []), ...links.riskEntryIds])]
    const riskEntries = await loadRiskEntriesForPermit(tx, riskIds, data.worksiteId)

    const [type] = await tx.select().from(preventionPermitTypes)
      .where(eq(preventionPermitTypes.id, data.permitTypeId)).limit(1)
    if (!type || !type.isActive) throw new Error("El tipo de permiso no existe o está inactivo.")
    if (permitCategoryRequiresRiskLink(type.category) && riskEntries.length === 0) {
      throw new Error("Este tipo de permiso exige al menos un peligro de la MIPER vigente de la faena.")
    }
    if (links.ptsDocumentId) await assertPtsUsable(tx, links.ptsDocumentId, data.worksiteId)

    const duration = plannedDurationHours(data.plannedStartAt, data.plannedEndAt)
    if (duration > type.maxDurationHours) {
      throw new Error(`La ventana solicitada (${duration} h) supera el máximo de ${type.maxDurationHours} h de este tipo de permiso.`)
    }

    const id = `permit-${nanoid()}`
    // Serie correlativa por año (PT-2026-0001), después de las validaciones de
    // arriba para que un rechazo no consuma número.
    const code = await nextCodeTx(tx, "PT", codeYear())
    const [created] = await tx.insert(preventionWorkPermits).values({
      id,
      code,
      permitTypeId: data.permitTypeId,
      worksiteId: data.worksiteId,
      taskDescription: data.taskDescription,
      location: data.location,
      riskEntryId: riskIds[0] ?? null,
      ptsDocumentId: links.ptsDocumentId ?? null,
      supervisorUserId: data.supervisorUserId,
      plannedStartAt: data.plannedStartAt,
      plannedEndAt: data.plannedEndAt,
      status: "draft",
      requestedByUserId: access.userId,
    }).returning()
    if (!created) throw new Error("No se pudo crear el permiso.")

    await addCrewMembers(tx, id, data.worksiteId, data.crew)

    if (riskIds.length > 0) {
      await tx.insert(preventionPermitRiskLinks).values(riskIds.map((riskEntryId) => ({ permitId: id, riskEntryId })))
    }

    // Los controles mínimos del tipo nacen como obligatorios; los que escribió
    // quien solicita se suman sin repetirlos.
    const controls = mergePermitControls(type.minimumControls, data.controls)
    if (controls.length > 0) {
      await tx.insert(preventionPermitControls).values(controls.map((control) => ({
        id: `pmctl-${nanoid()}`,
        permitId: id,
        description: control.description,
        isMandatory: control.isMandatory,
      })))
    }

    // AST precargado desde la MIPER: un paso por peligro con sus controles. Se
    // edita desde la ficha mientras el permiso no esté aprobado.
    const jsaSteps = links.preloadJsa ? buildJsaStepsFromRisks(riskEntries) : []
    if (jsaSteps.length > 0) {
      await tx.insert(preventionJsaSteps).values(jsaSteps.map((step) => ({
        id: `jsa-${nanoid()}`,
        permitId: id,
        stepOrder: step.stepOrder,
        stepDescription: step.stepDescription,
        hazards: step.hazards,
        controls: step.controls,
        residualRisk: step.residualRisk,
        createdByUserId: access.userId,
      })))
    }

    await history(tx, { permitId: id, changeType: "created", toStatus: "draft", reason: `Permiso ${type.name} solicitado`, afterState: created, actorUserId: access.userId })
    return created
  })
}

async function addCrewMembers(
  tx: Tx,
  permitId: string,
  worksiteId: string,
  crew: { workerId: string; role: string }[],
) {
  if (crew.length === 0) return

  const workerIds = crew.map((item) => item.workerId)
  const rows = await tx.select({ id: workers.id, worksiteId: workers.worksiteId, isActive: workers.isActive })
    .from(workers).where(inArray(workers.id, workerIds))
  const known = new Map(rows.map((row) => [row.id, row]))
  for (const workerId of workerIds) {
    const worker = known.get(workerId)
    if (!worker || !worker.isActive) throw new Error("Un integrante de la cuadrilla no existe o está inactivo.")
    if (worker.worksiteId !== worksiteId) throw new Error("No se puede asignar a la cuadrilla una persona de otra faena.")
  }

  await tx.insert(preventionPermitCrew).values(crew.map((member) => ({
    id: `pmcrew-${nanoid()}`,
    permitId,
    workerId: member.workerId,
    role: member.role,
  })))
}

export async function saveJsaSteps(input: unknown, access: PermitAccess) {
  const data = jsaStepSchema.parse(input)
  return db.transaction(async (tx) => {
    const permit = await loadPermitForMutation(tx, data.permitId, access, "prevention:permits:request")
    if (!["draft", "pending_approval"].includes(permit.status)) {
      throw new Error("El AST sólo puede editarse mientras el permiso no esté aprobado.")
    }
    await tx.delete(preventionJsaSteps).where(eq(preventionJsaSteps.permitId, permit.id))
    await tx.insert(preventionJsaSteps).values(data.steps.map((step) => ({
      id: `jsa-${nanoid()}`,
      permitId: permit.id,
      stepOrder: step.stepOrder,
      stepDescription: step.stepDescription,
      hazards: step.hazards,
      controls: step.controls,
      residualRisk: step.residualRisk,
      createdByUserId: access.userId,
    })))
    await history(tx, { permitId: permit.id, changeType: "jsa", reason: `AST actualizado con ${data.steps.length} paso(s)`, actorUserId: access.userId })
    return { steps: data.steps.length }
  })
}

async function loadPermitForMutation(tx: Tx, permitId: string, access: PermitAccess, permission: string) {
  const [permit] = await tx.select().from(preventionWorkPermits)
    .where(eq(preventionWorkPermits.id, permitId)).limit(1)
  if (!permit) throw new Error(NOT_FOUND)
  requireAccess(access, permission, permit.worksiteId)
  return permit
}

export async function verifyPermitControl(input: unknown, access: PermitAccess) {
  const data = permitControlVerificationSchema.parse(input)
  return db.transaction(async (tx) => {
    const [row] = await tx.select({ control: preventionPermitControls, permit: preventionWorkPermits })
      .from(preventionPermitControls)
      .innerJoin(preventionWorkPermits, eq(preventionPermitControls.permitId, preventionWorkPermits.id))
      .where(eq(preventionPermitControls.id, data.controlId)).limit(1)
    if (!row) throw new Error(NOT_FOUND)
    requireAccess(access, "prevention:permits:verify", row.permit.worksiteId)
    if (["closed", "cancelled", "rejected"].includes(row.permit.status)) {
      throw new Error("No se pueden verificar controles de un permiso terminado.")
    }
    const now = nowIso()
    const [updated] = await tx.update(preventionPermitControls).set({
      verified: data.verified,
      verifiedByUserId: data.verified ? access.userId : null,
      verifiedAt: data.verified ? now : null,
      notApplicableReason: data.verified ? null : data.notApplicableReason ?? null,
    }).where(eq(preventionPermitControls.id, data.controlId)).returning()
    if (!updated) throw new Error("No se pudo registrar la verificación.")
    await bumpPermitVersion(tx, row.permit.id, now)
    return updated
  })
}

/**
 * PT-6 (D23): verifica en lote los controles pendientes de un permiso, con la declaración explícita de haberlos
 * verificado en terreno y las excepciones («no aplica») una por una con su motivo.
 *
 * No quita el control: cada fila queda con la misma evidencia que `verifyPermitControl` (verificado, quién y cuándo; o el
 * motivo de por qué no aplica). Lo que suma es UNA fila de bitácora para todo el lote —con la declaración, lo verificado y
 * las excepciones— y el candado optimista: `expectedVersion` es la versión que quien verifica vio, así que si otra
 * persona verificó, aisló o midió mientras tanto el lote se rechaza entero y no pisa su trabajo.
 *
 * Orden de bloqueos igual que `verifyPermitControl` (controles y después el permiso, con el bump de versión al final): los
 * controles se toman en orden de id para que dos lotes no se crucen. El lote solo cierra controles PENDIENTES: uno ya
 * verificado o declarado «no aplica» por otra persona no se reescribe desde aquí.
 */
export async function verifyPermitControlsBatch(input: unknown, access: PermitAccess) {
  const data = permitControlsBatchSchema.parse(input)
  return db.transaction(async (tx) => {
    const permit = await loadPermitForMutation(tx, data.permitId, access, "prevention:permits:verify")
    if (["closed", "cancelled", "rejected"].includes(permit.status)) {
      throw new Error("No se pueden verificar controles de un permiso terminado.")
    }
    // Falla temprano y sin tocar nada; el candado de verdad es el UPDATE condicional del final.
    if (permit.version !== data.expectedVersion) throw new Error("El permiso cambió mientras lo editabas. Recarga y reintenta.")

    const ids = [...data.verifiedControlIds, ...data.exceptions.map((item) => item.controlId)]
    const rows = await tx.select().from(preventionPermitControls)
      .where(and(eq(preventionPermitControls.permitId, permit.id), inArray(preventionPermitControls.id, ids)))
      .orderBy(asc(preventionPermitControls.id))
      .for("update")
    if (rows.length !== ids.length) throw new Error("Alguno de los controles no pertenece a este permiso. Recarga la ficha.")
    const resolved = rows.filter((row) => row.verified || row.notApplicableReason)
    if (resolved.length > 0) {
      throw new Error(`Ya no están pendientes: ${resolved.map((row) => `«${row.description}»`).join(", ")}. Recarga la ficha y revisa lo que cambió.`)
    }

    const now = nowIso()
    if (data.verifiedControlIds.length > 0) {
      await tx.update(preventionPermitControls).set({
        verified: true,
        verifiedByUserId: access.userId,
        verifiedAt: now,
        notApplicableReason: null,
      }).where(inArray(preventionPermitControls.id, data.verifiedControlIds))
    }
    for (const exception of data.exceptions) {
      await tx.update(preventionPermitControls).set({
        verified: false,
        verifiedByUserId: null,
        verifiedAt: null,
        notApplicableReason: exception.notApplicableReason,
      }).where(eq(preventionPermitControls.id, exception.controlId))
    }

    // El candado: el permiso solo sube de versión si nadie lo movió desde que quien verifica lo abrió.
    const [bumped] = await tx.update(preventionWorkPermits)
      .set({ version: permit.version + 1, updatedAt: now })
      .where(and(eq(preventionWorkPermits.id, permit.id), eq(preventionWorkPermits.version, data.expectedVersion)))
      .returning()
    if (!bumped) throw new Error("El permiso cambió mientras lo editabas. Recarga y reintenta.")

    const byId = new Map(rows.map((row) => [row.id, row]))
    const describe = (controlId: string) => ({ id: controlId, description: byId.get(controlId)?.description ?? "" })
    const verifiedCount = data.verifiedControlIds.length
    const exceptionCount = data.exceptions.length
    await history(tx, {
      permitId: permit.id,
      changeType: "controls_verified_batch",
      reason: `Verificación en lote: ${verifiedCount} control(es) verificado(s) en terreno${exceptionCount > 0 ? ` y ${exceptionCount} marcado(s) como no aplica` : ""}.`,
      beforeState: { version: permit.version },
      afterState: {
        version: bumped.version,
        declaration: PERMIT_CONTROLS_BATCH_DECLARATION,
        verified: data.verifiedControlIds.map(describe),
        exceptions: data.exceptions.map((item) => ({ ...describe(item.controlId), notApplicableReason: item.notApplicableReason })),
      },
      actorUserId: access.userId,
    })
    return { verified: verifiedCount, exceptions: exceptionCount, version: bumped.version }
  })
}

export async function addPermitIsolation(input: unknown, access: PermitAccess) {
  const data = permitIsolationSchema.parse(input)
  return db.transaction(async (tx) => {
    const permit = await loadPermitForMutation(tx, data.permitId, access, "prevention:permits:verify")
    if (["closed", "cancelled", "rejected"].includes(permit.status)) {
      throw new Error("No se pueden registrar aislamientos en un permiso terminado.")
    }
    const [created] = await tx.insert(preventionPermitIsolations).values({
      id: `pmiso-${nanoid()}`,
      permitId: permit.id,
      energySource: data.energySource,
      equipmentTag: data.equipmentTag,
      isolationMethod: data.isolationMethod,
      lockTagId: data.lockTagId,
    }).returning()
    if (!created) throw new Error("No se pudo registrar el aislamiento.")
    await bumpPermitVersion(tx, permit.id, nowIso())
    await history(tx, { permitId: permit.id, changeType: "isolation_added", reason: `Aislamiento ${data.lockTagId} en ${data.equipmentTag}`, actorUserId: access.userId })
    return created
  })
}

export async function applyPermitIsolation(input: unknown, access: PermitAccess) {
  const data = permitIsolationApplySchema.parse(input)
  return db.transaction(async (tx) => {
    const [row] = await tx.select({ isolation: preventionPermitIsolations, permit: preventionWorkPermits })
      .from(preventionPermitIsolations)
      .innerJoin(preventionWorkPermits, eq(preventionPermitIsolations.permitId, preventionWorkPermits.id))
      .where(eq(preventionPermitIsolations.id, data.isolationId)).limit(1)
    if (!row) throw new Error(NOT_FOUND)
    requireAccess(access, "prevention:permits:verify", row.permit.worksiteId)
    if (row.isolation.removedAt) throw new Error("El aislamiento ya fue retirado.")

    const now = nowIso()
    const [updated] = await tx.update(preventionPermitIsolations).set({
      appliedByUserId: access.userId,
      appliedAt: row.isolation.appliedAt ?? now,
      verifiedZeroEnergy: data.verifiedZeroEnergy,
    }).where(eq(preventionPermitIsolations.id, data.isolationId)).returning()
    if (!updated) throw new Error("No se pudo aplicar el aislamiento.")
    await bumpPermitVersion(tx, row.permit.id, now)
    await history(tx, { permitId: row.permit.id, changeType: "isolation_applied", reason: `Aislamiento ${row.isolation.lockTagId} aplicado${data.verifiedZeroEnergy ? " con energía cero verificada" : ""}`, actorUserId: access.userId })
    return updated
  })
}

/**
 * Retirar un aislamiento con el permiso vigente equivale a devolver energía a
 * un equipo intervenido: sólo se admite con el permiso cerrado o suspendido.
 */
export async function removePermitIsolation(input: unknown, access: PermitAccess) {
  const data = permitIsolationRemoveSchema.parse(input)
  return db.transaction(async (tx) => {
    const [row] = await tx.select({ isolation: preventionPermitIsolations, permit: preventionWorkPermits })
      .from(preventionPermitIsolations)
      .innerJoin(preventionWorkPermits, eq(preventionPermitIsolations.permitId, preventionWorkPermits.id))
      .where(eq(preventionPermitIsolations.id, data.isolationId)).limit(1)
    if (!row) throw new Error(NOT_FOUND)
    requireAccess(access, "prevention:permits:verify", row.permit.worksiteId)
    if (!row.isolation.appliedAt) throw new Error("No se puede retirar un aislamiento que nunca se aplicó.")
    if (row.isolation.removedAt) throw new Error("El aislamiento ya fue retirado.")
    if (row.permit.status === "active") {
      throw new Error("No se puede retirar un aislamiento con el permiso vigente: suspende o cierra el permiso primero.")
    }

    const now = nowIso()
    const [updated] = await tx.update(preventionPermitIsolations).set({
      removedByUserId: access.userId,
      removedAt: now,
    }).where(eq(preventionPermitIsolations.id, data.isolationId)).returning()
    if (!updated) throw new Error("No se pudo retirar el aislamiento.")
    await bumpPermitVersion(tx, row.permit.id, now)
    await history(tx, { permitId: row.permit.id, changeType: "isolation_removed", reason: data.reason, actorUserId: access.userId })
    return updated
  })
}

export async function addPermitMeasurement(input: unknown, access: PermitAccess) {
  const data = permitMeasurementSchema.parse(input)
  return db.transaction(async (tx) => {
    const permit = await loadPermitForMutation(tx, data.permitId, access, "prevention:permits:verify")
    if (["closed", "cancelled", "rejected"].includes(permit.status)) {
      throw new Error("No se pueden registrar mediciones en un permiso terminado.")
    }
    // El rango se evalúa aquí y se persiste: la decisión de habilitación no
    // debe depender de recalcular límites que pudieron cambiar después.
    const withinRange =
      (data.acceptableMin == null || data.value >= data.acceptableMin)
      && (data.acceptableMax == null || data.value <= data.acceptableMax)

    const [created] = await tx.insert(preventionPermitMeasurements).values({
      id: `pmmeas-${nanoid()}`,
      permitId: permit.id,
      parameter: data.parameter,
      value: String(data.value),
      unit: data.unit,
      acceptableMin: data.acceptableMin == null ? null : String(data.acceptableMin),
      acceptableMax: data.acceptableMax == null ? null : String(data.acceptableMax),
      withinRange,
      equipmentTag: data.equipmentTag,
      calibrationDate: data.calibrationDate ?? null,
      takenByUserId: access.userId,
      takenAt: data.takenAt,
    }).returning()
    if (!created) throw new Error("No se pudo registrar la medición.")
    await bumpPermitVersion(tx, permit.id, nowIso())
    await history(tx, { permitId: permit.id, changeType: "measurement", reason: `${data.parameter} = ${data.value} ${data.unit} (${withinRange ? "en rango" : "fuera de rango"})`, actorUserId: access.userId })
    return created
  })
}

/* ── Habilitación ─────────────────────────────────────────────────────────── */

/**
 * La cuadrilla del permiso, con su acuse del AST.
 *
 * Hasta el 2026-09-19 esto además cruzaba a cada integrante contra el módulo de
 * competencias y devolvía quién no estaba habilitado. Ese módulo se retiró con
 * el seguimiento de capacitación por persona, así que la habilitación
 * individual ya no se verifica acá ni en ninguna otra parte: el permiso exige
 * cuadrilla, controles, aislaciones, mediciones, AST y acuse, y la competencia
 * de cada integrante queda fuera del control automático.
 */
async function resolveCrewEligibility(client: Client, permitId: string) {
  const crewRows = await client.select({
    id: preventionPermitCrew.id,
    workerId: preventionPermitCrew.workerId,
    // PER-001: el acuse del AST entra en la evaluación de habilitación.
    acknowledgedAt: preventionPermitCrew.acknowledgedAt,
    workerFirstName: workers.firstName,
    workerLastName: workers.lastName,
  })
    .from(preventionPermitCrew)
    .innerJoin(workers, eq(preventionPermitCrew.workerId, workers.id))
    .where(eq(preventionPermitCrew.permitId, permitId))

  const crew: PermitCrewRow[] = crewRows.map((row) => ({
    id: row.id,
    workerId: row.workerId,
    label: `${row.workerLastName}, ${row.workerFirstName}`,
    acknowledgedAt: row.acknowledgedAt,
  }))

  return { crew }
}

export async function evaluatePermitReadiness(permitId: string, access: PermitAccess): Promise<{ allowed: boolean; blockers: PermitBlocker[] }> {
  requireAccess(access, "prevention:permits:view")
  const [permit] = await db.select().from(preventionWorkPermits)
    .where(eq(preventionWorkPermits.id, permitId)).limit(1)
  if (!permit || !scopeAllows(access.scope, permit.worksiteId)) throw new Error(NOT_FOUND)
  const [type] = await db.select().from(preventionPermitTypes)
    .where(eq(preventionPermitTypes.id, permit.permitTypeId)).limit(1)
  if (!type) throw new Error(NOT_FOUND)

  const isLifting = type.category === "izaje"
  const [controls, isolations, measurements, jsaCount, eligibility, liftingGaps] = await Promise.all([
    db.select().from(preventionPermitControls).where(eq(preventionPermitControls.permitId, permitId)),
    db.select().from(preventionPermitIsolations).where(eq(preventionPermitIsolations.permitId, permitId)),
    db.select().from(preventionPermitMeasurements).where(eq(preventionPermitMeasurements.permitId, permitId)),
    db.select({ count: sql<number>`count(*)::int` }).from(preventionJsaSteps).where(eq(preventionJsaSteps.permitId, permitId)),
    resolveCrewEligibility(db, permitId),
    isLifting ? getLiftingPlanGaps(permitId) : Promise.resolve([] as string[]),
  ])
  // Sólo el operador del izaje sin licencia bloquea; el resto de la competencia
  // es advertencia y se muestra en la ficha.
  const competence = isLifting
    ? await getPermitCrewCompetence(
      { id: permit.id, worksiteId: permit.worksiteId, category: type.category },
      eligibility.crew.map((member) => ({ workerId: member.workerId, label: member.label })),
      access,
      { skipTraining: true },
    )
    : null

  return assessPermitActivation({
    liftingGaps,
    competenceBlockers: competence?.blockers ?? [],
    type: {
      requiresIsolation: type.requiresIsolation,
      requiresMeasurement: type.requiresMeasurement,
      requiresJsa: type.requiresJsa,
      requiresCrewAcknowledgement: type.requiresCrewAcknowledgement,
      measurementValidityMinutes: type.measurementValidityMinutes,
      measurementCalibrationValidityDays: type.measurementCalibrationValidityDays,
      maxDurationHours: type.maxDurationHours,
    },
    controls: controls.map((control) => ({
      id: control.id,
      description: control.description,
      isMandatory: control.isMandatory,
      verified: control.verified,
      notApplicableReason: control.notApplicableReason,
    })),
    isolations: isolations.map((item) => ({
      id: item.id,
      equipmentTag: item.equipmentTag,
      appliedAt: item.appliedAt,
      verifiedZeroEnergy: item.verifiedZeroEnergy,
      removedAt: item.removedAt,
    })),
    measurements: measurements.map((item) => ({
      parameter: item.parameter,
      withinRange: item.withinRange,
      takenAt: item.takenAt,
      calibrationDate: item.calibrationDate,
    })),
    jsaStepCount: jsaCount[0]?.count ?? 0,
    crew: eligibility.crew,
    plannedEndAt: permit.extendedUntilAt ?? permit.plannedEndAt,
    now: nowIso(),
  })
}

/**
 * D21: ¿el cierre exige resumen? Sí si el permiso pasó por una suspensión (manual o
 * automática, ambas quedan en la bitácora con `toStatus`) o tiene una medición fuera de rango.
 */
export async function permitCloseNeedsSummary(permitId: string, client: Client = db): Promise<boolean> {
  const [suspended, outOfRange] = await Promise.all([
    client.select({ id: auditLog.id }).from(auditLog).where(and(
      eq(auditLog.entityType, "permit:permit"),
      eq(auditLog.entityId, permitId),
      sql`${auditLog.newState}::jsonb ->> 'toStatus' = 'suspended'`,
    )).limit(1),
    client.select({ id: preventionPermitMeasurements.id }).from(preventionPermitMeasurements).where(and(
      eq(preventionPermitMeasurements.permitId, permitId),
      eq(preventionPermitMeasurements.withinRange, false),
    )).limit(1),
  ])
  return suspended.length > 0 || outOfRange.length > 0
}

const TRANSITION_PERMISSION: Record<string, string> = {
  pending_approval: "prevention:permits:request",
  approved: "prevention:permits:approve",
  rejected: "prevention:permits:approve",
  active: "prevention:permits:activate",
  suspended: "prevention:permits:suspend",
  closed: "prevention:permits:close",
  cancelled: "prevention:permits:request",
}

/**
 * Única puerta de cambio de estado. Activar recalcula la habilitación completa
 * en el momento: no se hereda una evaluación previa que pudo quedar obsoleta.
 */
export async function transitionWorkPermit(input: unknown, access: PermitAccess) {
  const data = permitTransitionSchema.parse(input)
  const permission = TRANSITION_PERMISSION[data.toStatus]
  if (!permission) throw new Error("Transición no soportada.")

  // La habilitación se evalúa fuera de la transacción de escritura para no
  // sostener locks durante las consultas de competencias y acreditación.
  let readiness: { allowed: boolean; blockers: PermitBlocker[] } | null = null
  if (data.toStatus === "active") {
    readiness = await evaluatePermitReadiness(data.permitId, {
      ...access,
      permissions: [...access.permissions, "prevention:permits:view"],
    })
  }

  const result = await db.transaction(async (tx) => {
    // Bloquea la fila: el plan de izaje se guarda con el mismo bloqueo, así que no
    // puede cambiar entre la compuerta de abajo y este commit.
    const [permit] = await tx.select().from(preventionWorkPermits)
      .where(eq(preventionWorkPermits.id, data.permitId)).for("update").limit(1)
    if (!permit) throw new Error(NOT_FOUND)
    requireAccess(access, permission, permit.worksiteId)
    if (permit.version !== data.expectedVersion) throw new Error("El permiso cambió mientras lo editabas. Recarga y reintenta.")
    if (!PERMIT_TRANSITIONS[permit.status]?.includes(data.toStatus)) {
      throw new Error(`Transición de permiso inválida: ${permit.status} → ${data.toStatus}.`)
    }
    if (data.toStatus === "approved" && permit.requestedByUserId === access.userId) {
      throw new Error("Quien solicita el permiso no puede aprobarlo.")
    }
    if (data.toStatus === "active" && readiness && !readiness.allowed) {
      throw new Error(`El permiso no puede habilitarse: ${readiness.blockers.map((item) => item.detail).join(" ")}`)
    }
    if (data.toStatus === "active") {
      // Segunda mirada, ya dentro de la transacción: el plan de izaje pudo
      // cambiar entre la evaluación de arriba y este commit.
      const [type] = await tx.select({ category: preventionPermitTypes.category }).from(preventionPermitTypes)
        .where(eq(preventionPermitTypes.id, permit.permitTypeId)).limit(1)
      if (type?.category === "izaje") {
        try {
          await assertLiftingPlanReady(permit.id, tx, { lock: true })
          // La licencia del operador también se relee aquí: pudo cambiar el operador o vencerse.
          const { crew } = await resolveCrewEligibility(tx, permit.id)
          const competence = await getPermitCrewCompetence(
            { id: permit.id, worksiteId: permit.worksiteId, category: type.category },
            crew.map((member) => ({ workerId: member.workerId, label: member.label })),
            { ...access, permissions: [...access.permissions, "prevention:permits:view"] },
            { skipTraining: true, client: tx },
          )
          if (competence.blockers.length > 0) {
            throw new Error(`El permiso no puede habilitarse: ${competence.blockers.map((item) => item.detail).join(" ")}`)
          }
        } catch (error) {
          if (error instanceof LiftingPlanIncompleteError) {
            throw new Error(`El permiso no puede habilitarse: ${error.gaps.map((gap) => `Plan de izaje: ${gap}.`).join(" ")}`)
          }
          throw error
        }
      }
    }
    if (data.toStatus === "closed") {
      const live = await tx.select({ id: preventionPermitIsolations.id })
        .from(preventionPermitIsolations)
        .where(and(
          eq(preventionPermitIsolations.permitId, permit.id),
          sql`${preventionPermitIsolations.appliedAt} IS NOT NULL AND ${preventionPermitIsolations.removedAt} IS NULL`,
        ))
      if (live.length > 0) {
        throw new Error(`No se puede cerrar el permiso con ${live.length} aislamiento(s) aplicados sin retirar.`)
      }
    }

    const rule = permitTransitionReasonRule({
      fromStatus: permit.status,
      toStatus: data.toStatus,
      closeNeedsSummary: data.toStatus === "closed" ? await permitCloseNeedsSummary(permit.id, tx) : false,
    })
    const reason = data.reason || rule.defaultReason || ""
    if (rule.required && reason.length < 10) {
      throw new Error("Escribe el motivo (mínimo 10 caracteres): este paso lo exige para dejar constancia.")
    }

    const now = nowIso()
    const patch: Record<string, unknown> = {
      status: data.toStatus,
      version: permit.version + 1,
      updatedAt: now,
    }
    if (data.toStatus === "pending_approval") patch.submittedAt = now
    if (data.toStatus === "approved") { patch.approvedByUserId = access.userId; patch.approvedAt = now }
    if (data.toStatus === "rejected") { patch.rejectionReason = reason }
    if (data.toStatus === "active") { patch.activatedByUserId = access.userId; patch.activatedAt = now; patch.suspendedAt = null; patch.suspendedByUserId = null; patch.suspensionReason = null }
    if (data.toStatus === "suspended") { patch.suspendedByUserId = access.userId; patch.suspendedAt = now; patch.suspensionReason = reason }
    if (data.toStatus === "closed") { patch.closedByUserId = access.userId; patch.closedAt = now; patch.closureSummary = reason }
    if (data.toStatus === "cancelled") { patch.cancelledByUserId = access.userId; patch.cancelledAt = now; patch.cancellationReason = reason }

    const [updated] = await tx.update(preventionWorkPermits).set(patch)
      .where(and(eq(preventionWorkPermits.id, permit.id), eq(preventionWorkPermits.version, data.expectedVersion)))
      .returning()
    if (!updated) throw new Error("El permiso cambió mientras lo editabas. Recarga y reintenta.")
    await history(tx, { permitId: permit.id, changeType: "status", fromStatus: permit.status, toStatus: data.toStatus, reason, beforeState: permit, afterState: updated, actorUserId: access.userId })
    return updated
  })

  await notifyPermitTransition(result, data.toStatus, access.userId)
  return result
}

export async function extendWorkPermit(input: unknown, access: PermitAccess) {
  const data = permitExtensionSchema.parse(input)
  return db.transaction(async (tx) => {
    const permit = await loadPermitForMutation(tx, data.permitId, access, "prevention:permits:approve")
    if (permit.version !== data.expectedVersion) throw new Error("El permiso cambió mientras lo editabas. Recarga y reintenta.")
    if (!["approved", "active"].includes(permit.status)) {
      throw new Error("Sólo un permiso aprobado o vigente puede extenderse.")
    }
    const currentEnd = permit.extendedUntilAt ?? permit.plannedEndAt
    if (Date.parse(data.extendedUntilAt) <= Date.parse(currentEnd)) {
      throw new Error("La extensión debe ser posterior al término vigente.")
    }
    const [type] = await tx.select().from(preventionPermitTypes)
      .where(eq(preventionPermitTypes.id, permit.permitTypeId)).limit(1)
    if (!type) throw new Error(NOT_FOUND)
    const total = plannedDurationHours(permit.plannedStartAt, data.extendedUntilAt)
    if (total > type.maxDurationHours) {
      throw new Error(`La extensión llevaría el permiso a ${Math.round(total)} h y el máximo del tipo es ${type.maxDurationHours} h.`)
    }

    const now = nowIso()
    const [updated] = await tx.update(preventionWorkPermits).set({
      extendedUntilAt: data.extendedUntilAt,
      extensionReason: data.reason,
      version: permit.version + 1,
      updatedAt: now,
    }).where(and(eq(preventionWorkPermits.id, permit.id), eq(preventionWorkPermits.version, data.expectedVersion))).returning()
    if (!updated) throw new Error("El permiso cambió mientras lo editabas. Recarga y reintenta.")
    await history(tx, { permitId: permit.id, changeType: "extended", reason: data.reason, beforeState: permit, afterState: updated, actorUserId: access.userId })
    return updated
  })
}

/**
 * PREV-M06 (D27): las dos vías de acuse aplican la misma ventana que muestra la
 * vista pública (`permitCrewAckWindow`). Sin TTL: el enlace caduca cuando el
 * permiso termina, no por tiempo.
 */
function assertPermitAckWindowOpen(status: string) {
  const window = permitCrewAckWindow(status)
  if (!window.open) throw new Error(window.reason)
}

/** Pasos del AST y controles del permiso: lo que el trabajador acusa. */
export async function loadPermitAstSource(executor: DB | Tx, permitId: string): Promise<PermitAstSource> {
  const [steps, controls] = await Promise.all([
    executor.select({
      stepOrder: preventionJsaSteps.stepOrder,
      hazards: preventionJsaSteps.hazards,
      controls: preventionJsaSteps.controls,
    }).from(preventionJsaSteps).where(eq(preventionJsaSteps.permitId, permitId)),
    executor.select({ description: preventionPermitControls.description })
      .from(preventionPermitControls).where(eq(preventionPermitControls.permitId, permitId)),
  ])
  return { steps, controls }
}

/**
 * ¿Con este acuse ya no queda nadie sin acusar? Se lee dentro de la misma transacción: la fila del permiso está
 * bloqueada, así que los acuses se serializan y exactamente uno ve «ninguno pendiente». Devuelve el tamaño de la
 * cuadrilla cuando fue el último (PV-8) y `null` si faltan integrantes.
 */
async function crewSizeIfAllAcknowledged(tx: Tx, permitId: string): Promise<number | null> {
  const [counts] = await tx.select({
    total: sql<number>`count(*)::int`,
    pending: sql<number>`(count(*) FILTER (WHERE ${preventionPermitCrew.acknowledgedAt} IS NULL))::int`,
  }).from(preventionPermitCrew).where(eq(preventionPermitCrew.permitId, permitId))
  return counts && counts.total > 0 && counts.pending === 0 ? counts.total : null
}

/** Acuse del propio integrante de la cuadrilla sobre el AST y los controles. */
export async function acknowledgePermitCrew(input: unknown, access: PermitAccess) {
  requireAccess(access, "prevention:permits:view")
  const data = permitCrewAckSchema.parse(input)

  const { crew, completedBy } = await db.transaction(async (tx) => {
    const [row] = await tx.select({
      crew: preventionPermitCrew,
      permit: preventionWorkPermits,
      crewUserId: users.id,
    })
      .from(preventionPermitCrew)
      .innerJoin(preventionWorkPermits, eq(preventionPermitCrew.permitId, preventionWorkPermits.id))
      .leftJoin(users, eq(users.workerId, preventionPermitCrew.workerId))
      .where(eq(preventionPermitCrew.id, data.crewId)).limit(1)
      // PREV-M06: la fila del integrante y la del permiso quedan bloqueadas
      // hasta el commit. Sin esto, un cierre concurrente podía pasar entre la
      // lectura del estado y la escritura del acuse. `users` va en LEFT JOIN y
      // Postgres no bloquea el lado anulable: se nombran las dos tablas.
      .for("update", { of: [preventionPermitCrew, preventionWorkPermits] })
    if (!row) throw new Error(NOT_FOUND)
    if (row.crewUserId !== access.userId) throw new Error("Sólo el propio integrante puede acusar el AST del permiso.")
    if (row.crew.acknowledgedAt) throw new Error("Este integrante ya acusó el permiso.")
    assertPermitAckWindowOpen(row.permit.status)

    const now = nowIso()
    // F19: la firma incluye el digest del AST que había al acusar.
    const astSha256 = permitAstDigest(await loadPermitAstSource(tx, row.permit.id))
    const signature = createHash("sha256").update(JSON.stringify({
      crewId: row.crew.id, permitId: row.permit.id, userId: access.userId, acknowledgedAt: now, astSha256,
    })).digest("hex")
    const [updated] = await tx.update(preventionPermitCrew).set({
      acknowledgedAt: now,
      acknowledgementSha256: signature,
      acknowledgementChannel: "account",
    }).where(and(eq(preventionPermitCrew.id, row.crew.id), sql`${preventionPermitCrew.acknowledgedAt} IS NULL`)).returning()
    if (!updated) throw new Error("Este integrante ya acusó el permiso.")
    const crewSize = await crewSizeIfAllAcknowledged(tx, row.permit.id)
    return { crew: updated, completedBy: crewSize === null ? null : { permit: row.permit, crewSize } }
  })
  // PV-8: después del commit, y sólo con el acuse que completó la cuadrilla.
  if (completedBy) await notifyCrewAcknowledgedSafely(completedBy.permit, completedBy.crewSize, access.userId)
  return crew
}

/**
 * `PER-002` (auditoría 2026-09-14): acuse del AST **sin cuenta de usuario**.
 *
 * `acknowledgePermitCrew` exigía `row.crewUserId === access.userId`. Como el
 * acuse de la cuadrilla es además un bloqueador configurable de la activación
 * (`PER-001`), un tipo de permiso que lo exigiera era inactivable para
 * cualquier cuadrilla sin cuentas: el respaldo del briefing quedaba en papel o
 * el permiso no arrancaba.
 *
 * La vía alternativa es la misma que ya usan PPA y TAE: un enlace-capacidad
 * con token HMAC derivado del id del integrante. Abre exactamente una fila de
 * cuadrilla, así que sigue siendo cierto que nadie acusa por otra persona.
 *
 * QUEDA POR DECIDIR (producto): si el acuse por enlace debe valer lo mismo que
 * el acuse con cuenta para levantar el bloqueador `crew_ack_missing`. Aquí vale
 * —el bloqueador pregunta por `acknowledgedAt`, y negárselo dejaría el permiso
 * igual de inactivable que antes—, y el canal queda registrado para que la
 * política pueda endurecerse sin migrar datos.
 */
export async function acknowledgePermitCrewByPublicToken(
  input: { crewId: string; token: string },
  context: { ip?: string | null; userAgent?: string | null } = {},
) {
  const crewId = String(input.crewId ?? "")
  if (!crewId) throw new Error(NOT_FOUND)
  // PREV-M06: vencido y falso se distinguen —el vencido lo emitimos nosotros y
  // el trabajador necesita saber que debe pedir otro—, sin tocar la base, así
  // que el mensaje no dice nada sobre si el integrante existe.
  const tokenStatus = checkPreventionAckToken("permiso", crewId, input.token)
  if (tokenStatus === "expired") throw new Error(PREVENTION_ACK_EXPIRED_MESSAGE)
  if (tokenStatus !== "valid") throw new Error(NOT_FOUND)

  const { crew, completedBy } = await db.transaction(async (tx) => {
    const [row] = await tx.select({
      crew: preventionPermitCrew,
      permit: preventionWorkPermits,
    })
      .from(preventionPermitCrew)
      .innerJoin(preventionWorkPermits, eq(preventionPermitCrew.permitId, preventionWorkPermits.id))
      .where(eq(preventionPermitCrew.id, crewId)).limit(1)
      .for("update") // PREV-M06: ver `acknowledgePermitCrew`.
    if (!row) throw new Error(NOT_FOUND)
    if (row.crew.acknowledgedAt) {
      // OFF-7 (D53): un acuse tocado sin señal se reintenta solo desde el teléfono, y puede que el primer envío SÍ llegó
      // (se cayó la respuesta, no la petición). Si el acuse previo fue por este mismo enlace, el reintento es el mismo
      // acuse: se responde ok con el registro de la primera vez (su hora, la del servidor), sin tocarlo ni avisar de nuevo.
      // Va ANTES de la ventana: el permiso pudo cerrarse entre el primer envío y el reintento, y eso no invalida lo ya
      // acusado. Un acuse previo con cuenta sí es otro canal: sigue siendo «ya acusó».
      if (row.crew.acknowledgementChannel === "public_token") return { crew: row.crew, completedBy: null }
      throw new Error("Este integrante ya acusó el permiso.")
    }
    assertPermitAckWindowOpen(row.permit.status)

    const now = nowIso()
    const astSha256 = permitAstDigest(await loadPermitAstSource(tx, row.permit.id))
    const signature = createHash("sha256").update(JSON.stringify({
      crewId: row.crew.id, permitId: row.permit.id, userId: null, channel: "public_token", acknowledgedAt: now, astSha256,
    })).digest("hex")
    const [updated] = await tx.update(preventionPermitCrew).set({
      acknowledgedAt: now,
      acknowledgementSha256: signature,
      acknowledgementChannel: "public_token",
      acknowledgementIp: context.ip ?? null,
      acknowledgementUserAgent: context.userAgent ?? null,
    }).where(and(eq(preventionPermitCrew.id, row.crew.id), sql`${preventionPermitCrew.acknowledgedAt} IS NULL`)).returning()
    if (!updated) throw new Error("Este integrante ya acusó el permiso.")
    const crewSize = await crewSizeIfAllAcknowledged(tx, row.permit.id)
    return { crew: updated, completedBy: crewSize === null ? null : { permit: row.permit, crewSize } }
  })
  // PV-8: no hay usuario que excluir (acusó por enlace, sin cuenta).
  if (completedBy) await notifyCrewAcknowledgedSafely(completedBy.permit, completedBy.crewSize, null)
  return crew
}

/**
 * Suspende automáticamente los permisos VIGENTES cuya ventana ya venció.
 *
 * Sólo `active` (#18): `approved → suspended` no existe en `PERMIT_TRANSITIONS`,
 * y un barrido de sistema no puede saltarse la máquina de estados que el
 * servicio sí respeta. Un permiso aprobado y vencido tampoco habilita trabajo
 * —activarlo lo bloquea `window_expired` en `assessPermitActivation`—, así que
 * se deja en `approved` para que una persona lo extienda o lo cancele.
 * Cancelarlo aquí no es posible sin actor: el CHECK
 * `prevention_work_permit_cancel_consistent` exige `cancelledByUserId`.
 */
export async function suspendExpiredPermits() {
  const now = nowIso()
  const candidates = await db.select().from(preventionWorkPermits)
    .where(eq(preventionWorkPermits.status, "active"))
  const expired = candidates.filter((permit) => isPermitExpired(permit, now))
  if (expired.length === 0) return { suspended: 0 }

  let suspended = 0
  for (const permit of expired) {
    const updated = await db.transaction(async (tx) => {
      const [updated] = await tx.update(preventionWorkPermits).set({
        status: "suspended",
        suspendedAt: now,
        // NULL = suspensión del sistema, no de una persona. Atribuírsela al
        // supervisor falsearía el registro: él no ejecutó el acto. El FK es
        // `onDelete: "restrict"`, así que NULL nunca puede significar "usuario
        // borrado" — acá es inequívoco. Si algún día aparece un tercer tipo de
        // actor (integración externa, mandante), migrar al discriminador
        // `actorType` que ya usa `ppa.ts:98`.
        suspendedByUserId: null,
        suspensionReason: "Suspensión automática: la ventana autorizada del permiso venció.",
        version: permit.version + 1,
        updatedAt: now,
      }).where(and(
        eq(preventionWorkPermits.id, permit.id),
        eq(preventionWorkPermits.version, permit.version),
        eq(preventionWorkPermits.status, "active"),
      )).returning()
      if (updated) {
        await history(tx, { permitId: permit.id, changeType: "status", fromStatus: permit.status, toStatus: "suspended", reason: "Vigencia del permiso vencida", actorUserId: null })
      }
      return updated ?? null
    })
    // Un CAS perdido (alguien lo cerró o extendió entremedio) no es una
    // suspensión: no se cuenta ni se avisa.
    if (updated) {
      suspended += 1
      await notifyPermitTransition(updated, "suspended", null)
    }
  }
  return { suspended }
}

/* ── Consultas ────────────────────────────────────────────────────────────── */

export async function listWorkPermits(access: PermitAccess) {
  requireAccess(access, "prevention:permits:view")
  return db.select({
    permit: preventionWorkPermits,
    typeName: preventionPermitTypes.name,
    typeCode: preventionPermitTypes.code,
    worksiteName: worksites.name,
    crewCount: sql<number>`(SELECT COUNT(*)::int FROM prevention_permit_crew c WHERE c.permit_id = ${preventionWorkPermits.id})`,
    acknowledgedCount: sql<number>`(SELECT COUNT(*)::int FROM prevention_permit_crew c WHERE c.permit_id = ${preventionWorkPermits.id} AND c.acknowledged_at IS NOT NULL)`,
    openIsolationCount: sql<number>`(SELECT COUNT(*)::int FROM prevention_permit_isolations i WHERE i.permit_id = ${preventionWorkPermits.id} AND i.applied_at IS NOT NULL AND i.removed_at IS NULL)`,
  })
    .from(preventionWorkPermits)
    .innerJoin(preventionPermitTypes, eq(preventionWorkPermits.permitTypeId, preventionPermitTypes.id))
    .innerJoin(worksites, eq(preventionWorkPermits.worksiteId, worksites.id))
    .where(scopeCondition(access.scope, preventionWorkPermits.worksiteId))
    .orderBy(desc(preventionWorkPermits.plannedStartAt))
    .limit(500)
}

export async function getWorkPermitDetail(permitId: string, access: PermitAccess) {
  requireAccess(access, "prevention:permits:view")
  const supervisor = alias(users, "permit_supervisor")
  const requester = alias(users, "permit_requester")
  const [permit] = await db.select({
    permit: preventionWorkPermits,
    typeName: preventionPermitTypes.name,
    typeCode: preventionPermitTypes.code,
    typeCategory: preventionPermitTypes.category,
    requiresIsolation: preventionPermitTypes.requiresIsolation,
    requiresMeasurement: preventionPermitTypes.requiresMeasurement,
    requiresJsa: preventionPermitTypes.requiresJsa,
    requiresCrewAcknowledgement: preventionPermitTypes.requiresCrewAcknowledgement,
    measurementValidityMinutes: preventionPermitTypes.measurementValidityMinutes,
    maxDurationHours: preventionPermitTypes.maxDurationHours,
    worksiteName: worksites.name,
    supervisorName: supervisor.name,
    requesterName: requester.name,
  })
    .from(preventionWorkPermits)
    .innerJoin(preventionPermitTypes, eq(preventionWorkPermits.permitTypeId, preventionPermitTypes.id))
    .innerJoin(worksites, eq(preventionWorkPermits.worksiteId, worksites.id))
    .innerJoin(supervisor, eq(preventionWorkPermits.supervisorUserId, supervisor.id))
    .innerJoin(requester, eq(preventionWorkPermits.requestedByUserId, requester.id))
    .where(eq(preventionWorkPermits.id, permitId)).limit(1)
  if (!permit || !scopeAllows(access.scope, permit.permit.worksiteId)) return null

  const [controls, isolations, measurements, jsaSteps, crewRows] = await Promise.all([
    db.select().from(preventionPermitControls).where(eq(preventionPermitControls.permitId, permitId)),
    db.select().from(preventionPermitIsolations).where(eq(preventionPermitIsolations.permitId, permitId)),
    db.select().from(preventionPermitMeasurements).where(eq(preventionPermitMeasurements.permitId, permitId)).orderBy(desc(preventionPermitMeasurements.takenAt)),
    db.select().from(preventionJsaSteps).where(eq(preventionJsaSteps.permitId, permitId)).orderBy(asc(preventionJsaSteps.stepOrder)),
    // Consulta propia y no `resolveCrewEligibility`: la vista de detalle necesita
    // rol, acuse y el usuario ligado a cada integrante (para el botón de acuse
    // propio), que esa función no trae porque sólo la usa la evaluación de
    // habilitación.
    db.select({
      id: preventionPermitCrew.id,
      workerId: preventionPermitCrew.workerId,
      role: preventionPermitCrew.role,
      acknowledgedAt: preventionPermitCrew.acknowledgedAt,
      workerFirstName: workers.firstName,
      workerLastName: workers.lastName,
      crewUserId: users.id,
    })
      .from(preventionPermitCrew)
      .innerJoin(workers, eq(preventionPermitCrew.workerId, workers.id))
      .leftJoin(users, eq(users.workerId, preventionPermitCrew.workerId))
      .where(eq(preventionPermitCrew.permitId, permitId))
      .orderBy(asc(workers.lastName)),
  ])

  // Tener cuenta no basta para acusar con ella: quien no puede abrir el permiso (la cuenta de sólo lo propio, un
  // mecánico, una cuenta desactivada) acusa por su enlace, igual que quien no tiene ninguna.
  const canOpen = new Set(await getUserIdsWithPermissionForWorksite("prevention:permits:view", permit.permit.worksiteId))
  const crew = crewRows.map((row) => ({ ...row, crewUserId: row.crewUserId && canOpen.has(row.crewUserId) ? row.crewUserId : null }))
  return { ...permit, controls, isolations, measurements, jsaSteps, crew }
}

export async function listPermitTypes(access: PermitAccess) {
  requireAccess(access, "prevention:permits:view")
  return db.select().from(preventionPermitTypes).orderBy(asc(preventionPermitTypes.code))
}

/** Faenas visibles para el alcance, para poblar el formulario de alta. */
export async function listPermitWorksites(access: PermitAccess) {
  requireAccess(access, "prevention:permits:view")
  if (access.scope.mode === "none") return []
  return db.select({ id: worksites.id, name: worksites.name })
    .from(worksites)
    .where(and(
      eq(worksites.isActive, true),
      access.scope.mode === "some" ? inArray(worksites.id, access.scope.ids) : undefined,
    ))
    .orderBy(asc(worksites.name))
}

/**
 * Dotación activa dentro del alcance, para armar la cuadrilla.
 *
 * Devuelve `worksiteId` porque el servicio rechaza asignar a alguien de otra
 * faena a la cuadrilla: el formulario filtra por la faena elegida y así el
 * rechazo no aparece recién al enviar.
 */
export async function listPermitWorkers(access: PermitAccess) {
  requireAccess(access, "prevention:permits:view")
  if (access.scope.mode === "none") return []
  return db.select({
    id: workers.id,
    firstName: workers.firstName,
    lastName: workers.lastName,
    position: workers.position,
    worksiteId: workers.worksiteId,
  })
    .from(workers)
    .where(and(
      eq(workers.isActive, true),
      access.scope.mode === "some" ? inArray(workers.worksiteId, access.scope.ids) : undefined,
    ))
    .orderBy(asc(workers.lastName), asc(workers.firstName))
    .limit(2000)
}

/**
 * Candidatos a supervisor del permiso: personas habilitadas para verificar
 * controles en terreno.
 *
 * Devuelve `worksiteIds` porque `createWorkPermit` exige que el supervisor
 * verifique en la faena del permiso (#21): el formulario filtra por la faena
 * elegida y así el rechazo no aparece recién al enviar. Misma fuente que el
 * servicio (`getUserIdsWithPermissionForWorksite`), una consulta por faena del
 * alcance —son pocas—.
 */
export async function listPermitSupervisors(access: PermitAccess) {
  requireAccess(access, "prevention:permits:view")
  const permitWorksites = await listPermitWorksites(access)
  const byWorksite = await Promise.all(permitWorksites.map(async (worksite) => ({
    worksiteId: worksite.id,
    userIds: await getUserIdsWithPermissionForWorksite("prevention:permits:verify", worksite.id),
  })))
  const worksitesByUser = new Map<string, string[]>()
  for (const { worksiteId, userIds } of byWorksite) {
    for (const userId of userIds) worksitesByUser.set(userId, [...(worksitesByUser.get(userId) ?? []), worksiteId])
  }
  if (worksitesByUser.size === 0) return []
  const rows = await db.select({ id: users.id, name: users.name })
    .from(users)
    .where(and(inArray(users.id, [...worksitesByUser.keys()]), eq(users.isActive, true)))
    .orderBy(asc(users.name))
  return rows.map((row) => ({ ...row, worksiteIds: worksitesByUser.get(row.id) ?? [] }))
}

/* ── Tanda 3: vínculos, competencia e impreso ─────────────────────────────── */

/** Peligros de la MIPER vigente de una faena, con sus controles, para el alta del permiso. */
export async function listPermitRiskOptions(worksiteId: string, access: PermitAccess) {
  requireAccess(access, "prevention:permits:view", worksiteId)
  return listPublishedRiskOptions(worksiteId)
}

/** PTS vigentes que se pueden referenciar desde un permiso. */
export async function listPermitPtsOptions(access: PermitAccess) {
  requireAccess(access, "prevention:permits:view")
  return listPtsOptions()
}

/** Peligros de la MIPER y PTS vinculados a un permiso. */
export async function getPermitLinksForDetail(
  permit: { id: string; riskEntryId: string | null; ptsDocumentId: string | null; worksiteId: string },
  access: PermitAccess,
) {
  requireAccess(access, "prevention:permits:view", permit.worksiteId)
  return getPermitLinks(permit)
}

/**
 * Competencia de la cuadrilla (curso del art. 16 y, en izaje, licencia). Es
 * advertencia: la lista de bloqueos de la habilitación sólo toma de aquí al
 * operador del izaje sin licencia.
 */
export async function getPermitCompetence(
  permit: { id: string; worksiteId: string; category: string },
  crew: readonly { workerId: string; label: string }[],
  access: PermitAccess,
) {
  requireAccess(access, "prevention:permits:view", permit.worksiteId)
  return getPermitCrewCompetence(permit, crew, access)
}

/** Todo lo que lleva el impreso del permiso (CTL-16). `null` si no existe o está fuera de alcance. */
export async function getPermitPrintData(permitId: string, access: PermitAccess) {
  const detail = await getWorkPermitDetail(permitId, access)
  if (!detail) return null
  const permit = detail.permit
  const crewForCompetence = detail.crew.map((item) => ({ workerId: item.workerId, label: `${item.workerLastName}, ${item.workerFirstName}` }))
  const actorIds = [permit.approvedByUserId, permit.activatedByUserId, permit.closedByUserId].filter((id): id is string => Boolean(id))
  const [links, competence, liftingPlan, company, preventionProfile, actors] = await Promise.all([
    getPermitLinks(permit),
    getPermitCrewCompetence({ id: permit.id, worksiteId: permit.worksiteId, category: detail.typeCategory }, crewForCompetence, access),
    detail.typeCategory === "izaje" ? getLiftingPlanForPermit(permit.id) : Promise.resolve(null),
    getCompanyProfile(),
    getPreventionCompanyProfile(),
    actorIds.length === 0 ? Promise.resolve([]) : db.select({ id: users.id, name: users.name }).from(users).where(inArray(users.id, actorIds)),
  ])
  const nameOf = (id: string | null) => (id ? actors.find((actor) => actor.id === id)?.name ?? null : null)
  return {
    ...detail,
    links,
    competence,
    liftingPlan,
    company,
    adminOrganization: preventionProfile.adminOrganization,
    approverName: nameOf(permit.approvedByUserId),
    activatorName: nameOf(permit.activatedByUserId),
    closerName: nameOf(permit.closedByUserId),
  }
}
