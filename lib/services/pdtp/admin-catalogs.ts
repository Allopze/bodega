/**
 * Admin-side PDTP catalog services.
 *
 * Wraps the underlying CRUD in catalog.ts / sheet-management.ts with the
 * stricter contracts Admin actions in `app/(app)/admin/pdtp-catalogos` need.
 */

import { asc, desc, eq, inArray, sql } from "drizzle-orm"
import { db, type Tx } from "@/db"
import { pdtpCatalogActivityRevisions, pdtpPrograms, pdtpResponsibleCatalog, pdtpSheets } from "@/db/schema"
import { SYSTEM_ROLES } from "@/lib/auth/system-rbac"
import { nanoid } from "@/lib/id"
import { PDTP_RESPONSIBLE_KIND_LABELS } from "@/lib/prevention/pdtp"
import { listCatalogActivities } from "./catalog-activities"
import { assertPdtpProgramEditableState } from "./helpers"

/** La misma regla que `assertPdtpProgramEditableState`, como dato para la pantalla. */
function isProgramEditable(program: Parameters<typeof assertPdtpProgramEditableState>[0]): boolean {
  try { assertPdtpProgramEditableState(program); return true } catch { return false }
}

export async function listPdtpAdminCatalogs() {
  const [responsibles, programRows, sheets, activityRows] = await Promise.all([
    db.select().from(pdtpResponsibleCatalog).orderBy(asc(pdtpResponsibleCatalog.displayName)),
    db.select().from(pdtpPrograms).orderBy(desc(pdtpPrograms.year), desc(pdtpPrograms.version)),
    db.select().from(pdtpSheets).orderBy(asc(pdtpSheets.code)),
    listCatalogActivities(),
  ])
  const revisionRows = activityRows.length === 0 ? [] : await db.select().from(pdtpCatalogActivityRevisions)
    .where(inArray(pdtpCatalogActivityRevisions.catalogActivityId, activityRows.map((activity) => activity.id)))
    .orderBy(asc(pdtpCatalogActivityRevisions.catalogActivityId), desc(pdtpCatalogActivityRevisions.revision))
  const revisionsByActivity = new Map<string, typeof revisionRows>()
  for (const revision of revisionRows) {
    const rows = revisionsByActivity.get(revision.catalogActivityId) ?? []
    rows.push(revision)
    revisionsByActivity.set(revision.catalogActivityId, rows)
  }
  const activities = activityRows.map((activity) => ({
    ...activity,
    revisions: revisionsByActivity.get(activity.id) ?? [],
  }))
  const programs = programRows.map((program) => ({
    id: program.id, year: program.year, version: program.version, status: program.status, title: program.title,
    editable: isProgramEditable(program),
  }))
  return { responsibles, programs, sheets, activities }
}

export interface PdtpResponsibleInput {
  id?: string
  slug: string
  displayName: string
  roleName?: string
  kind: string
  notes?: string
}

function normalizeSlug(input: string): string {
  return input.trim().toLowerCase().replace(/[^a-z0-9_]+/g, "_").replace(/^_+|_+$/g, "")
}

