import { and, asc, desc, eq, inArray, sql } from "drizzle-orm"
import { z } from "zod"
import { db, type DB, type Tx } from "@/db"
import {
  preventionExposureAgents,
  preventionHeatAlertLog,
  preventionHeatPlans,
  worksites,
} from "@/db/schema"
import { recordModuleHistory } from "@/lib/audit"
import { nanoid } from "@/lib/id"
import { isUniqueViolation } from "@/lib/action-error"
import type { WorksiteScope } from "@/lib/auth/scope"
import {
  HEAT_OBLIGATION_KEYS,
  HEAT_TGBH_AGENT,
  heatAlertMissingToday,
  heatObligationsWithoutBackup,
  heatSeasonOf,
  normalizeHeatObligations,
  validateHeatAlertInput,
} from "@/lib/prevention/heat"
import { claimPreventionEvidenceUpload, PreventionEvidenceError } from "@/lib/services/prevention-evidence-upload"
import { resolveHeatEvidenceFile } from "@/lib/storage/config"
import { todayInChile } from "@/lib/utils"

/* ── Calor (RIE-16) ─────────────────────────────────────────────────────────
 * Plan por faena y temporada con las obligaciones a-d del art. 98 bis DS 594 y
 * registro diario de la alerta consultada (letra a). Gestionar exige
 * `prevention:heat:manage`; ver, `prevention:hygiene:view`.
 */

type Client = DB | Tx

export interface HeatAccess {
  userId: string
  scope: WorksiteScope
  permissions: readonly string[]
}

/** Traduce el rechazo del reclamo a un error de negocio legible. */
async function claimEvidence(tx: Tx, input: Parameters<typeof claimPreventionEvidenceUpload>[1]) {
  try {
    await claimPreventionEvidenceUpload(tx, input)
  } catch (error) {
    if (error instanceof PreventionEvidenceError) throw new Error(error.message)
    throw error
  }
}

const NOT_FOUND = "Registro de calor no encontrado o fuera de alcance."

function scopeAllows(scope: WorksiteScope, worksiteId: string) {
  return scope.mode === "all" || (scope.mode === "some" && scope.ids.includes(worksiteId))
}

function requireAccess(access: HeatAccess, permission: string, worksiteId?: string) {
  if (!access.permissions.includes(permission) || (worksiteId && !scopeAllows(access.scope, worksiteId))) {
    throw new Error(NOT_FOUND)
  }
}

function plainDate() {
  return z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Fecha inválida.")
}

/** Cada ruta de evidencia tiene que ser una de este dominio y no salirse de su carpeta. */
function assertHeatEvidencePaths(paths: readonly (string | null)[]) {
  for (const value of paths) {
    if (value && !resolveHeatEvidenceFile(value)) throw new Error("La evidencia adjunta no es válida: vuelve a subir el archivo.")
  }
}

/* ── Agente «Calor (TGBH)» ────────────────────────────────────────────────── */

/**
 * Siembra, de forma idempotente por código, el agente de exposición «Calor
 * (TGBH)» del catálogo de higiene. No declara límite: el DS 594 lo da según la
 * carga de trabajo, y un límite sin tabla verificada sería inventarlo; sin
 * límite, las mediciones salen «no comparables», no «cumple».
 */
export async function ensureHeatTgbhAgent(client: Client, userId: string): Promise<{ id: string; created: boolean }> {
  const [existing] = await client.select({ id: preventionExposureAgents.id }).from(preventionExposureAgents)
    .where(eq(preventionExposureAgents.code, HEAT_TGBH_AGENT.code)).limit(1)
  if (existing) return { id: existing.id, created: false }
  const id = `expag-${nanoid()}`
  const [created] = await client.insert(preventionExposureAgents).values({
    id,
    code: HEAT_TGBH_AGENT.code,
    name: HEAT_TGBH_AGENT.name,
    agentType: "physical",
    unit: HEAT_TGBH_AGENT.unit,
    permissibleLimit: null,
    limitBasis: HEAT_TGBH_AGENT.limitBasis,
    surveillanceProtocol: "frio_calor",
    createdByUserId: userId,
  }).onConflictDoNothing({ target: preventionExposureAgents.code }).returning({ id: preventionExposureAgents.id })
  if (created) return { id: created.id, created: true }
  const [raced] = await client.select({ id: preventionExposureAgents.id }).from(preventionExposureAgents)
    .where(eq(preventionExposureAgents.code, HEAT_TGBH_AGENT.code)).limit(1)
  if (!raced) throw new Error("No se pudo registrar el agente Calor (TGBH).")
  return { id: raced.id, created: false }
}

/* ── Plan de calor ────────────────────────────────────────────────────────── */

