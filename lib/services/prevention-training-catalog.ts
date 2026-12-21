/**
 * lib/services/prevention-training-catalog.ts
 *
 * Cursos creados en Capacitación (`prevention_training_catalog_items` con
 * `origin = 'user'`). Un curso es el instrumento que el PDTP vincula a una
 * actividad (`capacitacion_ocurrencia` + `close`, con el id del ítem): sus
 * sesiones con asistentes aportan los hechos que acreditan.
 *
 * Los ítems `catalog` son el programa anual sembrado desde
 * `lib/prevention/training-occurrences-catalog.ts`; esa siembra usa
 * `onConflictDoNothing` por (versión, código) y los cursos de usuario llevan
 * códigos `CUR-###`, que el catálogo no define, así que nunca los toca. Un
 * curso de usuario no tiene cronograma (`scheduleJson: []`) ni ocurrencias: sus
 * sesiones se registran a demanda.
 */
import { and, asc, desc, eq, sql } from "drizzle-orm"
import { z } from "zod"
import { db, type Tx } from "@/db"
import { preventionTrainingCatalogItems } from "@/db/schema"
import { textSearchSql } from "@/lib/adquisiciones/list-query"
import { recordAudit } from "@/lib/audit"
import type { WorksiteScope } from "@/lib/auth/scope"
import { nanoid } from "@/lib/id"
import {
  assertTrainingCatalogYear,
  trainingCatalogVersionForYear,
} from "@/lib/prevention/training-occurrences-catalog"

/** Lo mismo que `TrainingOccurrenceAccess`, sin traer el servicio de ocurrencias a este módulo. */
export interface TrainingCatalogAccess {
  userId: string
  scope: WorksiteScope
  permissions: readonly string[]
}

export const TRAINING_COURSE_ENTITY_TYPE = "prevention_training_course"
const NOT_FOUND = "Curso no encontrado o fuera de alcance."
const DEFAULT_PAGE_SIZE = 25
const MAX_PAGE_SIZE = 50

function requireCourseAccess(access: TrainingCatalogAccess, permission: string): void {
  if (!access.permissions.includes(permission) || access.scope.mode === "none") throw new Error(NOT_FOUND)
}

/* ── Entrada ─────────────────────────────────────────────────────────── */

export const createTrainingCourseSchema = z.object({
  title: z.string().trim().min(3, "Indica el nombre del curso (al menos 3 letras).").max(200, "El nombre del curso admite hasta 200 caracteres."),
  audience: z.string().trim().min(3, "Indica a quién va dirigido el curso.").max(200, "El público admite hasta 200 caracteres."),
  year: z.number().int("Indica un año válido."),
  active: z.boolean().default(true),
})
export type CreateTrainingCourseInput = z.input<typeof createTrainingCourseSchema>

export const setTrainingCourseActiveSchema = z.object({
  id: z.string().trim().min(1).max(200),
  active: z.boolean(),
})

/* ── Alta ────────────────────────────────────────────────────────────── */

const COURSE_CODE_PREFIX = "CUR-"

function nextCourseCode(codes: readonly string[]): string {
  let highest = 0
  for (const code of codes) {
    const match = /^CUR-(\d+)$/.exec(code)
    if (match) highest = Math.max(highest, Number(match[1]))
  }
  return `${COURSE_CODE_PREFIX}${String(highest + 1).padStart(3, "0")}`
}

/**
 * Crea un curso en el catálogo del año. El código `CUR-###` es el siguiente
 * dentro de la versión de catálogo del año; dos altas simultáneas se
 * serializan con un candado de transacción por versión (el índice único
 * (versión, código) es la red de seguridad, no el mecanismo).
 */
