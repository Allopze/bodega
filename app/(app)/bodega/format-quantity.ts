import { formatQty } from "@/lib/utils"

/**
 * Cantidad con signo explícito y formato es-CL (UIUX-196): Movimientos y
 * Documentos imprimían el número crudo («-0.06», «201.94») mientras Stock
 * mostraba «201,94», y sin separador de miles.
 *
 * `zero` no lleva signo: «+0» diría que entró algo.
 */
export function formatSignedQty(value: number): string {
  const formatted = formatQty(Math.abs(value))
  if (value > 0) return `+${formatted}`
  if (value < 0) return `−${formatted}`
  return formatted
}
