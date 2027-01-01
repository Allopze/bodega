/**
 * lib/services/pdtp/instrument-catalog.ts
 *
 * Adaptadores por tipo de fuente que buscan y describen instrumentos nativos
 * (cursos, plantillas de inspección, planes de emergencia, tipos documentales)
 * como `PdtpInstrumentSummary`, la misma forma para el picker del PDTP y para
 * los submódulos.
 *
 * Qué es «vigente» lo decide cada adaptador (`usable`), no el vínculo: vincular
 * un instrumento todavía no vigente está permitido, pero la actividad queda
 * «Pendiente de habilitación» hasta que lo esté. La paginación va en SQL
 * (limit/offset, ILIKE por código y nombre) y el `href` se resuelve aquí, con
 * los permisos de quien consulta: sin permiso, `null`, nunca un enlace roto.
 *
 * No usa `server-only` como el resto de `lib/services/pdtp/*`: lo importan
 * servicios que corren en pruebas sin el runtime de React Server.
 */

import { and, asc, desc, eq, inArray, isNull, or, sql, type AnyColumn, type SQL } from "drizzle-orm"
import { db, type DB, type Tx } from "@/db"
import {
  pdtpAccreditationBindings,
  pdtpActivityInstrumentLinks,
  pdtpProgramWorksites,
  pdtpPrograms,
  preventionEmergencyPlans,
  preventionInspectionTemplates,
  preventionTrainingCatalogItems,
  sstDocumentTypes,
  worksites,
} from "@/db/schema"
import {
  TRAINING_CATALOG_VERSIONS,
  isTrainingCatalogYear,
  trainingCatalogVersionForYear,
} from "@/lib/prevention/training-occurrences-catalog"
import { codeYear, escapeLikePattern } from "@/lib/utils"
import type { Permission } from "@/modules/permissions"
import { getPdtpExecutionConnector, listPdtpExecutionConnectors } from "./connectors"
import {
  pdtpInstrumentKey,
  type PdtpBindingEventType,
  type PdtpInstrumentKind,
  type PdtpInstrumentRef,
  type PdtpInstrumentSearchInput,
  type PdtpInstrumentSearchPage,
  type PdtpInstrumentStatus,
  type PdtpInstrumentSummary,
} from "./instrument-links-contract"
import { getPdtpOperationalYears } from "./operational-years"

type Client = DB | Tx

/** Alcance de faenas: la lista o `"all"`. Misma forma que `helpers.WorksiteScope`. */
export type PdtpScopeIds = string[] | "all"

/** Quién consulta: su alcance de faenas y sus permisos (para resolver `href`). */
export type PdtpInstrumentAccess = { scope: PdtpScopeIds; permissions: readonly string[] }

/** Sin permisos conocidos: no se resuelven enlaces. Uso interno de lectores sin actor. */
export const PDTP_INTERNAL_ACCESS: PdtpInstrumentAccess = { scope: "all", permissions: [] }

const MAX_PAGE_SIZE = 50
const DEFAULT_PAGE_SIZE = 20

/* ── Predicados de alcance compartidos ─────────────────────────────────── */

/**
 * El programa es visible para quien tiene este alcance: alcance total, programa
 * corporativo (aplica a todas las faenas) o alguna faena miembro dentro del
 * alcance. `programIdSql` es la columna que lo identifica en la consulta.
 */
export function pdtpProgramVisibleSql(scope: PdtpScopeIds, programIdSql: SQL | AnyColumn): SQL | undefined {
  if (scope === "all") return undefined
  if (scope.length === 0) return sql`false`
  const ids = sql.join(scope.map((id) => sql`${id}`), sql`, `)
  return sql`(
    EXISTS (SELECT 1 FROM ${pdtpPrograms} vis_p WHERE vis_p.id = ${programIdSql} AND vis_p.applies_to_all_worksites)
    OR EXISTS (SELECT 1 FROM ${pdtpProgramWorksites} vis_pw WHERE vis_pw.program_id = ${programIdSql} AND vis_pw.is_active AND vis_pw.worksite_id IN (${ids}))
  )`
}

