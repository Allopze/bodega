import { and, eq, inArray, isNull } from "drizzle-orm"
import { db } from "@/db"
import { fuelEquipmentTypes, fuelVehicles, mantEquipmentProfiles, worksites } from "@/db/schema"
import { cleanName, findByNameKey, isValidPlate, normalizeCode, normalizePlate } from "@/lib/mantencion/normalize"
import { defaultMaintenanceUnit } from "@/lib/mantencion/equipment-unit"
import type { MantUnit } from "@/lib/mantencion/types"
import { isUniqueViolation } from "@/lib/action-error"
import { recordAudit } from "@/lib/audit"
import { actorEquipmentScope, isWorksiteInScope } from "./access"
import { ensureCatalogEntry } from "./catalogs"
import { applyCreate } from "./equipment"
import type { MantActor } from "./equipment-history"
import { loadEquipmentCatalogs, resolveEquipment, type EquipmentCatalogs, type EquipmentInput } from "./equipment-resolve"
import type { MantWorksiteScope } from "./fleet"

/**
 * «Incorporar desde la flota» (auditoría 2026-11-11). Los vehículos ya están en
 * la flota compartida (`fuel_vehicles`); a Mantención le falta sólo su ficha:
 * marca de la lista, pauta y lectura inicial. Esto lista los que no la tienen y
 * los incorpora sin volver a escribir código, patente, tipo ni faena —que no se
 * tocan—, con la misma validación (`resolveEquipment`) y la misma escritura
 * (`applyCreate`) que el formulario y la planilla.
 */

export const INCORPORATE_MAX_ROWS = 500

/** Id provisional de una marca nueva mientras la fila se valida: no se escribe en la base hasta que la fila pasa. */
const PENDING_BRAND_ID = "__marca-nueva__"

export interface IncorporationCandidate {
  vehicleId: string
  code: string | null
  plate: string
  typeName: string
  /** «Sin patente» en la flota: la patente es el mismo código, así que no se dice dos veces. */
  noPlate: boolean
  /** La unidad con que nace si nadie elige otra: la de su tipo. */
  unit: MantUnit
  worksiteId: string
  worksiteName: string
  /** Marca de la flota, texto libre (puede no estar en la lista). */
  fleetBrand: string | null
  model: string | null
  year: number | null
  /** Marca de la lista que coincide con la de la flota, si hay. */
  suggestedBrandId: string | null
  /** La única pauta de la misma unidad, si hay exactamente una. */
  suggestedScheduleId: string | null
  /** Por qué no se puede incorporar todavía (se corrige en Vehículos), o `null`. */
  blocker: string | null
}

/** «Sin patente» en la flota se guarda con la patente igual al código. */
function plateIsCode(plate: string, code: string | null): boolean {
  return !!code && normalizeCode(plate) === normalizeCode(code)
}

function blockerFor(row: { code: string | null; plate: string }): string | null {
  if (!row.code?.trim()) return "No tiene código interno: asígnalo en Vehículos."
  const code = normalizeCode(row.code)
  if (!/^[A-Z0-9][A-Z0-9-]{1,19}$/.test(code)) return `El código «${row.code}» no es válido: corrígelo en Vehículos.`
  if (plateIsCode(row.plate, row.code)) return null
  const plate = normalizePlate(row.plate)
  if (!plate || !isValidPlate(plate)) return `La patente «${row.plate}» no es válida: corrígela en Vehículos.`
  return null
}

/**
 * Vehículos activos de la flota, con odómetro u horómetro, en las faenas de `scope`, que aún no están en Mantención.
 * La unidad de cada candidato es la con que nacería el equipo al incorporarlo si nadie elige otra: la de su
 * tipo (`lib/mantencion/equipment-unit.ts`). Aún no tiene perfil, así que no hay unidad fijada que leer; la pantalla
 * deja elegir `km` u `h` por fila y la que elija viaja en `IncorporationRowInput.unit`.
 */
