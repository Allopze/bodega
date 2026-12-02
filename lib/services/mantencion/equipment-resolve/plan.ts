/** Pauta y lectura inicial del equipo: una sola definición para el alta, la importación y la edición. */

import { formatNumber, formatReading, unitName } from "@/lib/mantencion/format"
import type { MantUnit } from "@/lib/mantencion/types"
import { formatDate } from "@/lib/utils"
import { type PriorPreventiveInput, isRealDate } from "./prior-preventive"
import { type EquipmentCatalogs, type EquipmentCurrent, type FieldErrors } from "./types"

/** Lo que es de Mantención en la ficha del equipo: su pauta, sus características, su lectura inicial y la preventiva declarada. */
export interface EquipmentPlanInput {
  scheduleId: string | null
  /**
   * Características (2026-12, lista cerrada de `lib/mantencion/features.ts`): `undefined` = no vienen en esta edición (se conservan);
   * una lista, aunque vacía, reemplaza las guardadas. La valida `updateEquipmentPlanTx`.
   */
  features?: readonly string[]
  initialReading: number | null
  initialReadingDate: string | null
  /**
   * Preventiva anterior a la plataforma: `undefined` = no viene (se conserva la guardada);
   * `null` o todo vacío = se borra. Quién la declaró y de dónde salió van a la ficha y a la bitácora.
   */
  priorPreventive?: (PriorPreventiveInput & {
    declaredBy?: string | null
    source?: string | null
    /**
     * Sólo para las cargas masivas anteriores a los hitos (UI-PAN-6), p. ej. `apply-trinorma-lecturas-preventivas`: la declarada se guarda sin hito
     * y queda por confirmar hasta que el backfill (o jefatura) lo fije. Nunca viaja desde el formulario: la acción arma el objeto campo a campo y no
     * lo lee, así que «Editar plan de mantención» siempre exige el hito.
     */
    allowMissingMilestone?: boolean
  }) | null
  /** `profileUpdatedAt` que vio el formulario; si la ficha cambió después, no se guarda (edición concurrente). */
  expectedUpdatedAt?: string | null
}

export interface ResolvedEquipmentPlan {
  schedule: { id: string; name: string } | null
  initialReading: number | null
  initialReadingDate: string | null
}

/**
 * Pauta y lectura inicial (§10). Una sola definición para el alta y la importación —dentro de
 * `resolveEquipment`— y para «Editar mantención», que sólo cambia esto (crítica 2026-11-15, paso
 * 4b). La pauta tiene que medirse en la unidad del equipo; con registros, la lectura inicial
 * queda fija porque el cálculo de lecturas la usa como piso.
 */
export function resolveEquipmentPlan(
  schedules: EquipmentCatalogs["schedules"],
  input: EquipmentPlanInput,
  /** Unidad del equipo; `null` si su tipo todavía no se resolvió (el error ya está en el tipo). */
  unit: MantUnit | null,
  current: EquipmentCurrent | null,
  options: {
    today: string
    ignoreLockedInitialReading?: boolean
    /**
     * Revisa la lectura inicial contra la preventiva declarada GUARDADA (por defecto sí). Sólo lo
     * apaga «Editar mantención» cuando trae una declaración nueva, que se valida aparte.
     */
    checkStoredPrior?: boolean
  },
): { value: ResolvedEquipmentPlan; errors: FieldErrors; notices: string[] } {
  const errors: FieldErrors = {}
  const notices: string[] = []
  const { today } = options

  let schedule: ResolvedEquipmentPlan["schedule"] = null
  if (input.scheduleId) {
    const row = schedules.find((item) => item.id === input.scheduleId)
    if (!row) errors.scheduleId = "Esa pauta no existe."
    else if (unit && row.unit !== unit) {
      errors.scheduleId = `Esa pauta se mide en ${unitName(row.unit)} y el equipo en ${unitName(unit)}.`
    } else schedule = { id: row.id, name: row.name }
  }

  let initialReading = input.initialReading
  let initialReadingDate = input.initialReadingDate
  if (initialReading !== null && (!Number.isFinite(initialReading) || initialReading < 0 || initialReading > 99_999_999)) {
    errors.initialReading = "Escribe una lectura válida: un número que no sea negativo."
  }
  // Sólo los registros VIGENTES fijan la lectura inicial: uno anulado no deja al equipo trabado (EQN-1).
  if (current && current.activeRecordCount > 0) {
    if ((initialReading ?? null) !== current.fields.initialReading) {
      if (options.ignoreLockedInitialReading) notices.push("La lectura inicial no se cambia: el equipo ya tiene registros. Se conserva la actual.")
      else errors.initialReading = "La lectura inicial no se puede cambiar: el equipo ya tiene registros."
    }
    initialReading = current.fields.initialReading
    initialReadingDate = current.fields.initialReadingDate
  } else if (initialReading === null) {
    initialReadingDate = null
  } else if (!initialReadingDate) {
    initialReadingDate = current && current.fields.initialReading === initialReading && current.fields.initialReadingDate
      ? current.fields.initialReadingDate
      : today
  } else if (!isRealDate(initialReadingDate)) {
    errors.initialReadingDate = "La fecha de la lectura no es válida."
  } else if (initialReadingDate > today) {
    errors.initialReadingDate = "La fecha de la lectura no puede ser futura."
  }

  // La declarada no puede quedar después de la lectura inicial ni por encima de ella, venga el cambio
  // de donde venga (formulario, importación de equipos).
  const priorDate = current?.fields.priorPreventiveDate ?? null
  const priorReading = current?.fields.priorPreventiveReading ?? null
  if ((options.checkStoredPrior ?? true) && priorDate && priorReading !== null && !errors.initialReading && !errors.initialReadingDate) {
    if (initialReading === null) {
      // Un equipo que nunca tuvo lectura inicial (su declarada se validó contra el primer registro) no la «quita».
      if (current?.fields.initialReading != null) errors.initialReading = "No se puede quitar la lectura inicial: el equipo tiene una preventiva declarada. Bórrala primero."
    } else {
      if (initialReading < priorReading) errors.initialReading = `La lectura inicial no puede ser menor que la de la preventiva declarada (${unit ? formatReading(priorReading, unit) : formatNumber(priorReading)}).`
      if (initialReadingDate && initialReadingDate < priorDate) errors.initialReadingDate = `La fecha de la lectura inicial no puede ser anterior a la de la preventiva declarada (${formatDate(priorDate)}).`
    }
  }

  return { value: { schedule, initialReading, initialReadingDate }, errors, notices }
}
