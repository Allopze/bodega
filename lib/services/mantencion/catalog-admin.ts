import { and, eq, inArray, isNotNull, ne, sql } from "drizzle-orm"
import type { AnyPgColumn, AnyPgTable } from "drizzle-orm/pg-core"
import { db, type Tx } from "@/db"
import { fuelVehicles, mantRecordDrivers, mantRecordJobs, mantRecords, mantEquipmentProfiles, mantScheduleBrandRules, mantWorkOrders, mantWorkshops, worksites } from "@/db/schema"
import { isForeignKeyViolation, isUniqueViolation } from "@/lib/action-error"
import { recordAudit } from "@/lib/audit"
import { CATALOG_LABELS, CATALOG_NAME_MAX, CATALOG_NAME_MIN } from "@/lib/mantencion/catalog-labels"
import { cleanName, nameKey } from "@/lib/mantencion/normalize"
import { OT_WORKSHOP_KINDS, type OtWorkshopKind } from "@/lib/mantencion/work-order-states"
import { UNASSIGNED_OWN_WORKSHOP_NAME, WORKSHOP_KIND_LABELS } from "@/lib/mantencion/workshops"
import { catalogTable, ensureCatalogEntry, type MantCatalogKey } from "./catalogs"
import type { MantWorksiteScope } from "./fleet"
import type { MantActionResult } from "./result"

/**
 * Administración de los catálogos cerrados (marcas, talleres, conductores, tipos
 * de trabajo y aceites): alta, renombre y activar/desactivar.
 *
 * Reglas:
 * - La identidad es `name_key`: «Cholguán» y «cholguan» son la misma fila, así
 *   que no se puede crear ni renombrar hacia un nombre que ya existe.
 * - Dar de alta un nombre cuyo registro está inactivo lo REACTIVA en vez de
 *   duplicarlo (el índice único no deja duplicarlo de todos modos).
 * - Desactivar no toca a quien ya usa la entrada: los equipos, registros y OT la
 *   conservan; sólo deja de ofrecerse en los selectores.
 * - Los talleres (2026-12-17) son propios (`interno`, con su faena o sueltos) o externos (nunca con faena). Se dan de alta
 *   con tipo y faena (`createWorkshopEntry`) y se editan en una sola transacción (`updateWorkshopEntry`); el tipo sólo
 *   cambia mientras nadie usa el taller (las FK compuestas de OT y registros lo exigen de todos modos).
 * - Cada cambio sube `updated_at`: la versión (ETag) del catálogo de la app del
 *   mecánico (`sync-catalog-version.ts`) se calcula con el máximo de esa columna y
 *   el conteo de las cinco tablas, así que los teléfonos descargan el catálogo
 *   nuevo en la siguiente sincronización.
 */

export interface CatalogAdminActor {
  userId: string
  email?: string | null
}

export interface CatalogAdminRow {
  id: string
  name: string
  isActive: boolean
  /** Veces que algo del módulo usa la entrada; `null` si el catálogo no guarda una referencia contable. */
  usage: number | null
  /** El desglose de `usage` en palabras («3 equipos · 2 reglas de pauta»). */
  usageText: string
  /** Sólo en los talleres: propio (`interno`) o externo. */
  kind?: OtWorkshopKind
  /** Sólo en los talleres: la faena de un taller propio; `null` = taller suelto (o externo). */
  worksiteId?: string | null
  /** Sólo en los talleres: el nombre de esa faena. */
  worksiteName?: string | null
  /** Sólo en los talleres propios con faena: si esa faena sigue activa (`false` = cerró; el taller ya no se ofrece). */
  worksiteIsActive?: boolean | null
}

type UsageSource = { table: AnyPgTable; column: AnyPgColumn; singular: string; plural: string }

/**
 * Qué referencia a cada catálogo (por clave foránea). Los aceites NO están: una
 * correctiva guarda los nombres elegidos como texto (`oils` jsonb), no una
 * referencia, y contarlos por nombre mentiría tras un renombre.
 */
