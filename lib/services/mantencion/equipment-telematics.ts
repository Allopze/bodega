import { and, eq, gte, inArray, isNotNull, max, sql } from "drizzle-orm"
import { db } from "@/db"
import { fuelVehicles, mantEquipmentProfiles, visionlinkAssetStatus, visionlinkFaults } from "@/db/schema"
import {
  faultTypeLabel,
  isNotReportingNow,
  lastSignalAt,
  severityLabel,
  snapshotStaleSince,
  VISIONLINK_ALERT_WINDOW_DAYS,
  VISIONLINK_REPEAT_THRESHOLD,
} from "@/lib/integrations/visionlink/visionlink-health"
import { scopeFilter, type MantWorksiteScope } from "./fleet"

/**
 * Lectura de la telemetría Cat (fallas y estado de VisionLink) para la hoja de vida del equipo y el
 * Panel de Mantención.
 *
 * Las tablas `visionlink_*` se indexan por NÚMERO DE SERIE, no por vehículo: el equipo se resuelve al
 * leer, cruzando `upper(trim(fuel_vehicles.serial_number))` con `serial_number`. Así una falla de una
 * serie que todavía no está vinculada se guarda igual y aparece apenas se carga la serie.
 *
 * Es sólo lectura: nada de lo que hay aquí escribe ni cambia el estado de un equipo (el estado oficial
 * sigue saliendo de `loadFleet`). Fechas siempre en ISO UTC; `null` donde Cat no entregó el dato.
 */

/** Las fallas de la tarjeta son las de los últimos 90 días (una sola consulta de Cat no pasa de 3 meses). */
const FAULT_WINDOW_DAYS = 90
/** Cuántos grupos de falla se devuelven para dibujar: los de actividad más reciente. */
const MAX_FAULT_GROUPS = 15
const DAY_MS = 86_400_000

export interface EquipmentFaultGroup {
  /**
   * Identidad del grupo: la tupla cruda `mid|cid|eid|fmi|spn|descripción` con la que se agrupa en la base. Un código ausente
   * (NULL) queda vacío y es distinto de un 0 (`263||1045|||…` ≠ `263||1045|0||…`), cosa que `code` no distingue porque Cat
   * rellena con 0 lo que no aplica y `code` lo oculta. Es lo que usa la ficha para cruzar `repeating` con `faults`.
   */
  key: string
  /** Código de la falla en el lenguaje de Cat: «MID 263 · EID 1045» (evento) o «MID 36 · CID 164 · FMI 11» (diagnóstico). */
  code: string
  /** Descripción tal como llega de Cat (en inglés: la API no traduce). */
  description: string
  /** La gravedad más alta del grupo, ya en español («Alta», «Media», «Baja»). */
  severity: string
  /** Tipo de la falla más reciente del grupo, ya en español («Evento», «Diagnóstico»). */
  type: string
  /** Filas del grupo en los últimos 90 días. */
  rows: number
  /** Filas del grupo en los últimos `VISIONLINK_ALERT_WINDOW_DAYS` días. */
  rows7d: number
  /** Última ocurrencia del grupo (ISO). */
  lastAt: string
}

export interface EquipmentTelematics {
  /** Serie normalizada (mayúsculas, sin espacios de los bordes): la llave de las tablas de VisionLink. */
  serialNumber: string
  subscription: string | null
  /**
   * Cat no lo marca `Reporting`, o su última señal tiene más de `VISIONLINK_STALE_DAYS` días. Sin fila de estado, o con la
   * foto sin actualizar (`snapshotStaleSince`): `false` (no se afirma lo que no se sabe).
   */
  notReporting: boolean
  /**
   * `fetched_at` de la foto (ISO) cuando tiene más de `VISIONLINK_SNAPSHOT_STALE_HOURS` horas: el sync de salud lleva
   * rato sin correr y lo que se muestra es viejo. `null` con la foto vigente o sin fila de estado.
   */
  snapshotStaleSince: string | null
  /** La más reciente entre la hora del horómetro y la de la ubicación (ISO). */
  lastSignalAt: string | null
  hourMeter: number | null
  hourMeterAt: string | null
  fuelLevelPct: number | null
  fuelLevelAt: string | null
  address: string | null
  locationAt: string | null
  lifetimeFuelLiters: number | null
  /** Hasta 15 grupos de los últimos 90 días, el de actividad más reciente primero. */
  faults: EquipmentFaultGroup[]
  /** Filas de gravedad Alta en los últimos 7 días (filas, no grupos; cuenta también las de grupos fuera del tope de 15). */
  highCount7d: number
  /**
   * Grupos con `VISIONLINK_REPEAT_THRESHOLD` filas o más en los últimos 7 días, el que más se repite primero.
   * Se calcula sobre TODOS los grupos de los 90 días, no sobre los 15 de `faults`: un grupo que se repite pero es
   * más antiguo que otros 15 no aparece en `faults` y aun así avisa. No es un subconjunto de `faults` por referencia
   * (la ficha recibe estos datos serializados): para marcar un grupo de `faults` como «se repite», usar `rows7d`.
   */
  repeating: EquipmentFaultGroup[]
}