export async function upsertPdtpResponsible(input: PdtpResponsibleInput) {
  const slug = input.id || normalizeSlug(input.slug) || `resp-${nanoid()}`
  if (!slug) throw new Error("Slug de responsable requerido")
  const displayName = input.displayName.trim()
  if (!displayName) throw new Error("Nombre visible requerido")
  if (!input.kind?.trim()) throw new Error("Tipo (kind) del responsable requerido")
  const roleName = input.roleName?.trim() || undefined
  // `kind` no tiene constraint en la base: un responsable ya creado con un
  // valor fuera de los 4 conocidos (o un rol que dejó de ser un default-grant
  // vigente del registry) sigue siendo válido de conservar sin tocar — ver la
  // escotilla de "heredado" en ResponsibleForm; sólo se rechaza un valor
  // *nuevo* que nunca existió.
  const existing = await db.select({ kind: pdtpResponsibleCatalog.kind, roleName: pdtpResponsibleCatalog.roleName })
    .from(pdtpResponsibleCatalog).where(eq(pdtpResponsibleCatalog.slug, slug))
  if (existing[0]?.kind !== input.kind && !(input.kind in PDTP_RESPONSIBLE_KIND_LABELS)) {
    throw new Error(`Tipo de responsable inválido: "${input.kind}". Valores válidos: ${Object.keys(PDTP_RESPONSIBLE_KIND_LABELS).join(", ")}.`)
  }
  if (roleName && existing[0]?.roleName !== roleName) {
    const validRoles = await listRoleSlugs()
    if (!validRoles.includes(roleName)) {
      throw new Error(`"${roleName}" no es un rol del sistema conocido.`)
    }
  }

  await db.insert(pdtpResponsibleCatalog).values({
    slug,
    displayName,
    roleName: roleName ?? null,
    kind: input.kind,
    notes: input.notes ?? null,
  }).onConflictDoUpdate({
    target: pdtpResponsibleCatalog.slug,
    set: {
      displayName,
      roleName: roleName ?? null,
      kind: input.kind,
      notes: input.notes ?? null,
    },
  })

  const rows = await db.select().from(pdtpResponsibleCatalog).where(eq(pdtpResponsibleCatalog.slug, slug))
  return rows[0]
}

export interface PdtpSheetInput {
  id?: string
  code: string
  programId: string | null
  label: string
  area: string
  defaultScopeRoles: string[]
}

export async function upsertPdtpSheet(input: PdtpSheetInput) {
  if (!input.code?.trim()) throw new Error("Código de hoja requerido")
  if (!input.label?.trim()) throw new Error("Etiqueta de hoja requerida")
  if (!input.area?.trim()) throw new Error("Área de hoja requerida")

  const id = input.id ?? `sht-${normalizeSlug(input.code)}-${nanoid()}`
  const programId = input.programId ?? null

  return db.transaction(async (tx) => {
    const [current] = await tx.select({ programId: pdtpSheets.programId }).from(pdtpSheets).where(eq(pdtpSheets.id, id))
    // El programa donde está la hoja hoy y el que llega: ninguno puede estar congelado.
    await lockEditablePrograms(tx, [current?.programId, programId])
    if (current) await lockUnmovedSheet(tx, id, current.programId)

    await tx.insert(pdtpSheets).values({
      id,
      code: input.code,
      programId,
      label: input.label,
      area: input.area,
      defaultScopeRoles: input.defaultScopeRoles,
    }).onConflictDoUpdate({
      target: pdtpSheets.id,
      set: {
        code: input.code,
        programId,
        label: input.label,
        area: input.area,
        defaultScopeRoles: input.defaultScopeRoles,
      },
    })

    const rows = await tx.select().from(pdtpSheets).where(eq(pdtpSheets.id, id))
    return rows[0]
  })
}

/**
 * Las hojas entran en la huella firmada del programa (`content-digest.ts`): sólo se tocan las
 * plantillas (sin programa) y las de programas en borrador. El bloqueo de fila evita que un envío
 * a revisión confirme entre la comprobación y la escritura; el orden fijo evita cruces.
 */
async function lockEditablePrograms(tx: Tx, programIds: Array<string | null | undefined>) {
  for (const programId of [...new Set(programIds)].filter((id): id is string => !!id).sort()) {
    await tx.execute(sql`SELECT id FROM ${pdtpPrograms} WHERE id = ${programId} FOR UPDATE`)
    const [program] = await tx.select().from(pdtpPrograms).where(eq(pdtpPrograms.id, programId)).limit(1)
    if (!program) throw new Error("Programa PDTP no encontrado.")
    assertPdtpProgramEditableState(program)
  }
}