/** Un vínculo con faena sólo se ve si la faena está en el alcance; el de «todas» se ve siempre que haya alcance. */
export function pdtpLinkWorksiteVisibleSql(scope: PdtpScopeIds, worksiteIdSql: SQL | AnyColumn): SQL | undefined {
  if (scope === "all") return undefined
  if (scope.length === 0) return sql`false`
  const ids = sql.join(scope.map((id) => sql`${id}`), sql`, `)
  return sql`(${worksiteIdSql} IS NULL OR ${worksiteIdSql} IN (${ids}))`
}

/* ── Forma interna de un instrumento ───────────────────────────────────── */

type RawInstrument = {
  id: string
  code: string | null
  name: string
  versionLabel: string | null
  status: PdtpInstrumentStatus
  statusLabel: string
  enablementHint: string | null
  worksiteNames: string[] | null
  href: string | null
  /** Cuando el tipo de fuente mezcla clases (curso y campaña de capacitación). */
  kindLabel?: string
}

type SearchArgs = {
  query: string
  limit: number
  offset: number
  worksiteId: string | null
  access: PdtpInstrumentAccess
}

type InstrumentAdapter = {
  sourceType: string
  search(client: Client, args: SearchArgs): Promise<RawInstrument[]>
  /**
   * Carga por id. Respeta `access.scope` cuando el instrumento pertenece a una
   * faena: uno fuera del alcance no se devuelve, como si no existiera.
   */
  load(client: Client, ids: string[], access: PdtpInstrumentAccess): Promise<RawInstrument[]>
  /** Instrumentos que pertenecen a una sola faena (id del instrumento → id de la faena). */
  ownWorksiteIds?(client: Client, ids: string[]): Promise<Map<string, string>>
}

function likePattern(query: string): string {
  return `%${escapeLikePattern(query.trim())}%`
}

function hasPermission(access: PdtpInstrumentAccess, permission: string): boolean {
  return access.permissions.includes(permission)
}

/* ── Capacitación: cursos del catálogo ─────────────────────────────────── */

/**
 * Versiones de catálogo entre las que se busca: el año actual, el siguiente (un
 * curso creado para 2027 se ve desde diciembre) y los años que el programa sigue
 * operando. En enero Capacitación crea los cursos en el año operativo, que puede
 * seguir siendo el anterior: sin él, el curso recién creado no aparecía aquí.
 */
async function trainingCatalogVersionsInUse(): Promise<string[]> {
  const year = codeYear()
  const { primary, closing } = await getPdtpOperationalYears()
  const years = new Set([year, year + 1, primary, ...(closing === null ? [] : [closing])])
  const versions = [...years].filter(isTrainingCatalogYear).map(trainingCatalogVersionForYear)
  if (versions.length > 0) return versions
  // Sin catálogo registrado para estos años: el más reciente que exista.
  const last = TRAINING_CATALOG_VERSIONS[TRAINING_CATALOG_VERSIONS.length - 1]
  return last ? [last] : []
}

/** «programa-capacitacion-2026-v1» es un identificador interno: a la persona se le dice el año del catálogo. */
function trainingCatalogVersionLabel(version: string): string {
  const year = /(?:^|\D)(20\d{2})(?:\D|$)/.exec(version)?.[1]
  return year ? `Catálogo ${year}` : "Catálogo de capacitación"
}

function toRawTrainingItem(row: {
  id: string
  code: string
  title: string
  itemType: string
  catalogVersion: string
  isActive: boolean
}, access: PdtpInstrumentAccess): RawInstrument {
  return {
    id: row.id,
    code: row.code,
    name: row.title,
    versionLabel: trainingCatalogVersionLabel(row.catalogVersion),
    status: row.isActive ? "usable" : "inactive",
    statusLabel: row.isActive ? "Activo" : "Inactivo",
    enablementHint: row.isActive ? null : "Activa el curso en Capacitación.",
    worksiteNames: null,
    href: hasPermission(access, "prevention:training:view")
      ? `/prevencion/capacitacion?vista=cursos&curso=${encodeURIComponent(row.id)}`
      : null,
    kindLabel: row.itemType === "campaign" ? "Campaña de capacitación" : undefined,
  }
}