const USAGE_SOURCES: Record<MantCatalogKey, UsageSource[]> = {
  brands: [
    { table: mantEquipmentProfiles, column: mantEquipmentProfiles.brandId, singular: "equipo", plural: "equipos" },
    { table: mantScheduleBrandRules, column: mantScheduleBrandRules.brandId, singular: "regla de pauta", plural: "reglas de pauta" },
  ],
  workshops: [
    { table: mantRecords, column: mantRecords.executorWorkshopId, singular: "registro", plural: "registros" },
    { table: mantWorkOrders, column: mantWorkOrders.workshopId, singular: "OT", plural: "OT" },
  ],
  drivers: [
    { table: mantRecordDrivers, column: mantRecordDrivers.driverId, singular: "registro", plural: "registros" },
    { table: mantWorkOrders, column: mantWorkOrders.operatorDriverId, singular: "OT", plural: "OT" },
  ],
  workTypes: [
    { table: mantRecordJobs, column: mantRecordJobs.workTypeId, singular: "trabajo registrado", plural: "trabajos registrados" },
  ],
  oils: [],
}

async function countByReference(client: Pick<Tx, "select">, source: UsageSource): Promise<Map<string, number>> {
  const rows = await client
    .select({ id: sql<string>`${source.column}`, total: sql<number>`count(*)::int` })
    .from(source.table)
    .where(isNotNull(source.column))
    .groupBy(source.column)
  return new Map(rows.map((row) => [row.id, Number(row.total)]))
}

/** Todas las entradas de un catálogo (activas e inactivas) con cuánto se usan. */
export async function listCatalogAdminRows(key: MantCatalogKey): Promise<CatalogAdminRow[]> {
  const table = catalogTable(key)
  // Los talleres traen además su tipo y su faena (los propios; un externo nunca la lleva).
  const entries: Array<Pick<CatalogAdminRow, "id" | "name" | "isActive" | "kind" | "worksiteId" | "worksiteName" | "worksiteIsActive">> = key === "workshops"
    ? (await db
      .select({
        id: mantWorkshops.id,
        name: mantWorkshops.name,
        isActive: mantWorkshops.isActive,
        kind: mantWorkshops.kind,
        worksiteId: mantWorkshops.worksiteId,
        worksiteName: worksites.name,
        worksiteIsActive: worksites.isActive,
      })
      .from(mantWorkshops)
      .leftJoin(worksites, eq(worksites.id, mantWorkshops.worksiteId))
      .orderBy(mantWorkshops.sortOrder, mantWorkshops.name))
      .map((row) => ({ ...row, kind: row.kind as OtWorkshopKind }))
    : await db
      .select({ id: table.id, name: table.name, isActive: table.isActive })
      .from(table)
      .orderBy(table.sortOrder, table.name)
  const sources = USAGE_SOURCES[key]
  const counts = await Promise.all(sources.map((source) => countByReference(db, source)))
  return entries.map((entry) => {
    if (sources.length === 0) return { ...entry, usage: null, usageText: "" }
    const parts = sources.map((source, index) => ({ source, total: counts[index]!.get(entry.id) ?? 0 }))
    const usage = parts.reduce((sum, part) => sum + part.total, 0)
    const usageText = parts
      .filter((part) => part.total > 0)
      .map((part) => `${part.total} ${part.total === 1 ? part.source.singular : part.source.plural}`)
      .join(" · ")
    return { ...entry, usage, usageText }
  })
}

type NameCheck = { ok: true; name: string; key: string } | { ok: false; message: string; field: string }

function checkName(raw: string): NameCheck {
  const name = cleanName(raw)
  if (name.length < CATALOG_NAME_MIN) return { ok: false, message: `Escribe un nombre de al menos ${CATALOG_NAME_MIN} caracteres.`, field: "name" }
  if (name.length > CATALOG_NAME_MAX) return { ok: false, message: `El nombre no puede pasar de ${CATALOG_NAME_MAX} caracteres.`, field: "name" }
  return { ok: true, name, key: nameKey(name) }
}