/** Serie del vehículo tal como la guarda VisionLink: sin espacios de los bordes y en mayúsculas. */
const vehicleSerialSql = sql<string | null>`upper(trim(${fuelVehicles.serialNumber}))`

/** Mayor número = más grave. Una gravedad desconocida pesa como ninguna: no desplaza a una Alta, Media o Baja conocida. */
const severityRankSql = sql`case lower(${visionlinkFaults.severity}) when 'high' then 3 when 'medium' then 2 when 'low' then 1 else 0 end`

/** Un instante de la base (texto de Postgres o `Date`) en ISO UTC; `null` si falta o no se lee. */
function isoOrNull(value: string | Date | null | undefined): string | null {
  if (value === null || value === undefined) return null
  const ms = new Date(value).getTime()
  return Number.isFinite(ms) ? new Date(ms).toISOString() : null
}

/** Cat rellena con 0 los códigos que no aplican (un evento trae `cid` 0 y `fmi` 0; un diagnóstico, `eid` 0 y `spn` 0). */
const present = (code: number | null): code is number => code !== null && code !== 0

interface FaultCodes {
  mid: number | null
  cid: number | null
  eid: number | null
  fmi: number | null
  spn: number | null
}

/**
 * El código como lo lee un mecánico, según la familia de la falla:
 * - evento (`eid`): «MID 263 · EID 1045» (y «· FMI n» sólo si trae un FMI distinto de 0, para no confundir dos eventos);
 * - diagnóstico con `cid`: «MID 36 · CID 164 · FMI 11» (aquí el FMI 0 SÍ es un dato: «Injector Actuation Pressure: High»);
 * - diagnóstico con `spn` (J1939) y sin `cid`: «MID 263 · SPN 3547 · FMI 3», o «SPN 3547 · FMI 3» si no trae MID;
 * - sin ningún código: el MID solo, o «Sin código».
 * El `mid` va siempre que exista: la misma descripción con otro MID es otra falla (otro módulo del equipo).
 */
function faultCode({ mid, cid, eid, fmi, spn }: FaultCodes): string {
  const parts: string[] = []
  if (present(mid)) parts.push(`MID ${mid}`)
  if (present(eid)) {
    parts.push(`EID ${eid}`)
    if (present(fmi)) parts.push(`FMI ${fmi}`)
  } else if (present(cid)) {
    parts.push(`CID ${cid}`)
    if (fmi !== null) parts.push(`FMI ${fmi}`)
  } else if (present(spn)) {
    parts.push(`SPN ${spn}`)
    if (fmi !== null) parts.push(`FMI ${fmi}`)
  }
  return parts.length ? parts.join(" · ") : "Sin código"
}

/** La identidad de un grupo de falla: la tupla cruda de su agrupación (ver `EquipmentFaultGroup.key`). */
function faultGroupKey({ mid, cid, eid, fmi, spn, description }: FaultCodes & { description: string }): string {
  return [mid, cid, eid, fmi, spn].map((code) => (code === null ? "" : String(code))).concat(description).join("|")
}

/**
 * Telemetría Cat de un equipo para su hoja de vida. `null` si el vehículo no existe o no tiene serie, o si
 * VisionLink no tiene de él ni una fila de estado ni una falla de los últimos 90 días (no hay tarjeta que dibujar).
 */
