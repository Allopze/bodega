import type { Session } from "next-auth"
import { and, desc, eq, gte, inArray, lt, lte, ne, sql, type SQL } from "drizzle-orm"
import type { AnyPgColumn } from "drizzle-orm/pg-core"
import { z } from "zod"
import { db, type Tx } from "@/db"
import { fuelCycleMovements, fuelLoads, fuelStorageLocations, fuelTaeLoadingPoints, fuelTaeSubmissions, fuelVehicleProducts, fuelVehicles } from "@/db/schema"
import { recordAudit } from "@/lib/audit"
import { nanoid } from "@/lib/id"
import { worksiteScopeSql } from "@/lib/auth/scope"
import { MAX_FUTURE_SKEW_MS } from "@/lib/combustibles/field-load-rules"
import { accountableFuelLoadsWhere } from "@/lib/combustibles/load-status"
import type { TankDailyFlow } from "@/lib/combustibles/tank-level"
import {
  DEFAULT_FUEL_CYCLE_NORMAL_PCT,
  DEFAULT_FUEL_CYCLE_WARNING_PCT,
  getFuelCycleThresholds,
  type FuelCycleThresholds,
  type ResolvedFuelCycleThresholds,
} from "@/lib/settings/fuel"

/**
 * Umbral global por defecto. El valor efectivo vive en el ajuste
 * (`fuel.cycle.normal_pct`) y, por faena, en `worksite_fuel_settings`; estas
 * constantes son el default documentado y el respaldo de las funciones puras
 * cuando nadie pasa tolerancia.
 */
export const CYCLE_DIFF_NORMAL_PCT = DEFAULT_FUEL_CYCLE_NORMAL_PCT

/** Umbral global de advertencia por defecto (sobre esto = crítico). */
export const CYCLE_DIFF_WARNING_PCT = DEFAULT_FUEL_CYCLE_WARNING_PCT

export const fuelCycleMovementSchema = z.object({
  eventType: z.enum(["received", "transfer", "tank_delivery", "direct_delivery"]),
  worksiteId: z.string().min(1),
  productId: z.string().min(1),
  quantity: z.coerce.number().positive(),
  occurredAt: z.string().datetime({ offset: true }),
  supplierId: z.string().optional(),
  sourceLocationId: z.string().optional(),
  targetLocationId: z.string().optional(),
  vehicleId: z.string().optional(),
  documentNumber: z.string().max(120).optional(),
  sourceType: z.string().max(80).optional(),
  sourceId: z.string().max(120).optional(),
  /**
   * Clave de idempotencia del formulario (auditoría 2026-11-05, 2.8). El
   * formulario la genera al abrir el diálogo y la conserva entre reintentos: un
   * doble submit o un refresco del POST registra el mismo movimiento una vez.
   */
  clientSubmissionId: z.string().trim().min(8).max(100).optional(),
  notes: z.string().max(1000).optional(),
}).superRefine((value, ctx) => {
  const issue = (path: "supplierId" | "sourceLocationId" | "targetLocationId" | "vehicleId", message: string) => ctx.addIssue({ code: "custom", path: [path], message })
  if (value.eventType === "received" && (!value.supplierId || !value.targetLocationId)) issue(!value.supplierId ? "supplierId" : "targetLocationId", "La recepción requiere proveedor y estanque destino")
  if (value.eventType === "transfer" && (!value.sourceLocationId || !value.targetLocationId || value.sourceLocationId === value.targetLocationId)) issue("targetLocationId", "El traspaso requiere dos estanques distintos")
  if (value.eventType === "tank_delivery" && (!value.sourceLocationId || !value.vehicleId)) issue(!value.sourceLocationId ? "sourceLocationId" : "vehicleId", "La entrega desde estanque requiere origen y equipo")
  if (value.eventType === "direct_delivery" && (!value.supplierId || !value.vehicleId)) issue(!value.supplierId ? "supplierId" : "vehicleId", "La entrega directa requiere proveedor y equipo")
})

/** Tipo de origen con que el formulario de estanques firma sus movimientos manuales (2.8). */
export const MANUAL_CYCLE_MOVEMENT_SOURCE = "manual_receipt"