export async function createTrainingCourse(
  rawInput: unknown,
  access: TrainingCatalogAccess,
): Promise<{ id: string; code: string; catalogVersion: string }> {
  requireCourseAccess(access, "prevention:training:record")
  const input = createTrainingCourseSchema.parse(rawInput)
  assertTrainingCatalogYear(input.year)
  const catalogVersion = trainingCatalogVersionForYear(input.year)

  return db.transaction(async (tx) => {
    await tx.execute(sql`select pg_advisory_xact_lock(hashtextextended(${`training-course-code:${catalogVersion}`}, 0))`)
    const existing = await tx.select({
      code: preventionTrainingCatalogItems.code,
      title: preventionTrainingCatalogItems.title,
      sourceRow: preventionTrainingCatalogItems.sourceRow,
      sortOrder: preventionTrainingCatalogItems.sortOrder,
    }).from(preventionTrainingCatalogItems)
      .where(eq(preventionTrainingCatalogItems.catalogVersion, catalogVersion))

    const wanted = input.title.toLocaleLowerCase("es-CL")
    if (existing.some((row) => row.title.trim().toLocaleLowerCase("es-CL") === wanted)) {
      throw new Error(`Ya existe un curso con ese nombre en el catálogo de ${input.year}.`)
    }

    const code = nextCourseCode(existing.map((row) => row.code))
    const nextRow = existing.reduce((max, row) => Math.max(max, row.sourceRow), 0) + 1
    const nextOrder = existing.reduce((max, row) => Math.max(max, row.sortOrder), 0) + 1
    const now = new Date().toISOString()
    const id = `ptci-${nanoid()}`
    await tx.insert(preventionTrainingCatalogItems).values({
      id,
      code,
      title: input.title,
      itemType: "course",
      audience: input.audience,
      catalogVersion,
      sourceRow: nextRow,
      scheduleJson: [],
      pdtpActivityNumbers: [],
      isActive: input.active,
      sortOrder: nextOrder,
      origin: "user",
      createdByUserId: access.userId,
      createdAt: now,
      updatedAt: now,
    })
    await recordAudit({
      userId: access.userId,
      action: "create",
      entityType: TRAINING_COURSE_ENTITY_TYPE,
      entityId: id,
      entityCode: code,
      newState: { code, title: input.title, audience: input.audience, catalogVersion, isActive: input.active },
      reason: "Curso creado en Capacitación.",
    }, tx)
    return { id, code, catalogVersion }
  })
}

/* ── Activar / desactivar ────────────────────────────────────────────── */

/**
 * Activa o desactiva un curso creado en la plataforma. Los ítems del programa
 * anual (`origin = 'catalog'`) quedan fuera a propósito: desactivarlos esconde
 * todas sus ocurrencias, y eso no se decide desde un curso.
 */
export async function setTrainingCourseActive(
  rawInput: unknown,
  access: TrainingCatalogAccess,
): Promise<{ changed: boolean }> {
  requireCourseAccess(access, "prevention:training:record")
  const input = setTrainingCourseActiveSchema.parse(rawInput)
  return db.transaction(async (tx) => {
    const [row] = await tx.select().from(preventionTrainingCatalogItems)
      .where(eq(preventionTrainingCatalogItems.id, input.id))
      .for("update")
      .limit(1)
    if (!row || row.itemType !== "course") throw new Error(NOT_FOUND)
    if (row.origin !== "user") {
      throw new Error("Los cursos del programa anual no se activan ni se desactivan desde acá: son parte del programa de capacitación.")
    }
    if (row.isActive === input.active) return { changed: false }
    await tx.update(preventionTrainingCatalogItems)
      .set({ isActive: input.active, updatedAt: new Date().toISOString() })
      .where(eq(preventionTrainingCatalogItems.id, input.id))
    await recordAudit({
      userId: access.userId,
      action: "update",
      entityType: TRAINING_COURSE_ENTITY_TYPE,
      entityId: row.id,
      entityCode: row.code,
      oldState: { isActive: row.isActive },
      newState: { isActive: input.active },
      reason: input.active ? "Curso activado." : "Curso desactivado.",
    }, tx)
    return { changed: true }
  })
}

