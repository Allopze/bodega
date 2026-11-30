/** Carga de catálogos y de la flota, e identidad y conteos de equipos. */

import { and, count, eq, isNull } from "drizzle-orm"
import { db } from "@/db"
import { fuelEquipmentTypes, fuelVehicles, mantBrands, mantEquipmentProfiles, mantRecords, mantSchedules, worksites } from "@/db/schema"
import { normalizeCode, normalizePlate } from "@/lib/mantencion/normalize"
import type { MantUnit } from "@/lib/mantencion/types"
import { unitFromMeter } from "../fleet"
import { type EquipmentCatalogs, type Reader, type VehicleIdentity } from "./types"

/**
 * Catálogos y flota en memoria. Una importación los carga una vez y los va
 * actualizando fila a fila, de modo que dos filas del mismo archivo con el
 * mismo código o patente chocan igual que dos altas seguidas.
 */
/** Las pautas vigentes (sin las eliminadas), con su unidad. */
export async function loadScheduleCatalog(client: Reader): Promise<EquipmentCatalogs["schedules"]> {
  const rows = await client.select({ id: mantSchedules.id, name: mantSchedules.name, unit: mantSchedules.unit }).from(mantSchedules).where(isNull(mantSchedules.deletedAt))
  return rows.map((row) => ({ ...row, unit: row.unit as MantUnit }))
}

export async function loadEquipmentCatalogs(client: Reader): Promise<EquipmentCatalogs> {
  const [types, brands, schedules, sites, vehicles] = await Promise.all([
    client.select().from(fuelEquipmentTypes),
    client.select({ id: mantBrands.id, name: mantBrands.name, isActive: mantBrands.isActive }).from(mantBrands),
    loadScheduleCatalog(client),
    client.select({ id: worksites.id, name: worksites.name, isActive: worksites.isActive }).from(worksites),
    client
      .select({
        id: fuelVehicles.id, code: fuelVehicles.code, plate: fuelVehicles.plate, isActive: fuelVehicles.isActive,
        worksiteId: fuelVehicles.worksiteId, equipmentTypeId: fuelVehicles.equipmentTypeId, profile: mantEquipmentProfiles.vehicleId,
        model: fuelVehicles.model, year: fuelVehicles.year,
      })
      .from(fuelVehicles)
      .leftJoin(mantEquipmentProfiles, eq(mantEquipmentProfiles.vehicleId, fuelVehicles.id)),
  ])
  return {
    types: types.map((row) => ({
      id: row.id, slug: row.slug, name: row.name, isActive: row.isActive,
      unit: unitFromMeter(row.defaultMeterType), meterType: row.defaultMeterType, performanceUnit: row.defaultPerformanceUnit,
    })),
    brands,
    schedules,
    worksites: sites,
    identities: vehicles.map((row) => ({
      id: row.id, code: row.code, plate: row.plate, isActive: row.isActive, hasProfile: row.profile !== null,
      worksiteId: row.worksiteId, equipmentTypeId: row.equipmentTypeId, model: row.model, year: row.year,
    })),
  }
}

/** Clave de comparación de una patente: la misma que usan la importación y el alta para decir «ya está en la flota». */
export const plateKey = (plate: string) => normalizePlate(plate) ?? normalizeCode(plate)

export function identityLabel(identity: VehicleIdentity): string {
  return identity.code ?? identity.plate
}

/** Equipo de mantención (con perfil) cuyo código normalizado coincide. */
export function findIdentityByCode(identities: readonly VehicleIdentity[], code: string): VehicleIdentity | null {
  const key = normalizeCode(code)
  return key ? identities.find((item) => item.code !== null && normalizeCode(item.code) === key) ?? null : null
}

/**
 * Cuenta los registros VIGENTES del equipo: son los que dejan fija su lectura inicial (uno anulado no
 * bloquea nada; EQN-1). El cambio de unidad sigue contando todos los estados (`EquipmentCurrent.recordCount`).
 */
export async function countEquipmentRecords(vehicleId: string, client: Reader = db): Promise<number> {
  const [row] = await client.select({ n: count() }).from(mantRecords)
    .where(and(eq(mantRecords.vehicleId, vehicleId), eq(mantRecords.status, "vigente")))
  return row?.n ?? 0
}

/** Si el vehículo de la flota ya tiene ficha de mantención (perfil). La ficha de Flota
 *  enlaza a la de Mantención sólo entonces: `/mantencion/equipos/[id]` da 404 sin perfil. */
export async function hasMaintenanceProfile(vehicleId: string, client: Reader = db): Promise<boolean> {
  const [row] = await client.select({ id: mantEquipmentProfiles.vehicleId }).from(mantEquipmentProfiles)
    .where(eq(mantEquipmentProfiles.vehicleId, vehicleId)).limit(1)
  return Boolean(row)
}