const CLASH = (catalog: MantCatalogKey, name: string) => {
  const { feminine, singular } = CATALOG_LABELS[catalog]
  return `Ya existe ${feminine ? "una" : "un"} ${singular} llamad${feminine ? "a" : "o"} «${name}».`
}
const ENTITY: Record<MantCatalogKey, string> = {
  brands: "mant_brand", workshops: "mant_workshop", drivers: "mant_driver", workTypes: "mant_work_type", oils: "mant_oil",
}

// `type` y no `interface`: los diálogos pasan estas acciones a `useOperation().run`, cuyo `data` es un `Record<string, unknown>`,
// y una interface no se asigna a él (sin firma de índice implícita).
export type CreateCatalogEntryResult = { id: string; name: string; reactivated: boolean }

/**
 * Alta de una entrada. Si ya existe activa, avisa (no hay nada que crear). Si existe
 * inactiva, la reactiva y lo dice en el mensaje.
 */
export async function createCatalogEntry(input: {
  catalog: MantCatalogKey
  name: string
  actor: CatalogAdminActor
  /** Sólo talleres: propio (`interno`) o externo. Obligatorio en ese catálogo; los demás lo ignoran. */
  kind?: OtWorkshopKind | null
  /** Sólo talleres propios: la faena activa donde está; `null` = taller suelto. */
  worksiteId?: string | null
}): Promise<MantActionResult<CreateCatalogEntryResult>> {
  if (input.catalog === "workshops") {
    return createWorkshopEntry({ name: input.name, kind: input.kind, worksiteId: input.worksiteId, actor: input.actor })
  }
  const checked = checkName(input.name)
  if (!checked.ok) return checked
  const table = catalogTable(input.catalog)
  const feminine = CATALOG_LABELS[input.catalog].feminine
  const now = new Date().toISOString()

  const run = () => db.transaction(async (tx): Promise<MantActionResult<CreateCatalogEntryResult>> => {
    const [existing] = await tx
      .select({ id: table.id, name: table.name, isActive: table.isActive })
      .from(table)
      .where(eq(table.nameKey, checked.key))
      .for("update")
      .limit(1)

    if (existing?.isActive) {
      return { ok: false, field: "name", message: `${CLASH(input.catalog, existing.name)} Ya está disponible.` }
    }

    if (existing) {
      await tx.update(table).set({ isActive: true, updatedAt: now, updatedBy: input.actor.userId }).where(eq(table.id, existing.id))
      await recordAudit({
        userId: input.actor.userId,
        userEmail: input.actor.email ?? undefined,
        action: "status_change",
        entityType: ENTITY[input.catalog],
        entityId: existing.id,
        entityCode: existing.name,
        oldState: { isActive: false },
        newState: { isActive: true },
        reason: "Reactivada al dar de alta el mismo nombre",
      }, tx)
      return {
        ok: true,
        message: `«${existing.name}» ya existía desactivada: la reactivé en vez de duplicarla.`,
        data: { id: existing.id, name: existing.name, reactivated: true },
      }
    }

    const created = await ensureCatalogEntry(tx, input.catalog, checked.name)
    if (!created.created) {
      // Otra persona la dio de alta entre la lectura y el insert: no hay nada que duplicar.
      return { ok: false, field: "name", message: CLASH(input.catalog, checked.name) }
    }
    await tx.update(table).set({ updatedAt: now, updatedBy: input.actor.userId }).where(eq(table.id, created.id))
    await recordAudit({
      userId: input.actor.userId,
      userEmail: input.actor.email ?? undefined,
      action: "create",
      entityType: ENTITY[input.catalog],
      entityId: created.id,
      entityCode: checked.name,
      newState: { catalog: input.catalog, name: checked.name, isActive: true },
    }, tx)
    return { ok: true, message: `${feminine ? "Agregada" : "Agregado"} «${checked.name}».`, data: { id: created.id, name: checked.name, reactivated: false } }
  })

  try {
    return await run()
  } catch (error) {
    if (isUniqueViolation(error)) return { ok: false, field: "name", message: CLASH(input.catalog, checked.name) }
    throw error
  }
}

