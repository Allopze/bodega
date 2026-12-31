/**
 * La invitación a instalar la app del mecánico. La lógica es común con `/mi` y vive en `lib/pwa/install.ts`; aquí va
 * sólo lo propio: dónde recuerda el «Ahora no».
 */
import { readSnooze as read, writeSnooze as write } from "@/lib/pwa/install"

export * from "@/lib/pwa/install"
export { isStandalone } from "@/lib/pwa/environment"

const SNOOZE_KEY = "mant-install-snoozed-at"

export const readSnooze = () => read(SNOOZE_KEY)
export const writeSnooze = (at: number) => write(SNOOZE_KEY, at)
