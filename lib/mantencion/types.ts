/**
 * Tipos del dominio de mantención de equipos, compartidos por la app del
 * mecánico (navegador, sin conexión) y el servidor. Este archivo y sus vecinos
 * de `lib/mantencion/` son puros: sin `@/db`, sin `next/*`, sin Node.
 */

export type MantUnit = "km" | "h"
export type MantRecordKind = "P" | "C"
/** Contadores de folio por faena: registros (`P`, `C`) y órdenes de trabajo (`OT`). */
export type MantFolioKind = MantRecordKind | "OT"
export type MantItemValue = "R" | "NR" | "NA"
export type MantBrandRuleValue = "A" | "W" | "X"
export type MantRecordStatus = "vigente" | "anulado"
export type MantReview = "pendiente" | "observado" | "revisado"
export type MantExecutorKind = "yo" | "otro_mecanico" | "externo"
export type MantPhotoKind = "filtros" | "sticker" | "correctiva"
export type MantWorkshopUpdateKind = "sigue" | "salio"

/**
 * Estado de mantención de un equipo (regla 6), en el orden en que se listan.
 * `sin_preventiva`: tiene pauta y lectura, pero ninguna preventiva —firmada ni declarada— y ya pasó
 * el primer servicio de la pauta; el próximo servicio no se puede calcular (Trinorma, 2026-11-21).
 */
export const MANT_EQUIPMENT_STATES = ["vencida", "proxima", "sin_preventiva", "al_dia", "sin_lecturas", "sin_pauta", "baja"] as const
export type MantEquipmentState = (typeof MANT_EQUIPMENT_STATES)[number]

/**
 * Foto de una versión de pauta, tal como la recibe la app y como queda en
 * `mant_schedule_versions.snapshot`. `intervals` son los activos, ordenados de
 * menor a mayor; `applies[i]` corresponde a `intervals[i]`.
 */
export interface MantScheduleSnapshot {
  id: string
  name: string
  unit: MantUnit
  version: number
  intervals: number[]
  /** Pauta cíclica (ver `serviceOfPoint`). Ausente en snapshots anteriores a 2026-11-26 = no cíclica. */
  cyclic?: boolean
  groups: Array<{
    name: string
    items: Array<{
      key: string
      name: string
      applies: boolean[]
      /**
       * Detalle del punto para este tipo de equipo (matrices de pautas, 2026-12). Ausente = sin detalle: los snapshots anteriores
       * a 2026-12 no lo traen y se leen igual.
       */
      detail?: string
      /**
       * Características que el equipo debe tener para que el punto aplique (cualquiera de ellas); ausente o vacío = aplica siempre.
       * Texto libre en el tipo porque el snapshot es JSON de la base: quien lo lee valida contra `MANT_EQUIPMENT_FEATURES`.
       */
      requires?: string[]
    }>
  }>
  /** Sólo las reglas con ítem asociado; las filas de planilla sin ítem no afectan la app. */
  brandRules: Array<{
    itemKey: string
    brandId: string
    value: MantBrandRuleValue
    /** Especificación de esta marca para el punto (norma de aceite, scanner…). Ausente = sin nota. */
    note?: string
  }>
}

/** Una lectura vigente del equipo: de un registro o la lectura inicial de su ficha. */
export interface MantReading {
  value: number
  /** `YYYY-MM-DD` */
  date: string
  /** Folio o «Lectura inicial», para los mensajes. */
  source: string
}

/** Ítem de pauta que el mecánico debe marcar (regla 5). */
export interface MantChecklistItem {
  key: string
  name: string
  group: string
  /** W: «Confirmar con pauta del fabricante». */
  manufacturerWarning: boolean
  /** Detalle del punto para este tipo de equipo (`null` = sin detalle). */
  detail: string | null
  /** Especificación de la marca del equipo para este punto (`null` = sin nota). */
  brandNote: string | null
}

export interface MantSuggestion {
  /** Índice en `intervals`. */
  index: number
  intervalValue: number
  /** La lectura redondeada al intervalo base. */
  point: number
}

export interface MantEquipmentStatus {
  state: MantEquipmentState
  currentReading: MantReading | null
  /** Lectura en que toca la próxima preventiva (el hito siguiente al mayor cubierto). */
  nextReading: number | null
  /** `nextReading − lectura actual`; ≤ 0 es vencida. */
  remaining: number | null
  /** Intervalo de la pauta que toca en `nextReading`. */
  nextIntervalValue: number | null
  lastPreventive: MantPreventiveSummary | null
  /** Mayor hito cubierto por las preventivas vigentes y la declarada (UI-PAN-6); `null` si no se conoce. */
  milestone?: number | null
  /**
   * La cadena de hitos del equipo no está resuelta (su preventiva más reciente está «por confirmar»,
   * o el dato aún no llegó al teléfono): la próxima sale con la regla vieja y se muestra marcada.
   */
  milestoneUnresolved?: boolean
}

/**
 * La preventiva que manda en el estado. `origin` dice de dónde sale: «firmada» es un registro
 * firmado en la plataforma; «declarada» es la última preventiva ANTERIOR a la plataforma, que
 * jefatura declaró con su respaldo (`evidence`: orden de trabajo o factura). Nunca se muestran
 * igual. Sin `origin` es una firmada (los datos de la app anteriores a este campo).
 */
export interface MantPreventiveSummary {
  reading: number
  date: string
  intervalValue: number
  /** Hito que cubrió (UI-PAN-6). Ausente o `null` = aún sin hito fijado («por confirmar»). */
  milestone?: number | null
  origin?: "firmada" | "declarada"
  evidence?: string | null
}
