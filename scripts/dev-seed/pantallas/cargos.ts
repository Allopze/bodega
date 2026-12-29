/**
 * Cargos: el catálogo con sus otros nombres y lo que cada uno conduce u opera, el cargo de cada trabajador y la licencia
 * de quienes la necesitan.
 *
 * `base.ts` deja el cargo sólo como texto, y las licencias, los requisitos de EPP y la sincronización de Talana leen el
 * del catálogo. Lo que ya existe se respeta: sólo se completa lo que falta.
 */
import { eq, isNull, or } from "drizzle-orm"
import { normalizeWorkerPositionKey } from "@/lib/services/worker-positions/normalization"
import { addDaysToPlainDate, todayInChile } from "@/lib/utils"
import * as schema from "../../../db/schema"
import { chance, insertInBatches, int, mulberry32, type SeedContext, type SeedResult } from "../shared"

type Worker = SeedContext["base"]["workers"][number]

interface PositionSeed {
  code: string
  name: string
  /** Otros nombres con que llega: los de `CARGO_MAP` apuntan al cargo de Talana. */
  aliases?: string[]
  licenses?: string[]
  capability?: "drives_vehicle" | "operates_equipment"
  isActive?: boolean
  needsReview?: boolean
}

const POSITIONS: readonly PositionSeed[] = [
  { code: "ADMINISTRATIVO", name: "Administrativo", aliases: ["Asistente administrativo"] },
  { code: "AUXILIAR", name: "Auxiliar", aliases: ["Auxiliar de aseo"] },
  { code: "AYUDANTE-MAQUINARIA", name: "Ayudante de maquinaria", needsReview: true },
  { code: "AYUDANTE-MECANICO", name: "Ayudante mecánico" },
  { code: "BODEGUERO", name: "Bodeguero", aliases: ["Encargado de bodega"] },
  { code: "CONDUCTOR", name: "Conductor", aliases: ["Conductor de camión"], licenses: ["A4"], capability: "drives_vehicle" },
  { code: "JEFE-TERRENO", name: "Jefe de terreno" },
  { code: "MECANICO", name: "Mecánico", aliases: ["Mecánico automotriz"] },
  { code: "OPERADOR-MAQUINARIA", name: "Operador de maquinaria", aliases: ["Operador de grúa horquilla"], licenses: ["D"], capability: "operates_equipment" },
  { code: "PREVENCIONISTA", name: "Prevencionista", aliases: ["Prevencionista de riesgos", "Experto en prevención"] },
  { code: "RIGGER", name: "Rigger" },
  { code: "SOLDADOR", name: "Soldador", aliases: ["Soldador calificado"] },
  { code: "SUPERVISOR", name: "Supervisor", aliases: ["Supervisor de faena"] },
  { code: "VIGILANTE", name: "Vigilante", isActive: false },
]

const UNCLASSIFIED = "worker-position-unclassified"

/** La base los entrega sin orden, y de su lugar en la lista salen sus datos: siempre por id. */
export const inOrder = (workers: readonly Worker[]) => [...workers].sort((a, b) => a.id.localeCompare(b.id))

/** Quien manda en cada faena: su supervisor y, si no tiene, el prevencionista o la primera persona. */
export function siteHeads(workers: readonly Worker[]): Map<string, Worker> {
  const staff = inOrder(workers)
  const heads = new Map<string, Worker>()
  for (const position of ["Supervisor", "Prevencionista", null]) {
    for (const worker of staff) {
      if (!heads.has(worker.worksiteId) && (position === null || worker.position === position)) heads.set(worker.worksiteId, worker)
    }
  }
  return heads
}

export const fullNameOf = (person: { firstName: string; lastName: string }) => `${person.firstName} ${person.lastName}`

