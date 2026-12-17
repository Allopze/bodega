import { relations, sql } from "drizzle-orm"
import { boolean, check, foreignKey, index, integer, jsonb, numeric, pgTable, primaryKey, text, timestamp, uniqueIndex, type AnyPgColumn } from "drizzle-orm/pg-core"
import { fuelVehicles } from "./fuel-vehicles"
import { users } from "./users"
import { worksites } from "./worksites"
import { mantDrivers, mantOils, mantWorkTypes, mantWorkshops } from "./mantencion-catalogs"
import { mantSchedules } from "./mantencion-schedules"
import { mantWorkOrders } from "./mantencion-work-orders"
import { mantPartsAllocations } from "./mantencion-parts"
import { products } from "./products"
import { inventoryMovements } from "./stock"
import { MANT_EQUIPMENT_FEATURES, type MantEquipmentFeature } from "../../lib/mantencion/features"

/** Lista cerrada de características (`lib/mantencion/features.ts`): el CHECK de `checklist_features` la repite. */
const FEATURE_LIST_SQL = sql.raw(`ARRAY[${MANT_EQUIPMENT_FEATURES.map((feature) => `'${feature}'`).join(", ")}]::text[]`)

/** El equipo tal como era al firmar. Editar la ficha después no cambia el documento. */
export interface MantEquipmentSnapshot {
  code:      string
  plate:     string
  noPlate:   boolean
  type:      string
  brand:     string
  model:     string | null
  year:      number | null
  worksite:  string
  unit:      "km" | "h"
  /**
   * Características de la ficha al firmar (2026-12). Ausente en los registros anteriores a 0408: sin dato, no «ninguna».
   */
  features?: MantEquipmentFeature[]
}

/**
 * Registro de mantención firmado en el teléfono del mecánico.
 *
 * `id` lo genera el teléfono (UUID) y es la clave de idempotencia del envío: el
 * mismo registro llega tres veces y queda una fila. El `folio` lo pone el
 * servidor al recibirlo. Un registro firmado **nunca se edita**: lo único que
 * cambia después es `status` (anulación), `review` (observación/revisión) y el
 * PDF archivado.
 */
