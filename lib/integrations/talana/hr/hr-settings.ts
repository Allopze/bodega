/**
 * Configuración del traslado de Recursos Humanos desde Talana. Se administra en Recursos Humanos › Traslado.
 *
 * La clave de Talana es la de la sincronización de trabajadores (`loadTalanaConfig`): aquí no hay ningún secreto. Lo que
 * nadie ha elegido, o no se puede leer, vale lo más prudente: apagado y con los contactos enmascarados.
 */
import { defineSettingsGroup, readSettingsGroup, saveSettingsGroup, type SettingsActor } from "@/lib/services/encrypted-settings"
import type { ContactMode } from "./hr-mapping"

export const TRANSFER_MODES = ["off", "simulate", "apply"] as const
export const SENDING_MODES = ["off", "manual"] as const
export const CONTACT_MODES = ["masked", "real"] as const satisfies readonly ContactMode[]

export interface HrTransferSettings {
  /** Lo que hace la tarea de cada mañana. */
  mode: (typeof TRANSFER_MODES)[number]
  /** `off`: lo que falta anotar en Talana se sigue juntando, sin mostrarse como tarea. */
  sending: (typeof SENDING_MODES)[number]
  contacts: ContactMode
}

export const HR_TRANSFER_SETTINGS_GROUP = defineSettingsGroup({
  name: "hr-transfer",
  entityType: "hr_transfer_settings",
  entityId: "hr-transfer",
  fields: {
    mode: { key: "hr.transfer_mode", secret: false },
    sending: { key: "hr.transfer_sending", secret: false },
    contacts: { key: "hr.transfer_contacts", secret: false },
  },
})

export async function loadHrTransferSettings(): Promise<HrTransferSettings> {
  const { values } = await readSettingsGroup(HR_TRANSFER_SETTINGS_GROUP, {})
  return {
    mode: values.mode === "simulate" || values.mode === "apply" ? values.mode : "off",
    sending: values.sending === "off" ? "off" : "manual",
    contacts: values.contacts === "real" ? "real" : "masked",
  }
}

export function saveHrTransferSettings(settings: HrTransferSettings, actor: SettingsActor) {
  return saveSettingsGroup<keyof HrTransferSettings>(HR_TRANSFER_SETTINGS_GROUP, { set: { ...settings }, clear: [] }, actor)
}