/** El catálogo por clave normalizada, contando los otros nombres. */
async function seedCatalog({ db }: SeedContext): Promise<{ idByKey: Map<string, string>; inserted: number }> {
  const { workerPositions, workerPositionAliases, workerPositionCapabilities, workerCapabilities } = schema
  const idByKey = new Map((await db.select({ id: workerPositions.id, key: workerPositions.normalizedKey }).from(workerPositions)).map((row) => [row.key, row.id]))
  for (const row of await db.select({ id: workerPositionAliases.positionId, key: workerPositionAliases.normalizedKey }).from(workerPositionAliases)) idByKey.set(row.key, row.id)

  let inserted = 0
  for (const { code, name, licenses, isActive = true, needsReview = false } of POSITIONS) {
    const key = normalizeWorkerPositionKey(name)
    if (idByKey.has(key)) continue
    const done = await db.insert(workerPositions)
      .values({ id: `dev-cargo-${code.toLowerCase()}`, code, name, normalizedKey: key, isActive, needsReview, requiredLicenseClasses: licenses ?? [] })
      .onConflictDoNothing().returning({ id: workerPositions.id })
    if (done[0]) idByKey.set(key, done[0].id)
    inserted += done.length
  }

  const capabilities = new Map((await db.select({ id: workerCapabilities.id, code: workerCapabilities.code }).from(workerCapabilities)).map((row) => [row.code, row.id]))
  for (const { code, name, aliases = [], capability } of POSITIONS) {
    const positionId = idByKey.get(normalizeWorkerPositionKey(name))
    if (!positionId) continue
    for (const [order, alias] of aliases.entries()) {
      const key = normalizeWorkerPositionKey(alias)
      if (idByKey.has(key)) continue
      const done = await db.insert(workerPositionAliases)
        .values({ id: `dev-cargo-alias-${code.toLowerCase()}-${order + 1}`, positionId, alias, normalizedKey: key, source: "manual" })
        .onConflictDoNothing().returning({ id: workerPositionAliases.id })
      idByKey.set(key, positionId)
      inserted += done.length
    }
    const capabilityId = capability && capabilities.get(capability)
    if (capabilityId) {
      inserted += (await db.insert(workerPositionCapabilities).values({ positionId, capabilityId }).onConflictDoNothing().returning({ id: workerPositionCapabilities.positionId })).length
    }
  }
  return { idByKey, inserted }
}

/** El cargo del catálogo, y los nombres de supervisor y prevencionista que muestra la ficha de cada trabajador. */
async function completeWorkers({ db, base }: SeedContext, idByKey: Map<string, string>, boss: string): Promise<number> {
  const { workers } = schema
  const heads = siteHeads(base.workers)
  const staff = inOrder(base.workers)
  const preventionists = new Map(staff.filter((worker) => worker.position === "Prevencionista").map((worker) => [worker.worksiteId, worker]))
  let updated = 0
  for (const worker of staff) {
    const head = heads.get(worker.worksiteId)!
    const preventionist = preventionists.get(worker.worksiteId)
    const positionId = !worker.positionId || worker.positionId === UNCLASSIFIED ? idByKey.get(normalizeWorkerPositionKey(worker.position ?? "")) : undefined
    const values = {
      ...(positionId && positionId !== worker.positionId && { positionId }),
      ...(!worker.supervisor && { supervisor: head.id === worker.id ? boss : fullNameOf(head) }),
      ...(!worker.prevencionista && preventionist && preventionist.id !== worker.id && { prevencionista: fullNameOf(preventionist) }),
    }
    if (Object.keys(values).length === 0) continue
    await db.update(workers).set(values).where(eq(workers.id, worker.id))
    // El contexto se leyó antes: los módulos que siguen ven el cargo recién puesto.
    Object.assign(worker, values)
    updated++
  }
  return updated
}

/** Cambios de cargo de verdad: alguien ascendió o cambió de función. */
async function seedHistory({ db, base, today }: SeedContext, idByKey: Map<string, string>, userId: string): Promise<number> {
  const { workerPositionHistory } = schema
  const before: Record<string, [string, string]> = {
    "Supervisor": ["Operador de maquinaria", "Ascendió a supervisor de su turno."],
    "Mecánico": ["Ayudante mecánico", "Terminó su período de ayudante."],
    "Operador de maquinaria": ["Ayudante de maquinaria", "Obtuvo la licencia clase D."],
    "Bodeguero": ["Auxiliar", "Tomó el puesto que quedó libre en bodega."],
  }
  const day = todayInChile(today)
  const seen = await db.select({ workerId: workerPositionHistory.workerId }).from(workerPositionHistory)
  const known = new Set(seen.map((row) => row.workerId))
  const rows = inOrder(base.workers).filter((worker) => before[worker.position ?? ""] && worker.positionId && !known.has(worker.id)).slice(0, 14)
    .map((worker, index): typeof workerPositionHistory.$inferInsert => {
      const [label, reason] = before[worker.position!]!
      return {
        id: `dev-cargo-hist-${worker.id}`, workerId: worker.id, previousPositionId: idByKey.get(normalizeWorkerPositionKey(label)) ?? null, previousPositionLabel: label,
        nextPositionId: worker.positionId!, nextPositionLabel: worker.position!, source: "admin", reason, changedByUserId: userId,
        changedAt: `${addDaysToPlainDate(day, -20 - index * 23)}T14:30:00.000Z`,
      }
    })
  return known.size > 0 ? 0 : (await db.insert(workerPositionHistory).values(rows).onConflictDoNothing().returning({ id: workerPositionHistory.id })).length
}