export const mantRecords = pgTable("mant_records", {
  id:                     text("id").primaryKey(),
  folio:                  text("folio"),
  kind:                   text("kind").notNull(),
  vehicleId:              text("vehicle_id").notNull().references(() => fuelVehicles.id, { onDelete: "restrict" }),
  equipmentSnapshot:      jsonb("equipment_snapshot").$type<MantEquipmentSnapshot>().notNull(),
  worksiteId:             text("worksite_id").notNull().references(() => worksites.id, { onDelete: "restrict" }),
  outOfWorksite:          boolean("out_of_worksite").notNull().default(false),
  reading:                numeric("reading", { precision: 14, scale: 1, mode: "number" }).notNull(),
  unit:                   text("unit").notNull(),
  workDate:               text("work_date").notNull(),
  registeredBy:           text("registered_by").notNull().references(() => users.id, { onDelete: "restrict" }),
  executorKind:           text("executor_kind").notNull(),
  executorUserId:         text("executor_user_id").references(() => users.id, { onDelete: "restrict" }),
  executorWorkshopId:     text("executor_workshop_id").references(() => mantWorkshops.id, { onDelete: "restrict" }),
  executorName:           text("executor_name").notNull(),
  signedAt:               timestamp("signed_at", { withTimezone: true, mode: "string" }).notNull(),
  receivedAt:             timestamp("received_at", { withTimezone: true, mode: "string" }).notNull().defaultNow(),
  /** Desde cuándo el teléfono estaba sin señal cuando se firmó (null: se firmó con señal). */
  offlineSince:           timestamp("offline_since", { withTimezone: true, mode: "string" }),
  deviceId:               text("device_id"),
  appVersion:             text("app_version"),
  status:                 text("status").notNull().default("vigente"),
  review:                 text("review").notNull().default("pendiente"),
  readingJumpAlert:       boolean("reading_jump_alert").notNull().default(false),
  readingJumpConfirmed:   boolean("reading_jump_confirmed").notNull().default(false),
  duplicateOfRecordId:    text("duplicate_of_record_id").references((): AnyPgColumn => mantRecords.id, { onDelete: "set null" }),
  duplicateConfirmed:     boolean("duplicate_confirmed").notNull().default(false),
  /** Registro anulado que éste corrige (regla 13). */
  correctsRecordId:       text("corrects_record_id").references((): AnyPgColumn => mantRecords.id, { onDelete: "set null" }),
  /** OT a la que pertenece este trabajo (2026-11-02). Nulo: registro suelto, como antes. */
  workOrderId:            text("work_order_id").references((): AnyPgColumn => mantWorkOrders.id, { onDelete: "restrict" }),
  // ── Sólo preventiva ──
  scheduleId:             text("schedule_id").references(() => mantSchedules.id, { onDelete: "set null" }),
  scheduleVersion:        integer("schedule_version"),
  scheduleNameSnapshot:   text("schedule_name_snapshot"),
  intervalValue:          integer("interval_value"),
  suggestedIntervalValue: integer("suggested_interval_value"),
  manualScheduleReason:   text("manual_schedule_reason"),
  notes:                  text("notes"),
  /**
   * Características con que se armó el checklist (2026-12), congeladas como la versión de la pauta. Si la app no las mandó, queda
   * la lista completa del catálogo (y `features_alert` lo dice). Nulo = correctiva o registro anterior a 0408.
   */
  checklistFeatures:      text("checklist_features").array(),
  /**
   * Advertencia de características que ve jefatura en el registro: `features_outdated` (las del teléfono no son las de la ficha al
   * firmar) o `features_missing` (la app no mandó características). Nulo = sin advertencia.
   */
  featuresAlert:          text("features_alert"),
  // ── PDF archivado (se genera una vez; se regenera sólo al anular) ──
  pdfStorageKey:          text("pdf_storage_key"),
  pdfGeneratedAt:         timestamp("pdf_generated_at", { withTimezone: true, mode: "string" }),
  createdAt:              timestamp("created_at", { withTimezone: true, mode: "string" }).notNull().defaultNow(),
  updatedAt:              timestamp("updated_at", { withTimezone: true, mode: "string" }).notNull().defaultNow(),
}, (table) => [
  uniqueIndex("mant_records_folio_unique").on(table.folio),
  index("mant_records_vehicle_date_idx").on(table.vehicleId, table.workDate.desc()),
  index("mant_records_worksite_date_idx").on(table.worksiteId, table.workDate),
  index("mant_records_registered_by_idx").on(table.registeredBy),
  index("mant_records_executor_idx").on(table.executorUserId),
  index("mant_records_status_idx").on(table.status),
  index("mant_records_review_idx").on(table.review),
  index("mant_records_work_order_idx").on(table.workOrderId),
  // FKs sin índice: sin ellas el borrado/edición de la fila referida recorre la
  // tabla completa para validar la FK (auditoría 2026-11-04, E2).
  index("mant_records_duplicate_of_record_id_idx").on(table.duplicateOfRecordId),
  index("mant_records_corrects_record_id_idx").on(table.correctsRecordId),
  index("mant_records_executor_workshop_id_idx").on(table.executorWorkshopId),
  check("mant_records_kind_valid", sql`${table.kind} IN ('P', 'C')`),
  check("mant_records_unit_valid", sql`${table.unit} IN ('km', 'h')`),
  check("mant_records_reading_valid", sql`${table.reading} >= 0`),
  check("mant_records_status_valid", sql`${table.status} IN ('vigente', 'anulado')`),
  check("mant_records_review_valid", sql`${table.review} IN ('pendiente', 'observado', 'revisado')`),
  check("mant_records_executor_valid", sql`
    (${table.executorKind} = 'yo' AND ${table.executorUserId} = ${table.registeredBy} AND ${table.executorWorkshopId} IS NULL)
    OR (${table.executorKind} = 'otro_mecanico' AND ${table.executorUserId} IS NOT NULL AND ${table.executorWorkshopId} IS NULL)
    OR (${table.executorKind} = 'externo' AND ${table.executorWorkshopId} IS NOT NULL AND ${table.executorUserId} IS NULL)
  `),
  // El taller de quien hizo el trabajo es EXTERNO: con el check de arriba, `executor_kind` vale 'externo' siempre que
  // hay taller, y la FK compuesta exige que el taller sea de ese tipo (un taller propio no puede figurar como ejecutor
  // externo, 2026-12-17). Sin taller (MATCH SIMPLE) no se comprueba.
  foreignKey({
    columns: [table.executorWorkshopId, table.executorKind],
    foreignColumns: [mantWorkshops.id, mantWorkshops.kind],
    name: "mant_records_executor_workshop_kind_fk",
  }).onDelete("restrict"),
  check("mant_records_preventive_complete", sql`
    ${table.kind} <> 'P' OR (
      ${table.scheduleVersion} IS NOT NULL AND ${table.scheduleNameSnapshot} IS NOT NULL
      AND ${table.intervalValue} IS NOT NULL AND ${table.suggestedIntervalValue} IS NOT NULL
      AND char_length(trim(coalesce(${table.notes}, ''))) >= 3
      AND (${table.intervalValue} = ${table.suggestedIntervalValue}
           OR char_length(trim(coalesce(${table.manualScheduleReason}, ''))) >= 3)
    )
  `),
  check("mant_records_checklist_features_valid", sql`${table.checklistFeatures} <@ ${FEATURE_LIST_SQL}`),
  check("mant_records_features_alert_valid", sql`${table.featuresAlert} IS NULL OR ${table.featuresAlert} IN ('features_outdated', 'features_missing')`),
])

