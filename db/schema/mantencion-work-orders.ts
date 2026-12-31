import { relations, sql } from "drizzle-orm"
import { boolean, check, foreignKey, index, integer, jsonb, numeric, pgTable, text, timestamp, uniqueIndex } from "drizzle-orm/pg-core"
import { fuelVehicles } from "./fuel-vehicles"
import { users } from "./users"
import { worksites } from "./worksites"
import { mantDrivers, mantWorkshops } from "./mantencion-catalogs"
import { preventionInspectionFindings } from "./prevention/inspections"
import { mantRecords, type MantEquipmentSnapshot } from "./mantencion-records"
import { mantSchedules } from "./mantencion-schedules"
// Ruta relativa, como en `mantencion-records.ts`: drizzle-kit no resuelve el alias `@/`.
import { EQUIPMENT_SYSTEMS } from "../../lib/mantencion/equipment-systems"

const EQUIPMENT_SYSTEMS_SQL = sql.raw(`ARRAY[${EQUIPMENT_SYSTEMS.map((system) => `'${system}'`).join(", ")}]::text[]`)

/**
 * Orden de trabajo de reparación/mantención (2026-11-02), calcada del talonario
 * «Orden de Trabajo Reparación/Mantención» de Chome.
 *
 * La OT es el sobre del trabajo: quién la pidió y qué, a quién se le asignó, el
 * ingreso y la salida del taller, y las dos recepciones. El trabajo en sí lo
 * firma el mecánico con la correctiva o preventiva de la app, enlazada por
 * `mant_records.work_order_id`. Así la hoja de vida del equipo tiene una sola
 * fuente.
 *
 * Estados: solicitada → asignada → en_ejecucion → trabajo_terminado →
 * recepcionada → cerrada (la «Recepción en faena» es la conformidad), más
 * anulada. Un rechazo en cualquiera de las dos recepciones devuelve la OT a
 * en_ejecucion con el mismo mecánico. Las reglas de transición viven en
 * `lib/mantencion/work-order-states.ts`; los `check` de abajo garantizan en la
 * base que cada estado lleve los datos que le corresponden.
 */