// ── Talleres: tipo y faena (2026-12-17) ──────────────────────────────────────────────────────────────────────────────

const KIND_REQUIRED = "Elige si el taller es propio o externo."
const EXTERNAL_NO_WORKSITE = "Un taller externo no lleva faena."
const KIND_LOCKED = "El tipo no cambia: el taller ya tiene uso."
const WORKSHOP_NOT_FOUND = "Ese taller ya no existe. Recarga la página."
/**
 * «Taller interno» es el texto que guarda un ingreso propio SIN taller (`UNASSIGNED_OWN_WORKSHOP_NAME`), y la app lo muestra
 * como «sin taller asignado» cuando no conoce el id: un taller del catálogo con ese nombre se vería como si no hubiera taller.
 */
const RESERVED_WORKSHOP_KEY = nameKey(UNASSIGNED_OWN_WORKSHOP_NAME)
const RESERVED_WORKSHOP_NAME = `«${UNASSIGNED_OWN_WORKSHOP_NAME}» está reservado: así se muestran los ingresos propios sin taller asignado. Elige otro nombre.`

const isWorkshopKind = (value: unknown): value is OtWorkshopKind => (OT_WORKSHOP_KINDS as readonly unknown[]).includes(value)
/** «propio» / «externo», en minúsculas para frases. */
const kindWord = (kind: string) => (WORKSHOP_KIND_LABELS[kind as OtWorkshopKind] ?? kind).toLowerCase()

type WorksiteCheck = { ok: true; name: string } | { ok: false; message: string; field: "worksiteId" }

/** La faena de un taller propio tiene que existir y estar ACTIVA (una cerrada no recibe talleres nuevos). */
async function checkOwnWorksite(tx: Pick<Tx, "select">, worksiteId: string): Promise<WorksiteCheck> {
  const [site] = await tx
    .select({ name: worksites.name, isActive: worksites.isActive })
    .from(worksites)
    .where(eq(worksites.id, worksiteId))
    .limit(1)
  if (!site) return { ok: false, field: "worksiteId", message: "Esa faena ya no existe. Recarga la página." }
  if (!site.isActive) {
    return { ok: false, field: "worksiteId", message: `La faena «${site.name}» está inactiva: elige una faena activa o deja el taller sin faena.` }
  }
  return { ok: true, name: site.name }
}

/**
 * Alcance de un taller propio: quien no ve todas las faenas no crea, edita, mueve ni activa el taller de una ajena. Los
 * sueltos y los externos son comunes. `null` = puede seguir. El nombre cuenta porque un alta reactiva (y mueve) al que ya existía.
 */
export async function workshopScopeError(
  scope: MantWorksiteScope,
  target: { id?: string; name?: string; worksiteId?: string | null },
): Promise<MantActionResult<never> | null> {
  if (scope === "all") return null
  if (target.worksiteId && !scope.includes(target.worksiteId)) return { ok: false, field: "worksiteId", message: "No administras esa faena." }
  const lookup = target.id ? eq(mantWorkshops.id, target.id) : target.name ? eq(mantWorkshops.nameKey, nameKey(cleanName(target.name))) : null
  if (!lookup) return null
  const [current] = await db.select({ worksiteId: mantWorkshops.worksiteId }).from(mantWorkshops).where(lookup).limit(1)
  return current?.worksiteId && !scope.includes(current.worksiteId)
    ? { ok: false, message: "Ese taller es de una faena que no administras." }
    : null
}

