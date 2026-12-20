import { z } from "zod"
import { isCivilDate } from "@/lib/validation/dates"
import { FUEL_PAYMENT_METHODS } from "./labels"
import { normalizePlate } from "./xlsx-utils"

/* ── Fuel Load ───────────────────────────────────────────────────────────── */
export const createFuelLoadSchema = z.object({
  loadDate:
  z.string().min(1, "Fecha requerida"),
  month:
  z.string().min(1, "Mes requerido"),       // "2026-01"
  serviceType:
  z.enum(["TCT", "TAE"]),
  vehicleId:
  z.string().min(1, "Vehículo requerido"),
  fuelSupplierId: z.string().min(1, "Proveedor requerido"),
  worksiteId:
  z.string().min(1, "Faena requerida"),
  product:
  z.string().min(1, "Producto requerido"),
  receiptNumber:  z.string().optional(),
  odometerReading: z.coerce.number().min(0, "Kilometraje debe ser ≥ 0").optional().nullable(),
  hourMeterReading: z.coerce.number().min(0, "Horómetro debe ser ≥ 0").optional().nullable(),
  liters:
  z.coerce.number().min(0, "Litros debe ser ≥ 0"),
  iecFixed:
  z.coerce.number().default(0),
  iecVariable:
  z.coerce.number().default(0),
  baseAmount:
  z.coerce.number().positive("Base afecta debe ser > 0"),
  iecTotal:
  z.coerce.number().default(0),
  ivaAmount:
  z.coerce.number().default(0),
  totalAmount:
  z.coerce.number().min(0, "Total requerido"),
  notes:
  z.string().optional(),
})

export const updateFuelLoadSchema = createFuelLoadSchema.partial().extend({
  id: z.string().min(1),
})

export type CreateFuelLoadInput = z.infer<typeof createFuelLoadSchema>
export type UpdateFuelLoadInput = z.infer<typeof updateFuelLoadSchema>

/* ── Fuel Vehicle ────────────────────────────────────────────────────────── */
// Tipos sugeridos en los dropdowns. `type` NO es un enum estricto en la BD:
// el catálogo real ya tiene ~17 valores libres sembrados ("maquina industrial",
// "tractocamion", "remolque", "casa rodante", etc.) que no calzan con esta
// lista. Validar como enum rechazaría esos valores al editar un vehículo
// legacy, por eso `type` se valida como string (ver createFuelVehicleSchema);
// esta lista solo alimenta los <Select> como opciones canónicas.
export const FUEL_VEHICLE_TYPES = [
  "camion", "camioneta", "estanque",
  "cargador", "tractor", "excavadora", "bulldozer", "minicargador",
  "retroexcavadora", "hidrolavadora", "tracto", "station_wagon", "camion_3_4",
] as const

export const FUEL_VEHICLE_TYPE_LABELS: Record<(typeof FUEL_VEHICLE_TYPES)[number], string> = {
  camion: "Camión",
  camioneta: "Camioneta",
  estanque: "Estanque",
  cargador: "Cargador",
  tractor: "Tractor",
  excavadora: "Excavadora",
  bulldozer: "Bulldozer",
  minicargador: "Minicargador",
  retroexcavadora: "Retroexcavadora",
  hidrolavadora: "Hidrolavadora",
  tracto: "Tracto",
  station_wagon: "Station wagon",
  camion_3_4: "Camión 3/4",
}

/** Safe aliases for values already found in legacy vehicle records. */
export const FUEL_VEHICLE_TYPE_ALIASES: Record<string, (typeof FUEL_VEHICLE_TYPES)[number]> = {
  "camion 3/4": "camion_3_4",
  "mini cargador": "minicargador",
  "retro excavadora": "retroexcavadora",
  "hidro lavadora": "hidrolavadora",
  tractocamion: "tracto",
  "station wagon": "station_wagon",
}

export const FUEL_EQUIPMENT_TYPE_ID_BY_SLUG: Record<(typeof FUEL_VEHICLE_TYPES)[number], string> = {
  camion: "fet-camion",
  camioneta: "fet-camioneta",
  estanque: "fet-estanque",
  cargador: "fet-cargador",
  tractor: "fet-tractor",
  excavadora: "fet-excavadora",
  bulldozer: "fet-bulldozer",
  minicargador: "fet-minicargador",
  retroexcavadora: "fet-retroexcavadora",
  hidrolavadora: "fet-hidrolavadora",
  tracto: "fet-tracto",
  station_wagon: "fet-station-wagon",
  camion_3_4: "fet-camion-3-4",
}