export const mantWorkOrders = pgTable("mant_work_orders", {
  id:                    text("id").primaryKey(),
  folio:                 text("folio").notNull(),
  /** Idempotencia del alta web: el formulario genera el UUID al abrirse. */
  clientRequestId:       text("client_request_id"),
  vehicleId:             text("vehicle_id").notNull().references(() => fuelVehicles.id, { onDelete: "restrict" }),
  /** Faena del equipo al crear la OT. No se mueve: el folio la usa. */
  worksiteId:            text("worksite_id").notNull().references(() => worksites.id, { onDelete: "restrict" }),
  equipmentSnapshot:     jsonb("equipment_snapshot").$type<MantEquipmentSnapshot>().notNull(),
  // ── Cabecera del papel ──
  repair:                boolean("repair").notNull().default(false),
  maintenance:           boolean("maintenance").notNull().default(false),
  /** FECHA OT. */
  requestDate:           text("request_date").notNull(),
  requestedByUserId:     text("requested_by_user_id").notNull().references(() => users.id, { onDelete: "restrict" }),
  /** SOLICITANTE: por defecto quien la crea; editable (puede pedirla otra persona). */
  requesterName:         text("requester_name").notNull(),
  /** REPARACIÓN: lo que se pide reparar. */
  repairDescription:     text("repair_description"),
  observations:          text("observations"),
  // ── Flujo ──
  status:                text("status").notNull().default("solicitada"),
  version:               integer("version").notNull().default(1),
  rejectionCount:        integer("rejection_count").notNull().default(0),
  // ── Asignación ──
  assignedToUserId:      text("assigned_to_user_id").references(() => users.id, { onDelete: "restrict" }),
  assignedByUserId:      text("assigned_by_user_id").references(() => users.id, { onDelete: "restrict" }),
  assignedAt:            timestamp("assigned_at", { withTimezone: true, mode: "string" }),
  // ── INGRESO A TALLER ──
  workshopKind:          text("workshop_kind"),
  workshopId:            text("workshop_id").references(() => mantWorkshops.id, { onDelete: "restrict" }),
  workshopName:          text("workshop_name"),
  /** Encargado del taller. */
  workshopManagerName:   text("workshop_manager_name"),
  operatorDriverId:      text("operator_driver_id").references(() => mantDrivers.id, { onDelete: "restrict" }),
  operatorName:          text("operator_name"),
  /** Fecha y hora de ingreso declaradas. */
  workshopEntryAt:       timestamp("workshop_entry_at", { withTimezone: true, mode: "string" }),
  entryOdometer:         numeric("entry_odometer", { precision: 14, scale: 1, mode: "number" }),
  entryHourmeter:        numeric("entry_hourmeter", { precision: 14, scale: 1, mode: "number" }),
  /** Fec. estimada entrega: la fecha de disponibilidad comprometida. */
  estimatedDeliveryDate: text("estimated_delivery_date"),
  startedByUserId:       text("started_by_user_id").references(() => users.id, { onDelete: "restrict" }),
  startedAt:             timestamp("started_at", { withTimezone: true, mode: "string" }),
  // ── SALIDA TALLER ──
  /** Fecha y hora real de salida: la disponibilidad efectiva. */
  workshopExitAt:        timestamp("workshop_exit_at", { withTimezone: true, mode: "string" }),
  finishedByUserId:      text("finished_by_user_id").references(() => users.id, { onDelete: "restrict" }),
  finishedAt:            timestamp("finished_at", { withTimezone: true, mode: "string" }),
  // ── RECEPCIÓN (quien retira el equipo del taller) ──
  receivedAt:            timestamp("received_at", { withTimezone: true, mode: "string" }),
  /** «Sr.»: quien recibió físicamente; puede no tener cuenta en la plataforma. */
  receiverName:          text("receiver_name"),
  receivedByUserId:      text("received_by_user_id").references(() => users.id, { onDelete: "restrict" }),
  receivedRecordedAt:    timestamp("received_recorded_at", { withTimezone: true, mode: "string" }),
  // ── RECEPCIÓN EN FAENA = conformidad ──
  faenaReceivedAt:       timestamp("faena_received_at", { withTimezone: true, mode: "string" }),
  faenaReceiverName:     text("faena_receiver_name"),
  faenaReceivedByUserId: text("faena_received_by_user_id").references(() => users.id, { onDelete: "restrict" }),
  closedAt:              timestamp("closed_at", { withTimezone: true, mode: "string" }),
  // ── Anulación ──
  voidedByUserId:        text("voided_by_user_id").references(() => users.id, { onDelete: "restrict" }),
  voidedAt:              timestamp("voided_at", { withTimezone: true, mode: "string" }),
  voidReason:            text("void_reason"),
  /** Hallazgo de inspección que originó la OT (FK con nombre corto, abajo). */
  inspectionFindingId:   text("inspection_finding_id"),
  // ── Trinorma (2026-11-21, R4) ──
  /**
   * Preventiva, correctiva o predictiva. Null en las OT anteriores («No
   * informado»): no se reclasifican. Es obligatorio en las OT nuevas sólo con
   * `ops.mantencion.ot_action_type_required` encendido. Las casillas del papel
   * (`repair`, `maintenance`) se conservan.
   */
  actionType:            text("action_type"),
  /** Especialidades del trabajo: mecánica, eléctrica, soldadura, hidráulica. */
  specialties:           text("specialties").array(),
  // ── Dónde falla y si detiene el equipo (ficha con el camión, 2026-12-31) ──
  /**
   * Partes del equipo que afecta (`EQUIPMENT_SYSTEMS`), en el orden del catálogo. Null = no se informó: las OT anteriores, las que
   * nacen de un hallazgo o del aviso del mecánico, y las que alguien dejó en blanco porque no lo sabía.
   */
  affectedSystems:       text("affected_systems").array(),
  /**
   * «¿Puede seguir trabajando?»: `false` = la falla deja el equipo detenido. Sólo de una reparación; null = no se preguntó.
   * Le da prioridad a la OT y su color en la ficha. NO cambia el estado operativo del equipo, que sigue saliendo de las OT en
   * taller (`work-orders/vehicle-status.ts`).
   */
  canKeepWorking:        boolean("can_keep_working"),
  /** Horas hombre del trabajo. Sólo horas: la mano de obra interna no se valoriza. */
  laborHours:            numeric("labor_hours", { precision: 8, scale: 2, mode: "number" }),
  /**
   * Dónde se ejecutó, si fue en otra faena (un taller de faena que atiende
   * equipos de otra). La faena de imputación sigue siendo `worksite_id`.
   */
  executionWorksiteId:   text("execution_worksite_id").references(() => worksites.id, { onDelete: "restrict" }),
  /** Trabajo realizado, en palabras de quien lo hizo. */
  workPerformed:         text("work_performed"),
  // ── Cierre Trinorma (2026-12, WP3) ──
  /** Diagnóstico de la falla. Una correctiva no cierra sin él (cuando las reglas de cierre aplican). */
  diagnosis:             text("diagnosis"),
  /**
   * Pauta y servicio elegidos en una preventiva, fijados al terminar desde su registro enlazado
   * (`mant_records.schedule_id` e `interval_value`). `suggested_*` es lo que tocaba: la pauta del
   * equipo y el servicio que sugirió el hito. Si difieren, `deviation_reason` es opcional: el mecánico
   * elige la pauta sin motivo (Trinorma 2026-12). Un servicio distinto lo exige ya el registro.
   */
  scheduleId:            text("schedule_id").references(() => mantSchedules.id, { onDelete: "set null" }),
  scheduleInterval:      integer("schedule_interval"),
  suggestedScheduleId:   text("suggested_schedule_id").references(() => mantSchedules.id, { onDelete: "set null" }),
  suggestedInterval:     integer("suggested_interval"),
  deviationReason:       text("deviation_reason"),
  /**
   * Versión de las reglas de cierre con que nació la OT (1 = Trinorma 2026-12). Nulo = OT anterior a esas reglas:
   * se cierra como antes, sin exigirle diagnóstico, pauta ni fotos que nunca se pidieron. Ver `closure.ts`.
   */
  closureRulesVersion:   integer("closure_rules_version"),
  createdAt:             timestamp("created_at", { withTimezone: true, mode: "string" }).notNull().defaultNow(),
  updatedAt:             timestamp("updated_at", { withTimezone: true, mode: "string" }).notNull().defaultNow(),
}, (table) => [
  // Nombre explícito: el autogenerado pasa de 63 bytes y Postgres lo truncaría.
  foreignKey({
    columns: [table.inspectionFindingId],
    foreignColumns: [preventionInspectionFindings.id],
    name: "mant_work_orders_finding_fk",
  }).onDelete("set null"),
  uniqueIndex("mant_work_orders_folio_unique").on(table.folio),
  uniqueIndex("mant_work_orders_client_request_unique").on(table.clientRequestId),
  // Un hallazgo deriva a lo más una OT viva. Anularla o cerrarla permite derivar otra:
  // si Prevención cancela la CAPA después de cerrada la OT y vuelve a derivar, el
  // trabajo nuevo va en una OT nueva y la cerrada queda como historia (2026-11-12).
  uniqueIndex("mant_work_orders_finding_unique").on(table.inspectionFindingId)
    .where(sql`${table.inspectionFindingId} IS NOT NULL AND ${table.status} NOT IN ('anulada', 'cerrada')`),
  index("mant_work_orders_status_idx").on(table.status),
  index("mant_work_orders_worksite_status_idx").on(table.worksiteId, table.status),
  index("mant_work_orders_assigned_status_idx").on(table.assignedToUserId, table.status),
  index("mant_work_orders_vehicle_created_idx").on(table.vehicleId, table.createdAt.desc()),
  check("mant_work_orders_status_valid", sql`${table.status} IN ('solicitada', 'asignada', 'en_ejecucion', 'trabajo_terminado', 'recepcionada', 'cerrada', 'anulada')`),
  check("mant_work_orders_kind_valid", sql`${table.repair} OR ${table.maintenance}`),
  check("mant_work_orders_repair_description_valid", sql`NOT ${table.repair} OR char_length(trim(coalesce(${table.repairDescription}, ''))) >= 5`),
  check("mant_work_orders_requester_valid", sql`char_length(trim(${table.requesterName})) >= 2`),
  check("mant_work_orders_assignment_valid", sql`
    (${table.status} = 'solicitada' AND ${table.assignedToUserId} IS NULL)
    OR (${table.status} IN ('asignada', 'en_ejecucion', 'trabajo_terminado', 'recepcionada', 'cerrada') AND ${table.assignedToUserId} IS NOT NULL)
    OR ${table.status} = 'anulada'
  `),
  check("mant_work_orders_entry_valid", sql`
    ${table.status} NOT IN ('en_ejecucion', 'trabajo_terminado', 'recepcionada', 'cerrada')
    OR (${table.workshopEntryAt} IS NOT NULL AND ${table.estimatedDeliveryDate} IS NOT NULL AND ${table.startedAt} IS NOT NULL AND ${table.workshopKind} IS NOT NULL)
  `),
  // Propio (`interno`) con o sin taller del catálogo: sin taller = «Sin taller (en la faena)» y las OT anteriores a los
  // talleres propios (2026-12-17). Externo, siempre con su taller. Que el taller sea del mismo tipo lo garantiza la FK
  // compuesta de abajo.
  check("mant_work_orders_workshop_valid", sql`
    ${table.workshopKind} IS NULL
    OR ${table.workshopKind} = 'interno'
    OR (${table.workshopKind} = 'externo' AND ${table.workshopId} IS NOT NULL)
  `),
  // Con taller, su tipo es el de la OT (MATCH SIMPLE: sin taller no se comprueba). Nombre explícito: el automático pasa de 63 bytes.
  foreignKey({
    columns: [table.workshopId, table.workshopKind],
    foreignColumns: [mantWorkshops.id, mantWorkshops.kind],
    name: "mant_work_orders_workshop_kind_fk",
  }).onDelete("restrict"),
  check("mant_work_orders_exit_valid", sql`
    (${table.status} IN ('trabajo_terminado', 'recepcionada', 'cerrada')
      AND ${table.workshopExitAt} IS NOT NULL AND ${table.finishedAt} IS NOT NULL AND ${table.workshopExitAt} >= ${table.workshopEntryAt})
    OR (${table.status} NOT IN ('trabajo_terminado', 'recepcionada', 'cerrada') AND ${table.status} <> 'anulada'
      AND ${table.workshopExitAt} IS NULL AND ${table.finishedAt} IS NULL)
    OR ${table.status} = 'anulada'
  `),
  check("mant_work_orders_reception_valid", sql`
    (${table.status} IN ('recepcionada', 'cerrada')
      AND ${table.receivedAt} IS NOT NULL AND ${table.receivedByUserId} IS NOT NULL AND ${table.receivedRecordedAt} IS NOT NULL
      AND char_length(trim(coalesce(${table.receiverName}, ''))) >= 2)
    OR (${table.status} NOT IN ('recepcionada', 'cerrada') AND ${table.status} <> 'anulada'
      AND ${table.receivedAt} IS NULL AND ${table.receivedByUserId} IS NULL AND ${table.receivedRecordedAt} IS NULL AND ${table.receiverName} IS NULL)
    OR ${table.status} = 'anulada'
  `),
  check("mant_work_orders_closure_valid", sql`
    (${table.status} = 'cerrada'
      AND ${table.faenaReceivedAt} IS NOT NULL AND ${table.faenaReceivedByUserId} IS NOT NULL AND ${table.closedAt} IS NOT NULL
      AND char_length(trim(coalesce(${table.faenaReceiverName}, ''))) >= 2)
    OR (${table.status} <> 'cerrada'
      AND ${table.faenaReceivedAt} IS NULL AND ${table.faenaReceivedByUserId} IS NULL AND ${table.closedAt} IS NULL AND ${table.faenaReceiverName} IS NULL)
  `),
  check("mant_work_orders_void_valid", sql`
    (${table.status} = 'anulada' AND ${table.voidedAt} IS NOT NULL AND ${table.voidedByUserId} IS NOT NULL
      AND char_length(trim(coalesce(${table.voidReason}, ''))) >= 5)
    OR (${table.status} <> 'anulada' AND ${table.voidedAt} IS NULL AND ${table.voidedByUserId} IS NULL AND ${table.voidReason} IS NULL)
  `),
  check("mant_work_orders_action_type_valid", sql`${table.actionType} IS NULL OR ${table.actionType} IN ('preventiva', 'correctiva', 'predictiva')`),
  check("mant_work_orders_specialties_valid", sql`${table.specialties} IS NULL OR ${table.specialties} <@ ARRAY['mecanica', 'electrica', 'soldadura', 'hidraulica']::text[]`),
  check("mant_work_orders_affected_systems_valid", sql`${table.affectedSystems} IS NULL OR (cardinality(${table.affectedSystems}) > 0 AND ${table.affectedSystems} <@ ${EQUIPMENT_SYSTEMS_SQL})`),
  check("mant_work_orders_can_keep_working_valid", sql`${table.canKeepWorking} IS NULL OR ${table.repair}`),
  check("mant_work_orders_labor_hours_valid", sql`${table.laborHours} IS NULL OR (${table.laborHours} >= 0 AND ${table.laborHours} <= 10000)`),
  index("mant_work_orders_action_type_idx").on(table.actionType),
  index("mant_work_orders_schedule_idx").on(table.scheduleId),
  index("mant_work_orders_suggested_schedule_idx").on(table.suggestedScheduleId),
  check("mant_work_orders_closure_rules_valid", sql`${table.closureRulesVersion} IS NULL OR ${table.closureRulesVersion} >= 1`),
  check("mant_work_orders_schedule_valid", sql`
    (${table.scheduleId} IS NULL) = (${table.scheduleInterval} IS NULL)
    AND (${table.scheduleInterval} IS NULL OR ${table.scheduleInterval} > 0)
    AND (${table.suggestedInterval} IS NULL OR ${table.suggestedInterval} > 0)
  `),
  check("mant_work_orders_readings_valid", sql`coalesce(${table.entryOdometer}, 0) >= 0 AND coalesce(${table.entryHourmeter}, 0) >= 0`),
  check("mant_work_orders_counters_valid", sql`${table.version} >= 1 AND ${table.rejectionCount} >= 0`),
])

