import { and, asc, eq, isNull, sql } from "drizzle-orm"
import type { DB, Tx } from "@/db"
import {
  auditLog, fuelEquipmentTypes, fuelVehicles, mantBrands, mantEquipmentProfiles, mantScheduleBrandRules, mantScheduleGroups, mantScheduleIntervals,
  mantScheduleItemIntervals, mantScheduleItems, mantSchedules, users, worksites,
} from "@/db/schema"
import { recordAudit } from "@/lib/audit"
import { nanoid } from "@/lib/id"
import { equipmentCodeKey } from "@/lib/mantencion/equipment-identity"
import { effectiveMaintenanceUnit } from "@/lib/mantencion/equipment-unit"
import {
  MANT_EQUIPMENT_FEATURE_LABELS, MANT_EQUIPMENT_FEATURES, mantEquipmentFeatureLabels, type MantEquipmentFeature,
} from "@/lib/mantencion/features"
import { formatNumber, unitName } from "@/lib/mantencion/format"
import { nameKey } from "@/lib/mantencion/normalize"
import { serviceOfPoint } from "@/lib/mantencion/schedule"
import type { MantScheduleSnapshot, MantUnit } from "@/lib/mantencion/types"
import { formatDate } from "@/lib/utils"
import { setEquipmentFeaturesTx } from "../equipment/features"
import { type MantActor, writeEquipmentHistory, EQUIPMENT_FIELD_LABELS } from "../equipment-history"
import { setEquipmentUnit } from "../equipment-unit-change"
import { OLD_PAUTAS } from "../pautas-preventivas/reassign"
import { PREVENTIVE_PAUTAS } from "../pautas-preventivas/seed"
import { assignEquipmentTx } from "../schedule-assign"
import { buildScheduleSnapshot, getScheduleSnapshot, publishScheduleVersion } from "../schedule-versions"
import { deleteSchedule } from "../schedules"
import type {
  MatricesAsignacionInforme, MatricesCaracteristicaInforme, MatricesConservada, MatricesFilaInforme, MatricesInforme, MatricesOmitido,
  MatricesPautaEstado, MatricesPautaInforme, MatricesReanclajeInforme, MatricesUnidadInforme,
} from "./apply-report"
import { MATRIX_PAUTAS, PAUTA_NAMES, type MatrixPautaItemSpec, type MatrixPautaSpec } from "./specs"

/**
 * Carga de las matrices de mantención aprobadas el 2026-12-02 (`docs/mantencion/matrices-2026-12/PLAN.md`, §4). Es una sola
 * transacción con candado de asesor (`mant-matrices-2026-12`) y candado de tabla sobre `mant_equipment_profiles` y `mant_schedules`,
 * en el orden del plan:
 *
 *  1. Pautas: crea y publica (versión 1) las 10 de `MATRIX_PAUTAS`. La comparación es contra la VERSIÓN PUBLICADA. Si lo publicado no
 *     es la matriz, la pauta queda «distinta»; si lo publicado sí lo es pero el borrador vivo tiene cambios sin publicar, queda
 *     «borrador sin publicar». Ninguna de las dos recibe equipos ni re-anclajes, y no se toca.
 *  2. Unidades: las decisiones del usuario (`UNIT_DECISIONS`), con `setEquipmentUnit`, que lleva la pauta de la unidad nueva.
 *  3. Asignación por tipo (slug de `fuel_equipment_types`), con `assignEquipmentTx` (una llamada por pauta, en orden fijo).
 *  4. Características iniciales, con `setEquipmentFeaturesTx`: se suman a las que ya tiene, nunca se borran.
 *  5. Re-anclaje de las preventivas declaradas: el hito se conserva y el servicio sale de la versión publicada de la pauta nueva.
 *  6. Retiro: SOLO las pautas de `REPLACED_KEYS` que quedan sin equipos (`deleteSchedule`). Cualquier otra pauta viva que no es de las
 *     matrices se conserva y se informa como «no prevista».
 *
 * Reglas (AGENTS y el encargo): nunca se sobrescribe lo que ya tiene un equipo por decisión de alguien (una pauta personalizada no
 * se cambia y se informa); nunca se libera a un equipo de una pauta sin que la lista lo diga; cada equipo examinado queda en el
 * informe con su acción o su motivo; una diferencia inesperada entre el plan y el estado aborta la carga entera (la transacción se
 * deshace) diciendo qué equipo y por qué. La simulación (`dryRun`) corre lo mismo y se revierte con un rollback explícito. Una
 * aplicación con cambios deja una fila `mant_schedule_matrices` en la bitácora: una segunda aplicación exige `force`.
 *
 * Idempotente: la segunda corrida no escribe nada (la prueba PGlite fija que la base queda igual).
 */

type Reader = Pick<Tx, "select">

const LOCK_KEY = "mant-matrices-2026-12"
export const MATRICES_ORIGIN = "Matrices de mantención aprobadas 2026-12"
export const MATRICES_UNIT_REASON = "Unidad según matrices de mantención aprobadas 2026-12"
export const MATRICES_REANCHOR_REASON = "Re-anclaje por cambio de ciclo (matrices 2026-12)"
export const MATRICES_FEATURES_REASON = "Características según las planillas de matrices de mantención 2026-12"
const ENTITY_ID = "matrices-2026-12"
const ENTITY_LABEL = "Matrices de mantención 2026-12"

/** Lectura inicial en la unidad nueva, tomada de una planilla del repositorio (con su fuente, para el informe y la historia). */
export interface UnitDecisionReading { value: number; date: string; source: string }

/**
 * Decisión 1 del usuario (2026-12-02): mandan las unidades de la matriz, salvo KA-127, KA-135 y KA-137, que siguen en km
 * (decisión del usuario del mismo día: todas sus lecturas —Copec, GPS y formularios— son km y la matriz había «asumido»
 * horas). Las lecturas iniciales en horas salen de las planillas: el formulario de mantención de Cholguán (KA-128) y el
 * reporte diario en papel de Santa Fe (KPL-133 y KPL-134, serie 6.602 → 6.638 y 1.532 → 1.552 del 2 al 9-11).
 */
export const UNIT_DECISIONS: ReadonlyArray<{ code: string; unit: MantUnit; initialReading?: UnitDecisionReading }> = [
  { code: "KA-128", unit: "h", initialReading: { value: 2986, date: "2026-11-23", source: "formulario de mantención de Cholguán" } },
  { code: "KA-136", unit: "h" },
  { code: "KPL-133", unit: "h", initialReading: { value: 6638, date: "2026-11-09", source: "reporte diario en papel de Santa Fe" } },
  { code: "KPL-134", unit: "h", initialReading: { value: 1552, date: "2026-11-09", source: "reporte diario en papel de Santa Fe" } },
  { code: "KCH-130", unit: "km" }, { code: "KCH-132", unit: "km" },
]

/**
 * Características iniciales, solo con lo que dicen las planillas (PLAN §4, paso 4). Lista por código, sin ambigüedad de tipo.
 * Ampliada el 2026-12-02 con lo confirmado en los consolidados de mantención e inspección del repositorio:
 * - ampliroll: trabajos hechos al equipo («se solda equipo ampliroll», «rodillos de ampliroll», «cilindro ampliroll») o
 *   hallazgos en la sección «Sistema ampliroll» de la inspección diaria;
 * - gas: TCM FG30T3C con cambio de bujías en su cronograma, «soporte GLP», «sistema de gas en el carburador», distribuidor;
 * - remolques: las inspecciones diarias de Biodiversa registran el tracto con su batea y el camión con su carro, y las
 *   mantenciones de los tractos nombran su batea. Todas las bateas de la planilla son semirremolques con volteo; los carros
 *   de Biodiversa son acoplados base contenedor; el tipo de los demás carros no se sabe (sólo acoplado).
 */