/** Resultado de cada ítem de una preventiva, con su snapshot de nombre y sistema. */
export const mantRecordItems = pgTable("mant_record_items", {
  id:                  text("id").primaryKey(),
  recordId:            text("record_id").notNull().references(() => mantRecords.id, { onDelete: "cascade" }),
  itemKey:             text("item_key").notNull(),
  groupName:           text("group_name").notNull(),
  itemName:            text("item_name").notNull(),
  sortOrder:           integer("sort_order").notNull().default(0),
  value:               text("value").notNull(),
  reason:              text("reason"),
  manufacturerWarning: boolean("manufacturer_warning").notNull().default(false),
  /** Detalle del punto con que se firmó (`mant_schedule_items.detail` de la versión usada). Nulo = el punto no tenía detalle. */
  itemDetail:          text("item_detail"),
}, (table) => [
  index("mant_record_items_record_idx").on(table.recordId),
  uniqueIndex("mant_record_items_key_unique").on(table.recordId, table.itemKey),
  check("mant_record_items_value_valid", sql`${table.value} IN ('R', 'NR', 'NA')`),
  check("mant_record_items_reason_valid", sql`${table.value} <> 'NR' OR char_length(trim(coalesce(${table.reason}, ''))) >= 3`),
])

/**
 * Datos propios de una correctiva. Tipos de trabajo y aceites van como nombres (snapshot).
 * `hours` es el TOTAL (suma de `mant_record_jobs.hours`) y `work_types` la lista de nombres de
 * los trabajos: los dejan así para que el panel, la ficha y la flota no tengan que sumar.
 * `no_parts` queda en verdadero sólo si ningún trabajo usó repuestos.
 */
export const mantRecordCorrectives = pgTable("mant_record_correctives", {
  recordId:          text("record_id").primaryKey().references(() => mantRecords.id, { onDelete: "cascade" }),
  workTypes:         jsonb("work_types").$type<string[]>().notNull(),
  /** Vacío = «No se cambió aceite». */
  oils:              jsonb("oils").$type<string[]>().notNull(),
  description:       text("description").notNull(),
  noParts:           boolean("no_parts").notNull().default(false),
  hours:             numeric("hours", { precision: 4, scale: 1, mode: "number" }).notNull(),
  inWorkshop:        boolean("in_workshop").notNull(),
  workshopEntryDate: text("workshop_entry_date"),
  workOrder:         text("work_order"),
  /** Por qué sigue en taller (obligatorio si `in_workshop`). */
  workshopReason:    text("workshop_reason"),
}, (table) => [
  check("mant_record_correctives_description_valid", sql`char_length(trim(${table.description})) >= 5`),
  check("mant_record_correctives_hours_valid", sql`${table.hours} >= 0.5 AND ${table.hours} <= 72 AND (${table.hours} * 2) = floor(${table.hours} * 2)`),
  check("mant_record_correctives_workshop_valid", sql`NOT ${table.inWorkshop} OR ${table.workshopEntryDate} IS NOT NULL`),
  check("mant_record_correctives_workshop_reason_valid", sql`NOT ${table.inWorkshop} OR char_length(trim(coalesce(${table.workshopReason}, ''))) >= 5`),
  check("mant_record_correctives_work_types_valid", sql`jsonb_array_length(${table.workTypes}) >= 1`),
])

