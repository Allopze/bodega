import type { Priority } from "@/components/ui/priority-badge"

/**
 * Vocabulario único del PDTP (TASK-UI-012).
 *
 * El estado de un programa y el de una ejecución se pintaban con tres mapas
 * distintos —controles de ciclo de vida, tabla de hojas y un ternario en el
 * listado de programas— y en tres pantallas se imprimía el enum crudo
 * (`active`, `submitted`). Eso produce sinónimos ("Cerrado"/"Completado") y
 * jerga de implementación visible. Un único mapa por familia evita ambas cosas.
 */

export type PdtpProgramStatus = "draft" | "in_review" | "rejected" | "active" | "closed" | "archived"

export const PDTP_PROGRAM_STATUS_LABELS: Record<PdtpProgramStatus, string> = {
  draft: "Borrador",
  in_review: "En revisión",
  rejected: "Rechazado",
  active: "Activo",
  closed: "Cerrado",
  archived: "Archivado",
}

/** Un estado desconocido se muestra tal cual: preferimos un dato raro visible a uno silenciado. */
export function pdtpProgramStatusLabel(status: string): string {
  return PDTP_PROGRAM_STATUS_LABELS[status as PdtpProgramStatus] ?? status
}

/**
 * Variant de presentación para el estado del programa. Vivía duplicado como un
 * `STATUS_VARIANT` local en `program-lifecycle-controls.tsx` y, por separado,
 * como un ternario de 3 casillas en el listado de programas — el mismo
 * programa se veía "Borrador" (sans, minúscula) en la lista y "BORRADOR"
 * (mono, mayúscula) en el detalle, porque sólo el detalle pasaba por
 * `MetaBadge`. Un único mapa evita ambas cosas.
 */
export function pdtpProgramStatusVariant(status: string): "default" | "warning" | "danger" | "success" | "outline" {
  switch (status as PdtpProgramStatus) {
    case "draft": return "default"
    case "in_review": return "warning"
    case "rejected": return "danger"
    case "active": return "success"
    case "closed": return "outline"
    case "archived": return "outline"
    default: return "outline"
  }
}

export type PdtpExecutionStatus = "draft" | "submitted" | "approved" | "rejected"

export const PDTP_EXECUTION_STATUS_LABELS: Record<PdtpExecutionStatus, string> = {
  draft: "Borrador",
  submitted: "Enviada",
  approved: "Aprobada",
  rejected: "Rechazada",
}

export function pdtpExecutionStatusLabel(status: string): string {
  return PDTP_EXECUTION_STATUS_LABELS[status as PdtpExecutionStatus] ?? status
}

export type PdtpActionStatus = "pendiente" | "en_proceso" | "completado" | "verificado" | "reabierto"

export const PDTP_ACTION_STATUS_LABELS: Record<PdtpActionStatus, string> = {
  pendiente: "Pendiente",
  en_proceso: "En proceso",
  completado: "Completado",
  verificado: "Verificado",
  reabierto: "Reabierto",
}

/** Variant de presentación para acciones/planes de acción. Vencida gana siempre. */
export function pdtpActionStatusVariant(estado: string, vencida: boolean): "default" | "info" | "warning" | "success" | "danger" {
  if (vencida) return "danger"
  switch (estado) {
    case "verificado": return "success"
    case "completado": return "info"
    case "en_proceso": return "warning"
    case "reabierto":  return "danger"
    default:           return "default"
  }
}

/**
 * Tipos de desvío por celda (`pdtp_execution_deviations.kind`). Vive acá, no
 * en `lib/services/pdtp/deviations.ts`, porque las etiquetas las consume la
 * UI cliente y ese módulo importa `@/db` — arrastrarlo al bundle del
 * navegador por tres strings no corresponde.
 */
export type PdtpDeviationKindValue = "not_performed" | "not_applicable" | "reprogrammed"

export const PDTP_DEVIATION_KIND_LABELS: Record<PdtpDeviationKindValue, string> = {
  not_performed: "No realizada",
  not_applicable: "No aplica",
  reprogrammed: "Reprogramada",
}

/** Descripción corta de lo que cada tipo hace con lo planificado. */
export const PDTP_DEVIATION_KIND_HINTS: Record<PdtpDeviationKindValue, string> = {
  not_performed: "La semana se sigue exigiendo y queda registrado por qué no se hizo.",
  not_applicable: "La semana deja de exigirse, pero recién cuando otra persona con permiso de aprobación lo revise: mientras tanto sigue contando.",
  reprogrammed: "Lo planificado se traslada a otra semana del mismo año.",
}