const AMPLIROLL_CODES = [
  "KA-91", "KA-108", "KA-125", "KA-138", "KA-63", "KA-120", "KA-119", "KA-121",
  "KA-107", "KA-110", "KA-112", "KA-122", "KA-123", "KA-124", "KA-136", "KA-140",
  "KA-141", "KA-142", "KA-143", "KA-145", "KA-86", "KA-80", "KA-75", "KA-13",
  // Muy probables (decisión del usuario, 2026-12-02): Cholguán, equipo hidráulico con cajas, rodillos y gancho de caja.
  "KA-111", "KA-115", "KA-79", "KA-82", "KA-81", "KA-128", "KA-139",
]
const ALJIBE_CODES = ["KA-90", "KA-72"]
const RECOLECTOR_CODES = ["KA-59", "KR-22"]
const GAS_CODES = ["H-1", "H-2", "H-10", "H-13", "H-12", "H-14", "H-15", "H-16"]
/** Tractos que arrastran batea (semirremolque con volteo). */
const BATEA_CODES = ["KCH-92", "KCH-119", "KCH-126", "KCH-129", "KCH-130", "KCH-131", "KCH-132", "KCH-133", "KCH-134", "KCH-135", "KCH-136"]
/** Camiones que arrastran un carro acoplado base contenedor (KRR-010 a KRR-013, Biodiversa). */
const CARRO_CONTENEDOR_CODES = ["KA-136", "KA-140", "KA-141", "KA-142", "KA-143"]
/** Camiones que arrastran un carro acoplado de tipo no informado. */
const CARRO_CODES = ["KA-80", "KA-128", "KA-134"]
/** GR-09 (M322D) rueda, además de los tipos cargador, minicargador, retroexcavadora y tractor. */
const RUEDAS_CODES = ["GR-09"]
const LISTED_CODES: ReadonlyArray<{ code: string; label: string }> = [
  ...UNIT_DECISIONS.map(({ code }) => ({ code, label: "decisión de unidad" })),
  ...AMPLIROLL_CODES.map((code) => ({ code, label: "ampliroll" })),
  ...ALJIBE_CODES.map((code) => ({ code, label: "aljibe" })),
  ...RECOLECTOR_CODES.map((code) => ({ code, label: "recolector" })),
  ...GAS_CODES.map((code) => ({ code, label: "gas" })),
  ...BATEA_CODES.map((code) => ({ code, label: "remolque batea" })),
  ...CARRO_CONTENEDOR_CODES.map((code) => ({ code, label: "remolque carro base contenedor" })),
  ...CARRO_CODES.map((code) => ({ code, label: "remolque carro" })),
  ...RUEDAS_CODES.map((code) => ({ code, label: "ruedas" })),
]

const REMOLQUE_FEATURES: readonly MantEquipmentFeature[] = ["remolque_batea", "remolque_carro", "semirremolque", "acoplado", "volteo", "contenedor", "forestal"]
const AMPLIROLL_FAMILY: readonly MantEquipmentFeature[] = ["ampliroll", "aljibe", "recolector"]
const COMBUSTIBLE: readonly MantEquipmentFeature[] = ["gas", "diesel"]

/**
 * Tipos de `fuel_equipment_types` por su SLUG estable (el de las migraciones 0043/0359 y el del seed de Mantención), no por el
 * nombre que el usuario puede renombrar. «Grúa» (`grua`) y «Camión 3/4» (`camion_3_4`) no están aquí: no tienen matriz.
 */
const TYPE_TARGET_SLUG: Record<string, string> = {
  cargador: PAUTA_NAMES.cargador,
  minicargador: PAUTA_NAMES.minicargador,
  excavadora: PAUTA_NAMES.excavadora,
  bulldozer: PAUTA_NAMES.bulldozer,
  retroexcavadora: PAUTA_NAMES.retroexcavadora,
  tractor: PAUTA_NAMES.tractorAgricola,
  grua_horquilla: PAUTA_NAMES.gruaHorquilla,
}
/** Camiones y tractocamiones: los dos tipos que llevan la pauta de camiones y tractos. */
const TRUCK_SLUGS: ReadonlySet<string> = new Set(["camion", "tracto"])

const MATRIX_KEYS = new Set(MATRIX_PAUTAS.map((spec) => nameKey(spec.name)))
/**
 * Pautas que las matrices reemplazan: sus equipos pasan a la pauta de su tipo, y SOLO estas pautas se retiran (cuando quedan sin
 * equipos). Son las tres de los formularios (PREVENTIVE_PAUTAS) más los nombres legados de OLD_PAUTAS. Cualquier otra pauta viva
 * que no sea de las matrices se conserva y se informa como «no prevista».
 */
const REPLACED_KEYS = new Set([...PREVENTIVE_PAUTAS.map((spec) => spec.name), ...OLD_PAUTAS].map((name) => nameKey(name)))
const BRAND_NAMES = [...new Set(MATRIX_PAUTAS.flatMap((spec) => spec.brandNotes.map((note) => note.brand)))].sort()

const isTruck = (typeSlug: string) => TRUCK_SLUGS.has(typeSlug)
const hasMatrix = (typeSlug: string) => isTruck(typeSlug) || Boolean(TYPE_TARGET_SLUG[typeSlug])
const movable = (key: string) => MATRIX_KEYS.has(key) || REPLACED_KEYS.has(key)
const unitText = (unit: MantUnit | null) => (unit ? unitName(unit) : "sin unidad")

/** Equipo de la flota, con lo que la carga necesita para decidir. `unit` y `scheduleName` son HOY (antes de cargar). */
interface Universe {
  vehicleId: string
  code: string
  key: string
  type: string
  /** Slug estable del tipo (`fuel_equipment_types.slug`): es lo que decide la pauta, no el nombre. */
  typeSlug: string
  /** Faena del equipo: la auditoría del re-anclaje la lleva (como la de unidad y características). */
  worksiteId: string
  active: boolean
  /** Tiene ficha de Mantención (perfil). */
  profile: boolean
  unit: MantUnit | null
  scheduleName: string | null
  features: MantEquipmentFeature[]
  initialReading: number | null
  initialReadingDate: string | null
  priorDate: string | null
  priorMilestone: number | null
  priorInterval: number | null
}

interface PlanPauta {
  spec: MatrixPautaSpec
  key: string
  estado: MatricesPautaEstado
  liveId: string | null
  liveVersion: number
  diferencias: string[]
}

interface PlanUnit {
  eq: Universe
  unit: MantUnit
  targetKey: string
  prior: string | null
  lost: { valor: number; fecha: string | null } | null
  /** Lectura inicial en la unidad nueva, de la decisión. */
  initial: UnitDecisionReading | null
}

interface PlanAssign {
  targetKey: string
  keepIds: string[]
  addIds: string[]
}

interface PlanFeature {
  eq: Universe
  next: MantEquipmentFeature[]
}

interface PlanReanchor {
  eq: Universe
  targetKey: string
  milestone: number
  from: number
  to: number
}

interface PlanRetire {
  key: string
  name: string
  id: string
}

interface Plan {
  informe: MatricesInforme
  brandIds: Map<string, string>
  pautas: PlanPauta[]
  unidades: PlanUnit[]
  asignaciones: PlanAssign[]
  caracteristicas: PlanFeature[]
  reanclajes: PlanReanchor[]
  retiros: PlanRetire[]
}