const trainingAdapter: InstrumentAdapter = {
  sourceType: "capacitacion_ocurrencia",
  async search(client, { query, limit, offset, access }) {
    const versions = await trainingCatalogVersionsInUse()
    if (versions.length === 0) return []
    const pattern = query.trim() ? likePattern(query) : null
    const rows = await client.select({
      id: preventionTrainingCatalogItems.id,
      code: preventionTrainingCatalogItems.code,
      title: preventionTrainingCatalogItems.title,
      itemType: preventionTrainingCatalogItems.itemType,
      catalogVersion: preventionTrainingCatalogItems.catalogVersion,
      isActive: preventionTrainingCatalogItems.isActive,
    }).from(preventionTrainingCatalogItems).where(and(
      inArray(preventionTrainingCatalogItems.catalogVersion, versions),
      eq(preventionTrainingCatalogItems.itemType, "course"),
      pattern
        ? or(
          sql`${preventionTrainingCatalogItems.code} ILIKE ${pattern}`,
          sql`${preventionTrainingCatalogItems.title} ILIKE ${pattern}`,
        )
        : undefined,
    )).orderBy(
      desc(preventionTrainingCatalogItems.isActive),
      desc(preventionTrainingCatalogItems.catalogVersion),
      asc(preventionTrainingCatalogItems.sortOrder),
      asc(preventionTrainingCatalogItems.code),
    ).limit(limit).offset(offset)
    return rows.map((row) => toRawTrainingItem(row, access))
  },
  async load(client, ids, access) {
    if (ids.length === 0) return []
    const rows = await client.select({
      id: preventionTrainingCatalogItems.id,
      code: preventionTrainingCatalogItems.code,
      title: preventionTrainingCatalogItems.title,
      itemType: preventionTrainingCatalogItems.itemType,
      catalogVersion: preventionTrainingCatalogItems.catalogVersion,
      isActive: preventionTrainingCatalogItems.isActive,
    }).from(preventionTrainingCatalogItems).where(inArray(preventionTrainingCatalogItems.id, ids))
    return rows.map((row) => toRawTrainingItem(row, access))
  },
}

/* ── Inspecciones: plantillas ──────────────────────────────────────────── */

function inspectionStatus(status: string): Pick<RawInstrument, "status" | "statusLabel" | "enablementHint"> {
  if (status === "approved") return { status: "usable", statusLabel: "Aprobada", enablementHint: null }
  if (status === "draft") return { status: "draft", statusLabel: "Borrador", enablementHint: "Aprueba la plantilla." }
  return { status: "retired", statusLabel: "Reemplazada", enablementHint: "Usa la versión vigente de la plantilla." }
}

function toRawTemplate(row: {
  id: string
  code: string
  versionLabel: string
  name: string
  status: string
}, access: PdtpInstrumentAccess): RawInstrument {
  return {
    id: row.id,
    code: row.code,
    name: row.name,
    versionLabel: row.versionLabel,
    ...inspectionStatus(row.status),
    worksiteNames: null,
    href: hasPermission(access, "prevention:inspections:view")
      ? `/prevencion/inspecciones/plantillas?q=${encodeURIComponent(row.code)}`
      : null,
  }
}

const inspectionAdapter: InstrumentAdapter = {
  sourceType: "inspeccion",
  async search(client, { query, limit, offset, access }) {
    const pattern = query.trim() ? likePattern(query) : null
    const rows = await client.select({
      id: preventionInspectionTemplates.id,
      code: preventionInspectionTemplates.code,
      versionLabel: preventionInspectionTemplates.versionLabel,
      name: preventionInspectionTemplates.name,
      status: preventionInspectionTemplates.status,
    }).from(preventionInspectionTemplates).where(
      pattern
        ? or(
          sql`${preventionInspectionTemplates.code} ILIKE ${pattern}`,
          sql`${preventionInspectionTemplates.name} ILIKE ${pattern}`,
        )
        : undefined,
    ).orderBy(
      sql`CASE ${preventionInspectionTemplates.status} WHEN 'approved' THEN 0 WHEN 'draft' THEN 1 ELSE 2 END`,
      asc(preventionInspectionTemplates.code),
      desc(preventionInspectionTemplates.versionLabel),
    ).limit(limit).offset(offset)
    return rows.map((row) => toRawTemplate(row, access))
  },
  async load(client, ids, access) {
    if (ids.length === 0) return []
    const rows = await client.select({
      id: preventionInspectionTemplates.id,
      code: preventionInspectionTemplates.code,
      versionLabel: preventionInspectionTemplates.versionLabel,
      name: preventionInspectionTemplates.name,
      status: preventionInspectionTemplates.status,
    }).from(preventionInspectionTemplates).where(inArray(preventionInspectionTemplates.id, ids))
    return rows.map((row) => toRawTemplate(row, access))
  },
}

