/** Tipos de la validación y de la ficha de un equipo. */

import { type Tx } from "@/db"
import type { MantEquipmentFeature } from "@/lib/mantencion/features"
import type { MantUnit } from "@/lib/mantencion/types"
import type { EquipmentFields } from "../equipment-history"

export type Reader = Pick<Tx, "select">

/** Valor del selector de faena que significa «escribir una faena nueva». */
export const NEW_WORKSITE = "__new__"

/** Lo que el formulario (o una fila de la planilla) dice del equipo. */
export interface EquipmentInput {
  code: string
  plate: string
  noPlate: boolean
  equipmentTypeId: string
  brandId: string
  model: string
  year: number | null
  /** Id de una faena, o `NEW_WORKSITE` con el nombre en `newWorksiteName`. */
  worksiteId: string
  newWorksiteName: string
  scheduleId: string | null
  initialReading: number | null
  initialReadingDate: string | null
  /**
   * Unidad de Mantención que se eligió al dar de alta el equipo: `km` u `h`. Ausente o vacía = la de su
   * tipo. Cualquier otro valor es un error del campo `unit`. Sólo se lee en el alta (`current: null`): la
   * unidad de un equipo que ya existe no la cambia ni el padrón ni la importación.
   */
  unit?: string | null
}

export type FieldErrors = Record<string, string>

export type EquipmentResult<T> =
  | { ok: true; data: T; message?: string }
  | { ok: false; message: string; fieldErrors: FieldErrors }

export function equipmentFailure(fieldErrors: FieldErrors, message?: string): { ok: false; message: string; fieldErrors: FieldErrors } {
  const first = Object.values(fieldErrors)[0]
  return { ok: false, message: message ?? first ?? "Revisa los campos marcados.", fieldErrors }
}

export interface VehicleIdentity {
  id: string
  code: string | null
  plate: string
  isActive: boolean
  hasProfile: boolean
  /** Faena y tipo que tiene hoy en la flota: la importación no los cambia (decisión 2026-11-11). */
  worksiteId: string | null
  equipmentTypeId: string | null
  /** Modelo y año de la flota: una fila que los deja en blanco los conserva al incorporar. */
  model?: string | null
  year?: number | null
}

export interface ResolvedEquipment {
  code: string
  plate: string
  noPlate: boolean
  type: { id: string; slug: string; name: string; unit: MantUnit; meterType: string; performanceUnit: string }
  /**
   * Unidad de medida de Mantención del equipo tras guardar: la fija su perfil (`equipment-unit.ts`). Puede
   * ser distinta de la de su tipo si quien lo dio de alta la eligió (un camión en horas con tipo de odómetro).
   */
  unit: MantUnit
  brand: { id: string; name: string }
  model: string | null
  year: number | null
  /** `id` nulo: faena nueva que aún no se crea (vista previa de una importación). */
  worksite: { id: string | null; name: string }
  schedule: { id: string; name: string } | null
  initialReading: number | null
  initialReadingDate: string | null
  fields: EquipmentFields
}

/** La ficha tal como está hoy (edición) y los hechos que fijan sus reglas. */
export interface EquipmentCurrent {
  vehicleId: string
  /** Faena actual del vehículo: el alcance de ORIGEN que se exige al editarlo. */
  worksiteId: string
  equipmentTypeId: string
  active: boolean
  retiredReason: string | null
  /** Unidad efectiva: la fijada en su perfil o, si no tiene, la de su tipo. Nunca cambia sola. */
  unit: MantUnit
  /** Unidad de su TIPO (la de su medidor), que puede ser distinta de `unit`; el padrón la usa para no bloquear un cambio de tipo que no mueve la unidad. */
  typeUnit?: MantUnit | null
  /** Registros en cualquier estado EN SU UNIDAD ACTUAL: fijan la unidad del equipo (un anulado también cuenta). */
  recordCount: number
  /** Registros vigentes en su unidad actual: sólo ellos fijan la lectura inicial (uno anulado no bloquea nada). */
  activeRecordCount: number
  /**
   * El primer registro vigente en su unidad actual (por `work_date` y luego `received_at`): contra él se valida la
   * preventiva declarada de un equipo SIN lectura inicial. `null` sin registros vigentes.
   */
  firstActiveRecord: { date: string; reading: number } | null
  /** Marca del perfil (lista cerrada): la conserva el padrón cuando quien edita no administra Mantención. */
  brandId: string
  /** Características guardadas (2026-12), en la lista del catálogo: lo que decide qué puntos de la pauta le tocan. */
  features: MantEquipmentFeature[]
  /** Pauta vigente; `null` sin pauta o si la que tenía se eliminó. */
  scheduleId: string | null
  fields: EquipmentFields
  /** Quién declaró la preventiva anterior a la plataforma y de dónde salió (para la bitácora). */
  priorPreventiveDeclaredBy: string | null
  priorPreventiveSource: string | null
  /** Última modificación del perfil: el formulario la devuelve para no pisar una edición concurrente. */
  profileUpdatedAt: string
}

export interface EquipmentCatalogs {
  /** `unit` es la del medidor del tipo: con la que nace un equipo si nadie elige otra (`equipment-unit.ts`). */
  types: Array<{ id: string; slug: string; name: string; isActive: boolean; unit: MantUnit | null; meterType: string; performanceUnit: string }>
  brands: Array<{ id: string; name: string; isActive: boolean }>
  schedules: Array<{ id: string; name: string; unit: MantUnit }>
  worksites: Array<{ id: string; name: string; isActive: boolean }>
  /** Toda la flota (con y sin perfil): código y patente son únicos entre todos. */
  identities: VehicleIdentity[]
}