export async function loadEquipmentTelematics(vehicleId: string, now: Date = new Date()): Promise<EquipmentTelematics | null> {
  const [vehicle] = await db.select({ serial: vehicleSerialSql }).from(fuelVehicles).where(eq(fuelVehicles.id, vehicleId)).limit(1)
  const serial = vehicle?.serial
  if (!serial) return null

  const cutoff90 = new Date(now.getTime() - FAULT_WINDOW_DAYS * DAY_MS).toISOString()
  const cutoff7 = new Date(now.getTime() - VISIONLINK_ALERT_WINDOW_DAYS * DAY_MS).toISOString()

  const [statusRows, groupRows] = await Promise.all([
    db.select().from(visionlinkAssetStatus).where(eq(visionlinkAssetStatus.serialNumber, serial)).limit(1),
    // Un grupo = el mismo código y la misma descripción (los NULL de un código ausente caen en el mismo grupo).
    db.select({
      mid: visionlinkFaults.mid,
      cid: visionlinkFaults.cid,
      eid: visionlinkFaults.eid,
      fmi: visionlinkFaults.fmi,
      spn: visionlinkFaults.spn,
      description: visionlinkFaults.description,
      rows: sql<number>`count(*)::int`,
      rows7d: sql<number>`(count(*) filter (where ${visionlinkFaults.occurredAt} >= ${cutoff7}::timestamptz))::int`,
      high7d: sql<number>`(count(*) filter (where ${visionlinkFaults.occurredAt} >= ${cutoff7}::timestamptz and lower(${visionlinkFaults.severity}) = 'high'))::int`,
      lastAt: max(visionlinkFaults.occurredAt),
      // La gravedad del grupo es la más alta que haya tenido; el tipo, el de su falla más reciente.
      severity: sql<string | null>`(array_agg(${visionlinkFaults.severity} order by ${severityRankSql} desc, ${visionlinkFaults.occurredAt} desc))[1]`,
      faultType: sql<string | null>`(array_agg(${visionlinkFaults.faultType} order by ${visionlinkFaults.occurredAt} desc))[1]`,
    })
      .from(visionlinkFaults)
      .where(and(eq(visionlinkFaults.serialNumber, serial), gte(visionlinkFaults.occurredAt, cutoff90)))
      .groupBy(visionlinkFaults.mid, visionlinkFaults.cid, visionlinkFaults.eid, visionlinkFaults.fmi, visionlinkFaults.spn, visionlinkFaults.description),
  ])

  const status = statusRows[0] ?? null
  if (!status && groupRows.length === 0) return null

  const groups = groupRows.map((row) => ({
    high7d: row.high7d,
    group: {
      key: faultGroupKey(row),
      code: faultCode(row),
      description: row.description,
      severity: severityLabel(row.severity),
      type: faultTypeLabel(row.faultType),
      rows: row.rows,
      rows7d: row.rows7d,
      lastAt: isoOrNull(row.lastAt) ?? cutoff90,
    } satisfies EquipmentFaultGroup,
  }))
  const byRecency = groups
    .map((entry) => entry.group)
    .sort((a, b) => Date.parse(b.lastAt) - Date.parse(a.lastAt) || b.rows - a.rows || a.code.localeCompare(b.code))
  const repeating = byRecency
    .filter((group) => group.rows7d >= VISIONLINK_REPEAT_THRESHOLD)
    .sort((a, b) => b.rows7d - a.rows7d || Date.parse(b.lastAt) - Date.parse(a.lastAt))

  const hourMeterAt = isoOrNull(status?.hourMeterAt)
  const locationAt = isoOrNull(status?.locationAt)
  const signal = { deviceStatus: status?.deviceStatus ?? null, hourMeterAt, locationAt }

  return {
    serialNumber: serial,
    subscription: status?.subscription ?? null,
    notReporting: status ? isNotReportingNow({ ...signal, fetchedAt: status.fetchedAt }, now) : false,
    snapshotStaleSince: status ? snapshotStaleSince(status.fetchedAt, now) : null,
    lastSignalAt: status ? lastSignalAt(signal) : null,
    hourMeter: status?.hourMeter ?? null,
    hourMeterAt,
    fuelLevelPct: status?.fuelLevelPct ?? null,
    fuelLevelAt: isoOrNull(status?.fuelLevelAt),
    address: status?.address ?? null,
    locationAt,
    lifetimeFuelLiters: status?.lifetimeFuelLiters ?? null,
    faults: byRecency.slice(0, MAX_FAULT_GROUPS),
    highCount7d: groups.reduce((total, entry) => total + entry.high7d, 0),
    repeating,
  }
}

/** Los vehículos (no las series) del alcance que piden atención de Cat, en las dos listas que usa el Panel. */
export interface TelematicsAlertVehicles {
  /** Con fila de estado y «sin reportar» (`isNotReportingNow`). */
  notReporting: string[]
  /** Con una falla Alta en los últimos 7 días, o con un código que suma `VISIONLINK_REPEAT_THRESHOLD` filas o más en esos 7 días. */
  withAlerts: string[]
}

/**
 * Los equipos Cat del alcance que piden atención, por vehículo. Es la única definición de «en alerta»: la usan la celda
 * del Panel (`countTelematicsAlerts`, que cuenta cada lista) y el filtro `?telemetria=alerta` de Equipos
 * (`loadTelematicsAlertVehicleIds`, que las une), así la cifra y la lista a la que enlaza no pueden divergir.
 * - `notReporting`: con fila de estado y «sin reportar» (`isNotReportingNow`: una foto de más de
 *   `VISIONLINK_SNAPSHOT_STALE_HOURS` horas no afirma nada);
 * - `withAlerts`: con una falla de gravedad Alta en los últimos 7 días, o con un código que suma
 *   `VISIONLINK_REPEAT_THRESHOLD` filas o más en esos 7 días (un equipo cuenta una vez aunque tenga ambas).
 *
 * El universo es el mismo de `loadFleet` (la lista que enlaza la celda): equipos ACTIVOS con perfil de
 * Mantención y dentro del alcance de faenas, con el mismo `scopeFilter`. Un retirado, o un vehículo que
 * Mantención no administra, no cuenta aunque Cat le registre fallas. Un equipo sin fila de estado nunca
 * cuenta como «sin reportar»: no se sabe.
 */
