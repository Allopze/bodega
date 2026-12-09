/**
 * «No operar» ante una falla vital (plan normativo, Tanda 3, CTL-02).
 *
 * Reglas puras, sin base de datos: las comparte la captura (banner inmediato al
 * marcar «No cumple») y el servicio (que abre el paro del equipo al declarar
 * ejecutada la inspección). Criterio de buena práctica, no cita legal: el art.
 * 10 del DS 44 obliga a controlar el riesgo y el criterio de detener el equipo
 * ante una falla crítica lo fija la propia plantilla (skill 7.18).
 *
 * Un ítem es **vital** cuando su daño potencial es `fatal` (criticidad
 * `critical`): frenos, dirección, neumáticos, cinturón, fugas hidráulicas y
 * alarma de retroceso en el «Chequeo rápido preuso»; frenos, dirección y
 * acople en el Reporte de Equipos. Los ítems `grave` abren hallazgo y OT, pero
 * no detienen el equipo por sí solos.
 */
import { criticalityFromDanoPotencial } from "@/lib/prevention/inspections"

export const NO_OPERAR_BANNER_TITLE = "NO OPERAR ESTE EQUIPO"
export const NO_OPERAR_STILL_HELD_TEXT = "El equipo sigue en No operar: libéralo con firma."
export const NO_OPERAR_RELEASE_NOTE_MIN = 5
export const NO_OPERAR_OVERRIDE_NOTE_MIN = 10

/** ¿Es vital este ítem? Mira el daño potencial declarado en la plantilla. */
export function isVitalItem(item: { danoPotencial?: string | null }): boolean {
  return criticalityFromDanoPotencial(item.danoPotencial) === "critical"
}

export interface VitalFailure {
  sectionId: string
  itemId: string
  label: string
}

/**
 * Los ítems vitales que están en «No cumple» entre las respuestas dadas. Sólo
 * cuenta `non_conforming`: un «No aplica» o un ítem sin responder no detiene
 * nada (el cierre ya exige responder los obligatorios).
 */
export function findVitalFailures(
  items: ReadonlyArray<{ sectionId: string; itemId: string; label: string; danoPotencial?: string | null }>,
  answers: ReadonlyArray<{ sectionId: string; itemId: string; result: string }>,
): VitalFailure[] {
  const failed = new Set(answers.filter((answer) => answer.result === "non_conforming").map((answer) => `${answer.sectionId}::${answer.itemId}`))
  return items
    .filter((item) => isVitalItem(item) && failed.has(`${item.sectionId}::${item.itemId}`))
    .map((item) => ({ sectionId: item.sectionId, itemId: item.itemId, label: item.label }))
}

/** Motivo que queda escrito en el paro: qué ítems vitales fallaron. */
export function noOperarReason(runCode: string, failures: ReadonlyArray<Pick<VitalFailure, "label">>): string {
  const labels = failures.map((failure) => failure.label.replace(/\.$/, "")).join("; ")
  return `Falla vital en la inspección ${runCode}: ${labels}.`
}

/** Código de la definición del chequeo rápido (el índice de definiciones lo registra la sesión principal). */
export const QUICK_CHECK_DEFINITION_CODE = "chequeo_rapido_preuso"

/** El chequeo rápido se hace siempre sobre un equipo de flota. */
export function templateRequiresVehicle(sourceDefinitionCode: string | null | undefined): boolean {
  return sourceDefinitionCode === QUICK_CHECK_DEFINITION_CODE
}
