/**
 * IR-7 (D18, F75) — quién «completó la investigación» en los incidentes que siguen abiertos.
 *
 * Hasta IR-7 la investigación quedaba completada por quien APROBÓ la revisión de calidad (`completeIncidentInvestigationFromRe20`
 * le ponía su `userId`). La revisión es independiente del equipo y quien la hace es, en la práctica, quien después
 * cierra el caso: la regla «quien completó la investigación no cierra» lo dejaba bloqueado y solo Administración
 * podía cerrar. Desde IR-7 `completed_by_user_id` es quien terminó el informe definitivo; este script corrige los
 * casos abiertos que quedaron con la firma de quien revisó.
 *
 * NO adivina. Corrige solo cuando los registros lo dan con certeza, y lista el resto para que decida Prevención:
 *   1. Certeza por la tarea: la tarea `definitive_report` del expediente trae quién la cerró (`completedByUserId`,
 *      que desde IR-7 lo pone el servidor).
 *   2. Certeza por el historial: una sola persona guardó el expediente RE-20 (todas las entradas de historial con
 *      `re20WorkspaceVersion` son suyas), así que fue ella quien cerró el informe. Si guardaron dos o más, o quien
 *      revisó figura entre quienes guardaron, no se sabe quién fue y el caso se lista.
 * Un caso cuyo `completed_by_user_id` no es el de quien aprobó la revisión (la investigación se completó por el
 * formulario anterior) no se toca, y los incidentes cerrados tampoco: su cierre ya se firmó con lo que había.
 *
 * Sin `--apply` solo informa. Es un script manual, no una migración: se corre con respaldo previo y lo ejecuta una
 * persona, que queda en la bitácora de cada caso corregido (`--actor-email`).
 *
 *   npx tsx --env-file-if-exists=.env.local scripts/fix-incident-investigation-completer-2026-12.ts
 *   npx tsx --env-file-if-exists=.env.local scripts/fix-incident-investigation-completer-2026-12.ts --apply --actor-email <correo>
 */
import { pathToFileURL } from "node:url"
import { and, asc, eq, inArray, isNotNull, ne, sql } from "drizzle-orm"
import { db } from "@/db"
import {
  preventionIncidentHistory,
  preventionIncidentInvestigations,
  preventionIncidentRe20QualityReviews,
  preventionIncidentRe20Workspaces,
  preventionIncidents,
  users,
} from "@/db/schema"
import { nanoid } from "@/lib/id"

type Client = typeof db

export interface CompleterFix {
  incidentId: string
  code: string
  investigationId: string
  from: string
  to: string
  /** Por qué es seguro: «tarea» (el expediente lo dice) o «historial» (una sola persona lo guardó). */
  source: "tarea" | "historial"
}

export interface CompleterToReview {
  incidentId: string
  code: string
  /** Quien figura hoy (quien aprobó la revisión). */
  completedBy: string
  /** Quienes guardaron el expediente RE-20: entre ellos está quien cerró el informe. */
  candidates: string[]
  reason: string
}

export interface CompleterPlan {
  scanned: number
  fixes: CompleterFix[]
  toReview: CompleterToReview[]
}

const APPROVALS = ["approved", "approved_with_observations"]

/** Lee los casos abiertos con la firma de quien revisó y decide cuáles se corrigen con certeza. No escribe. */
export async function planInvestigationCompleterFixes(client: Client = db): Promise<CompleterPlan> {
  const rows = await client.select({
    incidentId: preventionIncidents.id,
    code: preventionIncidents.code,
    investigationId: preventionIncidentInvestigations.id,
    completedBy: preventionIncidentInvestigations.completedByUserId,
  }).from(preventionIncidentInvestigations)
    .innerJoin(preventionIncidents, eq(preventionIncidents.id, preventionIncidentInvestigations.incidentId))
    .where(and(
      eq(preventionIncidentInvestigations.status, "completed"),
      isNotNull(preventionIncidentInvestigations.completedByUserId),
      ne(preventionIncidents.status, "closed"),
    ))
    .orderBy(asc(preventionIncidents.code))

  const plan: CompleterPlan = { scanned: rows.length, fixes: [], toReview: [] }
  for (const row of rows) {
    const completedBy = row.completedBy as string
    const reviewers = new Set((await client.select({ id: preventionIncidentRe20QualityReviews.reviewerUserId })
      .from(preventionIncidentRe20QualityReviews)
      .where(and(eq(preventionIncidentRe20QualityReviews.incidentId, row.incidentId), inArray(preventionIncidentRe20QualityReviews.decision, APPROVALS))))
      .map((review) => review.id))
    // Solo la firma de quien aprobó la revisión es el defecto: lo demás se completó por otro camino y se respeta.
    if (!reviewers.has(completedBy)) continue

    const [workspace] = await client.select({ data: preventionIncidentRe20Workspaces.data })
      .from(preventionIncidentRe20Workspaces).where(eq(preventionIncidentRe20Workspaces.incidentId, row.incidentId)).limit(1)
    const tasks = (workspace?.data as { tasks?: Array<{ id?: string; status?: string; completedByUserId?: string | null }> } | undefined)?.tasks ?? []
    const taskCompleter = tasks.find((task) => task.id === "definitive_report" && task.status === "completed")?.completedByUserId ?? null
    if (taskCompleter && taskCompleter !== completedBy) {
      plan.fixes.push({ incidentId: row.incidentId, code: row.code, investigationId: row.investigationId, from: completedBy, to: taskCompleter, source: "tarea" })
      continue
    }

    const savers = [...new Set((await client.select({ actor: preventionIncidentHistory.actorUserId })
      .from(preventionIncidentHistory)
      .where(and(
        eq(preventionIncidentHistory.incidentId, row.incidentId),
        eq(preventionIncidentHistory.changeType, "investigation"),
        sql`${preventionIncidentHistory.changeSet} ->> 're20WorkspaceVersion' IS NOT NULL`,
      ))).map((entry) => entry.actor))]
    if (savers.length === 1 && savers[0] !== completedBy) {
      plan.fixes.push({ incidentId: row.incidentId, code: row.code, investigationId: row.investigationId, from: completedBy, to: savers[0]!, source: "historial" })
      continue
    }
    plan.toReview.push({
      incidentId: row.incidentId,
      code: row.code,
      completedBy,
      candidates: savers,
      reason: savers.length === 0
        ? "El historial no dice quién guardó el expediente."
        : savers.length === 1
          ? "Quien guardó el expediente es quien figura hoy: no hay a quién corregir."
          : "Más de una persona guardó el expediente: el historial no dice quién cerró el informe definitivo.",
    })
  }
  return plan
}