/**
 * Nivel actual de un estanque: lo que entró (recibido y traspasado hacia él)
 * menos lo que salió (traspasado desde él, entregas del ledger y lo que la PWA
 * repartió desde su punto de carga). Es el mismo flujo que `getFuelStorageBalances`,
 * sin ventana: todo lo registrado hasta ahora.
 */
async function storageLevelLiters(tx: Tx, locationId: string): Promise<number> {
  const [[inbound], [outbound], [pwa]] = await Promise.all([
    tx.select({ liters: sql<number>`coalesce(sum(${fuelCycleMovements.quantity}), 0)` }).from(fuelCycleMovements)
      .where(and(eq(fuelCycleMovements.targetLocationId, locationId), inArray(fuelCycleMovements.eventType, ["received", "transfer"]))),
    tx.select({ liters: sql<number>`coalesce(sum(${fuelCycleMovements.quantity}), 0)` }).from(fuelCycleMovements)
      .where(and(eq(fuelCycleMovements.sourceLocationId, locationId), inArray(fuelCycleMovements.eventType, ["transfer", "tank_delivery"]))),
    tx.select({ liters: sql<number>`coalesce(sum(${fuelTaeSubmissions.liters}), 0)` }).from(fuelTaeSubmissions)
      .innerJoin(fuelTaeLoadingPoints, eq(fuelTaeSubmissions.loadingPointId, fuelTaeLoadingPoints.id))
      .where(and(ne(fuelTaeSubmissions.status, "voided"), eq(fuelTaeLoadingPoints.storageLocationId, locationId))),
  ])
  return Number(inbound?.liters ?? 0) - Number(outbound?.liters ?? 0) - Number(pwa?.liters ?? 0)
}

const LITERS_EPSILON = 0.0001
const formatLiters = (value: number) => `${Math.round(value * 100) / 100} L`

/**
 * Registra un movimiento manual del ciclo físico.
 *
 * Auditoría 2026-11-05 (2.8): el formulario manda «Documento o guía», pero no
 * `sourceType`/`sourceId`, que son la única clave única de la tabla: un doble
 * submit duplicaba litros recibidos e inflaba el nivel del estanque. Ahora el
 * documento (o, si no hay, la clave del formulario) es la identidad de origen y
 * el alta es idempotente. Una fecha futura se rechaza: un movimiento del futuro
 * descuadra la cuadratura del período en curso.
 */