/** Regla de asignación: la pauta de su tipo, o por qué no se le puede dar ninguna con la unidad que tiene. */
type Rule = { pauta: string } | { skip: string } | null

function ruleFor(u: Universe, unit: MantUnit): Rule {
  if (isTruck(u.typeSlug)) {
    if (u.key.startsWith("KPL")) {
      return unit === "h" ? { pauta: PAUTA_NAMES.pluma } : { skip: "un KPL se mide en horas: su pauta es la de camión pluma (horas)" }
    }
    return { pauta: unit === "km" ? PAUTA_NAMES.camionesKm : PAUTA_NAMES.camionesHoras }
  }
  const pauta = TYPE_TARGET_SLUG[u.typeSlug]
  if (!pauta) return null
  return unit === "h" ? { pauta } : { skip: `se mide en kilómetros y su pauta («${pauta}») se mide en horas` }
}

/** Características que la planilla le da al equipo, según su tipo y su código. */
function featuresFor(u: Universe): MantEquipmentFeature[] {
  const set = new Set<MantEquipmentFeature>()
  const listed = (codes: readonly string[]) => codes.some((code) => equipmentCodeKey(code) === u.key)
  if (u.typeSlug === "tracto") set.add("tracto")
  if (u.key.startsWith("KPL")) set.add("pluma")
  if (listed(AMPLIROLL_CODES)) set.add("ampliroll")
  if (listed(ALJIBE_CODES)) set.add("aljibe")
  if (listed(RECOLECTOR_CODES)) set.add("recolector")
  if (listed(GAS_CODES)) set.add("gas")
  if (listed(BATEA_CODES)) for (const feature of ["remolque_batea", "semirremolque", "volteo"] as const) set.add(feature)
  if (listed(CARRO_CONTENEDOR_CODES)) for (const feature of ["remolque_carro", "acoplado", "contenedor"] as const) set.add(feature)
  if (listed(CARRO_CODES)) for (const feature of ["remolque_carro", "acoplado"] as const) set.add(feature)
  const gr09 = listed(RUEDAS_CODES)
  if (["cargador", "minicargador", "retroexcavadora", "tractor"].includes(u.typeSlug) || gr09) set.add("ruedas")
  if ((u.typeSlug === "excavadora" && !gr09) || u.typeSlug === "bulldozer") set.add("orugas")
  return MANT_EQUIPMENT_FEATURES.filter((feature) => set.has(feature))
}

/** Marcas del catálogo por nombre. Si falta alguna, se detiene antes de escribir nada. */
async function loadBrandIds(client: Reader): Promise<Map<string, string>> {
  const rows = await client.select({ id: mantBrands.id, nameKey: mantBrands.nameKey }).from(mantBrands)
  const byKey = new Map(rows.map((row) => [row.nameKey, row.id]))
  const ids = new Map<string, string>()
  const missing: string[] = []
  for (const name of BRAND_NAMES) {
    const id = byKey.get(nameKey(name))
    if (id) ids.set(name, id)
    else missing.push(name)
  }
  if (missing.length > 0) {
    throw new Error(`Faltan marcas en el catálogo de Mantención: ${missing.map((name) => `«${name}»`).join(", ")}. Créalas antes de aplicar las matrices; no se escribió nada.`)
  }
  return ids
}

async function loadUniverse(client: Reader): Promise<Universe[]> {
  const rows = await client
    .select({
      vehicleId: fuelVehicles.id,
      code: fuelVehicles.code,
      plate: fuelVehicles.plate,
      isActive: fuelVehicles.isActive,
      worksiteId: fuelVehicles.worksiteId,
      type: fuelEquipmentTypes.name,
      typeSlug: fuelEquipmentTypes.slug,
      meterType: fuelEquipmentTypes.defaultMeterType,
      profileVehicleId: mantEquipmentProfiles.vehicleId,
      profileUnit: mantEquipmentProfiles.unit,
      features: mantEquipmentProfiles.features,
      initialReading: mantEquipmentProfiles.initialReading,
      initialReadingDate: mantEquipmentProfiles.initialReadingDate,
      priorDate: mantEquipmentProfiles.priorPreventiveDate,
      priorMilestone: mantEquipmentProfiles.priorPreventiveMilestone,
      priorInterval: mantEquipmentProfiles.priorPreventiveInterval,
      scheduleName: mantSchedules.name,
    })
    .from(fuelVehicles)
    .innerJoin(fuelEquipmentTypes, eq(fuelEquipmentTypes.id, fuelVehicles.equipmentTypeId))
    .innerJoin(worksites, eq(worksites.id, fuelVehicles.worksiteId))
    .leftJoin(mantEquipmentProfiles, eq(mantEquipmentProfiles.vehicleId, fuelVehicles.id))
    .leftJoin(mantSchedules, and(eq(mantSchedules.id, mantEquipmentProfiles.scheduleId), isNull(mantSchedules.deletedAt)))
    .orderBy(asc(fuelVehicles.code), asc(fuelVehicles.plate))
  return rows.map((row) => {
    const code = row.code ?? row.plate
    return {
      vehicleId: row.vehicleId,
      code,
      key: equipmentCodeKey(code),
      type: row.type,
      typeSlug: row.typeSlug,
      worksiteId: row.worksiteId,
      active: row.isActive,
      profile: row.profileVehicleId !== null,
      unit: effectiveMaintenanceUnit(row.profileUnit ?? null, row.meterType),
      scheduleName: row.scheduleName ?? null,
      features: (row.features ?? []) as MantEquipmentFeature[],
      initialReading: row.initialReading ?? null,
      initialReadingDate: row.initialReadingDate ?? null,
      priorDate: row.priorDate ?? null,
      priorMilestone: row.priorMilestone ?? null,
      priorInterval: row.priorInterval ?? null,
    }
  })
}

function findByCode(universe: readonly Universe[], code: string): Universe[] {
  const key = equipmentCodeKey(code)
  return universe.filter((u) => u.key === key)
}

/**
 * Forma común de una pauta para comparar: la especificación de la matriz y un snapshot publicado se leen igual. La comparación con lo
 * publicado y la del borrador contra lo publicado usan el mismo código (`snapshotDifferences`).
 */
function specAsSnapshot(spec: MatrixPautaSpec, brandIds: ReadonlyMap<string, string>): MantScheduleSnapshot {
  return {
    id: "",
    name: spec.name,
    unit: spec.unit,
    version: 0,
    intervals: [...spec.intervals],
    cyclic: true,
    groups: spec.groups.map((group) => ({
      name: group.name,
      items: group.items.map((item) => ({
        key: item.key,
        name: item.name,
        applies: [...item.applies],
        ...(item.detail ? { detail: item.detail } : {}),
        ...(item.requires.length ? { requires: [...item.requires] } : {}),
      })),
    })),
    brandRules: spec.brandNotes.map((note) => ({
      itemKey: note.itemKey,
      brandId: brandIds.get(note.brand) ?? note.brand,
      value: "A",
      ...(note.note ? { note: note.note } : {}),
    })),
  }
}

/**
 * Diferencias de contenido entre dos versiones de una pauta (`actual` frente a `esperada`). Vacío = mismo contenido: una segunda
 * corrida lo ve igual. Se usa para la especificación contra lo PUBLICADO y para el borrador vivo contra lo publicado.
 */
