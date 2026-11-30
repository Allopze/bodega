/** Una fila de la planilla frente a la flota y a los catálogos. */

import { findByNameKey, nameKey, normalizeCode, normalizePlate, parseLocaleNumber } from "@/lib/mantencion/normalize"
import { USE_TRANSFER_MESSAGE } from "@/lib/services/fleet-transfers"
import { NEW_WORKSITE, type EquipmentCatalogs, type EquipmentCurrent, type EquipmentInput, type VehicleIdentity } from "../equipment-resolve"
import { type RawImportRow, parseDateText } from "./parse"

export const SIN_PATENTE = "sin patente"

/** Vehículo cuya patente (normalizada) coincide con la de la fila. */
export function findIdentityByPlate(identities: readonly VehicleIdentity[], rawPlate: string): VehicleIdentity | null {
  const key = normalizePlate(rawPlate)
  if (!key) return null
  return identities.find((item) => (normalizePlate(item.plate) ?? normalizeCode(item.plate)) === key) ?? null
}

/**
 * Lo que la fila querría cambiar de la FLOTA en un vehículo que ya existe.
 * Faena, patente y tipo son datos de la flota compartida: la planilla de
 * Mantención no los cambia (decisión 2026-11-11, auditoría I-1/I-2). Un
 * traslado se hace con «Trasladar equipos», que exige administrar la faena de
 * origen y la de destino. Se revisa ANTES de resolver: así una faena mal escrita nunca
 * llega a crearse.
 */
export function fleetConflicts(raw: RawImportRow, code: string, fleet: VehicleIdentity, catalogs: EquipmentCatalogs): string[] {
  const messages: string[] = []
  if (raw.worksite && fleet.worksiteId) {
    const typed = findByNameKey(catalogs.worksites, raw.worksite)
    if (typed?.id !== fleet.worksiteId) {
      const currentName = catalogs.worksites.find((item) => item.id === fleet.worksiteId)?.name ?? "otra"
      messages.push(`La faena de ${code} es ${currentName}. ${USE_TRANSFER_MESSAGE}`)
    }
  }
  if (raw.type && fleet.equipmentTypeId) {
    const typed = catalogs.types.find((item) => nameKey(item.name) === nameKey(raw.type))
    if (typed && typed.id !== fleet.equipmentTypeId) {
      const currentName = catalogs.types.find((item) => item.id === fleet.equipmentTypeId)?.name ?? "otro tipo"
      messages.push(`${code} es «${currentName}» en la flota: la planilla no cambia el tipo. Cámbialo en su ficha.`)
    }
  }
  if (raw.plate) {
    const typed = nameKey(raw.plate) === SIN_PATENTE ? code : (normalizePlate(raw.plate) ?? normalizeCode(raw.plate))
    const current = normalizePlate(fleet.plate) ?? normalizeCode(fleet.plate)
    if (typed !== current) messages.push(`La patente de ${code} es ${fleet.plate}: la planilla no la cambia. Corrígela en su ficha.`)
  }
  return messages
}

/** Arma el `EquipmentInput` de una fila: la fila gana; lo que viene en blanco conserva la ficha (o la flota). */
export function inputFromRow(raw: RawImportRow, current: EquipmentCurrent | null, fleet: VehicleIdentity | null, catalogs: EquipmentCatalogs) {
  const pre: Record<string, string> = {}
  const keep = current?.fields
  let typeId = fleet?.equipmentTypeId ?? ""
  if (!typeId) {
    const typeText = raw.type || keep?.type || ""
    const type = typeText ? catalogs.types.find((item) => item.isActive && nameKey(item.name) === nameKey(typeText)) : undefined
    if (typeText && !type) pre.equipmentTypeId = `El tipo «${typeText}» no existe. Revisa la hoja «Listas» de la plantilla.`
    typeId = type?.id ?? ""
  }
  const brandText = raw.brand || keep?.brand || ""
  const brand = brandText ? catalogs.brands.find((item) => item.isActive && nameKey(item.name) === nameKey(brandText)) : undefined
  if (brandText && !brand) pre.brandId = `La marca «${brandText}» no está en la lista de marcas. Agrégala en Mantención › Catálogos o marca «Crear estas marcas».`
  const scheduleText = raw.schedule || keep?.schedule || ""
  const schedule = scheduleText && nameKey(scheduleText) !== "sin pauta"
    ? catalogs.schedules.find((item) => nameKey(item.name) === nameKey(scheduleText))
    : undefined
  if (scheduleText && nameKey(scheduleText) !== "sin pauta" && !schedule) pre.scheduleId = `La pauta «${scheduleText}» no existe.`

  // Al incorporar, lo que la fila deja en blanco se conserva de la flota (antes se borraba el modelo y el año).
  const keepYear = keep ? keep.year : fleet?.year ?? null
  const yearText = raw.year || (keepYear != null ? String(keepYear) : "")
  const year = yearText ? Number(yearText) : null
  if (yearText && !/^\d{4}$/.test(yearText)) pre.year = "Año no válido."
  const reading = raw.readingNumber ?? (raw.reading ? parseLocaleNumber(raw.reading) : (keep?.initialReading ?? null))
  if (reading === "invalid") pre.initialReading = "La lectura debe ser un número."
  const date = parseDateText(raw.readingDate)
  if (date === "invalid") pre.initialReadingDate = "Escribe la fecha como dd-mm-aaaa."

  const noPlate = raw.plate ? nameKey(raw.plate) === SIN_PATENTE : (keep?.noPlate ?? false)
  const input: EquipmentInput = {
    code: raw.code,
    plate: noPlate ? "" : raw.plate || keep?.plate || fleet?.plate || "",
    noPlate,
    equipmentTypeId: typeId,
    brandId: brand?.id ?? "",
    model: raw.model || (keep ? keep.model : fleet?.model) || "",
    year: year !== null && Number.isInteger(year) ? year : null,
    // Un vehículo que ya existe conserva su faena: va por id, no por nombre.
    worksiteId: fleet?.worksiteId ?? NEW_WORKSITE,
    newWorksiteName: fleet?.worksiteId ? "" : raw.worksite || keep?.worksite || "",
    scheduleId: schedule?.id ?? null,
    initialReading: reading === "invalid" ? null : reading,
    initialReadingDate: date === "invalid" ? null : date,
  }
  return { input, pre }
}