/** Un curso activo del catálogo, para validar que una sesión puede registrarse contra él. */
export async function loadActiveTrainingCourse(tx: Tx, id: string): Promise<{ id: string; code: string; title: string } | null> {
  const [row] = await tx.select({
    id: preventionTrainingCatalogItems.id,
    code: preventionTrainingCatalogItems.code,
    title: preventionTrainingCatalogItems.title,
    isActive: preventionTrainingCatalogItems.isActive,
    itemType: preventionTrainingCatalogItems.itemType,
  }).from(preventionTrainingCatalogItems)
    .where(eq(preventionTrainingCatalogItems.id, id))
    .limit(1)
  if (!row || !row.isActive || row.itemType !== "course") return null
  return { id: row.id, code: row.code, title: row.title }
}

/* ── Lectura ─────────────────────────────────────────────────────────── */

export interface TrainingCourseListItem {
  id: string
  code: string
  title: string
  itemType: string
  audience: string
  origin: "catalog" | "user"
  isActive: boolean
  /** Sesiones no anuladas del curso (con o sin ocurrencia). */
  sessionCount: number
  /** Vínculos abiertos con actividades del PDTP, más los generales de catálogo activos. */
  linkCount: number
}

export interface TrainingCoursePage {
  items: TrainingCourseListItem[]
  page: number
  hasMore: boolean
}

/**
 * Los cursos del catálogo del año, paginados en SQL, con cuántas sesiones
 * tienen y a cuántas actividades del PDTP están vinculados. Los creados en la
 * plataforma van primero: son los que la persona acaba de dar de alta.
 */
export async function listTrainingCourses(
  rawInput: { year: number; query?: string | null; page?: number; pageSize?: number },
  access: TrainingCatalogAccess,
): Promise<TrainingCoursePage> {
  requireCourseAccess(access, "prevention:training:view")
  assertTrainingCatalogYear(rawInput.year)
  const catalogVersion = trainingCatalogVersionForYear(rawInput.year)
  const page = Number.isInteger(rawInput.page) && (rawInput.page ?? 0) >= 1 ? rawInput.page! : 1
  const pageSize = Math.min(Math.max(Math.trunc(rawInput.pageSize ?? DEFAULT_PAGE_SIZE) || DEFAULT_PAGE_SIZE, 1), MAX_PAGE_SIZE)

  const item = preventionTrainingCatalogItems
  // Con una sola tabla en el `from`, drizzle pinta las columnas sin tabla y la
  // subconsulta no sabría a cuál `id` se refiere: se califica a mano.
  const itemId = sql.raw('"prevention_training_catalog_items"."id"')
  // Una sesión es del curso por su columna propia o, en las anteriores a ella, por su ocurrencia.
  const sessionCount = sql<number>`(
    select count(*)::int from prevention_course_sessions s
    left join prevention_training_occurrences o on o.id = s.training_occurrence_id
    where coalesce(s.training_catalog_item_id, o.catalog_item_id) = ${itemId} and s.status <> 'anulada'
  )`
  const linkCount = sql<number>`(
    (select count(*)::int from pdtp_activity_instrument_links l
      join pdtp_accreditation_bindings b on b.id = l.binding_id
      where b.source_type = 'capacitacion_ocurrencia' and b.source_id = ${itemId} and b.event_type = 'close'
        and l.valid_until is null)
    + (select count(*)::int from pdtp_accreditation_bindings b
      where b.source_type = 'capacitacion_ocurrencia' and b.source_id = ${itemId} and b.event_type = 'close'
        and b.is_active and b.application_scope = 'catalog')
  )`

  const rows = await db.select({
    id: item.id,
    code: item.code,
    title: item.title,
    itemType: item.itemType,
    audience: item.audience,
    origin: item.origin,
    isActive: item.isActive,
    sessionCount,
    linkCount,
  }).from(item)
    .where(and(
      eq(item.catalogVersion, catalogVersion),
      eq(item.itemType, "course"),
      textSearchSql(rawInput.query ?? "", [item.code, item.title, item.audience]),
    ))
    .orderBy(desc(item.origin), asc(item.sortOrder), asc(item.code))
    .limit(pageSize + 1)
    .offset((page - 1) * pageSize)

  return {
    items: rows.slice(0, pageSize).map((row) => ({ ...row, origin: row.origin === "user" ? "user" : "catalog" })),
    page,
    hasMore: rows.length > pageSize,
  }
}