/** Cuántas OT y registros referencian al taller (las mismas fuentes de «En uso»). */
async function workshopUsage(tx: Pick<Tx, "select">, workshopId: string): Promise<number> {
  let total = 0
  for (const source of USAGE_SOURCES.workshops) {
    const [row] = await tx.select({ total: sql<number>`count(*)::int` }).from(source.table).where(eq(source.column, workshopId))
    total += Number(row?.total ?? 0)
  }
  return total
}

/**
 * Alta de un taller con su tipo y su faena. Un externo no lleva faena; un propio lleva una faena activa o ninguna (taller
 * suelto). Si el nombre existe DESACTIVADO y es del mismo tipo, se reactiva y toma la faena pedida; si es de otro tipo se
 * rechaza (el tipo no se cambia por esta vía: lo decide quien edita el taller, y sólo mientras nadie lo usa).
 */
export async function createWorkshopEntry(input: {
  name: string
  kind?: OtWorkshopKind | null
  worksiteId?: string | null
  actor: CatalogAdminActor
}): Promise<MantActionResult<CreateCatalogEntryResult>> {
  const checked = checkName(input.name)
  if (!checked.ok) return checked
  if (checked.key === RESERVED_WORKSHOP_KEY) return { ok: false, field: "name", message: RESERVED_WORKSHOP_NAME }
  if (!isWorkshopKind(input.kind)) return { ok: false, field: "kind", message: KIND_REQUIRED }
  const kind = input.kind
  const requestedWorksite = input.worksiteId || null
  if (kind === "externo" && requestedWorksite) return { ok: false, field: "worksiteId", message: EXTERNAL_NO_WORKSITE }
  const worksiteId = kind === "interno" ? requestedWorksite : null
  const now = new Date().toISOString()

  const run = () => db.transaction(async (tx): Promise<MantActionResult<CreateCatalogEntryResult>> => {
    if (worksiteId) {
      const site = await checkOwnWorksite(tx, worksiteId)
      if (!site.ok) return site
    }

    const [existing] = await tx
      .select({ id: mantWorkshops.id, name: mantWorkshops.name, isActive: mantWorkshops.isActive, kind: mantWorkshops.kind, worksiteId: mantWorkshops.worksiteId })
      .from(mantWorkshops)
      .where(eq(mantWorkshops.nameKey, checked.key))
      .for("update")
      .limit(1)

    if (existing && existing.kind !== kind) {
      return {
        ok: false,
        field: "name",
        message: existing.isActive
          ? `Ya existe un taller ${kindWord(existing.kind)} llamado «${existing.name}». Usa otro nombre.`
          : `Ya existe un taller ${kindWord(existing.kind)} desactivado llamado «${existing.name}». Reactívalo desde la lista o usa otro nombre.`,
      }
    }

    if (existing?.isActive) {
      return { ok: false, field: "name", message: `${CLASH("workshops", existing.name)} Ya está disponible.` }
    }

    if (existing) {
      await tx.update(mantWorkshops)
        .set({ isActive: true, worksiteId, updatedAt: now, updatedBy: input.actor.userId })
        .where(eq(mantWorkshops.id, existing.id))
      await recordAudit({
        userId: input.actor.userId,
        userEmail: input.actor.email ?? undefined,
        action: "status_change",
        entityType: ENTITY.workshops,
        entityId: existing.id,
        entityCode: existing.name,
        oldState: { isActive: false, kind: existing.kind, worksiteId: existing.worksiteId },
        newState: { isActive: true, kind, worksiteId },
        reason: "Reactivado al dar de alta el mismo nombre",
      }, tx)
      return {
        ok: true,
        message: `«${existing.name}» ya existía desactivado: lo reactivé en vez de duplicarlo.`,
        data: { id: existing.id, name: existing.name, reactivated: true },
      }
    }

    const created = await ensureCatalogEntry(tx, "workshops", checked.name)
    if (!created.created) {
      // Otra persona lo dio de alta entre la lectura y el insert: no hay nada que duplicar.
      return { ok: false, field: "name", message: CLASH("workshops", checked.name) }
    }
    await tx.update(mantWorkshops)
      .set({ kind, worksiteId, updatedAt: now, updatedBy: input.actor.userId })
      .where(eq(mantWorkshops.id, created.id))
    await recordAudit({
      userId: input.actor.userId,
      userEmail: input.actor.email ?? undefined,
      action: "create",
      entityType: ENTITY.workshops,
      entityId: created.id,
      entityCode: checked.name,
      newState: { catalog: "workshops", name: checked.name, isActive: true, kind, worksiteId },
    }, tx)
    return { ok: true, message: `Agregado «${checked.name}».`, data: { id: created.id, name: checked.name, reactivated: false } }
  })

  try {
    return await run()
  } catch (error) {
    if (isUniqueViolation(error)) return { ok: false, field: "name", message: CLASH("workshops", checked.name) }
    throw error
  }
}

