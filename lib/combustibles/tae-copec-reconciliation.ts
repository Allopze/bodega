import type { Session } from "next-auth"
import { and, eq, gte, ilike, isNotNull, isNull, lte, ne, sql, type SQL } from "drizzle-orm"
import { db } from "@/db"
import { fuelConsumptionRecords, fuelTaeSubmissions, fuelVehicles, worksites } from "@/db/schema"
import { worksiteScopeSql } from "@/lib/auth/scope"

export interface TaeCopecChannelRow {
  month: string
  worksiteId: string
  worksiteName: string
  vehicleId: string
  equipment: string
  plate: string
  taeLiters: number
  taeLoads: number
  tctDieselLiters: number
  tctBlueMaxLiters: number
  tctRecords: number
  /** `true` si algún registro TCT que contribuye a esta fila NO está 100%
   *  contenido en [filters.from, filters.to] — su período completo se
   *  solapa con el filtro, pero se extiende más allá. Sus litros NO entran
   *  a `tctDieselLiters`/`tctBlueMaxLiters` (ver query): sumarlos enteros
   *  sobreestimaba el canal TCT frente a una ventana TAE más angosta. */
  tctPartial: boolean
}

export interface TaeCopecReconciliationRow extends TaeCopecChannelRow {
  tctLiters: number
  totalLiters: number
  coverage: "both_channels" | "tae_only" | "tct_only"
}

export interface TaeCopecReconciliation {
  rows: TaeCopecReconciliationRow[]
  summary: {
    taeLiters: number
    tctDieselLiters: number
    tctBlueMaxLiters: number
    totalLiters: number
    bothChannels: number
    taeOnly: number
    tctOnly: number
    unmappedTaeLoads: number
    unmappedTaeLiters: number
    unmappedTctRecords: number
    unmappedTctLiters: number
  }
}

export interface TaeCopecFilters { from?: string; to?: string; worksiteId?: string }

/** Lo que recorta la lista después de cruzar los canales: la búsqueda y dónde aparece el equipo. */
export interface TaeCopecRowFilters { q?: string; coverage?: TaeCopecReconciliationRow["coverage"] }

/** Las filas que muestra la pantalla; el Excel usa la misma función para no traer otras. */
export function filterTaeCopecRows(rows: TaeCopecReconciliationRow[], { q, coverage }: TaeCopecRowFilters): TaeCopecReconciliationRow[] {
  const term = (q ?? "").trim().toLocaleLowerCase("es-CL")
  return rows.filter((row) =>
    (!coverage || row.coverage === coverage)
    && (!term || [row.equipment, row.plate, row.worksiteName].some((value) => value?.toLocaleLowerCase("es-CL").includes(term))),
  )
}

function key(row: Pick<TaeCopecChannelRow, "month" | "worksiteId" | "vehicleId">) {
  return `${row.month}:${row.worksiteId}:${row.vehicleId}`
}

export function mergeTaeCopecChannels(taeRows: TaeCopecChannelRow[], tctRows: TaeCopecChannelRow[]): TaeCopecReconciliationRow[] {
  const merged = new Map<string, TaeCopecChannelRow>()
  for (const row of [...taeRows, ...tctRows]) {
    const rowKey = key(row)
    const current = merged.get(rowKey)
    if (!current) { merged.set(rowKey, { ...row }); continue }
    current.taeLiters += row.taeLiters
    current.taeLoads += row.taeLoads
    current.tctDieselLiters += row.tctDieselLiters
    current.tctBlueMaxLiters += row.tctBlueMaxLiters
    current.tctRecords += row.tctRecords
    current.tctPartial = current.tctPartial || row.tctPartial
  }
  return [...merged.values()].map((row) => {
    const tctLiters = row.tctDieselLiters + row.tctBlueMaxLiters
    const coverage: TaeCopecReconciliationRow["coverage"] = row.taeLiters > 0 && tctLiters > 0
      ? "both_channels"
      : row.taeLiters > 0
        ? "tae_only"
        : "tct_only"
    return {
      ...row,
      tctLiters,
      totalLiters: row.taeLiters + tctLiters,
      coverage,
    }
  }).sort((a, b) => b.month.localeCompare(a.month) || a.worksiteName.localeCompare(b.worksiteName, "es-CL") || a.equipment.localeCompare(b.equipment, "es-CL"))
}