/**
 * Ítems pedidos en la OT, con su SÍ/NO. `anexo` = «Trabajos anexos
 * (reparación)»; `mantencion` = «Registro de mantenciones solicitadas o
 * asignadas en taller». `origin` dice si venía en la solicitud o lo agregó el
 * taller. Máximo 12 por tipo, como el talonario (lo controla el servicio).
 */
export const mantWorkOrderItems = pgTable("mant_work_order_items", {
  id:              text("id").primaryKey(),
  workOrderId:     text("work_order_id").notNull().references(() => mantWorkOrders.id, { onDelete: "cascade" }),
  kind:            text("kind").notNull(),
  origin:          text("origin").notNull().default("solicitud"),
  description:     text("description").notNull(),
  sortOrder:       integer("sort_order").notNull().default(0),
  done:            text("done"),
  note:            text("note"),
  markedByUserId:  text("marked_by_user_id").references(() => users.id, { onDelete: "restrict" }),
  markedAt:        timestamp("marked_at", { withTimezone: true, mode: "string" }),
  createdByUserId: text("created_by_user_id").notNull().references(() => users.id, { onDelete: "restrict" }),
  createdAt:       timestamp("created_at", { withTimezone: true, mode: "string" }).notNull().defaultNow(),
}, (table) => [
  index("mant_work_order_items_order_idx").on(table.workOrderId, table.kind, table.sortOrder),
  check("mant_work_order_items_kind_valid", sql`${table.kind} IN ('anexo', 'mantencion')`),
  check("mant_work_order_items_origin_valid", sql`${table.origin} IN ('solicitud', 'taller')`),
  check("mant_work_order_items_description_valid", sql`char_length(trim(${table.description})) >= 3`),
  check("mant_work_order_items_mark_valid", sql`
    (${table.done} IS NULL AND ${table.markedByUserId} IS NULL AND ${table.markedAt} IS NULL)
    OR (${table.done} IN ('si', 'no') AND ${table.markedByUserId} IS NOT NULL AND ${table.markedAt} IS NOT NULL)
  `),
])

