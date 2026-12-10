/**
 * Tasa de IVA de Facturación **por fecha del documento**.
 *
 * Vive aparte de `./money` a propósito: la aritmética de dinero la importan
 * componentes de cliente (gráficos de cobranza, diálogo de propuestas) y este
 * módulo arrastra `@/db` por `lib/settings/taxes.ts`. Mezclarlos rompería el
 * bundle del navegador; separarlos deja `money.taxRate()` como el fallback
 * puro y acá la consulta a `setting_rate_versions`.
 *
 * Sólo lo llaman servicios y acciones de servidor.
 */
import { db } from "@/db"
import type { SettingsClient } from "@/lib/settings/core"
import { getIvaAt } from "@/lib/settings/taxes"
import { taxRate } from "./money"

/**
 * IVA aplicable a un documento cuya fecha es `date` (`YYYY-MM-DD`).
 *
 * `taxRate()` entra como fallback: si el documento es anterior a la primera
 * vigencia registrada, la tasa sale del entorno igual que antes de existir la
 * tabla. Con una fecha inválida se responde igual —el fallback— en vez de
 * reventar la lectura de una propuesta por un dato mal formado.
 */
export async function getBillingTaxRate(date: string, client: SettingsClient = db): Promise<number> {
  const fallback = taxRate()
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) return fallback
  return getIvaAt(date, client)
}