/** Escribe las correcciones ciertas, con una entrada de historial por caso a nombre de quien corre el script. */
export async function applyInvestigationCompleterFixes(plan: CompleterPlan, actorUserId: string, client: Client = db) {
  const now = new Date().toISOString()
  await client.transaction(async (tx) => {
    for (const fix of plan.fixes) {
      const [updated] = await tx.update(preventionIncidentInvestigations).set({
        completedByUserId: fix.to,
        version: sql`${preventionIncidentInvestigations.version} + 1`,
        updatedAt: now,
      }).where(and(
        eq(preventionIncidentInvestigations.id, fix.investigationId),
        // El caso pudo cambiar desde que se armó el plan: solo se corrige lo que sigue como se leyó.
        eq(preventionIncidentInvestigations.completedByUserId, fix.from),
      )).returning({ id: preventionIncidentInvestigations.id })
      if (!updated) throw new Error(`El caso ${fix.code} cambió mientras se corregía; se revirtió el lote completo.`)
      await tx.insert(preventionIncidentHistory).values({
        id: `inch-${nanoid()}`,
        incidentId: fix.incidentId,
        changeType: "correction",
        reason: "Corrección de quién completó la investigación (IR-7, D18): es quien terminó el informe definitivo, no quien aprobó la revisión de calidad.",
        changeSet: { field: "investigation.completedByUserId", from: fix.from, to: fix.to, source: fix.source },
        actorUserId,
        createdAt: now,
      })
    }
  })
  return { written: plan.fixes.length }
}

async function namesOf(ids: string[], client: Client = db) {
  if (ids.length === 0) return new Map<string, string>()
  const rows = await client.select({ id: users.id, name: users.name }).from(users).where(inArray(users.id, ids))
  return new Map(rows.map((row) => [row.id, row.name]))
}

function argValue(argv: string[], flag: string) {
  const index = argv.indexOf(flag)
  if (index < 0) return undefined
  const value = argv[index + 1]
  if (!value || value.startsWith("--")) throw new Error(`Falta el valor de ${flag}.`)
  return value
}

export async function main(argv = process.argv) {
  const apply = argv.includes("--apply")
  const actorEmail = argValue(argv, "--actor-email")
  if (apply && !actorEmail) throw new Error("Falta --actor-email <correo>: la bitácora de cada caso corregido necesita un responsable.")

  const plan = await planInvestigationCompleterFixes()
  const ids = [...new Set([
    ...plan.fixes.flatMap((fix) => [fix.from, fix.to]),
    ...plan.toReview.flatMap((item) => [item.completedBy, ...item.candidates]),
  ])]
  const names = await namesOf(ids)
  const name = (id: string) => names.get(id) ?? id
  console.log(`Quién completó la investigación — ${apply ? "escribiendo" : "simulación (no escribe)"}`)
  console.log(`Casos abiertos con la investigación completada: ${plan.scanned}`)
  console.log(`Se corrigen (certeza): ${plan.fixes.length}`)
  for (const fix of plan.fixes) console.log(`  ${fix.code}: ${name(fix.from)} → ${name(fix.to)} (${fix.source})`)
  console.log(`Se listan para que decida Prevención: ${plan.toReview.length}`)
  for (const item of plan.toReview) {
    console.log(`  ${item.code}: figura ${name(item.completedBy)}; guardaron el expediente: ${item.candidates.map(name).join(", ") || "nadie registrado"}. ${item.reason}`)
  }
  if (!apply) return plan

  const [actor] = await db.select({ id: users.id }).from(users)
    .where(and(eq(sql`lower(${users.email})`, actorEmail!.trim().toLowerCase()), eq(users.isActive, true))).limit(1)
  if (!actor) throw new Error(`No hay una persona activa con el correo ${actorEmail}; no se escribió nada.`)
  const { written } = await applyInvestigationCompleterFixes(plan, actor.id)
  console.log(`Corregidos: ${written}`)
  return plan
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main().then(
    () => process.exit(0),
    (error) => {
      console.error(error instanceof Error ? error.message : error)
      process.exit(1)
    },
  )
}