function normalizeVehicleType(value: string) {
  return value.normalize("NFD").replace(/[\u0300-\u036f]/g, "").trim().toLocaleLowerCase("es-CL").replace(/\s+/g, " ")
}

export function fuelEquipmentTypeSlug(value: string) {
  const canonical = canonicalFuelVehicleType(value)
  if (canonical) return canonical
  return normalizeVehicleType(value)
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 64) || "otro"
}

export function canonicalFuelVehicleType(value: string) {
  const normalized = normalizeVehicleType(value)
  if (FUEL_VEHICLE_TYPES.includes(normalized as (typeof FUEL_VEHICLE_TYPES)[number])) return normalized as (typeof FUEL_VEHICLE_TYPES)[number]
  return FUEL_VEHICLE_TYPE_ALIASES[normalized] ?? null
}

export function fuelEquipmentTypeIdForLegacy(value: string) {
  const canonical = canonicalFuelVehicleType(value)
  return canonical ? FUEL_EQUIPMENT_TYPE_ID_BY_SLUG[canonical] : "fet-other"
}

export function fuelMetricDefaultsForLegacy(value: string): { meterType: (typeof FUEL_METER_TYPES)[number]; performanceUnit: (typeof FUEL_PERFORMANCE_UNITS)[number] } {
  const canonical = canonicalFuelVehicleType(value)
  if (canonical && ["camion", "camioneta", "tracto", "station_wagon", "camion_3_4"].includes(canonical)) {
    return { meterType: "odometer", performanceUnit: "km_per_liter" }
  }
  if (canonical && ["cargador", "tractor", "excavadora", "bulldozer", "minicargador", "retroexcavadora"].includes(canonical)) {
    return { meterType: "hour_meter", performanceUnit: "liters_per_hour" }
  }
  return { meterType: "none", performanceUnit: "not_applicable" }
}

export function formatFuelVehicleType(value: string) {
  const canonical = canonicalFuelVehicleType(value)
  if (!canonical) return value
  const label = FUEL_VEHICLE_TYPE_LABELS[canonical]
  return value === canonical ? label : `${value} · ${label}`
}

/**
 * Estado operativo del equipo. `mantencion` y `reparacion` los deriva la OT abierta (preventiva y
 * correctiva); `baja` es terminal salvo reactivación de un administrador (2026-12-02). `fuera_servicio`
 * se retiró: la migración 0409 lo convierte en `baja` (también los tramos cerrados del historial).
 */
export const FUEL_VEHICLE_STATUSES = ["operativo", "mantencion", "reparacion", "baja"] as const

export const FUEL_EQUIPMENT_CATEGORIES = ["truck", "light", "heavy", "storage", "support", "other"] as const
export const FUEL_EQUIPMENT_CATEGORY_LABELS: Record<(typeof FUEL_EQUIPMENT_CATEGORIES)[number], string> = {
  truck: "Camiones y tractocamiones",
  light: "Vehículos livianos",
  heavy: "Maquinaria pesada",
  storage: "Estanques y almacenamiento",
  support: "Equipos de apoyo",
  other: "Otros",
}

export const FUEL_METER_TYPES = ["odometer", "hour_meter", "none"] as const
export const FUEL_METER_TYPE_LABELS: Record<(typeof FUEL_METER_TYPES)[number], string> = {
  odometer: "Odómetro",
  hour_meter: "Horómetro",
  none: "Sin medidor",
}

export const FUEL_PERFORMANCE_UNITS = ["km_per_liter", "liters_per_hour", "not_applicable"] as const
export const FUEL_PERFORMANCE_UNIT_LABELS: Record<(typeof FUEL_PERFORMANCE_UNITS)[number], string> = {
  km_per_liter: "km/L",
  liters_per_hour: "L/h",
  not_applicable: "No aplica",
}