export async function createFuelCycleMovement(input: unknown, actor: { userId: string; userEmail?: string }) {
  const parsed = fuelCycleMovementSchema.parse(input)
  const occurredMs = Date.parse(parsed.occurredAt)
  if (!Number.isFinite(occurredMs)) throw new Error("La fecha del movimiento no es válida")
  if (occurredMs > Date.now() + MAX_FUTURE_SKEW_MS) throw new Error("La fecha del movimiento no puede ser futura")

  // Identidad de origen: la guía si vino, si no la clave del formulario (evita
  // que dos recepciones sin documento se pisen entre sí como "la misma").
  const documentNumber = parsed.documentNumber?.trim() || null
  const sourceType = parsed.sourceType ?? MANUAL_CYCLE_MOVEMENT_SOURCE
  const sourceId = parsed.sourceId ?? documentNumber ?? (parsed.clientSubmissionId ? `form:${parsed.clientSubmissionId}` : null)
  const { clientSubmissionId: _clientSubmissionId, sourceType: _sourceType, sourceId: _sourceId, ...movement } = parsed

  const id = nanoid()
  const outcome = await db.transaction(async (tx) => {
    // CMB-16: el saldo y la capacidad se validan bajo un candado por estanque,
    // en orden estable. Sin él, dos entregas simultáneas leían el mismo saldo y
    // las dos «cabían»; con él, la segunda espera y ve lo que la primera dejó.
    const involvedLocationIds = [...new Set([parsed.sourceLocationId, parsed.targetLocationId].filter(Boolean) as string[])].sort()
    for (const locationId of involvedLocationIds) {
      await tx.execute(sql`select pg_advisory_xact_lock(hashtext(${`fuel_storage:${locationId}`}))`)
    }
    for (const locationId of [parsed.sourceLocationId, parsed.targetLocationId].filter(Boolean) as string[]) {
      const location = await tx.query.fuelStorageLocations.findFirst({ where: eq(fuelStorageLocations.id, locationId) })
      if (!location || location.worksiteId !== parsed.worksiteId || location.productId !== parsed.productId || !location.isActive) throw new Error("El estanque no corresponde a la faena, producto o estado seleccionado")
    }
    // El equipo se validaba sólo en el formulario: una entrega podía descontar
    // litros de una faena y anotárselos a un equipo de otra, o cargar diésel a
    // un equipo declarado incompatible con ese producto.
    if (parsed.vehicleId) {
      const [vehicle] = await tx
        .select({ worksiteId: fuelVehicles.worksiteId, isActive: fuelVehicles.isActive })
        .from(fuelVehicles).where(eq(fuelVehicles.id, parsed.vehicleId)).limit(1)
      if (!vehicle || vehicle.worksiteId !== parsed.worksiteId || !vehicle.isActive) {
        throw new Error("El equipo no corresponde a la faena o está inactivo")
      }
      const [compatible] = await tx
        .select({ productId: fuelVehicleProducts.productId })
        .from(fuelVehicleProducts)
        .where(and(eq(fuelVehicleProducts.vehicleId, parsed.vehicleId), eq(fuelVehicleProducts.productId, parsed.productId)))
        .limit(1)
      if (!compatible) throw new Error("El equipo no admite el producto seleccionado")
    }
    // `on conflict do nothing` sin objetivo: cualquier índice único —la clave de
    // origen parcial sobre `source_id`— convierte el doble submit en no-op.
    const inserted = await tx.insert(fuelCycleMovements)
      .values({ id, ...movement, sourceType, sourceId, createdBy: actor.userId })
      .onConflictDoNothing()
      .returning({ id: fuelCycleMovements.id })
    if (inserted.length === 0) {
      // Ya estaba registrado: se devuelve el id existente y quién llama decide
      // cómo contarlo (el formulario avisa «ya estaba»), sin auditar dos veces.
      const [existing] = sourceId
        ? await tx.select({ id: fuelCycleMovements.id }).from(fuelCycleMovements)
            .where(and(eq(fuelCycleMovements.sourceType, sourceType), eq(fuelCycleMovements.sourceId, sourceId)))
            .limit(1)
        : []
      return { id: existing?.id ?? id, duplicate: true as const }
    }
    // Con el movimiento ya dentro de la transacción, el nivel resultante dice si
    // cabía: una salida no puede dejar el estanque bajo cero ni una entrada
    // sobre su capacidad (CMB-16). Se mide DESPUÉS de insertar para que el reintento
    // idempotente de arriba siga devolviendo «ya estaba» y no un falso rechazo; si
    // no cabe, el error revierte el insert.
    if (parsed.sourceLocationId) {
      const level = await storageLevelLiters(tx, parsed.sourceLocationId)
      if (level < -LITERS_EPSILON) {
        throw new Error(`El estanque no tiene saldo suficiente: disponible ${formatLiters(level + parsed.quantity)}, el movimiento saca ${formatLiters(parsed.quantity)}`)
      }
    }
    if (parsed.targetLocationId) {
      const level = await storageLevelLiters(tx, parsed.targetLocationId)
      const location = await tx.query.fuelStorageLocations.findFirst({ where: eq(fuelStorageLocations.id, parsed.targetLocationId), columns: { capacityLiters: true } })
      const capacity = location?.capacityLiters == null ? null : Number(location.capacityLiters)
      if (capacity !== null && level > capacity + LITERS_EPSILON) {
        throw new Error(`El movimiento no cabe en el estanque: capacidad ${formatLiters(capacity)}, tiene ${formatLiters(level - parsed.quantity)} y se agregan ${formatLiters(parsed.quantity)}`)
      }
    }
    await recordAudit({ userId: actor.userId, userEmail: actor.userEmail, action: "create", entityType: "fuel_cycle_movement", entityId: id, newState: { ...movement, sourceType, sourceId } }, tx)
    return { id, duplicate: false as const }
  })
  return outcome
}

export type CycleAmount = { liters: number; records: number }
export type CycleDifference = { status: "available"; absolute: number; percent: number | null } | { status: "unavailable"; absolute: null; percent: null }