/**
 * Historial de la OT: cada transición y cada cambio (fecha estimada, ítems,
 * registro enlazado). `client_op_id` es la clave de idempotencia de lo que
 * envía el teléfono: la misma operación llega tres veces y queda un evento.
 */
export const mantWorkOrderEvents = pgTable("mant_work_order_events", {
  id:          text("id").primaryKey(),
  workOrderId: text("work_order_id").notNull().references(() => mantWorkOrders.id, { onDelete: "cascade" }),
  type:        text("type").notNull(),
  fromStatus:  text("from_status"),
  toStatus:    text("to_status"),
  reason:      text("reason"),
  changeSet:   jsonb("change_set").$type<Record<string, unknown>>(),
  actorUserId: text("actor_user_id").notNull().references(() => users.id, { onDelete: "restrict" }),
  deviceId:    text("device_id"),
  clientOpId:  text("client_op_id"),
  createdAt:   timestamp("created_at", { withTimezone: true, mode: "string" }).notNull().defaultNow(),
}, (table) => [
  index("mant_work_order_events_order_idx").on(table.workOrderId, table.createdAt),
  uniqueIndex("mant_work_order_events_client_op_unique").on(table.clientOpId),
  check("mant_work_order_events_type_valid", sql`${table.type} IN ('created', 'edited', 'assigned', 'unassigned', 'taken', 'started', 'entry_updated', 'estimate_changed', 'item_added', 'items_marked', 'finished', 'received', 'rejected', 'conformed', 'voided', 'reopened', 'record_linked', 'parts_note_created', 'parts_note_resolved', 'parts_allocated', 'parts_consumed', 'parts_released')`),
])