const obligationSchema = z.object({
  done: z.boolean(),
  evidencePath: z.string().trim().max(500).nullable().optional(),
  note: z.string().trim().max(2000).nullable().optional(),
})

const planSchema = z.object({
  worksiteId: z.string().min(1),
  season: z.number().int().min(2025).max(2100),
  obligations: z.object({ a: obligationSchema, b: obligationSchema, c: obligationSchema, d: obligationSchema }),
  measures: z.string().trim().max(4000).nullable().optional(),
  status: z.enum(["borrador", "vigente", "archivado"]),
})

/**
 * Crea o actualiza el plan de calor de una faena y temporada. «Vigente» deja
 * como aprobador a quien lo guarda, con la fecha; no admite una letra marcada
 * cumplida sin evidencia ni nota que la respalde.
 */
export async function saveHeatPlan(input: unknown, access: HeatAccess) {
  const data = planSchema.parse(input)
  requireAccess(access, "prevention:heat:manage", data.worksiteId)
  const obligations = normalizeHeatObligations(data.obligations)
  assertHeatEvidencePaths(HEAT_OBLIGATION_KEYS.map((key) => obligations[key].evidencePath))
  if (data.status === "vigente") {
    const unbacked = heatObligationsWithoutBackup(obligations)
    if (unbacked.length > 0) {
      throw new Error(`Para dejar el plan vigente, respalda con evidencia o nota las letras cumplidas: ${unbacked.join(", ")}.`)
    }
  }
  const now = new Date().toISOString()
  const measures = data.measures?.trim() || null

  return db.transaction(async (tx) => {
    const [existing] = await tx.select().from(preventionHeatPlans)
      .where(and(eq(preventionHeatPlans.worksiteId, data.worksiteId), eq(preventionHeatPlans.season, data.season)))
      .for("update").limit(1)
    const approval = data.status === "vigente"
      ? existing?.status === "vigente" && existing.approvedByUserId
        ? { approvedByUserId: existing.approvedByUserId, approvedAt: existing.approvedAt }
        : { approvedByUserId: access.userId, approvedAt: now }
      : { approvedByUserId: null, approvedAt: null }
    let saved: typeof preventionHeatPlans.$inferSelect | undefined
    if (existing) {
      ;[saved] = await tx.update(preventionHeatPlans)
        .set({ obligations, measures, status: data.status, ...approval, updatedAt: now })
        .where(eq(preventionHeatPlans.id, existing.id)).returning()
    } else {
      ;[saved] = await tx.insert(preventionHeatPlans).values({
        id: `heatpl-${nanoid()}`,
        worksiteId: data.worksiteId,
        season: data.season,
        obligations,
        measures,
        status: data.status,
        ...approval,
        createdByUserId: access.userId,
      }).returning()
    }
    if (!saved) throw new Error("No se pudo guardar el plan de calor.")
    // Cada archivo tiene que haberse subido por la plataforma y queda ligado a la faena (B2).
    for (const key of HEAT_OBLIGATION_KEYS) {
      const evidencePath = obligations[key].evidencePath
      if (evidencePath) {
        await claimEvidence(tx, { path: evidencePath, domain: "heat", worksiteId: data.worksiteId, userId: access.userId })
      }
    }
    // El agente del catálogo se siembra al empezar a usar el plan: idempotente.
    await ensureHeatTgbhAgent(tx, access.userId)
    await recordModuleHistory(tx, {
      module: "hygiene", entityType: "heat_plan", entityId: saved.id, worksiteId: saved.worksiteId,
      changeType: existing ? "updated" : "created",
      reason: `Plan de calor ${saved.season}-${saved.season + 1} (${saved.status})`,
      beforeState: existing, afterState: saved, actorUserId: access.userId,
    })
    return saved
  })
}

export async function listHeatPlans(access: HeatAccess, season: number) {
  requireAccess(access, "prevention:hygiene:view")
  if (access.scope.mode === "none") return []
  return db.select({ plan: preventionHeatPlans, worksiteName: worksites.name })
    .from(preventionHeatPlans)
    .innerJoin(worksites, eq(worksites.id, preventionHeatPlans.worksiteId))
    .where(and(
      eq(preventionHeatPlans.season, season),
      access.scope.mode === "some" ? inArray(preventionHeatPlans.worksiteId, access.scope.ids) : undefined,
    ))
    .orderBy(asc(worksites.name))
}

/* ── Registro diario de la alerta ─────────────────────────────────────────── */

const alertSchema = z.object({
  worksiteId: z.string().min(1),
  alertDate: plainDate(),
  source: z.enum(["dmc", "senapred", "otra"]),
  level: z.enum(["sin_alerta", "aviso", "alerta", "alarma", "temprana_preventiva", "amarilla", "roja"]),
  maxTemperatureC: z.number().int().min(-20).max(60).nullable().optional(),
  measures: z.string().trim().max(2000).nullable().optional(),
})