export async function listIncorporationCandidates(scope: MantWorksiteScope, catalogs?: EquipmentCatalogs): Promise<IncorporationCandidate[]> {
  if (Array.isArray(scope) && scope.length === 0) return []
  const rows = await db
    .select({
      vehicleId: fuelVehicles.id, code: fuelVehicles.code, plate: fuelVehicles.plate, brand: fuelVehicles.brand,
      model: fuelVehicles.model, year: fuelVehicles.year, worksiteId: fuelVehicles.worksiteId, worksiteName: worksites.name,
      typeName: fuelEquipmentTypes.name, meterType: fuelEquipmentTypes.defaultMeterType,
    })
    .from(fuelVehicles)
    .innerJoin(fuelEquipmentTypes, eq(fuelEquipmentTypes.id, fuelVehicles.equipmentTypeId))
    .innerJoin(worksites, eq(worksites.id, fuelVehicles.worksiteId))
    .leftJoin(mantEquipmentProfiles, eq(mantEquipmentProfiles.vehicleId, fuelVehicles.id))
    .where(and(
      eq(fuelVehicles.isActive, true),
      eq(fuelEquipmentTypes.isActive, true),
      isNull(mantEquipmentProfiles.vehicleId),
      scope === "all" ? undefined : inArray(fuelVehicles.worksiteId, scope),
    ))
  const lists = catalogs ?? await loadEquipmentCatalogs(db)
  const activeBrands = lists.brands.filter((brand) => brand.isActive)
  const candidates: IncorporationCandidate[] = []
  for (const row of rows) {
    const unit = defaultMaintenanceUnit({ typeMeterType: row.meterType })
    if (!unit) continue
    const schedules = lists.schedules.filter((schedule) => schedule.unit === unit)
    candidates.push({
      vehicleId: row.vehicleId, code: row.code, plate: row.plate, typeName: row.typeName, noPlate: plateIsCode(row.plate, row.code), unit,
      worksiteId: row.worksiteId, worksiteName: row.worksiteName, fleetBrand: row.brand?.trim() || null,
      model: row.model?.trim() || null, year: row.year,
      suggestedBrandId: row.brand ? findByNameKey(activeBrands, row.brand)?.id ?? null : null,
      suggestedScheduleId: schedules.length === 1 ? schedules[0]!.id : null,
      blocker: blockerFor(row),
    })
  }
  return candidates.sort((a, b) => a.worksiteName.localeCompare(b.worksiteName, "es") || (a.code ?? a.plate).localeCompare(b.code ?? b.plate, "es"))
}

export interface IncorporationRowInput {
  vehicleId: string
  brandId: string
  /**
   * Marca nueva a crear (la de la flota, que no está en la lista). Sólo la
   * acepta quien ve todas las faenas; si viene, `brandId` se ignora.
   */
  newBrandName?: string | null
  scheduleId: string | null
  initialReading: number | null
  initialReadingDate: string | null
  /** Unidad de Mantención elegida: `km` u `h`. Ausente o vacía = la de su tipo; otro valor es un error de la fila. */
  unit?: string | null
}

export interface IncorporationRowResult {
  vehicleId: string
  ok: boolean
  /** El error, en el lenguaje del formulario; vacío si se incorporó. */
  messages: string[]
}

export interface IncorporationResult {
  incorporated: number
  rows: IncorporationRowResult[]
}

/**
 * Incorpora los vehículos indicados en UNA transacción: las filas válidas se
 * escriben, las que traen error se informan una a una (no tumban a las demás).
 * Faena, tipo, código y patente salen de la flota, nunca del pedido.
 */