export function compareCycleAmounts(left: CycleAmount | null, right: CycleAmount | null): CycleDifference {
  if (!left || !right) return { status: "unavailable", absolute: null, percent: null }
  return { status: "available", absolute: left.liters - right.liters, percent: right.liters === 0 ? null : ((left.liters - right.liters) / right.liters) * 100 }
}

export type DifferenceSeverity = "normal" | "warning" | "critical" | "unavailable"

/**
 * `true` cuando `magnitude` no supera el umbral. El epsilon cubre el error de
 * coma flotante del porcentaje: `(103 − 100) / 100 × 100` da
 * `3.0000000000000027`, y sin margen un 3 % contra un umbral de 3 % saldría
 * «advertencia» por una millonésima.
 */
const withinPct = (magnitude: number, limit: number) => magnitude <= limit + 1e-9

/**
 * Semáforo de la diferencia de ciclo.
 *
 * `thresholds` llega resuelto desde el servidor (global o de la faena); sin él
 * se usan los globales por defecto, que es lo que necesitan las pruebas puras y
 * cualquier llamador que todavía no consulte el ajuste.
 */
export function differenceSeverity(
  difference: CycleDifference,
  thresholds: FuelCycleThresholds = {
    normalPct: CYCLE_DIFF_NORMAL_PCT,
    warningPct: CYCLE_DIFF_WARNING_PCT,
  },
): DifferenceSeverity {
  if (difference.status === "unavailable" || difference.percent === null) return "unavailable"
  const magnitude = Math.abs(difference.percent)
  if (withinPct(magnitude, thresholds.normalPct)) return "normal"
  if (withinPct(magnitude, thresholds.warningPct)) return "warning"
  return "critical"
}

/** Ventana en día calendario chileno sobre una columna timestamptz, igual que
 *  el resto del módulo (fuel-log, tae-dashboard, seal-history, …). Comparar el
 *  instante crudo contra un límite en UTC dejaría fuera las recepciones
 *  nocturnas del último día del rango y colaría las de la víspera.
 *  El `.slice(0, 10)` tolera "YYYY-MM-DD" o un ISO completo. */
const chileDayRange = (column: AnyPgColumn, from: string, to: string) => and(
  sql`(${column} at time zone 'America/Santiago')::date >= ${from.slice(0, 10)}::date`,
  sql`(${column} at time zone 'America/Santiago')::date <= ${to.slice(0, 10)}::date`,
)

/**
 * Todo lo anterior al primer día del rango, en día civil chileno.
 *
 * `COM-001` (auditoría 2026-09-14): el «saldo por estanque» sumaba y restaba
 * sólo lo ocurrido **dentro** del filtro, sin arrastrar nada. Eso no es un
 * nivel, es el flujo neto del período —con un rango que sólo contenga entregas
 * salía negativo—, y la pantalla lo comparaba contra la capacidad física del
 * estanque, que es mezclar dos magnitudes distintas.
 */
const chileBefore = (column: AnyPgColumn, from: string) =>
  sql`(${column} at time zone 'America/Santiago')::date < ${from.slice(0, 10)}::date`