/* ── Emergencias: planes ───────────────────────────────────────────────── */

function emergencyStatus(status: string): Pick<RawInstrument, "status" | "statusLabel" | "enablementHint"> {
  if (status === "approved") return { status: "usable", statusLabel: "Aprobado", enablementHint: null }
  if (status === "draft") return { status: "draft", statusLabel: "Borrador", enablementHint: "Aprueba el plan de emergencia." }
  return { status: "retired", statusLabel: "Archivado", enablementHint: "Usa el plan vigente de la faena." }
}

function toRawPlan(row: {
  id: string
  code: string
  title: string
  status: string
  worksiteName: string | null
}, access: PdtpInstrumentAccess): RawInstrument {
  return {
    id: row.id,
    code: row.code,
    name: row.title,
    versionLabel: null,
    ...emergencyStatus(row.status),
    worksiteNames: row.worksiteName ? [row.worksiteName] : null,
    href: hasPermission(access, "prevention:emergency:view") ? `/prevencion/emergencias/${encodeURIComponent(row.id)}` : null,
  }
}

const emergencyAdapter: InstrumentAdapter = {
  sourceType: "emergencia",
  async search(client, { query, limit, offset, worksiteId, access }) {
    if (access.scope !== "all" && access.scope.length === 0) return []
    const pattern = query.trim() ? likePattern(query) : null
    const rows = await client.select({
      id: preventionEmergencyPlans.id,
      code: preventionEmergencyPlans.code,
      title: preventionEmergencyPlans.title,
      status: preventionEmergencyPlans.status,
      worksiteName: worksites.name,
    }).from(preventionEmergencyPlans)
      .leftJoin(worksites, eq(worksites.id, preventionEmergencyPlans.worksiteId))
      .where(and(
        access.scope === "all" ? undefined : inArray(preventionEmergencyPlans.worksiteId, access.scope),
        pattern
          ? or(
            sql`${preventionEmergencyPlans.code} ILIKE ${pattern}`,
            sql`${preventionEmergencyPlans.title} ILIKE ${pattern}`,
          )
          : undefined,
      ))
      .orderBy(
        worksiteId ? sql`CASE WHEN ${preventionEmergencyPlans.worksiteId} = ${worksiteId} THEN 0 ELSE 1 END` : sql`0`,
        sql`CASE ${preventionEmergencyPlans.status} WHEN 'approved' THEN 0 WHEN 'draft' THEN 1 ELSE 2 END`,
        asc(preventionEmergencyPlans.code),
      ).limit(limit).offset(offset)
    return rows.map((row) => toRawPlan(row, access))
  },
  async load(client, ids, access) {
    if (ids.length === 0) return []
    // Un plan es de una faena: quien no la tiene en su alcance no ve su código, título ni faena.
    if (access.scope !== "all" && access.scope.length === 0) return []
    const rows = await client.select({
      id: preventionEmergencyPlans.id,
      code: preventionEmergencyPlans.code,
      title: preventionEmergencyPlans.title,
      status: preventionEmergencyPlans.status,
      worksiteName: worksites.name,
    }).from(preventionEmergencyPlans)
      .leftJoin(worksites, eq(worksites.id, preventionEmergencyPlans.worksiteId))
      .where(and(
        inArray(preventionEmergencyPlans.id, ids),
        access.scope === "all" ? undefined : inArray(preventionEmergencyPlans.worksiteId, access.scope),
      ))
    return rows.map((row) => toRawPlan(row, access))
  },
  async ownWorksiteIds(client, ids) {
    const result = new Map<string, string>()
    if (ids.length === 0) return result
    const rows = await client.select({ id: preventionEmergencyPlans.id, worksiteId: preventionEmergencyPlans.worksiteId })
      .from(preventionEmergencyPlans).where(inArray(preventionEmergencyPlans.id, ids))
    for (const row of rows) result.set(row.id, row.worksiteId)
    return result
  },
}

/* ── Documentación: tipos documentales ─────────────────────────────────── */