/** Un registro por faena y día; con alerta, las medidas son obligatorias. */
export async function recordHeatAlert(input: unknown, access: HeatAccess) {
  const data = alertSchema.parse(input)
  requireAccess(access, "prevention:heat:manage", data.worksiteId)
  const problem = validateHeatAlertInput(data)
  if (problem) throw new Error(problem)
  if (data.alertDate > todayInChile()) throw new Error("No se puede registrar la alerta de un día que todavía no llega.")

  try {
    return await db.transaction(async (tx) => {
      const [created] = await tx.insert(preventionHeatAlertLog).values({
        id: `heatal-${nanoid()}`,
        worksiteId: data.worksiteId,
        alertDate: data.alertDate,
        source: data.source,
        level: data.level,
        maxTemperatureC: data.maxTemperatureC ?? null,
        measures: data.measures?.trim() || null,
        recordedByUserId: access.userId,
      }).returning()
      if (!created) throw new Error("No se pudo registrar la alerta.")
      await recordModuleHistory(tx, {
        module: "hygiene", entityType: "heat_alert", entityId: created.id, worksiteId: created.worksiteId,
        changeType: "created", reason: `Alerta de calor del ${created.alertDate}: ${created.level}`,
        afterState: created, actorUserId: access.userId,
      })
      return created
    })
  } catch (error) {
    if (isUniqueViolation(error)) throw new Error("Ya hay un registro de la alerta de esa faena para ese día.")
    throw error
  }
}

export async function listHeatAlerts(access: HeatAccess, options: { worksiteId?: string; limit?: number } = {}) {
  requireAccess(access, "prevention:hygiene:view")
  if (access.scope.mode === "none") return []
  return db.select({ alert: preventionHeatAlertLog, worksiteName: worksites.name })
    .from(preventionHeatAlertLog)
    .innerJoin(worksites, eq(worksites.id, preventionHeatAlertLog.worksiteId))
    .where(and(
      options.worksiteId ? eq(preventionHeatAlertLog.worksiteId, options.worksiteId) : undefined,
      access.scope.mode === "some" ? inArray(preventionHeatAlertLog.worksiteId, access.scope.ids) : undefined,
    ))
    .orderBy(desc(preventionHeatAlertLog.alertDate), asc(worksites.name))
    .limit(options.limit ?? 60)
}

/**
 * Estado de calor por faena del alcance: plan de la temporada y si hoy falta el
 * registro de la alerta (sólo se exige en temporada y con plan abierto).
 */
export async function getHeatOverview(access: HeatAccess, today = todayInChile()) {
  requireAccess(access, "prevention:hygiene:view")
  if (access.scope.mode === "none") return { season: heatSeasonOf(today), rows: [] }
  const season = heatSeasonOf(today)
  const scoped = access.scope.mode === "some" ? inArray(worksites.id, access.scope.ids) : undefined
  const sites = await db.select({ id: worksites.id, name: worksites.name }).from(worksites)
    .where(and(eq(worksites.isActive, true), scoped)).orderBy(asc(worksites.name))
  const siteIds = sites.map((site) => site.id)
  if (siteIds.length === 0) return { season, rows: [] }
  const [plans, recent] = await Promise.all([
    db.select().from(preventionHeatPlans)
      .where(and(eq(preventionHeatPlans.season, season), inArray(preventionHeatPlans.worksiteId, siteIds))),
    db.select({ worksiteId: preventionHeatAlertLog.worksiteId, alertDate: sql<string>`max(${preventionHeatAlertLog.alertDate})`, todayCount: sql<number>`count(*) filter (where ${preventionHeatAlertLog.alertDate} = ${today})::int` })
      .from(preventionHeatAlertLog).where(inArray(preventionHeatAlertLog.worksiteId, siteIds))
      .groupBy(preventionHeatAlertLog.worksiteId),
  ])
  const planBySite = new Map(plans.map((plan) => [plan.worksiteId, plan]))
  const alertBySite = new Map(recent.map((row) => [row.worksiteId, row]))
  return {
    season,
    rows: sites.map((site) => {
      const plan = planBySite.get(site.id) ?? null
      const alerts = alertBySite.get(site.id)
      return {
        worksiteId: site.id,
        worksiteName: site.name,
        plan,
        lastAlertDate: alerts?.alertDate ?? null,
        alertRecordedToday: (alerts?.todayCount ?? 0) > 0,
        alertMissingToday: heatAlertMissingToday({
          today,
          hasPlan: plan !== null && plan.status !== "archivado",
          alertDates: (alerts?.todayCount ?? 0) > 0 ? [today] : [],
        }),
      }
    }),
  }
}