/**
 * Hito de una preventiva firmada (UI-PAN-6, 2026-11-30): qué hito cubrió, cuál tocaba al firmar y de
 * dónde salió el dato. Hija 1:1 de `mant_records` (mismo patrón que `mant_record_correctives`) y no
 * columnas de la fila firmada, porque un registro firmado nunca se edita: el backfill y la
 * confirmación de jefatura escriben el hito después de la firma sin tocar el documento ni su PDF.
 *
 * El hito es un NÚMERO GUARDADO (lectura nominal, múltiplo de la base de la pauta), no se deduce de
 * la lectura. La regla vive en `lib/mantencion/milestones.ts`; el CHECK de forma repite lo que esa
 * regla garantiza para que ningún camino escriba un hito incoherente.
 * - `covered`: hito que cubrió. Nulo sólo con `basis = 'por_confirmar'`.
 * - `due`: hito que tocaba al firmar (el pendiente de ese momento).
 * - `basis`: `pendiente`, `salto` (decisión de jefatura), `ancla` (primera sin anterior), `repetida`,
 *   `migrada` (la calculó el backfill), `confirmada` (jefatura resolvió un `por_confirmar`) o
 *   `por_confirmar`.
 * - `review_code`: por qué quedó por confirmar; obligatorio si y sólo si `por_confirmar`.
 * - `reason`/`decided_by`/`decided_at`: quién, cuándo y por qué en un `salto` o una `confirmada`.
 */
export const mantRecordMilestones = pgTable("mant_record_milestones", {
  recordId:   text("record_id").primaryKey().references(() => mantRecords.id, { onDelete: "cascade" }),
  covered:    integer("covered"),
  due:        integer("due"),
  basis:      text("basis").notNull(),
  reviewCode: text("review_code"),
  reason:     text("reason"),
  decidedBy:  text("decided_by").references(() => users.id, { onDelete: "restrict" }),
  decidedAt:  timestamp("decided_at", { withTimezone: true, mode: "string" }),
  createdAt:  timestamp("created_at", { withTimezone: true, mode: "string" }).notNull().defaultNow(),
  updatedAt:  timestamp("updated_at", { withTimezone: true, mode: "string" }).notNull().defaultNow(),
}, (table) => [
  index("mant_record_milestones_review_idx").on(table.recordId).where(sql`${table.basis} = 'por_confirmar'`),
  check("mant_record_milestones_basis_valid", sql`${table.basis} IN ('pendiente', 'salto', 'ancla', 'repetida', 'migrada', 'confirmada', 'por_confirmar')`),
  check("mant_record_milestones_shape_valid", sql`(${table.basis} = 'por_confirmar') = (${table.covered} IS NULL)
    AND (${table.basis} = 'por_confirmar') = (${table.reviewCode} IS NOT NULL)
    AND (${table.covered} IS NULL OR ${table.covered} > 0)
    AND (${table.due} IS NULL OR ${table.due} > 0)
    AND (${table.basis} NOT IN ('pendiente', 'migrada', 'ancla') OR (${table.due} IS NOT NULL AND ${table.covered} = ${table.due}))
    AND (${table.basis} <> 'salto' OR (${table.due} IS NOT NULL AND ${table.covered} > ${table.due}))
    AND (${table.basis} <> 'repetida' OR (${table.due} IS NOT NULL AND ${table.covered} < ${table.due}))
    AND (${table.basis} NOT IN ('salto', 'confirmada') OR (${table.decidedBy} IS NOT NULL AND ${table.decidedAt} IS NOT NULL AND char_length(btrim(coalesce(${table.reason}, ''))) >= 10))`),
])

/** Un trabajo de la correctiva: su tipo (snapshot de nombre), sus horas y sus repuestos. */
export const mantRecordJobs = pgTable("mant_record_jobs", {
  id:           text("id").primaryKey(),
  recordId:     text("record_id").notNull().references(() => mantRecords.id, { onDelete: "cascade" }),
  workTypeId:   text("work_type_id").notNull().references(() => mantWorkTypes.id, { onDelete: "restrict" }),
  workTypeName: text("work_type_name").notNull(),
  hours:        numeric("hours", { precision: 4, scale: 1, mode: "number" }).notNull(),
  /** «No se usaron repuestos» en este trabajo. */
  noParts:      boolean("no_parts").notNull().default(false),
  sortOrder:    integer("sort_order").notNull().default(0),
}, (table) => [
  index("mant_record_jobs_record_idx").on(table.recordId),
  index("mant_record_jobs_work_type_id_idx").on(table.workTypeId),
  uniqueIndex("mant_record_jobs_type_unique").on(table.recordId, table.workTypeId),
  check("mant_record_jobs_hours_valid", sql`${table.hours} >= 0.5 AND ${table.hours} <= 72 AND (${table.hours} * 2) = floor(${table.hours} * 2)`),
])

