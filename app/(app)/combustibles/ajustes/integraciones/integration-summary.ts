import type { IntegrationConfigView } from "./integrations-data"

export interface IntegrationSummaryTexts {
  /** Credenciales configuradas y actualización diaria activada. */
  active: string
  /** Actualización diaria desactivada, con credenciales ya guardadas. */
  disabled: string
}

export function integrationSummary(
  config: Pick<IntegrationConfigView<unknown>, "hasCredentials" | "syncEnabled">,
  texts: IntegrationSummaryTexts,
): string {
  if (!config.hasCredentials) return "Sin credenciales: no se actualiza."
  return config.syncEnabled ? texts.active : texts.disabled
}