export const FUEL_PRODUCT_CATEGORIES = ["diesel", "additive", "gasoline", "other"] as const
export const FUEL_PRODUCT_CATEGORY_LABELS: Record<(typeof FUEL_PRODUCT_CATEGORIES)[number], string> = {
  diesel: "Diésel",
  additive: "Aditivo",
  gasoline: "Gasolina",
  other: "Otro",
}
export const FUEL_PRODUCT_UNITS = ["liter", "kilogram", "unit"] as const
export const FUEL_PRODUCT_UNIT_LABELS: Record<(typeof FUEL_PRODUCT_UNITS)[number], string> = {
  liter: "Litro",
  kilogram: "Kilogramo",
  unit: "Unidad",
}

export const fuelProductSchema = z.object({
  code: z.string().trim().min(2, "Código requerido").max(40).regex(/^[A-Za-z0-9_-]+$/, "Usa letras, números, guion o guion bajo"),
  name: z.string().trim().min(2, "Nombre requerido").max(100),
  category: z.enum(FUEL_PRODUCT_CATEGORIES),
  unit: z.enum(FUEL_PRODUCT_UNITS),
  aliases: z.array(z.string().trim().min(1).max(80)).max(30).default([]),
  description: z.string().trim().max(500).optional(),
})

export const FUEL_VEHICLE_STATUS_LABELS: Record<(typeof FUEL_VEHICLE_STATUSES)[number], string> = {
  operativo: "Operativo",
  mantencion: "En mantención",
  reparacion: "En reparación",
  baja: "Dado de baja",
}

/** Etiqueta de negocio para listas, filtros y detalle; nunca expone el enum crudo. */
export function formatFuelVehicleStatus(value: string | null | undefined): string {
  if (!value) return "Sin estado operacional"
  return FUEL_VEHICLE_STATUS_LABELS[value as keyof typeof FUEL_VEHICLE_STATUS_LABELS] ?? "Estado operacional no reconocido"
}

/* ── Fuel Import Batch States ─────────────────────────────────────────────── */
// Esquema en db/schema/fuel-consumption.ts:
//   fuelImportBatches.estado IN ('importado', 'revertido')
export const FUEL_IMPORT_BATCH_STATUSES = ["importado", "revertido"] as const

export const FUEL_IMPORT_BATCH_STATUS_LABELS: Record<(typeof FUEL_IMPORT_BATCH_STATUSES)[number], string> = {
  importado: "Importado",
  revertido: "Revertido",
}

/** Estados sintéticos para tarjetas de "salud de fuente": agrupa el estado
 *  crudo del batch con la ausencia de ejecuciones, así la UI no tiene que
 *  razonar sobre tres valores disjuntos en cada render. */
export const FUEL_IMPORT_SOURCE_HEALTH = ["importado", "revertido", "sin_ejecucion"] as const

export type FuelImportSourceHealth = (typeof FUEL_IMPORT_SOURCE_HEALTH)[number]

export const FUEL_IMPORT_SOURCE_HEALTH_LABELS: Record<FuelImportSourceHealth, string> = {
  importado: "Importado",
  revertido: "Revertido",
  sin_ejecucion: "Sin ejecución visible",
}

export function formatFuelImportBatchStatus(value: string | null | undefined): string {
  if (!value) return FUEL_IMPORT_SOURCE_HEALTH_LABELS.sin_ejecucion
  return FUEL_IMPORT_SOURCE_HEALTH_LABELS[value as keyof typeof FUEL_IMPORT_SOURCE_HEALTH_LABELS]
    ?? FUEL_IMPORT_BATCH_STATUS_LABELS[value as keyof typeof FUEL_IMPORT_BATCH_STATUS_LABELS]
    ?? "Estado no reconocido"
}

export const ANOMALY_RULE_SEVERITIES = ["low", "medium", "high", "critical"] as const
export const ANOMALY_RULE_SEVERITY_LABELS: Record<(typeof ANOMALY_RULE_SEVERITIES)[number], string> = {
  low: "Baja", medium: "Media", high: "Alta", critical: "Crítica",
}

/** Códigos de regla que el motor batch reconoce (claves de `BATCH_DETECTORS` en anomaly-detector.ts)
 *  más los que dispara inline `detectTaeAnomaliesInTx` en `lib/services/fuel-tae.ts`.
 *  Una fila de `fuel_anomaly_rules` con un código fuera de esta lista queda inerte.
 *  Se define aquí (y no en anomaly-detector.ts) para que los Client Components
 *  puedan importarlo sin arrastrar `db` → `postgres` → `fs`. */