/** Conductores y operadores con su licencia: casi todas al día, algunas por vencer y unas pocas que faltan. */
async function seedLicenses({ db, base, today }: SeedContext, idByKey: Map<string, string>, userId: string): Promise<number> {
  const { workerDriverLicenses, workerCapabilities, workerCapabilityOverrides } = schema
  const day = todayInChile(today)
  const needs = new Map(POSITIONS.flatMap(({ name, licenses }) => licenses ? [[idByKey.get(normalizeWorkerPositionKey(name))!, licenses] as const] : []))
  const licenses = inOrder(base.workers).filter((worker) => worker.positionId && needs.has(worker.positionId)).flatMap((worker, index): (typeof workerDriverLicenses.$inferInsert)[] => {
    const rng = mulberry32(9100 + index)
    if (index % 11 === 10) return []
    const expiresAt = addDaysToPlainDate(day, index % 9 === 4 ? int(rng, 5, 28) : index % 13 === 6 ? -int(rng, 4, 20) : int(rng, 90, 1400))
    // Uno de cada tantos tiene sólo la clase B: le falta la que pide su cargo.
    const classes = index % 12 === 5 ? ["B"] : ["B", ...needs.get(worker.positionId!)!]
    return [{ workerId: worker.id, classes, expiresAt, notes: chance(rng, 0.15) ? "Debe usar lentes" : null, updatedByUserId: userId }]
  })
  let inserted = await insertInBatches(licenses, async (chunk) =>
    (await db.insert(workerDriverLicenses).values(chunk).onConflictDoNothing().returning({ id: workerDriverLicenses.workerId })).length)

  const [drives] = await db.select({ id: workerCapabilities.id }).from(workerCapabilities).where(eq(workerCapabilities.code, "drives_vehicle"))
  const find = (position: string) => inOrder(base.workers).find((worker) => worker.position === position)
  const exceptions = [
    ["Mecánico", "include", "Maneja la camioneta de servicio de la faena."],
    ["Conductor", "exclude", "Con restricción médica: cumple labores de patio hasta su próximo control."],
  ] as const
  if (drives) {
    const rows = exceptions.flatMap(([position, mode, reason]) => {
      const worker = find(position)
      return worker ? [{ id: `dev-cargo-exc-${mode}`, workerId: worker.id, capabilityId: drives.id, mode, reason, createdByUserId: userId, updatedByUserId: userId }] : []
    })
    if (rows.length > 0) inserted += (await db.insert(workerCapabilityOverrides).values(rows).onConflictDoNothing().returning({ id: workerCapabilityOverrides.id })).length
  }
  return inserted
}

export async function seedCargos(context: SeedContext): Promise<SeedResult> {
  const { db, apply, actor, base } = context
  const missing = await db.select({ id: schema.workers.id }).from(schema.workers)
    .where(or(isNull(schema.workers.positionId), eq(schema.workers.positionId, UNCLASSIFIED)))
  if (!apply) return { domain: "cargos", inserted: 0, skipped: base.workers.length, notes: [`${missing.length} trabajadores sin cargo del catálogo.`] }

  const userId = actor("dev-gerente-legal")
  const [boss] = await db.select({ name: schema.users.name }).from(schema.users).where(eq(schema.users.id, actor("dev-subgerente-ops")))
  const { idByKey, inserted } = await seedCatalog(context)
  const updated = await completeWorkers(context, idByKey, (boss?.name ?? "Subgerencia de operaciones").replace(" (dev)", ""))
  const history = await seedHistory(context, idByKey, userId)
  const licenses = await seedLicenses(context, idByKey, userId)
  return { domain: "cargos", inserted: inserted + updated + history + licenses, skipped: 0, notes: updated > 0 ? [`${updated} trabajadores con su cargo, supervisor y prevencionista.`] : [] }
}
