/** Validación y resolución de un equipo (resolveEquipment): todos los errores por campo de una vez. */

import { unitName } from "@/lib/mantencion/format"
import { cleanName, findByNameKey, nameKey, normalizeCode, resolvePlate } from "@/lib/mantencion/normalize"
import { parseMaintenanceUnit } from "@/lib/mantencion/equipment-unit"
import type { MantUnit } from "@/lib/mantencion/types"
import { codeYear, todayInChile } from "@/lib/utils"
import { identityLabel, loadEquipmentCatalogs, plateKey } from "./loaders"
import { resolveEquipmentPlan } from "./plan"
import { type EquipmentCatalogs, type EquipmentCurrent, type EquipmentInput, type FieldErrors, NEW_WORKSITE, type Reader, type ResolvedEquipment, type VehicleIdentity } from "./types"

export interface ResolveOptions {
  /** Equipo que se edita; `null` en el alta. */
  current: EquipmentCurrent | null
  /** Catálogos ya cargados (importación); sin ellos se leen de la base. */
  catalogs?: EquipmentCatalogs
  /**
   * Crea la faena nueva (alta o confirmación de una importación). Sin esto sólo
   * se valida: la vista previa de una importación no escribe nada.
   */
  createWorksite?: (name: string) => Promise<{ id: string; name: string }>
  /**
   * Faena que el equipo YA tiene: se acepta aunque esté inactiva. Sin esto, un
   * equipo de una faena desactivada no se podía editar en nada (auditoría I-3).
   */
  keepWorksiteId?: string | null
  /**
   * Tipo y marca que el equipo YA tiene: se aceptan aunque se hayan desactivado. Los pasa el
   * padrón (crítica 2026-11-15, paso 4b): quien corrige un SOAP no puede quedar trabado por
   * una marca que otro dio de baja en el catálogo y que, sin `mant:equipment:manage`, ni
   * siquiera puede cambiar.
   */
  keepEquipmentTypeId?: string | null
  keepBrandId?: string | null
  /**
   * Importación: si el equipo ya tiene registros y la fila trae otra lectura
   * inicial, se conserva la actual con un aviso en vez de rechazar toda la fila
   * (la planilla real traía 45 filas así; 2026-11-11). El formulario no lo usa.
   */
  ignoreLockedInitialReading?: boolean
}

/**
 * Valida y resuelve un equipo contra el catálogo y la flota. Devuelve TODOS los
 * errores por campo de una vez, no el primero.
 */