function snapshotDifferences(expected: MantScheduleSnapshot, actual: MantScheduleSnapshot, brandNames: ReadonlyMap<string, string>): string[] {
  const out: string[] = []
  if (actual.unit !== expected.unit) out.push(`unidad ${actual.unit} (se esperaba ${expected.unit})`)
  if (!actual.cyclic) out.push("no es cíclica")
  if (actual.intervals.join(",") !== expected.intervals.join(",")) out.push(`hitos ${actual.intervals.join(", ")} (se esperaban ${expected.intervals.join(", ")})`)
  if (actual.groups.map((group) => group.name).join("|") !== expected.groups.map((group) => group.name).join("|")) out.push("sistemas distintos o en otro orden")
  const actualItems = actual.groups.flatMap((group) => group.items.map((item) => ({ ...item, group: group.name })))
  const expectedItems = expected.groups.flatMap((group) => group.items.map((item) => ({ ...item, group: group.name })))
  if (actualItems.map((item) => item.key).join(",") !== expectedItems.map((item) => item.key).join(",")) {
    out.push(`${actualItems.length} puntos activos (se esperaban ${expectedItems.length}, en el mismo orden)`)
  }
  const actualByKey = new Map(actualItems.map((item) => [item.key, item]))
  for (const wanted of expectedItems) {
    const item = actualByKey.get(wanted.key)
    if (!item) { out.push(`falta el punto ${wanted.key} «${wanted.name}»`); continue }
    if (item.name !== wanted.name) out.push(`${wanted.key}: nombre distinto`)
    if (item.group !== wanted.group) out.push(`${wanted.key}: sistema distinto`)
    if ((item.detail ?? null) !== (wanted.detail ?? null)) out.push(`${wanted.key}: detalle distinto`)
    if (JSON.stringify([...(item.requires ?? [])]) !== JSON.stringify([...(wanted.requires ?? [])])) out.push(`${wanted.key}: condición distinta`)
    if (JSON.stringify(item.applies) !== JSON.stringify(wanted.applies)) out.push(`${wanted.key}: hitos en que aplica distintos`)
  }
  const wantedKeys = new Set(expectedItems.map((item) => item.key))
  for (const item of actualItems) if (!wantedKeys.has(item.key)) out.push(`punto extra ${item.key} «${item.name}»`)
  const rulesOf = (snapshot: MantScheduleSnapshot) => snapshot.brandRules
    .map((rule) => `${rule.itemKey}|${brandNames.get(rule.brandId) ?? rule.brandId}|${rule.value}|${rule.note ?? ""}`).sort()
  if (rulesOf(actual).join("\n") !== rulesOf(expected).join("\n")) {
    out.push(`reglas por marca distintas (${actual.brandRules.length} y ${expected.brandRules.length})`)
  }
  return out
}

/** Una pauta que no se puede asignar ni re-anclar: la matriz no le dio su contenido (está distinta o tiene un borrador sin publicar). */
const bloqueada = (pauta: PlanPauta) => pauta.estado === "distinta" || pauta.estado === "borrador_sin_publicar"
function motivoBloqueo(pauta: PlanPauta): string {
  return pauta.estado === "borrador_sin_publicar"
    ? `la pauta «${pauta.spec.name}» tiene un borrador sin publicar`
    : `la pauta «${pauta.spec.name}» tiene contenido distinto`
}

/** Fila del informe por equipo: acciones (cambia), motivos y si quedó omitido (requiere decisión de jefatura). */
interface RowState { codigo: string; tipo: string; acciones: string[]; motivos: string[]; omitido: boolean }

class Rows {
  private readonly byId = new Map<string, RowState>()
  private readonly extra: MatricesFilaInforme[] = []

  of(u: Universe): RowState {
    let row = this.byId.get(u.vehicleId)
    if (!row) {
      row = { codigo: u.code, tipo: u.type, acciones: [], motivos: [], omitido: false }
      this.byId.set(u.vehicleId, row)
    }
    return row
  }

  act(u: Universe, text: string): void { this.of(u).acciones.push(text) }
  note(u: Universe, motivo: string): void { this.push(u, motivo, false) }
  omit(u: Universe, motivo: string): void { this.push(u, motivo, true) }
  private push(u: Universe, motivo: string, omitted: boolean): void {
    const row = this.of(u)
    if (omitted) row.omitido = true
    if (!row.motivos.includes(motivo)) row.motivos.push(motivo)
  }
  /** Código que no está en la flota: va al informe igual, como omitido. */
  missing(codigo: string, motivo: string): void {
    this.extra.push({ codigo, tipo: "—", estado: "omitido", acciones: [], motivo })
  }

  /** Un pendiente de jefatura manda sobre el estado: un equipo que cambia algo y deja otra decisión pendiente sale «omitido». */
  list(): MatricesFilaInforme[] {
    const rows: MatricesFilaInforme[] = [...this.byId.values()].map((row) => ({
      codigo: row.codigo,
      tipo: row.tipo,
      estado: row.omitido ? "omitido" : row.acciones.length > 0 ? "cambia" : "sin_cambio",
      acciones: row.acciones,
      motivo: row.motivos.length > 0 ? row.motivos.join(" · ") : null,
    }))
    return [...rows, ...this.extra].sort((a, b) => a.codigo.localeCompare(b.codigo, "es", { numeric: true }))
  }
}

/**
 * Plan completo, sin escribir. Usa el mismo código para el plan (con `client` normal) y para la carga (dentro de la transacción),
 * así que lo que el informe dice es lo que se ejecuta. La asignación se simula en el orden fijo de `MATRIX_PAUTAS`: cada llamada a
 * `assignEquipmentTx` recibe la lista completa que la pauta tendría en ese momento, y nunca libera a nadie.
 */