export async function getTaeCopecReconciliation(session: Session, filters: TaeCopecFilters = {}): Promise<TaeCopecReconciliation> {
  const taeWhere = and(
    ne(fuelTaeSubmissions.status, "voided"),
    isNotNull(fuelTaeSubmissions.vehicleId),
    filters.worksiteId ? eq(fuelTaeSubmissions.worksiteId, filters.worksiteId) : undefined,
    filters.from ? sql`(${fuelTaeSubmissions.loadedAt} at time zone 'America/Santiago')::date >= ${filters.from}::date` : undefined,
    filters.to ? sql`(${fuelTaeSubmissions.loadedAt} at time zone 'America/Santiago')::date <= ${filters.to}::date` : undefined,
    worksiteScopeSql(session, fuelTaeSubmissions.worksiteId),
  )
  const tctWhere = and(
    ilike(fuelConsumptionRecords.fuente, "Copec TCT%"),
    isNotNull(fuelConsumptionRecords.vehicleId),
    filters.worksiteId ? eq(fuelConsumptionRecords.worksiteId, filters.worksiteId) : undefined,
    filters.from ? gte(fuelConsumptionRecords.periodoHasta, filters.from) : undefined,
    filters.to ? lte(fuelConsumptionRecords.periodoDesde, filters.to) : undefined,
    worksiteScopeSql(session, fuelConsumptionRecords.worksiteId),
  )
  // `tctWhere` es un test de SOLAPAMIENTO (periodoHasta >= from AND periodoDesde
  // <= to): un registro TCT de mes completo entra igual con un filtro de 3 días,
  // y antes se sumaban sus litros COMPLETOS. Esto es el test de CONTENCIÓN
  // (el período del registro cae entero dentro del filtro) — `undefined` si no
  // hay filtro de fecha, con lo que no hay ventana de la que "salirse".
  const tctFullyContained = and(
    filters.from ? gte(fuelConsumptionRecords.periodoDesde, filters.from) : undefined,
    filters.to ? lte(fuelConsumptionRecords.periodoHasta, filters.to) : undefined,
  )

  const [taeRaw, tctRaw, taeUnmapped, tctUnmapped] = await Promise.all([
    db.select({
      month: sql<string>`to_char(${fuelTaeSubmissions.loadedAt} at time zone 'America/Santiago', 'YYYY-MM')`,
      worksiteId: fuelTaeSubmissions.worksiteId,
      worksiteName: worksites.name,
      vehicleId: fuelTaeSubmissions.vehicleId,
      equipment: sql<string>`coalesce(${fuelVehicles.code}, ${fuelTaeSubmissions.equipmentCodeSnapshot})`,
      plate: sql<string>`coalesce(${fuelVehicles.plate}, ${fuelTaeSubmissions.plateSnapshot}, '')`,
      liters: sql<number>`coalesce(sum(${fuelTaeSubmissions.liters}), 0)`,
      loads: sql<number>`count(*)`,
    }).from(fuelTaeSubmissions)
      .innerJoin(worksites, eq(worksites.id, fuelTaeSubmissions.worksiteId))
      .leftJoin(fuelVehicles, eq(fuelVehicles.id, fuelTaeSubmissions.vehicleId))
      .where(taeWhere)
      .groupBy(sql`to_char(${fuelTaeSubmissions.loadedAt} at time zone 'America/Santiago', 'YYYY-MM')`, fuelTaeSubmissions.worksiteId, worksites.name, fuelTaeSubmissions.vehicleId, fuelVehicles.code, fuelTaeSubmissions.equipmentCodeSnapshot, fuelVehicles.plate, fuelTaeSubmissions.plateSnapshot),
    db.select({
      month: sql<string>`substring(${fuelConsumptionRecords.periodoDesde}, 1, 7)`,
      worksiteId: fuelConsumptionRecords.worksiteId,
      worksiteName: worksites.name,
      vehicleId: fuelConsumptionRecords.vehicleId,
      equipment: sql<string>`coalesce(${fuelVehicles.code}, ${fuelConsumptionRecords.patente})`,
      plate: fuelConsumptionRecords.patente,
      fuente: fuelConsumptionRecords.fuente,
      // Sólo litros de registros 100% contenidos en el filtro — un registro
      // que se solapa pero se extiende más allá NO aporta a este total.
      liters: tctFullyContained
        ? sql<number>`coalesce(sum(${fuelConsumptionRecords.cantidadUnidad}) filter (where ${tctFullyContained}), 0)`
        : sql<number>`coalesce(sum(${fuelConsumptionRecords.cantidadUnidad}), 0)`,
      records: sql<number>`count(*)`,
      partial: tctFullyContained
        ? sql<boolean>`bool_or(not (${tctFullyContained}))`
        : sql<boolean>`false`,
    }).from(fuelConsumptionRecords)
      .innerJoin(worksites, eq(worksites.id, fuelConsumptionRecords.worksiteId))
      .leftJoin(fuelVehicles, eq(fuelVehicles.id, fuelConsumptionRecords.vehicleId))
      .where(tctWhere)
      .groupBy(sql`substring(${fuelConsumptionRecords.periodoDesde}, 1, 7)`, fuelConsumptionRecords.worksiteId, worksites.name, fuelConsumptionRecords.vehicleId, fuelVehicles.code, fuelConsumptionRecords.patente, fuelConsumptionRecords.fuente),
    getUnmappedTae(session, filters),
    getUnmappedTct(session, filters),
  ])

  const taeRows: TaeCopecChannelRow[] = taeRaw.map((row) => ({ month: row.month, worksiteId: row.worksiteId, worksiteName: row.worksiteName, vehicleId: row.vehicleId!, equipment: row.equipment, plate: row.plate, taeLiters: Number(row.liters), taeLoads: Number(row.loads), tctDieselLiters: 0, tctBlueMaxLiters: 0, tctRecords: 0, tctPartial: false }))
  const tctRows: TaeCopecChannelRow[] = tctRaw.map((row) => ({ month: row.month, worksiteId: row.worksiteId, worksiteName: row.worksiteName, vehicleId: row.vehicleId!, equipment: row.equipment, plate: row.plate, taeLiters: 0, taeLoads: 0, tctDieselLiters: row.fuente?.toLocaleLowerCase("es-CL").includes("bluemax") ? 0 : Number(row.liters), tctBlueMaxLiters: row.fuente?.toLocaleLowerCase("es-CL").includes("bluemax") ? Number(row.liters) : 0, tctRecords: Number(row.records), tctPartial: Boolean(row.partial) }))
  const rows = mergeTaeCopecChannels(taeRows, tctRows)
  const summary = rows.reduce((acc, row) => {
    acc.taeLiters += row.taeLiters
    acc.tctDieselLiters += row.tctDieselLiters
    acc.tctBlueMaxLiters += row.tctBlueMaxLiters
    acc.totalLiters += row.totalLiters
    if (row.coverage === "both_channels") acc.bothChannels++
    else if (row.coverage === "tae_only") acc.taeOnly++
    else acc.tctOnly++
    return acc
  }, { taeLiters: 0, tctDieselLiters: 0, tctBlueMaxLiters: 0, totalLiters: 0, bothChannels: 0, taeOnly: 0, tctOnly: 0, unmappedTaeLoads: Number(taeUnmapped.loads), unmappedTaeLiters: Number(taeUnmapped.liters), unmappedTctRecords: Number(tctUnmapped.records), unmappedTctLiters: Number(tctUnmapped.liters) })
  return { rows, summary }
}