function toRawDocumentType(row: {
  id: string
  code: string
  name: string
  isActive: boolean
}, access: PdtpInstrumentAccess): RawInstrument {
  return {
    id: row.id,
    code: row.code,
    name: row.name,
    versionLabel: null,
    status: row.isActive ? "usable" : "inactive",
    statusLabel: row.isActive ? "Activo" : "Inactivo",
    enablementHint: row.isActive ? null : "Activa el tipo de documento en la taxonomía SST.",
    worksiteNames: null,
    href: hasPermission(access, "admin:document_taxonomy") ? "/admin/taxonomia-sst" : null,
  }
}

const documentAdapter: InstrumentAdapter = {
  sourceType: "documento",
  async search(client, { query, limit, offset, access }) {
    const pattern = query.trim() ? likePattern(query) : null
    const rows = await client.select({
      id: sstDocumentTypes.id,
      code: sstDocumentTypes.code,
      name: sstDocumentTypes.name,
      isActive: sstDocumentTypes.isActive,
    }).from(sstDocumentTypes).where(
      pattern
        ? or(sql`${sstDocumentTypes.code} ILIKE ${pattern}`, sql`${sstDocumentTypes.name} ILIKE ${pattern}`)
        : undefined,
    ).orderBy(desc(sstDocumentTypes.isActive), asc(sstDocumentTypes.name), asc(sstDocumentTypes.code))
      .limit(limit).offset(offset)
    return rows.map((row) => toRawDocumentType(row, access))
  },
  async load(client, ids, access) {
    if (ids.length === 0) return []
    const rows = await client.select({
      id: sstDocumentTypes.id,
      code: sstDocumentTypes.code,
      name: sstDocumentTypes.name,
      isActive: sstDocumentTypes.isActive,
    }).from(sstDocumentTypes).where(inArray(sstDocumentTypes.id, ids))
    return rows.map((row) => toRawDocumentType(row, access))
  },
}

const ADAPTERS = new Map<string, InstrumentAdapter>([
  [trainingAdapter.sourceType, trainingAdapter],
  [inspectionAdapter.sourceType, inspectionAdapter],
  [emergencyAdapter.sourceType, emergencyAdapter],
  [documentAdapter.sourceType, documentAdapter],
])

/** Si hay un adaptador capaz de listar y describir esta clase de instrumento. */
export function hasPdtpInstrumentAdapter(sourceType: string): boolean {
  return ADAPTERS.has(sourceType)
}

/* ── Vínculos vigentes por instrumento ─────────────────────────────────── */

/**
 * Cuántos vínculos abiertos tiene cada instrumento (id de la fuente) y evento,
 * contando sólo los que quien consulta puede ver. Una consulta agrupada.
 */
async function countOpenLinks(
  client: Client,
  sourceType: string,
  eventType: PdtpBindingEventType,
  sourceIds: string[],
  access: PdtpInstrumentAccess,
): Promise<Map<string, number>> {
  const counts = new Map<string, number>()
  if (sourceIds.length === 0) return counts
  if (access.scope !== "all" && access.scope.length === 0) return counts
  const rows = await client.select({
    sourceId: pdtpAccreditationBindings.sourceId,
    total: sql<number>`count(*)::int`,
  }).from(pdtpActivityInstrumentLinks)
    .innerJoin(pdtpAccreditationBindings, eq(pdtpAccreditationBindings.id, pdtpActivityInstrumentLinks.bindingId))
    .where(and(
      eq(pdtpAccreditationBindings.sourceType, sourceType),
      eq(pdtpAccreditationBindings.eventType, eventType),
      inArray(pdtpAccreditationBindings.sourceId, sourceIds),
      isNull(pdtpActivityInstrumentLinks.validUntil),
      pdtpLinkWorksiteVisibleSql(access.scope, sql`${pdtpActivityInstrumentLinks.worksiteId}`),
      pdtpProgramVisibleSql(access.scope, sql`${pdtpActivityInstrumentLinks.programId}`),
    ))
    .groupBy(pdtpAccreditationBindings.sourceId)
  for (const row of rows) counts.set(row.sourceId, Number(row.total))
  return counts
}

function kindFor(connectorKey: string, ref: { sourceType: string; eventType: PdtpBindingEventType }): { connectorKey: string; kind: PdtpInstrumentKind } | null {
  const connector = getPdtpExecutionConnector(connectorKey)
  const kind = connector?.instrumentKinds.find((item) => item.sourceType === ref.sourceType && item.eventType === ref.eventType)
  return connector && kind ? { connectorKey: connector.key, kind } : null
}