export async function getFuelCycleComparison(session: Session, filters: { worksiteId?: string; productId?: string; from: string; to: string }) {
  // La tolerancia se resuelve acá, no en la pantalla: es la misma que decide el
  // semáforo y la que la vista muestra. Sin faena en el filtro se usa el par
  // global; con faena, su fila (si existe) o el global para lo que herede.
  const thresholds: ResolvedFuelCycleThresholds = await getFuelCycleThresholds(filters.worksiteId)
  const movementWhere = and(chileDayRange(fuelCycleMovements.occurredAt, filters.from, filters.to), filters.worksiteId ? eq(fuelCycleMovements.worksiteId, filters.worksiteId) : undefined, filters.productId ? eq(fuelCycleMovements.productId, filters.productId) : undefined, worksiteScopeSql(session, fuelCycleMovements.worksiteId))
  const registeredWhere = and(accountableFuelLoadsWhere(), gte(fuelLoads.loadDate, filters.from.slice(0, 10)), lte(fuelLoads.loadDate, filters.to.slice(0, 10)), filters.worksiteId ? eq(fuelLoads.worksiteId, filters.worksiteId) : undefined, filters.productId ? eq(fuelLoads.productId, filters.productId) : undefined, worksiteScopeSql(session, fuelLoads.worksiteId))
  // La PWA es la fuente real de lo entregado desde la estanque: registra litros,
  // medidor, sellos y evidencia por equipo. No se duplica como movimiento del
  // ledger — se lee de origen, y así una carga anulada deja de contar sola.
  const taeWhere = and(chileDayRange(fuelTaeSubmissions.loadedAt, filters.from, filters.to), filters.worksiteId ? eq(fuelTaeSubmissions.worksiteId, filters.worksiteId) : undefined, filters.productId ? eq(fuelTaeSubmissions.productId, filters.productId) : undefined, ne(fuelTaeSubmissions.status, "voided"), worksiteScopeSql(session, fuelTaeSubmissions.worksiteId))
  const [movementRows, registeredRows, taeRows] = await Promise.all([
    db.select({ eventType: fuelCycleMovements.eventType, liters: sql<number>`coalesce(sum(${fuelCycleMovements.quantity}), 0)`, records: sql<number>`count(*)` }).from(fuelCycleMovements).where(movementWhere).groupBy(fuelCycleMovements.eventType),
    db.select({ liters: sql<number>`coalesce(sum(${fuelLoads.liters}), 0)`, records: sql<number>`count(*)` }).from(fuelLoads).where(registeredWhere),
    db.select({ liters: sql<number>`coalesce(sum(${fuelTaeSubmissions.liters}), 0)`, records: sql<number>`count(*)` }).from(fuelTaeSubmissions).where(taeWhere),
  ])
  const sum = new Map(movementRows.map((row) => [row.eventType, { liters: Number(row.liters), records: Number(row.records) }]))
  const received = sum.get("received") ?? null
  const sources = [sum.get("tank_delivery"), sum.get("direct_delivery"), taeRows[0] && Number(taeRows[0].records) > 0 ? { liters: Number(taeRows[0].liters), records: Number(taeRows[0].records) } : undefined].filter(Boolean) as CycleAmount[]
  const delivered = sources.length ? { liters: sources.reduce((total, source) => total + source.liters, 0), records: sources.reduce((total, source) => total + source.records, 0) } : null
  const registered = registeredRows[0] && Number(registeredRows[0].records) > 0
    ? { liters: Number(registeredRows[0].liters), records: Number(registeredRows[0].records) }
    : null
  // Sin etapa «Consumido»: ninguna fuente lo mide de verdad (lo que cargó cada equipo no es lo que gastó),
  // y mostrarla siempre en blanco insinuaba una medición que no existe.
  //
  // «Registrado» (5.8) sale de las cargas **facturadas** (`fuel_loads`), no de la
  // serie canónica: una faena que opera con PWA/planilla no tiene facturas y el
  // tile mostraba «Registrado 0 L» como si no hubiera registrado nada. Se llama
  // por lo que es —la pantalla la rotula «Facturado»— y con cero filas se
  // devuelve `null` para que la etapa diga «sin registros» en vez de un 0 falso.
  return { received, registered, delivered, differences: { receivedVsRegistered: compareCycleAmounts(received, registered), receivedVsDelivered: compareCycleAmounts(received, delivered) }, thresholds }
}

export interface FuelStorageBalance {
  storageLocationId: string
  worksiteId: string
  name: string
  productId: string
  capacityLiters: number | null
  receivedLiters: number
  transferInLiters: number
  transferOutLiters: number
  deliveredLiters: number
  /**
   * `COM-001` (auditoría 2026-09-14): el nivel que tenía el estanque al empezar
   * el rango. No existía, y por eso `balanceLiters` no era un nivel sino el
   * flujo neto del período.
   */
  openingLiters: number
  /** El movimiento del período: lo que antes se llamaba, mal, «saldo». */
  periodNetLiters: number
  /** El nivel real: apertura + movimiento. Esto es lo que se compara con la capacidad. */
  balanceLiters: number
}

/**
 * Nivel por estanque: apertura + (recibido + transferido-hacia − transferido-desde − entregado),
 * en el período dado. "Entregado" combina las salidas manuales `tank_delivery`
 * del ledger con lo que la PWA repartió desde el punto de carga enlazado a esta
 * estanque (`fuel_tae_loading_points.storage_location_id`) — sin ese enlace, una
 * estanque que sólo reparte por PWA muestra saldo igual a lo recibido, porque no
 * hay nada que restarle.
 */