export const KNOWN_RULE_CODES = [
  "litros_supera_capacidad", "variacion_brusca_consumo", "consumo_durante_inactividad",
  "evidencia_duplicada", "evidencia_ilegible", "proveedor_no_habitual",
  "rendimiento_fuera_historico", "rendimiento_fuera_grupo",
  "sello_repetido", "sello_no_correlativo", "kilometraje_regresivo", "horometro_regresivo",
  "evidencia_faltante", "kilometraje_sin_variacion", "horometro_sin_variacion",
  "sello_inicial_faltante", "sello_final_faltante", "identidad_incompleta",
  "carga_faena_distinta", "carga_fuera_horario", "exceso_cargas_ventana",
  "salto_medidor_implausible",
] as const

export const anomalyRuleSchema = z.object({
  code: z.string().trim().min(2, "Código requerido").max(60).regex(/^[a-z0-9_]+$/, "Usa minúsculas, números o guion bajo"),
  name: z.string().trim().min(2, "Nombre requerido").max(150),
  description: z.string().trim().max(500).optional(),
  severity: z.enum(ANOMALY_RULE_SEVERITIES),
  isActive: z.boolean(),
  config: z.string().trim().max(2000).refine((value) => {
    if (!value) return true
    try { JSON.parse(value); return true } catch { return false }
  }, "El JSON de configuración no es válido"),
})

export const fuelEquipmentTypeSchema = z.object({
  name: z.string().trim().min(2, "Nombre requerido").max(100),
  category: z.enum(FUEL_EQUIPMENT_CATEGORIES),
  defaultMeterType: z.enum(FUEL_METER_TYPES),
  defaultPerformanceUnit: z.enum(FUEL_PERFORMANCE_UNITS),
  description: z.string().trim().max(500).optional(),
  sortOrder: z.coerce.number().int().min(0).max(10_000).default(0),
}).superRefine((value, ctx) => {
  validateMeterPerformancePair(value.defaultMeterType, value.defaultPerformanceUnit, ctx)
})

/**
 * Texto opcional que se puede borrar. Tres estados distintos, que el
 * formulario de edición necesita distinguir (`vehicleFormData`):
 *
 * - ausente (`undefined`): el campo no viajó, no se toca;
 * - presente y vacío (`""`): «quitar el dato», se guarda `null`;
 * - con contenido: se guarda recortado.
 *
 * Antes un campo vacío se volvía `undefined` y por eso un código o una fecha
 * de vencimiento no se podían borrar al editar (solo `serialNumber` lo hacía).
 */
function clearableText(max?: number) {
  const text = z.string().trim()
  return (max === undefined ? text : text.max(max)).transform((value) => value || null).optional()
}

/** Fecha civil real (`YYYY-MM-DD`) borrable: vacía = `null`, ausente = no tocar. */
function clearableCivilDate(message: string) {
  return z.string().trim()
    .refine((value) => value === "" || isCivilDate(value), message)
    .transform((value) => value || null)
    .optional()
}

/** Las cuatro columnas de vencimiento del equipo, en el orden de la ficha. */
export const VEHICLE_EXPIRY_FIELDS = [
  "soapExpiresAt",
  "circulationPermitExpiresAt",
  "technicalReviewExpiresAt",
  "insuranceExpiresAt",
] as const

export type VehicleExpiryField = (typeof VEHICLE_EXPIRY_FIELDS)[number]

/**
 * Entrada de «Actualizar vencimientos» (ficha del equipo). Solo cambian las
 * fechas que viajan: ausente = no tocar, vacía = quitar la fecha.
 */
export const updateVehicleExpiriesSchema = z.object({
  vehicleId: z.string().trim().min(1, "Vehículo requerido"),
  soapExpiresAt: clearableCivilDate("La fecha del SOAP no es válida"),
  circulationPermitExpiresAt: clearableCivilDate("La fecha del permiso de circulación no es válida"),
  technicalReviewExpiresAt: clearableCivilDate("La fecha de la revisión técnica no es válida"),
  insuranceExpiresAt: clearableCivilDate("La fecha del seguro no es válida"),
})

export type UpdateVehicleExpiriesInput = z.infer<typeof updateVehicleExpiriesSchema>

/**
 * Los productos compatibles son obligatorios mientras el equipo tenga medidor:
 * TAE solo registra productos habilitados. Un equipo sin medidor (carros y
 * bateas, que no cargan combustible) no tiene nada que habilitar.
 */