function taeUnmappedWhere(session: Session, filters: TaeCopecFilters): SQL | undefined {
  return and(ne(fuelTaeSubmissions.status, "voided"), isNull(fuelTaeSubmissions.vehicleId), filters.worksiteId ? eq(fuelTaeSubmissions.worksiteId, filters.worksiteId) : undefined, filters.from ? sql`(${fuelTaeSubmissions.loadedAt} at time zone 'America/Santiago')::date >= ${filters.from}::date` : undefined, filters.to ? sql`(${fuelTaeSubmissions.loadedAt} at time zone 'America/Santiago')::date <= ${filters.to}::date` : undefined, worksiteScopeSql(session, fuelTaeSubmissions.worksiteId))
}

async function getUnmappedTae(session: Session, filters: TaeCopecFilters) {
  const [row] = await db.select({ loads: sql<number>`count(*)`, liters: sql<number>`coalesce(sum(${fuelTaeSubmissions.liters}), 0)` }).from(fuelTaeSubmissions).where(taeUnmappedWhere(session, filters))
  return row ?? { loads: 0, liters: 0 }
}

async function getUnmappedTct(session: Session, filters: TaeCopecFilters) {
  /*
   * Auditoría 2026-11-05 (5.7): la tabla mapeada sólo suma registros TCT **100%
   * contenidos** en el filtro (`tctFullyContained`), pero este aviso usaba
   * solapamiento y sumaba los litros completos del registro. Un agregado del
   * 25-ene al 5-feb con filtro de enero aportaba 0 L a la tabla y todos sus
   * litros a «sin equipo asociado». Ahora el aviso usa el mismo criterio de
   * contención: si el registro no entra entero en la ventana, no aparece en
   * ninguno de los dos canales —ni sumando de más ni desapareciendo a medias—.
   */
  const where = and(
    ilike(fuelConsumptionRecords.fuente, "Copec TCT%"),
    isNull(fuelConsumptionRecords.vehicleId),
    filters.worksiteId ? eq(fuelConsumptionRecords.worksiteId, filters.worksiteId) : undefined,
    filters.from ? gte(fuelConsumptionRecords.periodoDesde, filters.from) : undefined,
    filters.to ? lte(fuelConsumptionRecords.periodoHasta, filters.to) : undefined,
    worksiteScopeSql(session, fuelConsumptionRecords.worksiteId),
  )
  const [row] = await db.select({ records: sql<number>`count(*)`, liters: sql<number>`coalesce(sum(${fuelConsumptionRecords.cantidadUnidad}), 0)` }).from(fuelConsumptionRecords).where(where)
  return row ?? { records: 0, liters: 0 }
}

