import type { SummaryStat } from "./summary-bar"

/**
 * La cifra de una `SummaryBar` como número, o `null` si el texto no es una cifra.
 *
 * El texto llega formateado en es-CL («$116.076.702», «0,4 %»), así que el punto es separador de
 * miles y la coma, decimal: `Number.parseFloat` leía «0» en los dos y la cifra se atenuaba como si
 * fuera un cero (UIUX-154).
 */
export function summaryStatNumber(value: string | number): number | null {
  if (typeof value === "number") return Number.isFinite(value) ? value : null
  const digits = value.replace(/[^\d,.-]/g, "")
  if (!digits) return null
  const parsed = Number.parseFloat(digits.replace(/\./g, "").replace(",", "."))
  return Number.isFinite(parsed) ? parsed : null
}

/**
 * Qué tono pinta de verdad una cifra de `SummaryBar`, o `null` si ninguno.
 *
 * Por defecto un tono es una alerta de conteo: sólo se enciende con un valor
 * numérico > 0 («3 vencidas»), y un cero queda atenuado. Una cifra donde lo malo
 * es *poco* —disponibilidad 0 %— necesita el tono justo cuando vale 0, y ahí el
 * llamador lo pide con `toneWhenZero`. `isText` (valor-frase) nunca se tiñe.
 */
export function activeSummaryTone(stat: SummaryStat, { isText = false }: { isText?: boolean } = {}): "signal" | "danger" | "warning" | null {
  if (!stat.tone || isText) return null
  const numeric = summaryStatNumber(stat.value) ?? 0
  return stat.toneWhenZero || numeric > 0 ? stat.tone : null
}

/** Siempre la variante `-ink`: los tokens base de signal/danger no alcanzan AA como texto (AGENTS, regla 8). */
export const SUMMARY_TONE_TEXT = {
  signal: "text-[var(--color-signal-ink)]",
  danger: "text-[var(--color-danger-ink)]",
  // Ámbar de «Próxima»: el mismo tono que `EquipmentStateBadge`, para que un estado se pinte igual en la tira y en la insignia.
  warning: "text-[var(--color-warning-ink)]",
} as const