export function validateCompatibleProducts(
  meterType: string | undefined,
  compatibleProductIds: readonly string[] | undefined,
  ctx: z.RefinementCtx,
) {
  if (meterType === undefined || meterType === "none") return
  if (!compatibleProductIds?.length) {
    ctx.addIssue({ code: "custom", path: ["compatibleProductIds"], message: "Selecciona al menos un producto compatible" })
  }
}

const fuelVehicleBaseSchema = z.object({
  // Normalizada aquí (mismo canon que usa el import masivo, `normalizePlate`
  // de xlsx-utils.ts): antes el alta manual guardaba la patente cruda y el
  // UNIQUE de `fuel_vehicles.plate` no evitaba " BPDH-41 " y "BPDH-41"
  // conviviendo como dos vehículos distintos.
  plate:
  z.string().min(1, "Patente requerida").max(20).transform(normalizePlate),
  equipmentTypeId: z.string().min(1, "Tipo requerido"),
  type:
  z.string().max(100).optional(), // snapshot derivado en servidor; compatibilidad para importadores legacy
  meterType: z.enum(FUEL_METER_TYPES),
  performanceUnit: z.enum(FUEL_PERFORMANCE_UNITS),
  tankCapacityLiters: z.coerce.number().positive("La capacidad debe ser mayor que cero").max(1_000_000).optional(),
  comparisonGroup: z.string().trim().max(100).optional(),
  usualFuelSupplierId: z.string().optional(),
  // El mínimo de uno depende del medidor: ver `validateCompatibleProducts`.
  compatibleProductIds: z.array(z.string().min(1)).max(20),
  operatingDays: z.array(z.coerce.number().int().min(1).max(7)).max(7).optional(),
  operatingStart: z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, "Hora inicial inválida").optional(),
  operatingEnd: z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, "Hora final inválida").optional(),
  operatingTimezone: z.string().trim().max(80).default("America/Santiago"),
  code:
  clearableText(50),
  brand:
  clearableText(100),
  model:
  clearableText(100),
  year:
  z.coerce.number().int().min(1990).max(2030).optional(),
  // Vacío = null: a diferencia de los otros opcionales, un vínculo erróneo con
  // VisionLink tiene que poder quitarse desde el formulario.
  serialNumber: z.string().trim().max(40)
    .regex(/^[A-Za-z0-9-]*$/, "Usa letras, números o guion")
    .transform((value) => value ? value.toUpperCase() : null)
    .optional(),
  worksiteId: z.string().min(1, "Faena requerida"),
  responsibleUserId: z.string().optional(),
  operationalStatus: z.enum(FUEL_VEHICLE_STATUSES).optional(),
  operationalStatusReason: z.string().trim().min(5, "Explica el motivo en al menos 5 caracteres").max(500).optional(),
  soapExpiresAt: clearableCivilDate("La fecha del SOAP no es válida"),
  technicalReviewExpiresAt: clearableCivilDate("La fecha de la revisión técnica no es válida"),
  circulationPermitExpiresAt: clearableCivilDate("La fecha del permiso de circulación no es válida"),
  insurancePolicyNumber: clearableText(60),
  insuranceExpiresAt: clearableCivilDate("La fecha del seguro no es válida"),
  notes:
  clearableText(),
})

export const createFuelVehicleSchema = fuelVehicleBaseSchema.superRefine((value, ctx) => {
  validateMeterPerformancePair(value.meterType, value.performanceUnit, ctx)
  validateCompatibleProducts(value.meterType, value.compatibleProductIds, ctx)
  const scheduleParts = [value.operatingDays?.length, value.operatingStart, value.operatingEnd].filter(Boolean).length
  if (scheduleParts > 0 && scheduleParts < 3) {
    ctx.addIssue({ code: "custom", path: ["operatingStart"], message: "Completa días, hora inicial y hora final" })
  }
})

export const updateFuelVehicleSchema = fuelVehicleBaseSchema.partial().extend({
  id: z.string().min(1),
}).superRefine((value, ctx) => {
  if (value.meterType && value.performanceUnit) validateMeterPerformancePair(value.meterType, value.performanceUnit, ctx)
  // Sin `meterType` en la entrada no se sabe si el equipo lo tiene: lo resuelve la acción con el guardado.
  validateCompatibleProducts(value.meterType, value.compatibleProductIds, ctx)
  const scheduleParts = [value.operatingDays?.length, value.operatingStart, value.operatingEnd].filter(Boolean).length
  if (scheduleParts > 0 && scheduleParts < 3) {
    ctx.addIssue({ code: "custom", path: ["operatingStart"], message: "Completa días, hora inicial y hora final" })
  }
})