export async function resolveEquipment(
  client: Reader,
  input: EquipmentInput,
  options: ResolveOptions,
): Promise<{ ok: true; value: ResolvedEquipment; incorporate: VehicleIdentity | null; notices: string[] } | { ok: false; fieldErrors: FieldErrors }> {
  const errors: FieldErrors = {}
  /** Avisos que no impiden guardar (sólo con `ignoreLockedInitialReading`). */
  const notices: string[] = []
  const { current } = options
  const catalogs = options.catalogs ?? await loadEquipmentCatalogs(client)
  const today = todayInChile()

  const code = normalizeCode(input.code)
  if (!code) errors.code = "Escribe el código interno."
  else if (!/^[A-Z0-9][A-Z0-9-]{1,19}$/.test(code)) errors.code = "Usa letras, números y guion (por ejemplo, KA-147)."

  const plateResult = resolvePlate(input.plate, code, input.noPlate)
  if (!plateResult.ok) errors.plate = plateResult.message

  let type: ResolvedEquipment["type"] | null = null
  if (!input.equipmentTypeId) errors.equipmentTypeId = "Elige el tipo de equipo."
  else {
    const row = catalogs.types.find((item) => item.id === input.equipmentTypeId)
    const keeping = !!row && row.id === options.keepEquipmentTypeId
    if (!row || (!row.isActive && !keeping)) errors.equipmentTypeId = "Ese tipo de equipo no existe o está inactivo."
    else if (!row.unit) errors.equipmentTypeId = `«${row.name}» no se mide en kilómetros ni en horas.`
    else {
      type = { id: row.id, slug: row.slug, name: row.name, unit: row.unit, meterType: row.meterType, performanceUnit: row.performanceUnit }
    }
  }

  let brand: ResolvedEquipment["brand"] | null = null
  if (!input.brandId) errors.brandId = "Elige la marca de la lista."
  else {
    const row = catalogs.brands.find((item) => item.id === input.brandId)
    const keeping = !!row && row.id === options.keepBrandId
    if (!row || (!row.isActive && !keeping)) errors.brandId = "Esa marca no está en la lista."
    else brand = { id: row.id, name: row.name }
  }

  const model = cleanName(input.model)
  if (model.length > 80) errors.model = "El modelo es demasiado largo (máximo 80 caracteres)."
  if (input.year !== null && (!Number.isInteger(input.year) || input.year < 1950 || input.year > codeYear() + 1)) {
    errors.year = "Año no válido."
  }

  // Faena existente, o nueva (regla 17: coincide normalizada → se usa la existente).
  let worksiteName: string | null = null
  let worksiteId: string | null = null
  let newWorksiteName: string | null = null
  if (input.worksiteId === NEW_WORKSITE) {
    const typed = cleanName(input.newWorksiteName)
    if (!typed) errors.worksiteId = "Escribe el nombre de la faena nueva."
    else if (typed.length > 80) errors.worksiteId = "El nombre de la faena es demasiado largo (máximo 80 caracteres)."
    else {
      const existing = findByNameKey(catalogs.worksites, typed)
      if (existing && !existing.isActive) errors.worksiteId = inactiveWorksiteMessage(existing.name, catalogs.worksites)
      else if (existing) { worksiteId = existing.id; worksiteName = existing.name }
      else newWorksiteName = typed
    }
  } else if (!input.worksiteId) errors.worksiteId = "Elige la faena."
  else {
    const row = catalogs.worksites.find((item) => item.id === input.worksiteId)
    const keeping = !!row && row.id === options.keepWorksiteId
    if (!row || (!row.isActive && !keeping)) errors.worksiteId = "Esa faena no existe o está inactiva."
    else { worksiteId = row.id; worksiteName = row.name }
  }

  // Unidad de medida del equipo tras guardar (decisión del usuario, 2026-11-26; reglas en `equipment-unit.ts`).
  // Alta: la que se eligió (`km` u `h`) o, si no se eligió ninguna, la de su tipo. Edición sin cambio de tipo: la que
  // ya tiene; nunca cambia sola ni se elige aquí. Cambio de tipo: si el tipo nuevo mide como el anterior no se mueve;
  // si mide distinto, la del tipo nuevo, salvo que el equipo esté fijado a su unidad (registros, pauta o preventiva
  // declarada): entonces no cambia.
  let chosenUnit: MantUnit | null = null
  if (!current && input.unit) {
    chosenUnit = parseMaintenanceUnit(input.unit)
    if (!chosenUnit) errors.unit = "Elige la unidad de mantención: kilómetros u horas."
  }
  let unit: MantUnit | null = null
  let planUnit: MantUnit | null = null
  if (type) {
    const typeUnit = type.unit
    if (!current) {
      unit = chosenUnit ?? typeUnit
      planUnit = unit
    } else if (type.id === current.equipmentTypeId || catalogs.types.find((item) => item.id === current.equipmentTypeId)?.unit === typeUnit) {
      unit = current.unit
      planUnit = unit
    } else {
      const fixed = current.recordCount > 0 || current.scheduleId !== null || !!current.fields.priorPreventiveDate
      unit = fixed ? current.unit : typeUnit
      if (fixed && typeUnit !== current.unit) {
        if (current.recordCount > 0) errors.equipmentTypeId = "No se puede cambiar a otra unidad: el equipo ya tiene registros."
        // Con pauta, la pauta se valida contra la unidad del tipo nuevo (abajo) y el aviso dice dónde quitarla.
        else if (current.scheduleId === null) errors.equipmentTypeId = `Tiene una preventiva declarada en ${unitName(current.unit)}: bórrala antes de cambiar a un tipo de otra unidad.`
      }
      // Con cambio de tipo, la pauta se compara con la unidad que tendría el tipo nuevo.
      planUnit = typeUnit
    }
  }
  // Cambio de unidad: la lectura inicial guardada está en la unidad vieja y no vale en la nueva (EQ-8). El padrón no
  // pide una lectura nueva, así que se borra (queda en el historial del equipo) y «Editar mantención» la vuelve a escribir.
  const unitChanged = current !== null && unit !== null && unit !== current.unit
  const planInput = unitChanged ? { ...input, initialReading: null, initialReadingDate: null } : input
  const plan = resolveEquipmentPlan(catalogs.schedules, planInput, planUnit, current, {
    today, ignoreLockedInitialReading: options.ignoreLockedInitialReading,
  })
  Object.assign(errors, plan.errors)
  notices.push(...plan.notices)
  const { schedule, initialReading, initialReadingDate } = plan.value

  // Identidad: código único normalizado (D3) y patente única (regla 16).
  const selfId = current?.vehicleId ?? null
  const others = catalogs.identities.filter((item) => item.id !== selfId)
  const codeHits = code ? others.filter((item) => item.code !== null && normalizeCode(item.code) === code) : []
  const plateText = plateResult.ok ? plateResult.plate : ""
  const plateHits = plateResult.ok ? others.filter((item) => plateKey(item.plate) === plateText) : []
  let incorporate: VehicleIdentity | null = null
  if (selfId) {
    if (codeHits.length) errors.code = `Ya existe un equipo con el código ${code}.`
    if (plateHits.length) errors.plate = `La patente ${plateText} ya está en el equipo ${identityLabel(plateHits[0]!)}.`
  } else {
    if (codeHits.length > 1) errors.code = `El código ${code} está repetido en la flota: corrígelo en Vehículos antes de agregarlo.`
    if (plateHits.length > 1) errors.plate = `La patente ${plateText} está repetida en la flota: corrígela en Vehículos antes de agregarla.`
    const candidate = codeHits[0] ?? plateHits[0] ?? null
    if (candidate) {
      if (candidate.hasProfile) {
        if (codeHits.length) errors.code = `Ya existe un equipo con el código ${code}.`
        else errors.plate = `La patente ${plateText} ya está en el equipo ${identityLabel(candidate)}.`
      } else if (!candidate.isActive) {
        errors.code = `El vehículo ${identityLabel(candidate)} está inactivo en la flota: reactívalo en Vehículos antes de agregarlo a la mantención.`
      } else incorporate = candidate
      // Si el código apunta a un vehículo y la patente a otro, no hay a quién incorporar.
      const stray = plateHits.filter((item) => item.id !== candidate.id)
      if (stray.length) errors.plate = `La patente ${plateText} ya está en el equipo ${identityLabel(stray[0]!)}.`
    }
  }

  if (Object.keys(errors).length > 0 || !plateResult.ok || !type || !brand || !unit) return { ok: false, fieldErrors: errors }

  if (!worksiteId) {
    if (!options.createWorksite) worksiteName = newWorksiteName
    else {
      const created = await options.createWorksite(newWorksiteName ?? "")
      worksiteId = created.id
      worksiteName = created.name
      if (!catalogs.worksites.some((item) => item.id === created.id)) catalogs.worksites.push({ id: created.id, name: created.name, isActive: true })
    }
  }

  const value: ResolvedEquipment = {
    code,
    plate: plateResult.plate,
    noPlate: plateResult.noPlate,
    type,
    unit,
    brand,
    model: model || null,
    year: input.year,
    worksite: { id: worksiteId, name: worksiteName ?? "" },
    schedule,
    initialReading,
    initialReadingDate,
    fields: {
      code,
      plate: plateResult.plate,
      noPlate: plateResult.noPlate,
      type: type.name,
      unit: unitName(unit),
      brand: brand.name,
      model: model || null,
      year: input.year,
      worksite: worksiteName ?? "",
      schedule: schedule?.name ?? null,
      initialReading,
      initialReadingDate,
    },
  }
  return { ok: true, value, incorporate, notices }
}

/**
 * «La faena X está inactiva», con la activa que probablemente la reemplazó si
 * hay exactamente una que empieza con la misma palabra (las faenas se
 * unificaron el 2026-11; la planilla real traía los nombres antiguos).
 */
function inactiveWorksiteMessage(name: string, all: EquipmentCatalogs["worksites"]): string {
  const first = nameKey(name).split(" ")[0] ?? ""
  const candidates = first.length >= 3 ? all.filter((item) => item.isActive && nameKey(item.name).split(" ")[0] === first) : []
  return candidates.length === 1
    ? `La faena «${name}» está inactiva. ¿Es «${candidates[0]!.name}»? Escribe esa.`
    : `La faena «${name}» existe pero está inactiva.`
}