export async function incorporateFleetVehicles(actor: MantActor, rows: IncorporationRowInput[]): Promise<IncorporationResult> {
  const scope = actorEquipmentScope(actor)
  const attempt = () => db.transaction(async (tx) => {
    const catalogs = await loadEquipmentCatalogs(tx)
    const vehicleIds = rows.map((row) => row.vehicleId)
    const details = vehicleIds.length
      ? await tx.select({ id: fuelVehicles.id, model: fuelVehicles.model, year: fuelVehicles.year }).from(fuelVehicles).where(inArray(fuelVehicles.id, vehicleIds))
      : []
    const detailOf = new Map(details.map((row) => [row.id, row]))
    const results: IncorporationRowResult[] = []
    let incorporated = 0
    const seen = new Set<string>()
    for (const row of rows) {
      const fail = (...messages: string[]) => { results.push({ vehicleId: row.vehicleId, ok: false, messages }) }
      if (seen.has(row.vehicleId)) { fail("Ese vehículo viene dos veces."); continue }
      seen.add(row.vehicleId)
      const identity = catalogs.identities.find((item) => item.id === row.vehicleId)
      if (!identity) { fail("Ese vehículo ya no está en la flota."); continue }
      if (identity.hasProfile) { fail("Ese vehículo ya está en la mantención."); continue }
      if (!identity.isActive) { fail("Ese vehículo está inactivo en la flota: reactívalo en Vehículos."); continue }
      if (!isWorksiteInScope(scope, identity.worksiteId)) { fail("Ese vehículo es de una faena que no administras."); continue }
      const blocker = blockerFor(identity)
      if (blocker) { fail(blocker); continue }
      // Una marca nueva se valida como si existiera y se escribe sólo si la fila entera pasa (UI-EQ-10): antes quedaba
      // en el catálogo aunque la fila fallara después, sin ningún equipo.
      let brandId = row.brandId
      let newBrand: string | null = null
      if (row.newBrandName?.trim()) {
        const typedBrand = cleanName(row.newBrandName)
        if (typedBrand.length < 2 || typedBrand.length > 80) { fail("El nombre de la marca debe tener entre 2 y 80 caracteres."); continue }
        if (scope !== "all") { fail("Sólo la jefatura que ve todas las faenas puede crear marcas: elige una de la lista."); continue }
        const existing = findByNameKey(catalogs.brands, typedBrand)
        if (existing) {
          if (!existing.isActive) { fail(`La marca «${typedBrand}» está desactivada. Actívala en Mantención › Catálogos.`); continue }
          brandId = existing.id
        } else {
          newBrand = typedBrand
          brandId = PENDING_BRAND_ID
        }
      }
      const checkCatalogs: EquipmentCatalogs = newBrand
        ? { ...catalogs, brands: [...catalogs.brands, { id: PENDING_BRAND_ID, name: newBrand, isActive: true }] }
        : catalogs
      const detail = detailOf.get(row.vehicleId)
      const input: EquipmentInput = {
        code: identity.code ?? "",
        plate: identity.plate,
        noPlate: plateIsCode(identity.plate, identity.code),
        equipmentTypeId: identity.equipmentTypeId ?? "",
        brandId,
        model: detail?.model ?? "",
        year: detail?.year ?? null,
        worksiteId: identity.worksiteId ?? "",
        newWorksiteName: "",
        scheduleId: row.scheduleId,
        initialReading: row.initialReading,
        initialReadingDate: row.initialReadingDate,
        unit: row.unit,
      }
      const resolved = await resolveEquipment(tx, input, { current: null, catalogs: checkCatalogs, keepWorksiteId: identity.worksiteId })
      if (!resolved.ok) { fail(...Object.values(resolved.fieldErrors)); continue }
      if (resolved.incorporate?.id !== row.vehicleId) { fail("El código o la patente chocan con otro vehículo de la flota: corrígelo en Vehículos."); continue }
      let value = resolved.value
      if (newBrand) {
        // La fila pasó: ahora sí se crea la marca y el equipo nace con su id real.
        const brand = await ensureCatalogEntry(tx, "brands", newBrand)
        // Quien crea la marca queda en la bitácora, en la misma transacción que el equipo (como el alta de catálogos).
        if (brand.created) {
          await recordAudit({
            userId: actor.userId,
            userEmail: actor.email ?? undefined,
            action: "create",
            entityType: "mant_brand",
            entityId: brand.id,
            entityCode: newBrand,
            newState: { catalog: "brands", name: newBrand, isActive: true },
          }, tx)
        }
        if (!catalogs.brands.some((item) => item.id === brand.id)) catalogs.brands.push({ id: brand.id, name: newBrand, isActive: true })
        value = { ...value, brand: { id: brand.id, name: newBrand } }
      }
      await applyCreate(tx, actor, value, resolved.incorporate, "fleet")
      Object.assign(identity, { hasProfile: true })
      incorporated++
      results.push({ vehicleId: row.vehicleId, ok: true, messages: [] })
    }
    return { incorporated, rows: results }
  })
  try {
    return await attempt()
  } catch (error) {
    // Otra persona incorporó alguno a la vez: se reintenta una vez y ese sale como «ya está en la mantención».
    if (!isUniqueViolation(error)) throw error
    return attempt()
  }
}