/**
 * «No aplica» y cancelación sobre una FECHA de una actividad con calendario
 * propio (`pdtp_scheduled_instances`). Es el equivalente, por fecha, de los
 * desvíos de semana de arriba.
 */
export type PdtpOccurrenceOutcomeValue = "not_applicable" | "cancelled"

/** Lo que se pide, en el formulario. */
export const PDTP_OCCURRENCE_OUTCOME_LABELS: Record<PdtpOccurrenceOutcomeValue, string> = {
  not_applicable: "No aplica",
  cancelled: "Cancelar la fecha",
}

/** Lo pedido, ya como hecho: en la lista de la fila y en la marca del mes. */
export function pdtpOccurrenceOutcomeName(outcome: PdtpOccurrenceOutcomeValue): string {
  return outcome === "cancelled" ? "Cancelación" : "No aplica"
}

export const PDTP_OCCURRENCE_OUTCOME_HINTS: Record<PdtpOccurrenceOutcomeValue, string> = {
  not_applicable: "La fecha ya llegó y en esta faena no correspondía hacerla. Deja de exigirse cuando otra persona con permiso de aprobación lo revise: mientras tanto sigue contando.",
  cancelled: "La fecha sobra o quedó mal programada, aunque todavía no llegue. Deja de exigirse cuando otra persona con permiso de aprobación lo revise: mientras tanto sigue contando.",
}

/**
 * Estado de una actividad en el reporte de gestión. Lo usan la pantalla, el
 * Excel y el filtro, para que el rótulo y lo filtrado sean lo mismo.
 *
 * Sin nada planificado en los meses elegidos no hay avance que medir: no es una
 * desviación ni le falta un desvío que explicar (F132). Una retirada se rotula
 * y tampoco se cuenta (PRG-17).
 */
export type PdtpReportActivityStatus = "retired" | "no_plan" | "meets" | "deviates"

export const PDTP_REPORT_ACTIVITY_STATUS_LABELS: Record<PdtpReportActivityStatus, string> = {
  retired: "Retirada",
  no_plan: "Sin plan en el período",
  meets: "Cumple meta",
  deviates: "En desviación",
}

export function pdtpReportActivityStatus(row: { retired?: boolean; percent: number | null; meetsTarget: boolean }): PdtpReportActivityStatus {
  if (row.retired) return "retired"
  if (row.percent === null) return "no_plan"
  return row.meetsTarget ? "meets" : "deviates"
}

export function pdtpDeviationKindLabel(kind: string): string {
  return PDTP_DEVIATION_KIND_LABELS[kind as PdtpDeviationKindValue] ?? kind
}

/**
 * Cuándo debe realizarse una actividad (`pdtp_activities.schedule_mode`).
 * Se imprimía crudo (`scheduled`) en la tabla de Aplicabilidad; el copy en
 * español ya existía suelto en el constructor de actividades y en la pestaña
 * de planificación, sin un mapa compartido entre ambos.
 */
export type PdtpScheduleMode = "scheduled" | "on_demand" | "triggered"

export const PDTP_SCHEDULE_MODE_LABELS: Record<PdtpScheduleMode, string> = {
  scheduled: "Con frecuencia",
  on_demand: "A demanda",
  triggered: "Por evento",
}

export function pdtpScheduleModeLabel(mode: string): string {
  return PDTP_SCHEDULE_MODE_LABELS[mode as PdtpScheduleMode] ?? mode
}

/**
 * Cómo se mide el cumplimiento de una actividad
 * (`pdtp_activities.indicator_mode`). Se imprimía crudo
 * (`planned_vs_completed`) en la tabla de Aplicabilidad; no existía copy en
 * español para estos 5 valores en ningún otro lugar del código.
 */
export type PdtpIndicatorMode = "planned_vs_completed" | "closed_on_time" | "completed_count" | "not_applicable" | "coverage"

export const PDTP_INDICATOR_MODE_LABELS: Record<PdtpIndicatorMode, string> = {
  planned_vs_completed: "Planificado vs. ejecutado",
  closed_on_time: "Cerrado a tiempo",
  completed_count: "Cantidad ejecutada",
  not_applicable: "No aplica",
  coverage: "Cobertura",
}

export function pdtpIndicatorModeLabel(mode: string): string {
  return PDTP_INDICATOR_MODE_LABELS[mode as PdtpIndicatorMode] ?? mode
}