export const mantWorkOrdersRelations = relations(mantWorkOrders, ({ one, many }) => ({
  vehicle:        one(fuelVehicles, { fields: [mantWorkOrders.vehicleId], references: [fuelVehicles.id] }),
  worksite:       one(worksites, { fields: [mantWorkOrders.worksiteId], references: [worksites.id] }),
  requestedBy:    one(users, { fields: [mantWorkOrders.requestedByUserId], references: [users.id], relationName: "mant_work_order_requested_by" }),
  assignedTo:     one(users, { fields: [mantWorkOrders.assignedToUserId], references: [users.id], relationName: "mant_work_order_assigned_to" }),
  workshop:       one(mantWorkshops, { fields: [mantWorkOrders.workshopId], references: [mantWorkshops.id] }),
  operatorDriver: one(mantDrivers, { fields: [mantWorkOrders.operatorDriverId], references: [mantDrivers.id] }),
  finding:        one(preventionInspectionFindings, { fields: [mantWorkOrders.inspectionFindingId], references: [preventionInspectionFindings.id] }),
  items:          many(mantWorkOrderItems),
  events:         many(mantWorkOrderEvents),
  records:        many(mantRecords),
}))

export const mantWorkOrderItemsRelations = relations(mantWorkOrderItems, ({ one }) => ({
  workOrder: one(mantWorkOrders, { fields: [mantWorkOrderItems.workOrderId], references: [mantWorkOrders.id] }),
}))

export const mantWorkOrderEventsRelations = relations(mantWorkOrderEvents, ({ one }) => ({
  workOrder: one(mantWorkOrders, { fields: [mantWorkOrderEvents.workOrderId], references: [mantWorkOrders.id] }),
}))