async function buildPlan(client: Reader, actorEmail: string): Promise<Plan> {
  const brandIds = await loadBrandIds(client)
  const brandNames = new Map([...brandIds].map(([name, id]) => [id, name]))
  const universe = await loadUniverse(client)
  const live = await client.select({ id: mantSchedules.id, name: mantSchedules.name, version: mantSchedules.version })
    .from(mantSchedules).where(isNull(mantSchedules.deletedAt))
  const liveByKey = new Map(live.map((row) => [nameKey(row.name), row]))
  const nameOf = (key: string): string => liveByKey.get(key)?.name ?? MATRIX_PAUTAS.find((spec) => nameKey(spec.name) === key)?.name ?? key

  // 1. Pautas.
  const pautas: PlanPauta[] = []
  for (const spec of MATRIX_PAUTAS) {
    const key = nameKey(spec.name)
    const existing = liveByKey.get(key)
    if (!existing) {
      pautas.push({ spec, key, estado: "creada", liveId: null, liveVersion: 1, diferencias: [] })
      continue
    }
    // Se compara contra la versión PUBLICADA (la que usan la app y los equipos), no contra el borrador vivo. Si el borrador difiere de
    // lo publicado, la pauta no recibe equipos hasta que jefatura lo publique.
    const published = await getScheduleSnapshot(existing.id, existing.version, client)
    if (!published) {
      pautas.push({ spec, key, estado: "distinta", liveId: existing.id, liveVersion: existing.version, diferencias: [`no tiene la versión ${existing.version} publicada: no se puede comparar`] })
      continue
    }
    const draft = await buildScheduleSnapshot(client, existing.id, existing.version)
    const diferencias = snapshotDifferences(specAsSnapshot(spec, brandIds), published, brandNames)
    const borrador = snapshotDifferences(published, draft, brandNames)
    if (diferencias.length > 0) {
      const extra = borrador.length > 0 ? [`además, el borrador vivo tiene cambios sin publicar (${borrador.length})`] : []
      pautas.push({ spec, key, estado: "distinta", liveId: existing.id, liveVersion: existing.version, diferencias: [...diferencias, ...extra] })
    } else if (borrador.length > 0) {
      pautas.push({ spec, key, estado: "borrador_sin_publicar", liveId: existing.id, liveVersion: existing.version, diferencias: borrador.map((item) => `borrador sin publicar: ${item}`) })
    } else {
      pautas.push({ spec, key, estado: "sin_cambios", liveId: existing.id, liveVersion: existing.version, diferencias: [] })
    }
  }
  const pautaByKey = new Map(pautas.map((pauta) => [pauta.key, pauta]))

  const rows = new Rows()
  const state = new Map<string, string | null>()
  const unitAfter = new Map<string, MantUnit | null>()
  for (const u of universe) {
    state.set(u.vehicleId, u.scheduleName ? nameKey(u.scheduleName) : null)
    unitAfter.set(u.vehicleId, u.unit)
  }

  // 2. Unidades.
  const unidades: PlanUnit[] = []
  const unidadesInforme: MatricesUnidadInforme[] = []
  const unidadesOmitidas: MatricesOmitido[] = []
  for (const decision of UNIT_DECISIONS) {
    const found = findByCode(universe, decision.code)
    const omit = (motivo: string) => {
      unidadesOmitidas.push({ codigo: decision.code, motivo })
      const [only] = found
      if (found.length === 1 && only) rows.omit(only, motivo)
      else rows.missing(decision.code, motivo)
    }
    if (found.length === 0) { omit("no existe en la flota"); continue }
    if (found.length > 1) { omit("hay más de un equipo con ese código"); continue }
    const u = found[0]!
    if (!u.active) { omit("dado de baja: su unidad no se cambia"); continue }
    if (!u.profile) { omit("sin ficha de Mantención: primero se incorpora al módulo"); continue }
    if (!isTruck(u.typeSlug)) { omit(`el tipo es «${u.type}», no camión: la decisión de unidades es para camiones`); continue }
    if (u.unit === decision.unit) {
      rows.note(u, `la unidad ya es ${unitName(decision.unit)}: no cambia`)
      continue
    }
    const rule = ruleFor(u, decision.unit)
    if (!rule || "skip" in rule) { omit(rule ? rule.skip : "sin pauta de matriz para su tipo"); continue }
    const targetKey = nameKey(rule.pauta)
    const target = pautaByKey.get(targetKey)!
    const prior = state.get(u.vehicleId) ?? null
    if (bloqueada(target)) { omit(`${motivoBloqueo(target)}: no se cambia la unidad`); continue }
    if (prior !== null && !movable(prior)) { omit(`tiene la pauta «${nameOf(prior)}», que no es de las anteriores: no se cambia la unidad`); continue }
    if (u.priorDate !== null) { omit("tiene una preventiva declarada anterior a la plataforma: cambiar la unidad la borraría; se cambia a mano"); continue }
    const lost = u.initialReading !== null ? { valor: u.initialReading, fecha: u.initialReadingDate } : null
    const initial = decision.initialReading ?? null
    unidades.push({ eq: u, unit: decision.unit, targetKey, prior, lost, initial })
    unitAfter.set(u.vehicleId, decision.unit)
    state.set(u.vehicleId, targetKey)
    rows.act(u, `Unidad de medida: ${unitText(u.unit)} → ${unitName(decision.unit)}`)
    rows.act(u, `Pauta: ${prior ? `«${nameOf(prior)}»` : "sin pauta"} → «${target.spec.name}»`)
    if (lost) rows.act(u, `Pierde la lectura inicial ${formatNumber(lost.valor)} ${u.unit ?? ""} (${lost.fecha ? formatDate(lost.fecha) : "sin fecha"})`)
    if (initial) rows.act(u, `Lectura inicial ${formatNumber(initial.value)} ${decision.unit} (${formatDate(initial.date)}, ${initial.source})`)
    unidadesInforme.push({
      codigo: u.code, de: unitText(u.unit), a: unitName(decision.unit), pauta: target.spec.name,
      lecturaInicialPerdida: lost ? { valor: lost.valor, fecha: lost.fecha } : null,
      lecturaInicialNueva: initial ? { valor: initial.value, fecha: initial.date, fuente: initial.source } : null,
    })
  }

  // 3. Asignación por tipo: en el orden de MATRIX_PAUTAS, con el estado que deja cada llamada.
  const asignaciones: PlanAssign[] = []
  const asignacionesInforme: MatricesAsignacionInforme[] = []
  for (const target of pautas) {
    const cands = universe.filter((u) => u.active && u.profile && unitAfter.get(u.vehicleId) === target.spec.unit)
    const keep: Universe[] = []
    const add: Array<{ u: Universe; prior: string | null }> = []
    const conservados: Array<{ u: Universe; motivo: string }> = []
    const omitidos: Array<{ u: Universe; motivo: string }> = []
    for (const u of cands) {
      const cur = state.get(u.vehicleId) ?? null
      const rule = ruleFor(u, target.spec.unit)
      const ruleKey = rule && "pauta" in rule ? nameKey(rule.pauta) : null
      if (cur === target.key) {
        keep.push(u)
        if (ruleKey === target.key && bloqueada(target)) conservados.push({ u, motivo: `${motivoBloqueo(target)}: se queda como está` })
        else if (rule === null) conservados.push({ u, motivo: `tipo «${u.type}» sin pauta de matriz: conserva «${target.spec.name}»` })
        else if ("skip" in rule) conservados.push({ u, motivo: rule.skip })
        continue
      }
      if (ruleKey !== target.key) continue
      if (bloqueada(target)) { omitidos.push({ u, motivo: `${motivoBloqueo(target)}: no se asigna` }); continue }
      if (cur !== null && !movable(cur)) { omitidos.push({ u, motivo: `tiene la pauta «${nameOf(cur)}», que no es de las anteriores: no se cambia` }); continue }
      add.push({ u, prior: cur })
    }
    if (!bloqueada(target) && add.length > 0) {
      asignaciones.push({ targetKey: target.key, keepIds: keep.map((u) => u.vehicleId), addIds: add.map((item) => item.u.vehicleId) })
    }
    for (const item of add) {
      state.set(item.u.vehicleId, target.key)
      rows.act(item.u, `Pauta: ${item.prior ? `«${nameOf(item.prior)}»` : "sin pauta"} → «${target.spec.name}»`)
    }
    for (const item of conservados) rows.note(item.u, item.motivo)
    for (const item of omitidos) rows.omit(item.u, item.motivo)
    const movedByUnit = unidades.filter((item) => item.targetKey === target.key)
    asignacionesInforme.push({
      pauta: target.spec.name,
      asignados: [...movedByUnit.map((item) => item.eq.code), ...add.map((item) => item.u.code)],
      cambianDePauta: [
        ...movedByUnit.map((item) => ({ codigo: item.eq.code, desde: item.prior ? nameOf(item.prior) : "sin pauta" })),
        ...add.filter((item) => item.prior !== null).map((item) => ({ codigo: item.u.code, desde: nameOf(item.prior!) })),
      ],
      conservados: conservados.map((item) => ({ codigo: item.u.code, motivo: item.motivo })),
      omitidos: omitidos.map((item) => ({ codigo: item.u.code, motivo: item.motivo })),
    })
  }

  // Un equipo con ficha cuyo tipo tiene pauta, pero la unidad que tiene no calza (p. ej. un KPL en km sin decisión): se omite con su motivo.
  for (const u of universe) {
    const unit = unitAfter.get(u.vehicleId)
    if (!u.profile || !u.active || !unit) continue
    const rule = ruleFor(u, unit)
    if (rule && "skip" in rule) rows.omit(u, rule.skip)
  }

  // Lo que la carga no asigna, con su motivo: equipos con ficha que ninguna matriz cubre (camionetas, minibús, casa rodante, «Camión
  // 3/4», «Grúa»…) no cambian y se listan por tipo; los de tipo con matriz que no tienen ficha o están dados de baja quedan omitidos
  // hasta que jefatura decida.
  const sinMatrizPorTipo = new Map<string, string[]>()
  for (const u of universe) {
    const matrixType = hasMatrix(u.typeSlug)
    if (u.profile && u.active && !matrixType) {
      rows.note(u, `tipo «${u.type}» sin pauta de matriz: sin cambio`)
      sinMatrizPorTipo.set(u.type, [...(sinMatrizPorTipo.get(u.type) ?? []), u.code])
    }
    if (!u.profile && u.active && matrixType) rows.omit(u, "sin ficha de Mantención: no se le asigna pauta hasta incorporarlo")
    if (u.profile && !u.active && matrixType) rows.omit(u, "dado de baja: no se le asigna pauta")
  }
  const tiposSinMatriz = [...sinMatrizPorTipo]
    .map(([tipo, equipos]) => ({ tipo, equipos }))
    .sort((a, b) => a.tipo.localeCompare(b.tipo, "es"))

  // 4. Características iniciales (solo se suman).
  const caracteristicas: PlanFeature[] = []
  const caracteristicasInforme: MatricesCaracteristicaInforme[] = []
  const caracteristicasOmitidas: MatricesOmitido[] = []
  for (const u of universe) {
    const wanted = featuresFor(u)
    if (wanted.length === 0) continue
    if (!u.profile) { rows.omit(u, "sin ficha de Mantención: sus características se marcan al incorporarlo"); caracteristicasOmitidas.push({ codigo: u.code, motivo: "sin ficha de Mantención" }); continue }
    if (!u.active) { rows.omit(u, "dado de baja: no se marcan sus características"); caracteristicasOmitidas.push({ codigo: u.code, motivo: "dado de baja" }); continue }
    const add = wanted.filter((feature) => !u.features.includes(feature))
    if (add.length === 0) continue
    const next = MANT_EQUIPMENT_FEATURES.filter((feature) => u.features.includes(feature) || add.includes(feature))
    caracteristicas.push({ eq: u, next })
    caracteristicasInforme.push({ codigo: u.code, agregar: add.map((feature) => MANT_EQUIPMENT_FEATURE_LABELS[feature]) })
    rows.act(u, `Características: + ${mantEquipmentFeatureLabels(add)}`)
  }
  const featuresAfter = (u: Universe): readonly MantEquipmentFeature[] => caracteristicas.find((item) => item.eq === u)?.next ?? u.features

  // 5. Re-anclaje de las preventivas declaradas (hito fijo; servicio según la pauta de hoy, después de los pasos anteriores).
  const reanclajes: PlanReanchor[] = []
  const reanclajesInforme: MatricesReanclajeInforme[] = []
  const reanclajesOmitidos: MatricesOmitido[] = []
  for (const u of universe) {
    if (u.priorDate === null) continue
    const omit = (motivo: string) => { reanclajesOmitidos.push({ codigo: u.code, motivo }); rows.omit(u, motivo) }
    if (u.priorMilestone === null || u.priorInterval === null) { omit("hito por confirmar: no se toca"); continue }
    const post = state.get(u.vehicleId) ?? null
    if (post === null) { omit("sin pauta: no se re-ancla"); continue }
    const target = pautaByKey.get(post)
    if (!target) { omit(`su pauta «${nameOf(post)}» no es de las matrices: no se re-ancla`); continue }
    if (unitAfter.get(u.vehicleId) !== target.spec.unit) { omit("la unidad del equipo no calza con la pauta: no se re-ancla"); continue }
    const to = serviceOfPoint(target.spec.intervals, u.priorMilestone, true).intervalValue
    if (to === u.priorInterval) continue
    if (bloqueada(target)) { omit(`${motivoBloqueo(target)}: no se re-ancla`); continue }
    reanclajes.push({ eq: u, targetKey: post, milestone: u.priorMilestone, from: u.priorInterval, to })
    reanclajesInforme.push({ codigo: u.code, pauta: target.spec.name, unidad: target.spec.unit, hito: u.priorMilestone, servicioAnterior: u.priorInterval, servicioNuevo: to })
    rows.act(u, `Servicio de la preventiva declarada: ${formatNumber(u.priorInterval)} → ${formatNumber(to)} ${target.spec.unit} (hito ${formatNumber(u.priorMilestone)})`)
  }

  // 6. Retiro. SOLO se retiran las pautas que las matrices reemplazan (REPLACED_KEYS) y que quedan sin equipos. Cualquier otra pauta viva
  // que no sea de las matrices se conserva: con equipos, se listan; sin ellos, se informa como «no prevista, se conserva».
  const retiros: PlanRetire[] = []
  const retiradas: string[] = []
  const conservadas: MatricesConservada[] = []
  for (const row of live) {
    const key = nameKey(row.name)
    if (MATRIX_KEYS.has(key)) continue
    const holders = universe.filter((u) => state.get(u.vehicleId) === key)
    if (REPLACED_KEYS.has(key) && holders.length === 0) {
      retiros.push({ key, name: row.name, id: row.id })
      retiradas.push(row.name)
      continue
    }
    if (REPLACED_KEYS.has(key)) {
      conservadas.push({ pauta: row.name, motivo: "con_equipos", equipos: holders.map((u) => u.code) })
      for (const u of holders) rows.omit(u, `conserva «${row.name}»: esa pauta no se retira mientras tenga equipos`)
    } else {
      conservadas.push({ pauta: row.name, motivo: "no_prevista", equipos: holders.map((u) => u.code) })
      for (const u of holders) rows.omit(u, `pauta «${row.name}»: no prevista, se conserva`)
    }
  }

  // Lista para jefatura, con el estado que dejaría la carga.
  const activeTrucks = universe.filter((u) => u.profile && u.active && isTruck(u.typeSlug))
  const porConfirmar = {
    ampliroll: universe
      .filter((u) => u.profile && u.active && isTruck(u.typeSlug) && /^KA\d/.test(u.key) && !featuresAfter(u).some((feature) => AMPLIROLL_FAMILY.includes(feature)))
      .map((u) => u.code),
    combustibleGruas: universe
      .filter((u) => u.profile && u.active && u.typeSlug === "grua_horquilla" && !featuresAfter(u).some((feature) => COMBUSTIBLE.includes(feature)))
      .map((u) => u.code),
    remolques: activeTrucks.filter((u) => !featuresAfter(u).some((feature) => REMOLQUE_FEATURES.includes(feature))).map((u) => u.code),
    noExisten: LISTED_CODES
      .filter(({ code }) => findByCode(universe, code).length === 0)
      .map(({ code, label }) => ({ codigo: code, motivo: `no existe en la flota (lista de ${label}): no se crea aquí` })),
  }

  const pautasInforme: MatricesPautaInforme[] = pautas.map((pauta) => ({
    nombre: pauta.spec.name,
    estado: pauta.estado,
    unidad: pauta.spec.unit,
    hitos: [...pauta.spec.intervals],
    puntos: pauta.spec.groups.reduce((total, group) => total + group.items.length, 0),
    reglasPorMarca: pauta.spec.brandNotes.length,
    diferencias: pauta.diferencias.slice(0, 20),
  }))
  const cambios = pautas.filter((pauta) => pauta.estado === "creada").length
    + unidades.length
    + asignaciones.reduce((total, step) => total + step.addIds.length, 0)
    + caracteristicas.length
    + reanclajes.length
    + retiros.length

  const informe: MatricesInforme = {
    modo: "plan",
    actor: actorEmail,
    pautas: pautasInforme,
    unidades: unidadesInforme,
    unidadesOmitidas,
    asignaciones: asignacionesInforme,
    caracteristicas: caracteristicasInforme,
    caracteristicasOmitidas,
    reanclajes: reanclajesInforme,
    reanclajesOmitidos,
    retiradas,
    conservadas,
    tiposSinMatriz,
    porConfirmar,
    filas: rows.list(),
    cambios,
    aplicadaEl: null,
  }
  return { informe, brandIds, pautas, unidades, asignaciones, caracteristicas, reanclajes, retiros }
}

