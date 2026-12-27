/**
 * Vocabulario de Recursos Humanos, compartido por servicios, traslado y pantallas.
 * Puro: sin base de datos, para que lo importen los componentes cliente.
 * Los valores son los que aceptan los CHECK de `db/schema/hr.ts`.
 */
import type { WorksiteScope } from "@/lib/auth/scope"

export const ABSENCE_TYPES = ["vacaciones", "permiso_con_goce", "permiso_sin_goce", "licencia_medica", "licencia_maternal"] as const
export type AbsenceType = (typeof ABSENCE_TYPES)[number]

/** Motivo de un permiso. Los que da la ley están marcados en `LEGAL_KIND_RULES` (`lib/hr/catalog.ts`). */
export const LEGAL_KINDS = [
  "muerte_hijo", "muerte_conyuge", "muerte_hijo_gestacion", "muerte_padre_madre_hermano", "muerte_familiar",
  "nacimiento", "matrimonio", "examenes_preventivos", "vacunacion", "administrativo", "salud", "otro",
] as const
export type LegalKind = (typeof LEGAL_KINDS)[number]

export const ABSENCE_STATUSES = ["solicitada", "aprobada", "rechazada", "anulada"] as const
export type AbsenceStatus = (typeof ABSENCE_STATUSES)[number]

export const ABSENCE_UNITS = ["dias", "medio_dia", "horas"] as const
export type AbsenceUnit = (typeof ABSENCE_UNITS)[number]

export type HalfDayPart = "manana" | "tarde"
export type VacationBucket = "normal" | "progresivo"

/** A quién le toca resolver: la jefatura directa, quien aprueba en la faena o Recursos Humanos. */
export type ApproverLevel = "jefatura" | "faena" | "rrhh"

/** Quién manda en un dato: Talana hasta que se abre la faena, Chome desde entonces. */
export type HrSource = "talana" | "chome"

export const HR_DOCUMENT_KINDS = ["comprobante_vacaciones", "certificado", "contrato", "anexo", "liquidacion", "otro"] as const
export type HrDocumentKind = (typeof HR_DOCUMENT_KINDS)[number]

export type HrContractType = "indefinido" | "plazo_fijo" | "otro"
export type HrContractStatus = "vigente" | "terminado" | "finiquitado"

/** Quien ejecuta un servicio de RR. HH. Se arma con `loadHrActor` (`lib/services/hr/actor.ts`). */
export interface HrActor {
  userId: string
  name: string
  /** Ficha vinculada a la cuenta; nula en cuentas que no son de un trabajador. */
  workerId: string | null
  permissions: readonly string[]
  /** Faenas cuyas ausencias alcanza. Todas sólo con `rrhh:absences:manage`; si no, las asignadas a la cuenta. */
  scope: WorksiteScope
  /** Su ficha ya no está activa: no es jefatura de nadie ni aprueba en ninguna faena. */
  retired?: boolean
  /** La cuenta no tiene ficha y se llama igual que estas personas. Sólo sirve para prohibir (`mayBeSelf`). */
  lookalikeWorkerIds?: readonly string[]
}

/** Lo mínimo para contar días y detectar choques. */
export interface AbsenceSpan {
  startsOn: string
  endsOn: string
  unit: AbsenceUnit
  halfDayPart?: HalfDayPart | null
  startTime?: string | null
  endTime?: string | null
}

export interface AbsenceDays {
  /** Días de lunes a viernes sin feriados; 0,5 en medio día y 0 en un permiso por horas. */
  businessDays: number
  calendarDays: number
  /** Primer día hábil después de la ausencia, o el mismo día si no es por días completos. */
  returnsOn: string
}

/**
 * Una ausencia tal como la puede ver quien pregunta. Los servicios entregan esto y nunca la fila: si es reservada
 * (`isReservedAbsence`) y el lector no tiene `rrhh:health:view`, `type`, `legalKind` y `comment` vienen nulos y `label`
 * dice «Ausente».
 */