export const mantRecordParts = pgTable("mant_record_parts", {
  id:          text("id").primaryKey(),
  recordId:    text("record_id").notNull().references(() => mantRecords.id, { onDelete: "cascade" }),
  /** Trabajo al que pertenece. Nulo sólo por compatibilidad con filas previas: el servidor siempre lo llena. */
  jobId:       text("job_id").references(() => mantRecordJobs.id, { onDelete: "cascade" }),
  quantity:    numeric("quantity", { precision: 10, scale: 2, mode: "number" }).notNull(),
  description: text("description").notNull(),
  sortOrder:   integer("sort_order").notNull().default(0),
  /*
   * Stock (ADR mantención 0001, 2026-11-26). `source`: `stock` salió de la bodega
   * de la faena (descuenta con `egreso_mantencion`), `externo` lo trajo otro
   * (sin movimiento), `texto` = filas previas y teléfonos sin actualizar. Estas
   * columnas son operativas: el registro firmado no cambia, pero la conciliación
   * de una línea pendiente sí las escribe.
   */
  productId:           text("product_id").references(() => products.id, { onDelete: "restrict" }),
  source:              text("source").notNull().default("texto"),
  allocationId:        text("allocation_id").references((): AnyPgColumn => mantPartsAllocations.id, { onDelete: "restrict" }),
  inventoryMovementId: text("inventory_movement_id"),
  reversalMovementId:  text("reversal_movement_id"),
  /** no_aplica | descontado | pendiente_conciliar (faltó stock al sincronizar) | revertido (registro anulado) | sin_movimiento (conciliada sin bodega). */
  stockStatus:         text("stock_status").notNull().default("no_aplica"),
  /** Motivo de `pendiente_conciliar` o de la conciliación `sin_movimiento`. */
  stockNote:           text("stock_note"),
}, (table) => [
  index("mant_record_parts_record_idx").on(table.recordId),
  index("mant_record_parts_job_idx").on(table.jobId),
  // Nombres explícitos: los autogenerados pasan de 63 bytes.
  foreignKey({ columns: [table.inventoryMovementId], foreignColumns: [inventoryMovements.id], name: "mant_record_parts_movement_fk" }).onDelete("restrict"),
  foreignKey({ columns: [table.reversalMovementId], foreignColumns: [inventoryMovements.id], name: "mant_record_parts_reversal_fk" }).onDelete("restrict"),
  index("mant_record_parts_allocation_idx").on(table.allocationId),
  index("mant_record_parts_pending_idx").on(table.stockStatus).where(sql`${table.stockStatus} = 'pendiente_conciliar'`),
  uniqueIndex("mant_record_parts_movement_unique").on(table.inventoryMovementId),
  uniqueIndex("mant_record_parts_reversal_unique").on(table.reversalMovementId),
  check("mant_record_parts_quantity_positive", sql`${table.quantity} > 0`),
  check("mant_record_parts_source_valid", sql`${table.source} IN ('stock', 'externo', 'texto')`),
  check("mant_record_parts_stock_product", sql`${table.source} <> 'stock' OR ${table.productId} IS NOT NULL`),
  check("mant_record_parts_stock_status_valid", sql`
    (${table.stockStatus} = 'no_aplica' AND ${table.source} <> 'stock' AND ${table.inventoryMovementId} IS NULL AND ${table.reversalMovementId} IS NULL)
    OR (${table.stockStatus} = 'descontado' AND ${table.source} = 'stock' AND ${table.inventoryMovementId} IS NOT NULL AND ${table.reversalMovementId} IS NULL)
    OR (${table.stockStatus} = 'pendiente_conciliar' AND ${table.source} = 'stock' AND ${table.inventoryMovementId} IS NULL AND ${table.reversalMovementId} IS NULL)
    OR (${table.stockStatus} = 'revertido' AND ${table.source} = 'stock' AND ${table.inventoryMovementId} IS NOT NULL AND ${table.reversalMovementId} IS NOT NULL)
    OR (${table.stockStatus} = 'sin_movimiento' AND ${table.source} = 'stock' AND ${table.inventoryMovementId} IS NULL AND ${table.reversalMovementId} IS NULL
      AND char_length(trim(coalesce(${table.stockNote}, ''))) >= 5)
  `),
])