/* ── Ejecución ───────────────────────────────────────────────────────────── */

function abortar(paso: string, codigo: string, motivo: string): never {
  throw new Error(`Carga abortada en ${paso}, fila ${codigo}: ${motivo}. La transacción se deshizo: no se escribió nada.`)
}

const CHUNK = 500

async function createMatrixPauta(tx: Tx, actor: { id: string; email: string }, spec: MatrixPautaSpec, brandIds: Map<string, string>): Promise<string> {
  const scheduleId = nanoid()
  await tx.insert(mantSchedules).values({
    id: scheduleId, name: spec.name, nameKey: nameKey(spec.name), unit: spec.unit, origin: MATRICES_ORIGIN, cyclic: true, version: 1,
    updatedBy: actor.id,
  })
  const intervalIds = spec.intervals.map(() => nanoid())
  await tx.insert(mantScheduleIntervals).values(spec.intervals.map((value, index) => ({ id: intervalIds[index]!, scheduleId, value })))
  const groups = spec.groups.map((group, index) => ({ id: nanoid(), scheduleId, name: group.name, sortOrder: index }))
  if (groups.length) await tx.insert(mantScheduleGroups).values(groups)

  const items: Array<{ id: string; itemKey: string; name: string; groupIndex: number; spec: MatrixPautaItemSpec; sortOrder: number }> = []
  spec.groups.forEach((group, groupIndex) => {
    for (const item of group.items) items.push({ id: nanoid(), itemKey: item.key, name: item.name, groupIndex, spec: item, sortOrder: items.length })
  })
  for (let at = 0; at < items.length; at += CHUNK) {
    await tx.insert(mantScheduleItems).values(items.slice(at, at + CHUNK).map((item) => ({
      id: item.id, scheduleId, groupId: groups[item.groupIndex]!.id, itemKey: item.itemKey, name: item.name,
      detail: item.spec.detail, requires: [...item.spec.requires], sortOrder: item.sortOrder,
    })))
  }
  const cells = items.flatMap((item) => item.spec.applies.map((applies, index) => ({ itemId: item.id, intervalId: intervalIds[index]!, applies })))
  for (let at = 0; at < cells.length; at += CHUNK) await tx.insert(mantScheduleItemIntervals).values(cells.slice(at, at + CHUNK))

  const itemIdByKey = new Map(items.map((item) => [item.itemKey, item]))
  const rules = spec.brandNotes.map((note) => {
    const item = itemIdByKey.get(note.itemKey)
    const brandId = brandIds.get(note.brand)
    if (!item || !brandId) throw new Error(`Regla por marca inválida en «${spec.name}»: punto ${note.itemKey}, marca «${note.brand}».`)
    return { id: nanoid(), scheduleId, itemId: item.id, sheetActivity: item.name, brandId, value: "A", note: note.note }
  })
  for (let at = 0; at < rules.length; at += CHUNK) await tx.insert(mantScheduleBrandRules).values(rules.slice(at, at + CHUNK))

  await publishScheduleVersion(tx, { scheduleId, userId: actor.id, summary: MATRICES_ORIGIN, initial: true })
  await recordAudit({
    userId: actor.id, userEmail: actor.email, action: "create", entityType: "mant_schedule", entityId: scheduleId, entityCode: spec.name,
    newState: { unit: spec.unit, cyclic: true, intervals: [...spec.intervals], items: items.length, brandRules: rules.length, version: 1 },
    reason: MATRICES_ORIGIN,
  }, tx)
  return scheduleId
}

