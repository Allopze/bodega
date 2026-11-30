/** Plan de la importación: valida cada fila en orden y arma el resumen. */

import { type Tx } from "@/db"
import { cleanName, nameKey, normalizeCode } from "@/lib/mantencion/normalize"
import { isWorksiteInScope } from "../access"
import { diffEquipmentFields, summarizeChanges } from "../equipment-history"
import { findIdentityByCode, resolveEquipment } from "../equipment-resolve"
import { type RawImportRow } from "./parse"
import { SIN_PATENTE, findIdentityByPlate, fleetConflicts, inputFromRow } from "./row"
import { type ImportRowKind, type ImportSummary, type PlanContext, type PlanItem } from "./types"

/** Nombres que significan «no sé dónde está»: nunca se crean como faena. */
const PLACEHOLDER_WORKSITES = new Set(["sin ubicacion", "sin faena", "sin asignar", "por asignar", "no aplica"])

/** Id provisorio de una marca nueva en la vista previa (nunca se escribe). */
const PENDING_BRAND = "nueva-marca:"

export async function planImport(client: Pick<Tx, "select">, rows: RawImportRow[], context: PlanContext): Promise<PlanItem[]> {
  const { catalogs, currents } = context
  const plan: PlanItem[] = []
  const seen = new Map<string, number>()
  const fail = (raw: RawImportRow, messages: string[]): PlanItem => ({
    kind: "error", result: { row: raw.row, code: normalizeCode(raw.code), kind: "error", label: "", messages },
  })

  for (const original of rows) {
    const raw = { ...original }
    const code = normalizeCode(raw.code)
    if (!code) { plan.push(fail(raw, ["Falta el código del equipo."])); continue }
    const firstRow = seen.get(code)
    if (firstRow) { plan.push(fail(raw, [`El código ${code} ya aparece en la fila ${firstRow} de la planilla.`])); continue }
    seen.set(code, raw.row)

    const identity = findIdentityByCode(catalogs.identities, code)
    // Un vehículo de la flota se reconoce por código o, si el código es nuevo, por patente.
    const byPlate = !identity && raw.plate && nameKey(raw.plate) !== SIN_PATENTE ? findIdentityByPlate(catalogs.identities, raw.plate) : null
    if (byPlate?.code && normalizeCode(byPlate.code) !== code) {
      plan.push(fail(raw, [`La patente ${byPlate.plate} es del equipo ${byPlate.code} en la flota: usa ese código en la fila.`]))
      continue
    }
    const existing = identity ?? byPlate
    // Sólo cuenta como «de la flota» un vehículo guardado (las altas de este mismo archivo no tienen faena todavía).
    const fleet = existing?.worksiteId ? existing : null
    const current = identity?.hasProfile ? currents.get(identity.id) ?? null : null
    if (current && !current.active) {
      plan.push(fail(raw, [`El equipo ${code} está dado de baja: reactívalo desde su ficha antes de actualizarlo.`]))
      continue
    }
    // «Sin ubicación» y similares: en un vehículo que ya existe es como dejarla en blanco; en uno nuevo, falta la faena.
    if (raw.worksite && PLACEHOLDER_WORKSITES.has(nameKey(raw.worksite))) {
      if (fleet || current) raw.worksite = ""
      else { plan.push(fail(raw, [`«${raw.worksite}» no es una faena: escribe la faena real del equipo.`])); continue }
    }
    // Tipos sin odómetro ni horómetro (carros, bateas, camas bajas): no llevan pauta. Aviso, no error.
    const typeRow = fleet?.equipmentTypeId
      ? catalogs.types.find((item) => item.id === fleet.equipmentTypeId)
      : (raw.type ? catalogs.types.find((item) => nameKey(item.name) === nameKey(raw.type)) : undefined)
    if (typeRow && !typeRow.unit && !current) {
      plan.push({ kind: "skipped", result: {
        row: raw.row, code, kind: "skipped", label: typeRow.name,
        messages: [`No aplica: «${typeRow.name}» no se mide en kilómetros ni en horas, así que no lleva pauta de mantención. Sus vencimientos se ven en Flota.`],
      } })
      continue
    }
    if (fleet) {
      // Alcance de ORIGEN: la faena que el vehículo tiene hoy (auditoría I-1/I-2).
      if (!isWorksiteInScope(context.scope, fleet.worksiteId)) {
        plan.push(fail(raw, ["Ese equipo es de una faena que no administras: no puedes importarlo."]))
        continue
      }
      const conflicts = fleetConflicts(raw, code, fleet, catalogs)
      if (conflicts.length) { plan.push(fail(raw, conflicts)); continue }
    }
    // Marca que no está en la lista: se anuncia, se crea o es error según el modo (B2).
    const brandText = raw.brand || current?.fields.brand || ""
    if (brandText && cleanName(brandText).length < 2) { plan.push(fail(raw, [`La marca «${brandText}» es demasiado corta.`])); continue }
    if (brandText && context.newBrands !== "forbid" && !catalogs.brands.some((item) => item.isActive && nameKey(item.name) === nameKey(brandText))) {
      const inactive = catalogs.brands.find((item) => nameKey(item.name) === nameKey(brandText))
      if (inactive) { plan.push(fail(raw, [`La marca «${inactive.name}» está desactivada. Actívala en Mantención › Catálogos.`])); continue }
      if (context.newBrands === "create" && context.createBrand) {
        const created = await context.createBrand(cleanName(brandText))
        catalogs.brands.push({ id: created.id, name: created.name, isActive: true })
      } else {
        catalogs.brands.push({ id: `${PENDING_BRAND}${nameKey(brandText)}`, name: cleanName(brandText), isActive: true })
      }
    }
    const { input, pre } = inputFromRow(raw, current, fleet, catalogs)
    const hasPre = Object.keys(pre).length > 0
    // Con errores de lectura de la fila no se crea la faena nueva: la fila no se va a importar.
    const resolved = await resolveEquipment(client, input, {
      current, catalogs, keepWorksiteId: fleet?.worksiteId ?? null, ignoreLockedInitialReading: true,
      createWorksite: hasPre || context.newWorksites !== "create" ? undefined : context.createWorksite,
    })
    if (!resolved.ok) {
      plan.push(fail(raw, Object.values({ ...resolved.fieldErrors, ...pre })))
      continue
    }
    if (hasPre) { plan.push(fail(raw, Object.values(pre))); continue }

    const value = resolved.value
    const notices = resolved.notices.length ? resolved.notices : undefined
    if (value.worksite.id === null && context.scope === "all" && context.newWorksites === "forbid") {
      plan.push(fail(raw, [`La faena «${value.worksite.name}» no existe: marca «Crear estas faenas» o corrige el nombre.`]))
      continue
    }
    // La faena de la fila (o la que se crearía) tiene que caer en el alcance de quien importa.
    if (!isWorksiteInScope(context.scope, value.worksite.id)) {
      plan.push(fail(raw, [value.worksite.id
        ? "Ese equipo es de una faena que no administras: no puedes importarlo."
        : "Esa faena no existe y no puedes crearla: no administras esa faena."]))
      continue
    }
    // El vehículo que `resolveEquipment` decidió incorporar puede no ser el que se emparejó
    // antes (p. ej. «Sin patente»: la patente pasa a ser el código y choca con otro de la
    // flota). Se le aplican las mismas reglas: alcance de origen y datos de flota fijos.
    const target = resolved.incorporate
    if (target && target.id !== fleet?.id && target.worksiteId) {
      if (!isWorksiteInScope(context.scope, target.worksiteId)) {
        plan.push(fail(raw, ["Ese equipo es de una faena que no administras: no puedes importarlo."]))
        continue
      }
      const moved = value.worksite.id !== target.worksiteId || value.type.id !== target.equipmentTypeId
      const recoded = !!target.code && normalizeCode(target.code) !== code
      if (moved || recoded) {
        plan.push(fail(raw, [`La patente ${target.plate} ya es del equipo ${target.code ?? target.plate} en la flota: usa su código, su faena y su tipo, o corrige la fila.`]))
        continue
      }
    }
    const label = [value.type.name, value.brand.name, value.worksite.name].filter(Boolean).join(" · ")
    if (!current) {
      const incorporate = resolved.incorporate
      if (incorporate) Object.assign(incorporate, { code: value.code, plate: value.plate, hasProfile: true })
      else {
        catalogs.identities.push({
          id: `import-fila-${raw.row}`, code: value.code, plate: value.plate, isActive: true, hasProfile: true,
          worksiteId: null, equipmentTypeId: null,
        })
      }
      plan.push({
        kind: incorporate ? "incorporate" : "create", resolved: value, incorporate,
        result: { row: raw.row, code, kind: incorporate ? "incorporate" : "create", label, messages: [], notices, unit: value.unit },
      })
      continue
    }
    const changes = diffEquipmentFields(current.fields, value.fields)
    if (identity) Object.assign(identity, { code: value.code, plate: value.plate })
    const entries = Object.entries(changes)
    if (entries.length === 0) {
      plan.push({ kind: "unchanged", result: { row: raw.row, code, kind: "unchanged", label, messages: [], notices, unit: value.unit } })
    } else {
      plan.push({
        kind: "update", resolved: value, current,
        result: { row: raw.row, code, kind: "update", label, messages: entries.map(([field, change]) => summarizeChanges({ [field]: change })), notices, unit: value.unit },
      })
    }
  }
  return plan
}

export function summarize(plan: PlanItem[]): ImportSummary {
  const count = (kind: ImportRowKind) => plan.filter((item) => item.kind === kind).length
  const newWorksites = new Map<string, string>()
  const newBrands = new Map<string, string>()
  for (const item of plan) {
    if (!("resolved" in item)) continue
    if (item.resolved.worksite.id === null) newWorksites.set(nameKey(item.resolved.worksite.name), item.resolved.worksite.name)
    if (item.resolved.brand.id.startsWith(PENDING_BRAND)) newBrands.set(nameKey(item.resolved.brand.name), item.resolved.brand.name)
  }
  return {
    total: plan.length, created: count("create"), incorporated: count("incorporate"), updated: count("update"),
    unchanged: count("unchanged"), skipped: count("skipped"), errors: count("error"),
    newWorksites: [...newWorksites.values()], newBrands: [...newBrands.values()],
  }
}
