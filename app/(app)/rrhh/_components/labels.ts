import type { HrAccountStatus, HrPersonDetail, HrPersonGap } from "@/lib/services/hr/people"
import type { InvitableState, InvitableWorker } from "@/lib/services/user-invitations"
import { formatDate } from "@/lib/utils"

export const GAP_LABELS: Record<HrPersonGap, string> = {
  correo: "Falta su correo personal",
  correo_empresa: "Su correo es de la empresa: anota el personal",
  jefatura: "No tiene jefatura: resuelve quien aprueba en la faena",
  jefatura_se_fue: "Su jefatura ya no trabaja en la empresa: elige otra",
  jefatura_sin_cuenta: "Su jefatura no tiene una cuenta vinculada a su ficha: mientras tanto resuelve la faena",
  saldo: "Falta el saldo inicial de vacaciones",
  anios_acreditados: "Tiene días progresivos y la antigüedad anotada no los explica",
}

export const ACCOUNT_LABELS: Record<HrAccountStatus, string> = {
  sin_cuenta: "Sin cuenta",
  invitada: "Invitada",
  activa: "Con cuenta",
  desactivada: "Cuenta desactivada",
}

/** Con qué correo entra, si no es el personal: pasa si tiene otro rol, o si el correo llegó corregido de Talana. */
export function accountNote({ accountEmail, personalEmail }: Pick<HrPersonDetail, "accountEmail" | "personalEmail">): string | null {
  if (!accountEmail || accountEmail.toLowerCase() === personalEmail?.toLowerCase()) return null
  return `Entra con ${accountEmail}. Ese correo lo cambia TI.`
}

const INVITABLE_LABELS: Record<Exclude<InvitableState, "ya_invitada" | "posible_cuenta">, string> = {
  lista: "Lista para invitar",
  invitada_por_admin: "Invitada desde Administración: el reenvío se pide ahí",
  sin_correo: "Sin correo personal",
  correo_empresa: "Correo de la empresa: anota el personal en su ficha",
  correo_repetido: "Correo repetido con otra persona",
  cuenta_sin_vincular: "Su correo ya tiene una cuenta sin ficha: pide a TI que la vincule",
  cuenta_desactivada: "Su cuenta está desactivada: pide a TI que la active",
  ya_tiene_cuenta: "Ya tiene cuenta",
}

export function invitableText(person: InvitableWorker): string {
  if (person.state === "ya_invitada") return `Invitada el ${formatDate(person.invitedAt!)}. Márcala para reenviar.`
  if (person.state === "posible_cuenta") {
    return `Hay una cuenta sin ficha a nombre de ${person.similarAccount}. Si es la misma persona, pide a TI que la vincule en vez de invitarla.`
  }
  return INVITABLE_LABELS[person.state]
}

/** Las que se pueden marcar. Sólo las `lista` entran en «Marcar las N listas»; las otras se marcan una a una. */
export const canInvite = (person: InvitableWorker) =>
  person.state === "lista" || person.state === "ya_invitada" || person.state === "posible_cuenta"