export type UpdateWorkshopResult = { id: string; name: string; kind: OtWorkshopKind; worksiteId: string | null }

/**
 * Edita un taller (nombre, faena y, si nadie lo usa, tipo) en UNA transacción, con su auditoría.
 *
 * - `kind` omitido = el tipo no cambia; `worksiteId` omitido = la faena no cambia (salvo que el taller pase a externo,
 *   que nunca la lleva: queda en null). `worksiteId: null` en un propio lo deja suelto.
 * - Una faena sin cambios no se vuelve a exigir activa: un taller cuya faena cerró sigue editable (nombre, tipo).
 * - El tipo sólo cambia sin uso (ninguna OT ni registro lo referencia); con uso las FK compuestas lo impedirían de todos modos.
 */
export async function updateWorkshopEntry(input: {
  id: string
  name: string
  kind?: OtWorkshopKind
  worksiteId?: string | null
  actor: CatalogAdminActor
}): Promise<MantActionResult<UpdateWorkshopResult>> {
  const checked = checkName(input.name)
  if (!checked.ok) return checked
  if (input.kind !== undefined && !isWorkshopKind(input.kind)) return { ok: false, field: "kind", message: KIND_REQUIRED }
  const now = new Date().toISOString()
  let typeChangeWritten = false

  try {
    return await db.transaction(async (tx): Promise<MantActionResult<UpdateWorkshopResult>> => {
      const [current] = await tx
        .select({ id: mantWorkshops.id, name: mantWorkshops.name, nameKey: mantWorkshops.nameKey, kind: mantWorkshops.kind, worksiteId: mantWorkshops.worksiteId })
        .from(mantWorkshops)
        .where(eq(mantWorkshops.id, input.id))
        .for("update")
        .limit(1)
      if (!current) return { ok: false, message: WORKSHOP_NOT_FOUND }

      const currentKind = current.kind as OtWorkshopKind
      const kind = input.kind ?? currentKind
      const kindChanges = kind !== currentKind
      if (kind === "externo" && input.worksiteId) return { ok: false, field: "worksiteId", message: EXTERNAL_NO_WORKSITE }
      const worksiteId = kind === "externo"
        ? null
        : input.worksiteId === undefined ? current.worksiteId : input.worksiteId || null

      if (kindChanges && (await workshopUsage(tx, current.id)) > 0) return { ok: false, field: "kind", message: KIND_LOCKED }

      if (checked.key !== current.nameKey) {
        if (checked.key === RESERVED_WORKSHOP_KEY) return { ok: false, field: "name", message: RESERVED_WORKSHOP_NAME }
        const [clash] = await tx
          .select({ id: mantWorkshops.id, name: mantWorkshops.name })
          .from(mantWorkshops)
          .where(and(eq(mantWorkshops.nameKey, checked.key), ne(mantWorkshops.id, current.id)))
          .limit(1)
        if (clash) return { ok: false, field: "name", message: CLASH("workshops", clash.name) }
      }

      if (worksiteId && worksiteId !== current.worksiteId) {
        const site = await checkOwnWorksite(tx, worksiteId)
        if (!site.ok) return site
      }

      const data = { id: current.id, name: checked.name, kind, worksiteId }
      if (current.name === checked.name && !kindChanges && worksiteId === current.worksiteId) {
        return { ok: true, message: "No hubo cambios.", data: { ...data, name: current.name } }
      }

      typeChangeWritten = kindChanges
      await tx.update(mantWorkshops)
        .set({ name: checked.name, nameKey: checked.key, kind, worksiteId, updatedAt: now, updatedBy: input.actor.userId })
        .where(eq(mantWorkshops.id, current.id))
      await recordAudit({
        userId: input.actor.userId,
        userEmail: input.actor.email ?? undefined,
        action: "update",
        entityType: ENTITY.workshops,
        entityId: current.id,
        entityCode: checked.name,
        oldState: { name: current.name, kind: currentKind, worksiteId: current.worksiteId },
        newState: { name: checked.name, kind, worksiteId },
      }, tx)
      return { ok: true, message: `«${checked.name}» actualizado.`, data }
    })
  } catch (error) {
    if (isUniqueViolation(error)) return { ok: false, field: "name", message: CLASH("workshops", checked.name) }
    // Alguien registró una OT o una correctiva con este taller entre la lectura de su uso y el UPDATE del tipo.
    if (typeChangeWritten && isForeignKeyViolation(error)) return { ok: false, field: "kind", message: KIND_LOCKED }
    throw error
  }
}