export async function loadTelematicsAlertVehicles(
  scope: MantWorksiteScope,
  now: Date = new Date(),
): Promise<TelematicsAlertVehicles> {
  const none: TelematicsAlertVehicles = { notReporting: [], withAlerts: [] }
  if (scope !== "all" && scope.length === 0) return none

  const vehicles = (await db
    .select({ id: fuelVehicles.id, serial: vehicleSerialSql })
    .from(fuelVehicles)
    .innerJoin(mantEquipmentProfiles, eq(mantEquipmentProfiles.vehicleId, fuelVehicles.id))
    .where(and(eq(fuelVehicles.isActive, true), isNotNull(fuelVehicles.serialNumber), scopeFilter(scope))))
    .flatMap((vehicle) => (vehicle.serial ? [{ id: vehicle.id, serial: vehicle.serial }] : []))
  if (vehicles.length === 0) return none

  const unique = [...new Set(vehicles.map((vehicle) => vehicle.serial))]
  const cutoff7 = new Date(now.getTime() - VISIONLINK_ALERT_WINDOW_DAYS * DAY_MS).toISOString()
  const inWindow = and(inArray(visionlinkFaults.serialNumber, unique), gte(visionlinkFaults.occurredAt, cutoff7))

  const [statusRows, highRows, repeatingRows] = await Promise.all([
    db.select({
      serial: visionlinkAssetStatus.serialNumber,
      deviceStatus: visionlinkAssetStatus.deviceStatus,
      hourMeterAt: visionlinkAssetStatus.hourMeterAt,
      locationAt: visionlinkAssetStatus.locationAt,
      fetchedAt: visionlinkAssetStatus.fetchedAt,
    }).from(visionlinkAssetStatus).where(inArray(visionlinkAssetStatus.serialNumber, unique)),
    db.selectDistinct({ serial: visionlinkFaults.serialNumber }).from(visionlinkFaults)
      .where(and(inWindow, sql`lower(${visionlinkFaults.severity}) = 'high'`)),
    db.select({ serial: visionlinkFaults.serialNumber }).from(visionlinkFaults)
      .where(inWindow)
      .groupBy(visionlinkFaults.serialNumber, visionlinkFaults.mid, visionlinkFaults.cid, visionlinkFaults.eid, visionlinkFaults.fmi, visionlinkFaults.spn, visionlinkFaults.description)
      .having(sql`count(*) >= ${VISIONLINK_REPEAT_THRESHOLD}`),
  ])

  const notReportingSerials = new Set(statusRows
    .filter((row) => isNotReportingNow({
      deviceStatus: row.deviceStatus, hourMeterAt: isoOrNull(row.hourMeterAt), locationAt: isoOrNull(row.locationAt), fetchedAt: row.fetchedAt,
    }, now))
    .map((row) => row.serial))
  const alertSerials = new Set([...highRows, ...repeatingRows].map((row) => row.serial))

  // Por vehículo (no por serie): si dos vehículos compartieran serie normalizada, cada uno es un equipo.
  return {
    notReporting: vehicles.filter((vehicle) => notReportingSerials.has(vehicle.serial)).map((vehicle) => vehicle.id),
    withAlerts: vehicles.filter((vehicle) => alertSerials.has(vehicle.serial)).map((vehicle) => vehicle.id),
  }
}

/** Las dos cifras de la celda «Equipos Cat» del Panel: cuántos equipos del alcance están en cada lista (`loadTelematicsAlertVehicles`). */
export async function countTelematicsAlerts(
  scope: MantWorksiteScope,
  now: Date = new Date(),
): Promise<{ notReporting: number; withAlerts: number }> {
  const vehicles = await loadTelematicsAlertVehicles(scope, now)
  return { notReporting: vehicles.notReporting.length, withAlerts: vehicles.withAlerts.length }
}

/**
 * Los vehículos que filtra `?telemetria=alerta` en Equipos: los que están en alguna de las dos listas de la celda del
 * Panel (con falla Alta o repetida, o sin reportar), sin repetir. Es el destino de esa celda: la lista cuenta lo mismo
 * que la cifra.
 */
export async function loadTelematicsAlertVehicleIds(scope: MantWorksiteScope, now: Date = new Date()): Promise<Set<string>> {
  const vehicles = await loadTelematicsAlertVehicles(scope, now)
  return new Set([...vehicles.notReporting, ...vehicles.withAlerts])
}