/**
 * Cobertura de la tarjeta en terreno (Cuadratura › Tarjeta y terreno): de lo que
 * informó la tarjeta, cuánto quedó registrado en terreno. Cada fila es un equipo
 * en un mes; «ambos» es que el equipo tiene litros en la tarjeta y cargas en
 * terreno el mismo mes. No es una diferencia contable —la tarjeta y el formulario
 * son canales distintos—: la diferencia de litros se mide por mandante.
 */
export interface CardFieldCoverage {
  /** Equipos por mes que informó la tarjeta (los que están en ambos y los que sólo están en la tarjeta). */
  cardRows: number
  both: number
  cardOnly: number
  fieldOnly: number
  /** `both / cardRows`, en %; `null` si la tarjeta no informó nada. */
  coveragePct: number | null
  cardLiters: number
  /** Litros de la tarjeta de los equipos que también registraron cargas en terreno. */
  coveredCardLiters: number
  /** `coveredCardLiters / cardLiters`, en %; `null` si la tarjeta no informó litros. */
  coveredLitersPct: number | null
}

export function summarizeCardFieldCoverage(rows: Array<Pick<TaeCopecReconciliationRow, "coverage" | "tctLiters">>): CardFieldCoverage {
  let both = 0, cardOnly = 0, fieldOnly = 0, cardLiters = 0, coveredCardLiters = 0
  for (const row of rows) {
    if (row.coverage === "both_channels") { both += 1; cardLiters += row.tctLiters; coveredCardLiters += row.tctLiters }
    else if (row.coverage === "tct_only") { cardOnly += 1; cardLiters += row.tctLiters }
    else fieldOnly += 1
  }
  const cardRows = both + cardOnly
  return {
    cardRows, both, cardOnly, fieldOnly,
    coveragePct: cardRows > 0 ? (both / cardRows) * 100 : null,
    cardLiters, coveredCardLiters,
    coveredLitersPct: cardLiters > 0 ? (coveredCardLiters / cardLiters) * 100 : null,
  }
}