async function executePlan(tx: Tx, plan: Plan, actor: { id: string; email: string }): Promise<void> {
  const mantActor: MantActor = { userId: actor.id, email: actor.email }
  const idByKey = new Map<string, string>()
  for (const pauta of plan.pautas) if (pauta.liveId) idByKey.set(pauta.key, pauta.liveId)

  // 1. Pautas nuevas.
  for (const pauta of plan.pautas) {
    if (pauta.estado !== "creada") continue
    idByKey.set(pauta.key, await createMatrixPauta(tx, actor, pauta.spec, plan.brandIds))
  }

  // 2. Unidades (cada una lleva su pauta; `setEquipmentUnit` la fija en la misma escritura).
  for (const change of plan.unidades) {
    const scheduleId = idByKey.get(change.targetKey)
    if (!scheduleId) abortar("unidades", change.eq.code, "la pauta destino no existe")
    const result = await setEquipmentUnit(tx, mantActor, {
      vehicleId: change.eq.vehicleId, unit: change.unit, scheduleId,
      initialReading: change.initial?.value ?? null, initialReadingDate: change.initial?.date ?? null,
      reason: change.initial ? `${MATRICES_UNIT_REASON}; lectura inicial del ${change.initial.source}` : MATRICES_UNIT_REASON,
    })
    if (!result.ok) abortar("unidades", change.eq.code, result.message)
    if (!result.data.changed) abortar("unidades", change.eq.code, "el plan decía que cambiaba la unidad y la base ya la tenía")
  }

  // 3. Asignación por tipo: una llamada por pauta, con la lista completa que tendría (nunca libera a nadie).
  for (const step of plan.asignaciones) {
    const scheduleId = idByKey.get(step.targetKey)
    if (!scheduleId) abortar("asignación", step.targetKey, "la pauta destino no existe")
    const outcome = await assignEquipmentTx(tx, mantActor, { scheduleId, vehicleIds: [...step.keepIds, ...step.addIds] })
    if (!outcome.ok) abortar("asignación", step.targetKey, outcome.message)
    const assigned = outcome.data.added + outcome.data.moved
    if (assigned !== step.addIds.length || outcome.data.removed !== 0) {
      abortar("asignación", step.targetKey, `se esperaban ${step.addIds.length} asignaciones y se hicieron ${assigned} (quitados: ${outcome.data.removed})`)
    }
  }

  // 4. Características.
  for (const change of plan.caracteristicas) {
    const result = await setEquipmentFeaturesTx(tx, mantActor, { vehicleId: change.eq.vehicleId, features: change.next, reason: MATRICES_FEATURES_REASON })
    if (!result.ok) abortar("características", change.eq.code, result.message)
    if (!result.data.changed) abortar("características", change.eq.code, "el plan decía que cambiaban y la base ya las tenía")
  }

  // 5. Re-anclaje: el servicio se recalcula con los hitos de la VERSIÓN PUBLICADA de la pauta (la que usa la app) y debe coincidir con el plan.
  for (const item of plan.reanclajes) {
    const scheduleId = idByKey.get(item.targetKey)
    if (!scheduleId) abortar("re-anclaje", item.eq.code, "la pauta destino no existe")
    const pauta = plan.pautas.find((candidate) => candidate.key === item.targetKey)!
    const published = await getScheduleSnapshot(scheduleId, pauta.liveVersion, tx)
    if (!published) abortar("re-anclaje", item.eq.code, `la pauta «${pauta.spec.name}» no tiene la versión ${pauta.liveVersion} publicada`)
    const to = serviceOfPoint(published.intervals, item.milestone, true).intervalValue
    if (to !== item.to) abortar("re-anclaje", item.eq.code, `el servicio de la pauta nueva es ${to} y el plan decía ${item.to}`)
    const [profile] = await tx.select({ interval: mantEquipmentProfiles.priorPreventiveInterval, milestone: mantEquipmentProfiles.priorPreventiveMilestone })
      .from(mantEquipmentProfiles).where(eq(mantEquipmentProfiles.vehicleId, item.eq.vehicleId)).for("update")
    if (!profile || profile.interval !== item.from || profile.milestone !== item.milestone) {
      abortar("re-anclaje", item.eq.code, "la preventiva declarada cambió desde que se hizo el plan")
    }
    const now = new Date().toISOString()
    await tx.update(mantEquipmentProfiles).set({ priorPreventiveInterval: to, updatedAt: now, updatedBy: actor.id })
      .where(eq(mantEquipmentProfiles.vehicleId, item.eq.vehicleId))
    const label = EQUIPMENT_FIELD_LABELS.priorPreventiveInterval
    await writeEquipmentHistory(tx, {
      vehicleId: item.eq.vehicleId, action: "update",
      summary: `${MATRICES_REANCHOR_REASON} · ${label}: ${formatNumber(item.from)} → ${formatNumber(to)} · Hito: ${formatNumber(item.milestone)}`,
      changes: { [label]: { from: item.from, to } }, userId: actor.id,
    })
    await recordAudit({
      userId: actor.id, userEmail: actor.email, action: "update", entityType: "mant_equipment", entityId: item.eq.vehicleId,
      entityCode: item.eq.code, oldState: { priorPreventiveInterval: item.from, priorPreventiveMilestone: item.milestone },
      newState: { priorPreventiveInterval: to, priorPreventiveMilestone: item.milestone }, reason: MATRICES_REANCHOR_REASON,
      worksiteId: item.eq.worksiteId,
    }, tx)
  }

  // 6. Retiro de pautas vacías.
  for (const item of plan.retiros) {
    const holders = await tx.select({ vehicleId: mantEquipmentProfiles.vehicleId }).from(mantEquipmentProfiles)
      .where(eq(mantEquipmentProfiles.scheduleId, item.id))
    if (holders.length > 0) abortar("retiro", item.name, `todavía tiene ${holders.length} equipos`)
    const result = await deleteSchedule(mantActor, item.id, tx)
    if (!result.ok) abortar("retiro", item.name, result.message)
    if (result.data.released !== 0) abortar("retiro", item.name, "quitó equipos de la pauta, que debía estar vacía")
  }

  const changed = plan.informe.cambios
  if (changed > 0) {
    await recordAudit({
      userId: actor.id, userEmail: actor.email, action: "update", entityType: "mant_schedule_matrices", entityId: ENTITY_ID,
      entityCode: ENTITY_LABEL,
      newState: {
        cambios: changed,
        pautasCreadas: plan.pautas.filter((pauta) => pauta.estado === "creada").map((pauta) => pauta.spec.name),
        unidades: plan.unidades.map((item) => item.eq.code),
        asignados: plan.asignaciones.reduce((total, step) => total + step.addIds.length, 0),
        caracteristicas: plan.caracteristicas.map((item) => item.eq.code),
        reanclajes: plan.reanclajes.map((item) => item.eq.code),
        retiradas: plan.retiros.map((item) => item.name),
      },
      reason: "Carga de las matrices de mantención aprobadas 2026-12",
    }, tx)
  }
}