export interface AbsenceView {
  id: string
  workerId: string
  workerName: string
  worksiteId: string
  worksiteName: string
  positionName: string | null
  type: AbsenceType | null
  legalKind: LegalKind | null
  bucket: VacationBucket | null
  label: string
  startsOn: string
  endsOn: string
  returnsOn: string
  unit: AbsenceUnit
  halfDayPart: HalfDayPart | null
  startTime: string | null
  endTime: string | null
  businessDays: number
  calendarDays: number
  status: AbsenceStatus
  approverLevel: ApproverLevel | null
  /** Persona o grupo que resuelve, en palabras: «Ana Pérez», «Administración de contrato», «Recursos Humanos». */
  approverName: string | null
  requestedAt: string | null
  /** Quién la ingresó, sólo si no fue la misma persona. */
  registeredByName: string | null
  decidedAt: string | null
  decidedByName: string | null
  decisionReason: string | null
  cancelledAt: string | null
  cancelReason: string | null
  comment: string | null
  /** Permiso legal aprobado o en curso sin certificado adjunto. */
  needsCertificate: boolean
  /** Sólo para quien puede abrirlo. */
  certificateDocumentId: string | null
  source: HrSource
  version: number
  /** Lo que esta sesión puede hacer AHORA con esta fila. La pantalla no lo vuelve a calcular. */
  can: { approve: boolean; reject: boolean; cancel: boolean; changeDates: boolean; attachCertificate: boolean }
}

export interface VacationBucketBalance {
  /** Disponible a la fecha pedida, ya descontado lo aprobado. */
  available: number
  opening: number
  openingOn: string | null
  accrued: number
  adjustments: number
  /** Aprobado después del saldo inicial. */
  taken: number
}

export interface VacationBalance {
  workerId: string
  asOf: string
  source: HrSource
  /** Hay saldo inicial. Sin él no se muestra un número: se dice que falta. */
  known: boolean
  normal: VacationBucketBalance
  progressive: VacationBucketBalance
  /** `normal.available + progressive.available`. */
  total: number
  /** Días de vacaciones pedidos que nadie ha resuelto; no están descontados. */
  pending: number
  /** Más de dos períodos acumulados (art. 70). */
  overTwoPeriods: boolean
}

export interface AbsencePreview extends AbsenceDays {
  /** Saldo del tipo de vacaciones pedido, proyectado al día en que parten. Nulo si no son vacaciones o no hay saldo. */
  balanceBefore: number | null
  balanceAfter: number | null
  approver: { level: ApproverLevel; name: string }
  /** Impiden enviar la solicitud. */
  errors: string[]
  /** Se muestran y no impiden nada. */
  notices: string[]
}

/** Conteos de un dato en una corrida del traslado. `received = current + archived + rejected`. */
export interface HrEntityCount {
  received: number
  /** De personas con contrato vigente: pasan al módulo. */
  current: number
  /** De quienes ya no trabajan: van a la copia final, no al módulo. */
  archived: number
  rejected: number
  created: number
  updated: number
  unchanged: number
  /** Estaban en Chome y Talana ya no los trae. */
  voided: number
}

export interface HrTransferSummary {
  personas: HrEntityCount
  contratos: HrEntityCount
  saldos: HrEntityCount
  vacaciones: HrEntityCount
  ausencias: HrEntityCount
  /** Saldo calculado por Chome contra el de Talana, por persona. */
  balanceCheck: { compared: number; equal: number; different: number }
  /** Personas que ya están en Chome: ausencias que sólo están en un lado. */
  comparison: { onlyInTalana: number; onlyInChome: number; confirmed: number }
  /** Se guardaron enmascarados el correo, el teléfono y la dirección (todo ambiente que no es producción). */
  contactMasked: boolean
  /** Si se detuvo por una caída: cuántas filas faltaban de las que tenía Chome. */
  block?: { missing: number; before: number }
  requests: number
  durationMs: number
}