export async function getFuelStorageBalances(session: Session, filters: { worksiteId?: string; productId?: string; from: string; to: string }): Promise<FuelStorageBalance[]> {
  const locations = await db.query.fuelStorageLocations.findMany({
    where: and(
      eq(fuelStorageLocations.isActive, true),
      filters.worksiteId ? eq(fuelStorageLocations.worksiteId, filters.worksiteId) : undefined,
      filters.productId ? eq(fuelStorageLocations.productId, filters.productId) : undefined,
      worksiteScopeSql(session, fuelStorageLocations.worksiteId),
    ),
    columns: { id: true, worksiteId: true, name: true, productId: true, capacityLiters: true },
  })
  if (!locations.length) return []
  const ids = locations.map((location) => location.id)

  /**
   * Los cuatro flujos de un estanque en una ventana. Se extrae para poder
   * pedirla dos veces —lo anterior al rango y lo del rango— sin duplicar las
   * consultas (`COM-001`).
   */
  const flowsFor = async (movementWindow: SQL | undefined, taeWindow: SQL | undefined) => {
    const [inbound, outboundMovements, outboundSubmissions] = await Promise.all([
      db.select({ locationId: fuelCycleMovements.targetLocationId, eventType: fuelCycleMovements.eventType, liters: sql<number>`coalesce(sum(${fuelCycleMovements.quantity}), 0)` })
        .from(fuelCycleMovements)
        .where(and(movementWindow, inArray(fuelCycleMovements.targetLocationId, ids), inArray(fuelCycleMovements.eventType, ["received", "transfer"])))
        .groupBy(fuelCycleMovements.targetLocationId, fuelCycleMovements.eventType),
      db.select({ locationId: fuelCycleMovements.sourceLocationId, eventType: fuelCycleMovements.eventType, liters: sql<number>`coalesce(sum(${fuelCycleMovements.quantity}), 0)` })
        .from(fuelCycleMovements)
        .where(and(movementWindow, inArray(fuelCycleMovements.sourceLocationId, ids), inArray(fuelCycleMovements.eventType, ["transfer", "tank_delivery"])))
        .groupBy(fuelCycleMovements.sourceLocationId, fuelCycleMovements.eventType),
      db.select({ locationId: fuelTaeLoadingPoints.storageLocationId, liters: sql<number>`coalesce(sum(${fuelTaeSubmissions.liters}), 0)` })
        .from(fuelTaeSubmissions)
        .innerJoin(fuelTaeLoadingPoints, eq(fuelTaeSubmissions.loadingPointId, fuelTaeLoadingPoints.id))
        .where(and(taeWindow, ne(fuelTaeSubmissions.status, "voided"), inArray(fuelTaeLoadingPoints.storageLocationId, ids)))
        .groupBy(fuelTaeLoadingPoints.storageLocationId),
    ])

    const received = new Map<string, number>()
    const transferIn = new Map<string, number>()
    for (const row of inbound) {
      if (!row.locationId) continue
      const target = row.eventType === "received" ? received : transferIn
      target.set(row.locationId, Number(row.liters))
    }
    const transferOut = new Map<string, number>()
    const tankDelivery = new Map<string, number>()
    for (const row of outboundMovements) {
      if (!row.locationId) continue
      const target = row.eventType === "transfer" ? transferOut : tankDelivery
      target.set(row.locationId, Number(row.liters))
    }
    const pwaDelivery = new Map(outboundSubmissions.filter((row) => row.locationId).map((row) => [row.locationId as string, Number(row.liters)]))

    return (locationId: string) => {
      const receivedLiters = received.get(locationId) ?? 0
      const transferInLiters = transferIn.get(locationId) ?? 0
      const transferOutLiters = transferOut.get(locationId) ?? 0
      const deliveredLiters = (tankDelivery.get(locationId) ?? 0) + (pwaDelivery.get(locationId) ?? 0)
      return {
        receivedLiters, transferInLiters, transferOutLiters, deliveredLiters,
        netLiters: receivedLiters + transferInLiters - transferOutLiters - deliveredLiters,
      }
    }
  }

  const [openingOf, periodOf] = await Promise.all([
    flowsFor(
      chileBefore(fuelCycleMovements.occurredAt, filters.from),
      chileBefore(fuelTaeSubmissions.loadedAt, filters.from),
    ),
    flowsFor(
      chileDayRange(fuelCycleMovements.occurredAt, filters.from, filters.to),
      chileDayRange(fuelTaeSubmissions.loadedAt, filters.from, filters.to),
    ),
  ])

  return locations.map((location) => {
    const opening = openingOf(location.id)
    const period = periodOf(location.id)
    return {
      storageLocationId: location.id,
      worksiteId: location.worksiteId,
      name: location.name,
      productId: location.productId,
      capacityLiters: location.capacityLiters,
      // Los cuatro flujos siguen siendo los del período: es lo que la pantalla
      // desglosa y lo que el filtro promete.
      receivedLiters: period.receivedLiters,
      transferInLiters: period.transferInLiters,
      transferOutLiters: period.transferOutLiters,
      deliveredLiters: period.deliveredLiters,
      /*
       * COM-001: lo que había antes del primer día del rango. Sin esto,
       * `balanceLiters` era el flujo neto del período —negativo si el rango
       * sólo contenía entregas— y la pantalla lo comparaba contra la capacidad
       * física del estanque.
       */
      openingLiters: opening.netLiters,
      /** El movimiento del período, que es lo que antes se llamaba «saldo». */
      periodNetLiters: period.netLiters,
      /** El nivel: lo que había más lo que se movió. Esto sí se compara con la capacidad. */
      balanceLiters: opening.netLiters + period.netLiters,
    }
  })
}