/**
 * Cambio de aceite de un componente (2026-12-11, reunión con el jefe de taller): un evento por componente cambiado en un registro
 * (Motor, Transmisión, Corona, Hidráulico: el catálogo `mant_oils`), con sus litros. No importa si el registro es preventivo o
 * correctivo: una caja reparada que se rellena, o 200 L de hidráulico tras cortarse un flexible, cuentan igual. Equipo y fecha
 * van copiados del registro firmado para sumar litros por equipo, componente y período sin unir todo el registro; la lectura, el
 * mecánico y la OT se leen del registro (`record_id`). Es INFORMATIVO: no cubre hitos de la pauta (el hito cubre una preventiva completa, `lib/mantencion/milestones.ts`).
 * `liters` es nulo sólo en registros de teléfonos anteriores a este cambio, que declaraban el componente sin litros.
 */
export const mantRecordOilChanges = pgTable("mant_record_oil_changes", {
  id:        text("id").primaryKey(),
  recordId:  text("record_id").notNull().references(() => mantRecords.id, { onDelete: "cascade" }),
  vehicleId: text("vehicle_id").notNull().references(() => fuelVehicles.id, { onDelete: "restrict" }),
  /** `YYYY-MM-DD`: la fecha del trabajo del registro. */
  workDate:  text("work_date").notNull(),
  oilId:     text("oil_id").notNull().references(() => mantOils.id, { onDelete: "restrict" }),
  /** Snapshot del nombre del componente al firmar. */
  component: text("component").notNull(),
  liters:    numeric("liters", { precision: 8, scale: 2, mode: "number" }),
  createdAt: timestamp("created_at", { withTimezone: true, mode: "string" }).notNull().defaultNow(),
}, (table) => [
  uniqueIndex("mant_record_oil_changes_record_oil_unique").on(table.recordId, table.oilId),
  index("mant_record_oil_changes_vehicle_date_idx").on(table.vehicleId, table.workDate),
  check("mant_record_oil_changes_liters_valid", sql`${table.liters} IS NULL OR (${table.liters} > 0 AND ${table.liters} <= 5000)`),
])

export const mantRecordDrivers = pgTable("mant_record_drivers", {
  recordId:   text("record_id").notNull().references(() => mantRecords.id, { onDelete: "cascade" }),
  driverId:   text("driver_id").notNull().references(() => mantDrivers.id, { onDelete: "restrict" }),
  driverName: text("driver_name").notNull(),
}, (table) => [
  primaryKey({ columns: [table.recordId, table.driverId], name: "mant_record_drivers_pk" }),
  index("mant_record_drivers_driver_id_idx").on(table.driverId),
])

/**
 * Foto de respaldo. Se sube ANTES que el registro (`PUT` idempotente por `id`)
 * y queda huérfana (`record_id` nulo) hasta que llega el registro que la
 * nombra. `sha256` es del archivo recibido; el teléfono lo manda y el servidor
 * lo recalcula.
 */
export const mantRecordPhotos = pgTable("mant_record_photos", {
  id:          text("id").primaryKey(),
  recordId:    text("record_id").references(() => mantRecords.id, { onDelete: "restrict" }),
  kind:        text("kind").notNull(),
  storageKey:  text("storage_key").notNull(),
  mimeType:    text("mime_type").notNull(),
  sha256:      text("sha256").notNull(),
  bytes:       integer("bytes").notNull(),
  width:       integer("width").notNull(),
  height:      integer("height").notNull(),
  exif:        jsonb("exif").$type<Record<string, string>>(),
  takenAtExif: timestamp("taken_at_exif", { withTimezone: true, mode: "string" }),
  stampedAt:   timestamp("stamped_at", { withTimezone: true, mode: "string" }).notNull(),
  receivedAt:  timestamp("received_at", { withTimezone: true, mode: "string" }).notNull().defaultNow(),
  uploadedBy:  text("uploaded_by").notNull().references(() => users.id, { onDelete: "restrict" }),
  deviceId:    text("device_id"),
  sortOrder:   integer("sort_order").notNull().default(0),
}, (table) => [
  index("mant_record_photos_record_idx").on(table.recordId),
  index("mant_record_photos_orphan_idx").on(table.uploadedBy, table.receivedAt).where(sql`${table.recordId} IS NULL`),
  /*
   * Composición de fotos garantizada por la base (auditoría 2026-11-04, 3.5).
   * La regla 8 —preventiva = 1 `filtros` + 1 `sticker`; correctiva = 1..3
   * `correctiva`— vivía sólo en `checkPhotoComposition`: una importación, una
   * corrección manual o un bug de la app podía firmar un registro con dos
   * filtros y sin sticker, y nada lo delataba después. Los dos índices son
   * parciales sobre `record_id` no nulo para no chocar con las fotos
   * huérfanas (se suben antes que el registro).
   */
  uniqueIndex("mant_record_photos_preventive_unique")
    .on(table.recordId, table.kind)
    .where(sql`${table.recordId} is not null and ${table.kind} in ('filtros','sticker')`),
  /** El orden dentro de un registro es el que declara la bitácora: no se repite. */
  uniqueIndex("mant_record_photos_record_order_unique")
    .on(table.recordId, table.sortOrder)
    .where(sql`${table.recordId} is not null`),
  check("mant_record_photos_kind_valid", sql`${table.kind} IN ('filtros', 'sticker', 'correctiva')`),
  check("mant_record_photos_sort_order_valid", sql`${table.sortOrder} >= 0`),
  check("mant_record_photos_bytes_valid", sql`${table.bytes} > 0 AND ${table.bytes} <= 10485760`),
])