/**
 * Los equipos de una marca de Mantención (perfil con `brandId`) llevan el nombre en `fuel_vehicles.brand`, el padrón
 * compartido con Flota (UI-CAT-2). Sólo se cambia donde el texto de la flota es el nombre viejo de la marca (la misma
 * `nameKey`): un texto distinto que alguien escribió en la flota no se pisa. Devuelve los códigos cambiados.
 */
async function renameFleetBrandTx(tx: Tx, brandId: string, oldKey: string, newName: string, now: string): Promise<string[]> {
  const rows = await tx
    .select({ id: fuelVehicles.id, code: fuelVehicles.code, plate: fuelVehicles.plate, brand: fuelVehicles.brand })
    .from(mantEquipmentProfiles)
    .innerJoin(fuelVehicles, eq(fuelVehicles.id, mantEquipmentProfiles.vehicleId))
    .where(eq(mantEquipmentProfiles.brandId, brandId))
  const changed = rows.filter((row) => row.brand !== null && row.brand !== newName && nameKey(row.brand) === oldKey)
  if (changed.length) {
    await tx.update(fuelVehicles)
      .set({ brand: newName, updatedAt: now })
      .where(inArray(fuelVehicles.id, changed.map((row) => row.id)))
  }
  return changed.map((row) => row.code ?? row.plate)
}

/**
 * Cambia el nombre. Escribir el mismo nombre con otra grafía («cholguan» → «Cholguán») está permitido. En una marca,
 * la misma transacción actualiza la marca de la flota de sus equipos y lo deja en la auditoría (UI-CAT-2).
 */