/** Primer destino que declara esta clase de instrumento: de él salen los rótulos del resumen. */
export function resolvePdtpInstrumentKind(ref: { sourceType: string; eventType: PdtpBindingEventType }): { connectorKey: string; kind: PdtpInstrumentKind } | null {
  for (const connector of listPdtpExecutionConnectors()) {
    const found = kindFor(connector.key, ref)
    if (found) return found
  }
  return null
}

/**
 * Los permisos que dejan ver a qué compromiso del programa se imputa un hecho de
 * este instrumento; basta uno. Ver el programa de trabajo, o ejecutar el módulo del
 * instrumento: quien registra en terreno lo ve sin tener acceso al PDTP. Es la misma
 * regla para la acción que consulta desde un formulario y para la ficha que lo
 * calcula al renderizar.
 */
export function pdtpFactImputationPermissions(ref: { sourceType: string; eventType: PdtpBindingEventType }): Permission[] {
  const connector = getPdtpExecutionConnector(resolvePdtpInstrumentKind(ref)?.connectorKey)
  return ["prevention:pdtp:view", ...(connector ? [connector.executePermission] : [])]
}

function toSummary(
  raw: RawInstrument,
  ref: PdtpInstrumentRef,
  connectorKey: string,
  kind: PdtpInstrumentKind,
  activeLinkCount: number,
): PdtpInstrumentSummary {
  return {
    ref,
    connectorKey,
    kindLabel: raw.kindLabel ?? kind.label,
    eventLabel: kind.eventLabel,
    code: raw.code,
    name: raw.name,
    versionLabel: raw.versionLabel,
    status: raw.status,
    statusLabel: raw.statusLabel,
    enablementHint: raw.enablementHint,
    worksiteNames: raw.worksiteNames,
    activeLinkCount,
    href: raw.href,
  }
}

/* ── API pública ───────────────────────────────────────────────────────── */

/**
 * Busca instrumentos que un destino admite. Sin `sourceType` busca en la
 * primera clase declarada por el destino; con más de una clase de la misma
 * fuente (plantilla: ejecutar o revisar) el evento lo elige quien llama.
 */
export async function searchPdtpInstruments(
  input: PdtpInstrumentSearchInput,
  access: PdtpInstrumentAccess,
  client: Client = db,
): Promise<PdtpInstrumentSearchPage> {
  const connector = getPdtpExecutionConnector(input.connectorKey)
  if (!connector) throw new Error("El destino operativo no existe.")
  const kinds = connector.instrumentKinds.filter((kind) =>
    (!input.sourceType || kind.sourceType === input.sourceType)
    && (!input.eventType || kind.eventType === input.eventType))
  const kind = kinds[0]
  const page = Math.max(1, Math.trunc(input.page ?? 1))
  if (!kind) return { items: [], page, hasMore: false }
  const adapter = ADAPTERS.get(kind.sourceType)
  if (!adapter) return { items: [], page, hasMore: false }

  const pageSize = Math.min(MAX_PAGE_SIZE, Math.max(1, Math.trunc(input.pageSize ?? DEFAULT_PAGE_SIZE)))
  const raws = await adapter.search(client, {
    query: input.query ?? "",
    limit: pageSize + 1,
    offset: (page - 1) * pageSize,
    worksiteId: input.worksiteId ?? null,
    access,
  })
  const hasMore = raws.length > pageSize
  const visible = raws.slice(0, pageSize)
  const counts = await countOpenLinks(client, kind.sourceType, kind.eventType, visible.map((raw) => raw.id), access)
  return {
    items: visible.map((raw) => toSummary(
      raw,
      { sourceType: kind.sourceType, sourceId: raw.id, eventType: kind.eventType },
      connector.key,
      kind,
      counts.get(raw.id) ?? 0,
    )),
    page,
    hasMore,
  }
}

/**
 * Describe en lote los instrumentos de una lista de referencias, sin una
 * consulta por fila: una lectura por tipo de fuente y una de conteos por
 * (fuente, evento). Los instrumentos que ya no existen, o que pertenecen a una
 * faena fuera del alcance de quien consulta, no aparecen en el resultado
 * (clave `pdtpInstrumentKey`).
 */