/** «Sigue en taller» (nota obligatoria) o «Ya salió» (fecha). `id` lo genera el teléfono. */
export const mantWorkshopUpdates = pgTable("mant_workshop_updates", {
  id:         text("id").primaryKey(),
  recordId:   text("record_id").notNull().references(() => mantRecords.id, { onDelete: "restrict" }),
  kind:       text("kind").notNull(),
  note:       text("note"),
  exitDate:   text("exit_date"),
  userId:     text("user_id").notNull().references(() => users.id, { onDelete: "restrict" }),
  deviceId:   text("device_id"),
  createdAt:  timestamp("created_at", { withTimezone: true, mode: "string" }).notNull(),
  receivedAt: timestamp("received_at", { withTimezone: true, mode: "string" }).notNull().defaultNow(),
}, (table) => [
  index("mant_workshop_updates_record_idx").on(table.recordId, table.createdAt),
  check("mant_workshop_updates_kind_valid", sql`${table.kind} IN ('sigue', 'salio')`),
  check("mant_workshop_updates_payload_valid", sql`
    (${table.kind} = 'sigue' AND char_length(trim(coalesce(${table.note}, ''))) >= 3 AND ${table.exitDate} IS NULL)
    OR (${table.kind} = 'salio' AND ${table.exitDate} IS NOT NULL)
  `),
])

export const mantRecordVoids = pgTable("mant_record_voids", {
  id:        text("id").primaryKey(),
  recordId:  text("record_id").notNull().references(() => mantRecords.id, { onDelete: "restrict" }),
  reason:    text("reason").notNull(),
  userId:    text("user_id").notNull().references(() => users.id, { onDelete: "restrict" }),
  createdAt: timestamp("created_at", { withTimezone: true, mode: "string" }).notNull().defaultNow(),
}, (table) => [
  uniqueIndex("mant_record_voids_record_unique").on(table.recordId),
  check("mant_record_voids_reason_valid", sql`char_length(trim(${table.reason})) >= 5`),
])

export const mantRecordObservations = pgTable("mant_record_observations", {
  id:          text("id").primaryKey(),
  recordId:    text("record_id").notNull().references(() => mantRecords.id, { onDelete: "restrict" }),
  text:        text("text").notNull(),
  userId:      text("user_id").notNull().references(() => users.id, { onDelete: "restrict" }),
  createdAt:   timestamp("created_at", { withTimezone: true, mode: "string" }).notNull().defaultNow(),
  response:    text("response"),
  respondedBy: text("responded_by").references(() => users.id, { onDelete: "restrict" }),
  respondedAt: timestamp("responded_at", { withTimezone: true, mode: "string" }),
}, (table) => [
  index("mant_record_observations_record_idx").on(table.recordId, table.createdAt),
  check("mant_record_observations_text_valid", sql`char_length(trim(${table.text})) >= 3`),
  check("mant_record_observations_response_valid", sql`
    (${table.response} IS NULL AND ${table.respondedBy} IS NULL AND ${table.respondedAt} IS NULL)
    OR (char_length(trim(${table.response})) >= 2 AND ${table.respondedBy} IS NOT NULL AND ${table.respondedAt} IS NOT NULL)
  `),
])