export async function renameCatalogEntry(input: {
  catalog: MantCatalogKey
  id: string
  name: string
  actor: CatalogAdminActor
}): Promise<MantActionResult<{ id: string; name: string }>> {
  const checked = checkName(input.name)
  if (!checked.ok) return checked
  const table = catalogTable(input.catalog)
  const now = new Date().toISOString()

  try {
    return await db.transaction(async (tx): Promise<MantActionResult<{ id: string; name: string }>> => {
      const [current] = await tx
        .select({ id: table.id, name: table.name, nameKey: table.nameKey })
        .from(table)
        .where(eq(table.id, input.id))
        .for("update")
        .limit(1)
      if (!current) return { ok: false, message: "Esa entrada ya no existe. Recarga la página." }
      if (current.name === checked.name) return { ok: true, message: "El nombre no cambió.", data: { id: current.id, name: current.name } }

      if (checked.key !== current.nameKey) {
        if (input.catalog === "workshops" && checked.key === RESERVED_WORKSHOP_KEY) return { ok: false, field: "name", message: RESERVED_WORKSHOP_NAME }
        const [clash] = await tx
          .select({ id: table.id, name: table.name })
          .from(table)
          .where(and(eq(table.nameKey, checked.key), ne(table.id, current.id)))
          .limit(1)
        if (clash) return { ok: false, field: "name", message: CLASH(input.catalog, clash.name) }
      }

      await tx.update(table)
        .set({ name: checked.name, nameKey: checked.key, updatedAt: now, updatedBy: input.actor.userId })
        .where(eq(table.id, current.id))
      const fleetVehicles = input.catalog === "brands"
        ? await renameFleetBrandTx(tx, current.id, current.nameKey, checked.name, now)
        : []
      await recordAudit({
        userId: input.actor.userId,
        userEmail: input.actor.email ?? undefined,
        action: "update",
        entityType: ENTITY[input.catalog],
        entityId: current.id,
        entityCode: checked.name,
        oldState: { name: current.name },
        newState: { name: checked.name, ...(fleetVehicles.length ? { fleetVehicles } : {}) },
      }, tx)
      const fleetNote = fleetVehicles.length
        ? ` La marca cambió en ${fleetVehicles.length === 1 ? "1 equipo" : `${fleetVehicles.length} equipos`} de la flota.`
        : ""
      return {
        ok: true,
        message: `${CATALOG_LABELS[input.catalog].feminine ? "Renombrada" : "Renombrado"} a «${checked.name}».${fleetNote}`,
        data: { id: current.id, name: checked.name },
      }
    })
  } catch (error) {
    if (isUniqueViolation(error)) return { ok: false, field: "name", message: CLASH(input.catalog, checked.name) }
    throw error
  }
}

/**
 * Activa o desactiva. No toca los equipos, registros ni OT que ya la usan: sólo
 * deja de ofrecerse (o vuelve a ofrecerse) en los selectores y en la app.
 */
export async function setCatalogEntryActive(input: {
  catalog: MantCatalogKey
  id: string
  active: boolean
  actor: CatalogAdminActor
}): Promise<MantActionResult<{ id: string; isActive: boolean }>> {
  const table = catalogTable(input.catalog)
  const now = new Date().toISOString()
  return db.transaction(async (tx): Promise<MantActionResult<{ id: string; isActive: boolean }>> => {
    const [current] = await tx
      .select({ id: table.id, name: table.name, isActive: table.isActive })
      .from(table)
      .where(eq(table.id, input.id))
      .for("update")
      .limit(1)
    if (!current) return { ok: false, message: "Esa entrada ya no existe. Recarga la página." }
    if (current.isActive === input.active) {
      return { ok: true, message: input.active ? "Ya estaba activa." : "Ya estaba desactivada.", data: { id: current.id, isActive: current.isActive } }
    }
    await tx.update(table).set({ isActive: input.active, updatedAt: now, updatedBy: input.actor.userId }).where(eq(table.id, current.id))
    await recordAudit({
      userId: input.actor.userId,
      userEmail: input.actor.email ?? undefined,
      action: "status_change",
      entityType: ENTITY[input.catalog],
      entityId: current.id,
      entityCode: current.name,
      oldState: { isActive: current.isActive },
      newState: { isActive: input.active },
    }, tx)
    return {
      ok: true,
      message: input.active ? `«${current.name}» vuelve a ofrecerse.` : `«${current.name}» ya no se ofrecerá. Lo que ya la usa la conserva.`,
      data: { id: current.id, isActive: input.active },
    }
  })
}
