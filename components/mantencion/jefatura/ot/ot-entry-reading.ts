import { formatReading, parseReadingInput } from "@/lib/mantencion/format"
import { currentReading, type EntryReadings } from "@/lib/mantencion/readings"
import type { MantReading, MantUnit } from "@/lib/mantencion/types"
import { formatDate } from "@/lib/utils"

// La regla de la lectura de ingreso vive en `lib/mantencion/readings.ts` (UI-TRV-7): aquí sólo se reexporta.
export { checkEntryReading, ENTRY_READING_MAX, type EntryReadingResult, type EntryReadings } from "@/lib/mantencion/readings"

/**
 * La lectura del «Registrar ingreso» desde el PC, con las mismas reglas que la app del mecánico
 * (`components/mantencion/app/ot-entry-form.tsx`) y el registro desde el PC (`record-step-lectura.tsx`):
 * `parseReadingInput` para leer el texto (el punto es de miles: «8.100» son 8100, no 8,1), `checkReading` para
 * la regla 2 (no baja ni pasa la lectura vigente de su fecha) y su salto (regla 3), que se confirma.
 * Esta validación es para avisar mientras se escribe; el servidor repite la regla (`resolveEntry` aplica `checkReading`).
 */

/**
 * El texto del campo tal como se guarda en el estado del formulario (sin miles y con la coma pendiente), a partir de
 * lo guardado en la OT. Pasa por la coma decimal: «7600.5» sería, para `parseReadingInput`, un decimal sólo por tener
 * un dígito tras el punto.
 */
export function readingToText(value: number | null | undefined): string {
  if (value == null || !Number.isFinite(value)) return ""
  return parseReadingInput(String(value).replace(".", ",")).stored
}

/** La última lectura conocida del equipo: la del registro más reciente o, sin registros, la inicial de la ficha. */
export function lastKnownReading(known: EntryReadings | null): MantReading | null {
  return known ? currentReading(known.readings, known.initial) : null
}

/** «Última lectura registrada: 7.501 h · 20-11-2026», o que no hay; `null` si no se pudo cargar el equipo. */
export function lastReadingText(known: EntryReadings | null, unit: MantUnit): string | null {
  if (!known) return null
  const last = lastKnownReading(known)
  return last ? `Última lectura registrada: ${formatReading(last.value, unit)} · ${formatDate(last.date)}` : "No hay lecturas anteriores de este equipo."
}