/** Correlativo por faena y tipo (`P`, `C` y, desde 2026-11, `OT`). Se incrementa con `INSERT … ON CONFLICT DO UPDATE … RETURNING`. */
export const mantFolioCounters = pgTable("mant_folio_counters", {
  worksiteId: text("worksite_id").notNull().references(() => worksites.id, { onDelete: "restrict" }),
  kind:       text("kind").notNull(),
  last:       integer("last").notNull().default(0),
  updatedAt:  timestamp("updated_at", { withTimezone: true, mode: "string" }).notNull().defaultNow(),
}, (table) => [
  primaryKey({ columns: [table.worksiteId, table.kind], name: "mant_folio_counters_pk" }),
  check("mant_folio_counters_kind_valid", sql`${table.kind} IN ('P', 'C', 'OT')`),
])

export const mantRecordsRelations = relations(mantRecords, ({ one, many }) => ({
  vehicle:          one(fuelVehicles, { fields: [mantRecords.vehicleId], references: [fuelVehicles.id] }),
  worksite:         one(worksites, { fields: [mantRecords.worksiteId], references: [worksites.id] }),
  registeredByUser: one(users, { fields: [mantRecords.registeredBy], references: [users.id], relationName: "mant_record_registered_by" }),
  executorUser:     one(users, { fields: [mantRecords.executorUserId], references: [users.id], relationName: "mant_record_executor" }),
  executorWorkshop: one(mantWorkshops, { fields: [mantRecords.executorWorkshopId], references: [mantWorkshops.id] }),
  schedule:         one(mantSchedules, { fields: [mantRecords.scheduleId], references: [mantSchedules.id] }),
  workOrder:        one(mantWorkOrders, { fields: [mantRecords.workOrderId], references: [mantWorkOrders.id] }),
  corrective:       one(mantRecordCorrectives, { fields: [mantRecords.id], references: [mantRecordCorrectives.recordId] }),
  milestone:        one(mantRecordMilestones, { fields: [mantRecords.id], references: [mantRecordMilestones.recordId] }),
  items:            many(mantRecordItems),
  jobs:             many(mantRecordJobs),
  parts:            many(mantRecordParts),
  drivers:          many(mantRecordDrivers),
  photos:           many(mantRecordPhotos),
  workshopUpdates:  many(mantWorkshopUpdates),
  observations:     many(mantRecordObservations),
}))

export const mantRecordMilestonesRelations = relations(mantRecordMilestones, ({ one }) => ({
  record:    one(mantRecords, { fields: [mantRecordMilestones.recordId], references: [mantRecords.id] }),
  decidedByUser: one(users, { fields: [mantRecordMilestones.decidedBy], references: [users.id] }),
}))

export const mantRecordItemsRelations = relations(mantRecordItems, ({ one }) => ({
  record: one(mantRecords, { fields: [mantRecordItems.recordId], references: [mantRecords.id] }),
}))
export const mantRecordJobsRelations = relations(mantRecordJobs, ({ one, many }) => ({
  record: one(mantRecords, { fields: [mantRecordJobs.recordId], references: [mantRecords.id] }),
  parts:  many(mantRecordParts),
}))
export const mantRecordPartsRelations = relations(mantRecordParts, ({ one }) => ({
  record: one(mantRecords, { fields: [mantRecordParts.recordId], references: [mantRecords.id] }),
  job:    one(mantRecordJobs, { fields: [mantRecordParts.jobId], references: [mantRecordJobs.id] }),
}))
export const mantRecordDriversRelations = relations(mantRecordDrivers, ({ one }) => ({
  record: one(mantRecords, { fields: [mantRecordDrivers.recordId], references: [mantRecords.id] }),
  driver: one(mantDrivers, { fields: [mantRecordDrivers.driverId], references: [mantDrivers.id] }),
}))
export const mantRecordPhotosRelations = relations(mantRecordPhotos, ({ one }) => ({
  record: one(mantRecords, { fields: [mantRecordPhotos.recordId], references: [mantRecords.id] }),
}))
export const mantWorkshopUpdatesRelations = relations(mantWorkshopUpdates, ({ one }) => ({
  record: one(mantRecords, { fields: [mantWorkshopUpdates.recordId], references: [mantRecords.id] }),
  user:   one(users, { fields: [mantWorkshopUpdates.userId], references: [users.id] }),
}))
export const mantRecordObservationsRelations = relations(mantRecordObservations, ({ one }) => ({
  record: one(mantRecords, { fields: [mantRecordObservations.recordId], references: [mantRecords.id] }),
}))