export async function describePdtpInstruments(
  refs: readonly PdtpInstrumentRef[],
  access: PdtpInstrumentAccess = PDTP_INTERNAL_ACCESS,
  client: Client = db,
  options: { ignoreScope?: boolean } = {},
): Promise<Map<string, PdtpInstrumentSummary>> {
  const result = new Map<string, PdtpInstrumentSummary>()
  const unique = new Map(refs.map((ref) => [pdtpInstrumentKey(ref), ref]))
  if (unique.size === 0) return result

  const bySource = new Map<string, PdtpInstrumentRef[]>()
  for (const ref of unique.values()) {
    bySource.set(ref.sourceType, [...(bySource.get(ref.sourceType) ?? []), ref])
  }

  for (const [sourceType, sourceRefs] of bySource) {
    const adapter = ADAPTERS.get(sourceType)
    if (!adapter) continue
    const ids = [...new Set(sourceRefs.map((ref) => ref.sourceId))]
    // `ignoreScope` es para derivar estados con el dato real; lo que se muestra pasa siempre por el alcance.
    const loadAccess: PdtpInstrumentAccess = options.ignoreScope ? { ...access, scope: "all" } : access
    const raws = new Map((await adapter.load(client, ids, loadAccess)).map((raw) => [raw.id, raw]))
    const eventTypes = [...new Set(sourceRefs.map((ref) => ref.eventType))]
    const countsByEvent = new Map<PdtpBindingEventType, Map<string, number>>()
    for (const eventType of eventTypes) {
      countsByEvent.set(eventType, await countOpenLinks(client, sourceType, eventType, ids, access))
    }
    for (const ref of sourceRefs) {
      const raw = raws.get(ref.sourceId)
      const resolved = resolvePdtpInstrumentKind(ref)
      if (!raw || !resolved) continue
      result.set(pdtpInstrumentKey(ref), toSummary(raw, ref, resolved.connectorKey, resolved.kind, countsByEvent.get(ref.eventType)?.get(ref.sourceId) ?? 0))
    }
  }
  return result
}

/** El instrumento de una referencia, o `null` si ya no existe. */
export async function describePdtpInstrument(
  ref: PdtpInstrumentRef,
  access: PdtpInstrumentAccess = PDTP_INTERNAL_ACCESS,
  client: Client = db,
): Promise<PdtpInstrumentSummary | null> {
  return (await describePdtpInstruments([ref], access, client)).get(pdtpInstrumentKey(ref)) ?? null
}

/**
 * Faena propia de los instrumentos que pertenecen a una sola (hoy, los planes de
 * emergencia). Clave `pdtpInstrumentKey`; los demás instrumentos no figuran.
 */
export async function loadPdtpInstrumentOwnWorksites(
  refs: readonly PdtpInstrumentRef[],
  client: Client = db,
): Promise<Map<string, string>> {
  const result = new Map<string, string>()
  const bySource = new Map<string, PdtpInstrumentRef[]>()
  for (const ref of refs) bySource.set(ref.sourceType, [...(bySource.get(ref.sourceType) ?? []), ref])
  for (const [sourceType, sourceRefs] of bySource) {
    const adapter = ADAPTERS.get(sourceType)
    if (!adapter?.ownWorksiteIds) continue
    const own = await adapter.ownWorksiteIds(client, [...new Set(sourceRefs.map((ref) => ref.sourceId))])
    for (const ref of sourceRefs) {
      const worksiteId = own.get(ref.sourceId)
      if (worksiteId) result.set(pdtpInstrumentKey(ref), worksiteId)
    }
  }
  return result
}

/**
 * La faena propia de un instrumento que pertenece a una sola (hoy, un plan de
 * emergencia), con su nombre: la interfaz abre el formulario de vínculo ya
 * fijado a ella. `null` si el instrumento no pertenece a una faena. No mira el
 * alcance de quien consulta: quien llama ya verificó que el instrumento le es
 * visible (`describePdtpInstrument`).
 */
export async function loadPdtpInstrumentOwnWorksite(
  ref: PdtpInstrumentRef,
  client: Client = db,
): Promise<{ id: string; name: string } | null> {
  const id = (await loadPdtpInstrumentOwnWorksites([ref], client)).get(pdtpInstrumentKey(ref))
  if (!id) return null
  const [row] = await client.select({ id: worksites.id, name: worksites.name }).from(worksites).where(eq(worksites.id, id)).limit(1)
  return row ?? null
}