export type CreateFuelVehicleInput = z.infer<typeof createFuelVehicleSchema>
export type UpdateFuelVehicleInput = z.infer<typeof updateFuelVehicleSchema>

function validateMeterPerformancePair(
  meterType: (typeof FUEL_METER_TYPES)[number],
  performanceUnit: (typeof FUEL_PERFORMANCE_UNITS)[number],
  ctx: z.RefinementCtx,
) {
  if (performanceUnit === "km_per_liter" && meterType !== "odometer") {
    ctx.addIssue({ code: "custom", path: ["performanceUnit"], message: "km/L requiere odómetro" })
  }
  if (performanceUnit === "liters_per_hour" && meterType !== "hour_meter") {
    ctx.addIssue({ code: "custom", path: ["performanceUnit"], message: "L/h requiere horómetro" })
  }
  if (performanceUnit === "not_applicable" && meterType !== "none") {
    ctx.addIssue({ code: "custom", path: ["performanceUnit"], message: "Sin rendimiento requiere seleccionar sin medidor" })
  }
}

/* ── Fuel Supplier ───────────────────────────────────────────────────────── */
export const createFuelSupplierSchema = z.object({
  supplierId:   z.string().optional(),
  // El campo se llama «Razón social» en el formulario: el mensaje lo nombra (antes decía «Nombre requerido»).
  name:
  z.string().min(1, "Indica la razón social").max(200),
  rut:
  z.string().max(20).optional(),
  contactName:  z.string().max(200).optional(),
  contactPhone: z.string().max(30).optional(),
  contactEmail: z.string().email("Correo inválido").max(200).optional().or(z.literal("")),
  notes:
  z.string().optional(),
})

export const updateFuelSupplierSchema = createFuelSupplierSchema.partial().extend({
  id: z.string().min(1),
})

export type CreateFuelSupplierInput = z.infer<typeof createFuelSupplierSchema>
export type UpdateFuelSupplierInput = z.infer<typeof updateFuelSupplierSchema>

/* ── Monthly Statement ───────────────────────────────────────────────────── */
export const createMonthlyStatementSchema = z.object({
  month:
  z.string().min(1, "Mes requerido"),       // "2026-01"
  fuelSupplierId: z.string().min(1, "Proveedor requerido"),
  dueDate:
  z.string().optional(),
  notes:
  z.string().optional(),
})

/**
 * Métodos de pago del catálogo (`FUEL_PAYMENT_METHODS` de `labels.ts`). El texto libre
 * dejaba «Transf.» y «transferencia» como dos medios distintos; el catálogo es lo que
 * permite agrupar. Un pago anterior conserva su texto: sólo se valida lo que se elige.
 */
export const addPaymentSchema = z.object({
  statementId:   z.string().min(1),
  paymentDate:   z.string().min(1, "Fecha de pago requerida"),
  // Al centavo, no al peso: la columna es numeric(14,2) y un estado de cuenta
  // puede traer centavos (totales calculados). Redondear a pesos dejaba esos
  // saldos impagables: los $0,45 finales se redondeaban a 0 y el estado no
  // llegaba nunca a Pagado. El formulario pide pesos enteros salvo que el saldo
  // traiga centavos.
  amount: z.coerce
    .number()
    .positive("Monto debe ser > 0")
    .transform((value) => Math.round(value * 100) / 100)
    .pipe(z.number().positive("Monto debe ser > 0")),
  paymentMethod: z.enum(FUEL_PAYMENT_METHODS, { message: "Elige el medio de pago" }).optional(),
  reference:
  z.string().optional(),
  notes:
  z.string().optional(),
})

export type CreateMonthlyStatementInput = z.infer<typeof createMonthlyStatementSchema>
export type AddPaymentInput = z.infer<typeof addPaymentSchema>

/* ── Import ──────────────────────────────────────────────────────────────── */
export const importFiltersSchema = z.object({
  month:
  z.string().optional(),
  supplier: z.string().optional(),
})

export type ImportFilters = z.infer<typeof importFiltersSchema>