/**
 * Lo que entró y salió de cada estanque **por día civil chileno** dentro del período: la materia
 * prima de la curva de nivel (`lib/combustibles/tank-level.ts`, CHART-020).
 *
 * Cuenta exactamente lo mismo que `getFuelStorageBalances` (por eso la curva termina en el «Nivel»
 * de la tabla): entra lo recibido y lo traspasado hacia el estanque; sale lo traspasado desde él,
 * las entregas desde el estanque del ledger y lo que la PWA repartió desde su punto de carga, sin
 * las cargas anuladas.
 *
 * `balances` son los que la pantalla ya cargó con sus filtros de producto y faena; de ahí salen los
 * estanques. **El alcance se vuelve a aplicar aquí**: una id que no está en las faenas de la sesión
 * no devuelve nada, venga de quien venga, así que esta consulta no puede ensanchar el acceso.
 */
export async function getFuelStorageDailyFlows(
  session: Session,
  balances: ReadonlyArray<Pick<FuelStorageBalance, "storageLocationId">>,
  range: { from: string; to: string },
): Promise<TankDailyFlow[]> {
  const requested = balances.map((balance) => balance.storageLocationId)
  if (requested.length === 0) return []
  const visible = await db
    .select({ id: fuelStorageLocations.id })
    .from(fuelStorageLocations)
    .where(and(inArray(fuelStorageLocations.id, requested), worksiteScopeSql(session, fuelStorageLocations.worksiteId)))
  const ids = visible.map((row) => row.id)
  if (ids.length === 0) return []

  const chileDay = (column: AnyPgColumn) => sql<string>`to_char((${column} at time zone 'America/Santiago')::date, 'YYYY-MM-DD')`
  const movementDay = chileDay(fuelCycleMovements.occurredAt)
  const submissionDay = chileDay(fuelTaeSubmissions.loadedAt)
  const movementWindow = chileDayRange(fuelCycleMovements.occurredAt, range.from, range.to)

  const [inbound, outboundMovements, outboundSubmissions] = await Promise.all([
    db.select({ locationId: fuelCycleMovements.targetLocationId, day: movementDay, liters: sql<number>`coalesce(sum(${fuelCycleMovements.quantity}), 0)` })
      .from(fuelCycleMovements)
      .where(and(movementWindow, inArray(fuelCycleMovements.targetLocationId, ids), inArray(fuelCycleMovements.eventType, ["received", "transfer"])))
      .groupBy(fuelCycleMovements.targetLocationId, movementDay),
    db.select({ locationId: fuelCycleMovements.sourceLocationId, day: movementDay, liters: sql<number>`coalesce(sum(${fuelCycleMovements.quantity}), 0)` })
      .from(fuelCycleMovements)
      .where(and(movementWindow, inArray(fuelCycleMovements.sourceLocationId, ids), inArray(fuelCycleMovements.eventType, ["transfer", "tank_delivery"])))
      .groupBy(fuelCycleMovements.sourceLocationId, movementDay),
    db.select({ locationId: fuelTaeLoadingPoints.storageLocationId, day: submissionDay, liters: sql<number>`coalesce(sum(${fuelTaeSubmissions.liters}), 0)` })
      .from(fuelTaeSubmissions)
      .innerJoin(fuelTaeLoadingPoints, eq(fuelTaeSubmissions.loadingPointId, fuelTaeLoadingPoints.id))
      .where(and(chileDayRange(fuelTaeSubmissions.loadedAt, range.from, range.to), ne(fuelTaeSubmissions.status, "voided"), inArray(fuelTaeLoadingPoints.storageLocationId, ids)))
      .groupBy(fuelTaeLoadingPoints.storageLocationId, submissionDay),
  ])

  const byKey = new Map<string, TankDailyFlow>()
  const add = (locationId: string | null, day: string, liters: number, direction: "inLiters" | "outLiters") => {
    if (!locationId) return
    const key = `${locationId}|${day}`
    const flow = byKey.get(key) ?? { storageLocationId: locationId, day, inLiters: 0, outLiters: 0 }
    flow[direction] += Number(liters)
    byKey.set(key, flow)
  }
  for (const row of inbound) add(row.locationId, row.day, row.liters, "inLiters")
  for (const row of outboundMovements) add(row.locationId, row.day, row.liters, "outLiters")
  for (const row of outboundSubmissions) add(row.locationId, row.day, row.liters, "outLiters")
  return [...byKey.values()].sort((a, b) => a.day.localeCompare(b.day) || a.storageLocationId.localeCompare(b.storageLocationId))
}