/** Bloquea la hoja y comprueba que siga en el programa que se acaba de validar. */
async function lockUnmovedSheet(tx: Tx, id: string, programId: string | null) {
  const [sheet] = await tx.select({ programId: pdtpSheets.programId }).from(pdtpSheets)
    .where(eq(pdtpSheets.id, id)).for("update")
  if (!sheet || sheet.programId !== programId) throw new Error("La hoja cambió mientras la editabas. Vuelve a intentarlo.")
}

/** Look up distinct role slugs present in the registry so the defaultScopeRoles picker is data-driven. */
export async function listRoleSlugs(): Promise<string[]> {
  const registry = (await import("@/modules/registry")).registry as ReadonlyArray<{ defaultGrants?: ReadonlyArray<{ roleSlug: string }> }>
  const collected = new Set<string>()
  for (const m of registry) {
    for (const g of m.defaultGrants ?? []) collected.add(g.roleSlug)
  }
  return Array.from(collected).sort()
}

/**
 * Etiqueta legible de cada rol del sistema por su identificador (`jefa_chome` → «Jefatura»). Las pantallas de
 * Catálogos PDTP guardan y envían el identificador, pero muestran esta etiqueta; un rol que no esté acá se
 * muestra con su identificador (`roleLabel`, en `admin/pdtp-catalogos/role-labels.ts`).
 */
export function systemRoleLabels(): Record<string, string> {
  return Object.fromEntries(SYSTEM_ROLES.map((role) => [role.name, role.label]))
}

/** Validate defaultScopeRoles against the registry-derived role slugs; returns the cleaned, deduped list. */
export function parseDefaultScopeRoles(raw: FormDataEntryValue | null | undefined, registry: string[]): string[] {
  if (typeof raw !== "string" || !raw.trim()) return []
  const allowed = new Set(registry)
  const seen = new Set<string>()
  const out: string[] = []
  for (const rawEntry of raw.split(",")) {
    const trimmed = rawEntry.trim()
    if (!trimmed || seen.has(trimmed)) continue
    if (allowed.has(trimmed)) {
      seen.add(trimmed)
      out.push(trimmed)
    }
  }
  return out
}

/** Hydrate expected defaultScopeRoles (helper for metrics/dashboards). */
export async function defaultScopeRolesForSheetIds(sheetIds: string[]): Promise<Record<string, string[]>> {
  if (sheetIds.length === 0) return {}
  const rows = await db
    .select({ id: pdtpSheets.id, defaultScopeRoles: pdtpSheets.defaultScopeRoles })
    .from(pdtpSheets)
    .where(inArray(pdtpSheets.id, sheetIds))
  return Object.fromEntries(rows.map((r) => [r.id, r.defaultScopeRoles as string[]]))
}

export async function setPdtpResponsibleActive(slug: string, isActive: boolean) {
  const [current] = await db
    .select({ isActive: pdtpResponsibleCatalog.isActive })
    .from(pdtpResponsibleCatalog)
    .where(eq(pdtpResponsibleCatalog.slug, slug))
  if (!current) throw new Error("Responsable PDTP no encontrado")
  const [row] = await db
    .update(pdtpResponsibleCatalog)
    .set({ isActive })
    .where(eq(pdtpResponsibleCatalog.slug, slug))
    .returning()
  return { row: row!, previousIsActive: current.isActive }
}

export async function setPdtpSheetActive(id: string, isActive: boolean) {
  return db.transaction(async (tx) => {
    const [current] = await tx
      .select({ isActive: pdtpSheets.isActive, programId: pdtpSheets.programId })
      .from(pdtpSheets)
      .where(eq(pdtpSheets.id, id))
    if (!current) throw new Error("Hoja PDTP no encontrada")
    await lockEditablePrograms(tx, [current.programId])
    await lockUnmovedSheet(tx, id, current.programId)
    const [row] = await tx
      .update(pdtpSheets)
      .set({ isActive })
      .where(eq(pdtpSheets.id, id))
      .returning()
    return { row: row!, previousIsActive: current.isActive }
  })
}