async function loadActor(client: Reader, email: string): Promise<{ id: string; email: string }> {
  const [actor] = await client.select({ id: users.id, email: users.email }).from(users)
    .where(and(eq(users.email, email), eq(users.isActive, true))).limit(1)
  if (!actor) throw new Error(`No hay un usuario activo con el correo ${email}.`)
  return { id: actor.id, email: actor.email }
}

/** Señal para revertir la transacción de una simulación sin tratarla como error. */
class DryRunRollback extends Error {
  constructor(readonly informe: MatricesInforme) { super("simulación") }
}

/** Fecha de la última carga que cambió algo (la fila de bitácora que deja `executePlan`), o null si nunca se aplicó. */
async function appliedAt(client: Reader): Promise<string | null> {
  const [row] = await client.select({ at: auditLog.createdAt }).from(auditLog)
    .where(eq(auditLog.entityType, "mant_schedule_matrices")).orderBy(asc(auditLog.createdAt)).limit(1)
  return row?.at ?? null
}

/** Plan sin escribir: lo que la carga haría, con el mismo código que la aplicación. */
export async function planMatricesApply(client: DB, actorEmail = ""): Promise<MatricesInforme> {
  const plan = await buildPlan(client, actorEmail)
  plan.informe.aplicadaEl = await appliedAt(client)
  return plan.informe
}

export interface ApplyMatricesOptions {
  actorEmail: string
  /** `true`: corre todo y revierte con un rollback explícito; devuelve el informe igual. */
  dryRun: boolean
  /**
   * Vuelve a aplicar aunque ya haya una carga aplicada (`--force`). Sin él, una aplicación real se rechaza; la simulación corre igual y
   * dice la fecha de la carga anterior.
   */
  force?: boolean
}

/**
 * Aplica (o simula) las matrices en UNA transacción con candado de asesor y candado de tabla sobre las pautas y los perfiles. Una
 * segunda aplicación no cambia nada si la base sigue igual, pero se rechaza sin `force` (carga de una sola vez). En la simulación el
 * informe dice lo mismo que la aplicación, y la transacción se revierte, así que no queda nada escrito.
 */
export async function applyMatrices(client: DB, options: ApplyMatricesOptions): Promise<MatricesInforme> {
  const actorEmail = options.actorEmail.trim()
  if (!actorEmail) throw new Error("Falta el correo del actor (--actor).")
  try {
    return await client.transaction(async (tx) => {
      await tx.execute(sql`select pg_advisory_xact_lock(hashtext(${LOCK_KEY}))`)
      // Quien escribe una pauta o un perfil de equipo espera a esta carga: el plan lee y escribe las dos tablas.
      await tx.execute(sql`LOCK TABLE mant_equipment_profiles, mant_schedules IN SHARE ROW EXCLUSIVE MODE`)
      const actor = await loadActor(tx, actorEmail)
      const aplicadaEl = await appliedAt(tx)
      if (aplicadaEl && !options.dryRun && !options.force) {
        throw new Error(
          `Las matrices ya se aplicaron el ${formatDate(aplicadaEl)}. Una segunda carga no cambia nada si la base sigue igual; `
          + "para correrla de nuevo, usa --force.",
        )
      }
      const plan = await buildPlan(tx, actor.email)
      plan.informe.aplicadaEl = aplicadaEl
      await executePlan(tx, plan, actor)
      plan.informe.modo = options.dryRun ? "simulacion" : "aplicacion"
      if (options.dryRun) throw new DryRunRollback(plan.informe)
      return plan.informe
    })
  } catch (error) {
    if (error instanceof DryRunRollback) return error.informe
    throw error
  }
}