/**
 * Prioridad de una medida/acción correctiva (`alta`/`media`/`baja`, en
 * español). Se imprimía cruda en un `MetaBadge` con `variant: "outline"` fijo
 * — siempre gris, sin importar el valor. `PriorityBadge` existe para evitar
 * exactamente esta clase de bug, pero sus claves (`critical|high|normal|low`)
 * y sus etiquetas por defecto ("Normal") no coinciden con las palabras que ya
 * usa el selector de filtro de la misma pantalla ("Alta"/"Media"/"Baja") — de
 * ahí el `label` explícito en vez de dejar que `PriorityBadge` elija el suyo.
 */
export type PdtpActionPriority = "alta" | "media" | "baja"

const PDTP_PRIORITY_PRESENTATION: Record<PdtpActionPriority, { priority: Priority; label: string }> = {
  alta: { priority: "high", label: "Alta" },
  media: { priority: "normal", label: "Media" },
  baja: { priority: "low", label: "Baja" },
}

/** Una prioridad desconocida cae a "media": mismo default que ya usa el servicio al derivarla. */
export function pdtpPriorityPresentation(prioridad: string | undefined): { priority: Priority; label: string } {
  return PDTP_PRIORITY_PRESENTATION[prioridad as PdtpActionPriority] ?? PDTP_PRIORITY_PRESENTATION.media
}

/**
 * Motivo mostrado cuando ninguno de los responsables declarados de una
 * actividad corresponde a un rol real del sistema ni a un operador de
 * plataforma. Vivía duplicado, con la misma jerga interna ("rol RBAC"), en
 * `responsible-execution.ts` y `fulfillment.ts`; llega a pantalla en el panel
 * de cobertura del programa (`coverage-report-panel.tsx`).
 */
export const PDTP_NO_EXECUTOR_ROLE_REASON =
  "Ninguno de los responsables definidos para esta actividad puede registrar su cumplimiento en la plataforma."

/**
 * Tipo de responsable del catálogo PDTP (`pdtp_responsibles.kind`). El
 * formulario de administración lo dejaba como texto libre con un texto de
 * ayuda listando estos mismos 4 valores — el `<Select>` que los reemplaza
 * hace que ese texto de ayuda sea redundante.
 */
export type PdtpResponsibleKind = "rol_rbac" | "grupo" | "persona" | "otro"

export const PDTP_RESPONSIBLE_KIND_LABELS: Record<PdtpResponsibleKind, string> = {
  rol_rbac: "Rol del sistema",
  grupo: "Grupo",
  persona: "Persona",
  otro: "Otro",
}

// La carga inicial del catálogo (`responsible-catalog-2026.ts`) escribe estas dos claves. Van aparte
// para que se lean en español sin ofrecerlas como opciones nuevas en el formulario.
const PDTP_SEEDED_RESPONSIBLE_KIND_LABELS: Record<string, string> = {
  rbac_role: "Rol del sistema",
  worker_group: "Grupo de personas",
}

export function pdtpResponsibleKindLabel(kind: string): string {
  return PDTP_RESPONSIBLE_KIND_LABELS[kind as PdtpResponsibleKind] ?? PDTP_SEEDED_RESPONSIBLE_KIND_LABELS[kind] ?? kind
}

/**
 * Mínimo de caracteres de todo motivo del PDTP que cambia lo exigido o lo
 * explica: desvíos, retiros, overrides, exclusiones y el "No aplica" de una
 * instancia. Espejo del CHECK `pdtp_execution_deviations_reason_check`.
 */
export const PDTP_REASON_MIN_LENGTH = 10

/** Hasta cuántas semanas se aprueban de una vez en Aprobaciones. */
export const PDTP_BATCH_APPROVAL_LIMIT = 100

/**
 * Estados de un desvío (`pdtp_execution_deviations.status`). PREV-C07: un
 * "No aplica" nuevo nace `pending_review` y sólo saca la celda del
 * denominador cuando otra persona lo aprueba (`active`).
 */
export type PdtpDeviationStatusValue = "active" | "pending_review" | "rejected" | "withdrawn"

export const PDTP_DEVIATION_STATUS_LABELS: Record<PdtpDeviationStatusValue, string> = {
  active: "Vigente",
  pending_review: "En revisión",
  rejected: "Rechazado",
  withdrawn: "Retirado",
}

export function pdtpDeviationStatusLabel(status: string): string {
  return PDTP_DEVIATION_STATUS_LABELS[status as PdtpDeviationStatusValue] ?? status
}