export type CycleStage = "received" | "delivered"

export interface FuelCycleMovementFilters {
  /** Instante de inicio (incluido) y de fin (excluido) del período en hora de Chile: `toChileInstantRange`. */
  start: string
  endExclusive: string
  worksiteId?: string
  productId?: string
  stage?: CycleStage
  limit?: number
}

/**
 * Movimientos del ciclo (la lista bajo el nivel por estanque). La ventana es de
 * **instantes** —`occurredAt` es un `timestamptz`—, así que quien llama la arma
 * con `toChileInstantRange`: anclar los extremos en «Z» o en la zona del proceso
 * recortaba una ventana UTC (incluía las últimas horas del día chileno anterior y
 * perdía las del día final) y la tabla dejaba de cuadrar con los totales.
 * Devuelve también cuántos hay en total para decir «los últimos N de M».
 */
export async function listFuelCycleMovements(session: Session, filters: FuelCycleMovementFilters) {
  const stageTypes = filters.stage === "received" ? ["received"] : filters.stage === "delivered" ? ["tank_delivery", "direct_delivery"] : undefined
  const where = and(
    gte(fuelCycleMovements.occurredAt, filters.start),
    lt(fuelCycleMovements.occurredAt, filters.endExclusive),
    worksiteScopeSql(session, fuelCycleMovements.worksiteId),
    filters.worksiteId ? eq(fuelCycleMovements.worksiteId, filters.worksiteId) : undefined,
    filters.productId ? eq(fuelCycleMovements.productId, filters.productId) : undefined,
    stageTypes ? inArray(fuelCycleMovements.eventType, stageTypes) : undefined,
  )
  const [rows, totals] = await Promise.all([
    db.query.fuelCycleMovements.findMany({
      where,
      with: {
        worksite: { columns: { name: true } },
        product: { columns: { name: true } },
        sourceLocation: { columns: { name: true } },
        targetLocation: { columns: { name: true } },
        vehicle: { columns: { id: true, plate: true, code: true } },
        supplier: { columns: { name: true } },
      },
      orderBy: [desc(fuelCycleMovements.occurredAt), desc(fuelCycleMovements.id)],
      limit: filters.limit ?? 100,
    }),
    db.select({ total: sql<number>`count(*)::int` }).from(fuelCycleMovements).where(where),
  ])
  return { rows, total: totals[0]?.total ?? 0 }
}
