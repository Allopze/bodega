/**
 * Accesos a los portales de las concesionarias, el buzón que recibe sus códigos y el interruptor de
 * la consulta automática. Se administran en Peajes › Configuración y se guardan cifrados con el
 * llavero de la aplicación; no hay respaldo en el `.env`.
 */
import { inArray } from "drizzle-orm"
import { z } from "zod"
import { db } from "@/db"
import { systemSettings } from "@/db/schema"
import {
  defineSettingsGroup,
  readSettingsAdminStatus,
  readSettingsGroup,
  saveSettingsGroup,
  type SettingFieldSpec,
  type SettingsActor,
} from "@/lib/services/encrypted-settings"
import { operators } from "./options"
import type { ConfigCorreoImap } from "./portales/correo/codigo"

type Field = "auto" | "mailHost" | "mailPort" | "mailUser" | "mailPassword" | `account:${string}`

const accountField = (account: string): Field => `account:${account}`

export const TOLL_SETTINGS = defineSettingsGroup<Field>({
  name: "peajes",
  entityType: "fleet_toll_settings",
  entityId: "peajes",
  fields: {
    auto: { key: "flota.peajes.auto", secret: false },
    mailHost: { key: "flota.peajes.buzon.host", secret: false },
    mailPort: { key: "flota.peajes.buzon.puerto", secret: false },
    mailUser: { key: "flota.peajes.buzon.usuario", secret: false },
    mailPassword: { key: "flota.peajes.buzon.clave", secret: true },
    // Usuario y clave viajan juntos: guardar uno sin el otro dejaría un acceso que no sirve.
    ...(Object.fromEntries(
      Object.keys(operators).map((account) => [
        accountField(account),
        { key: "flota.peajes.cuenta." + account, secret: true },
      ]),
    ) as Record<`account:${string}`, SettingFieldSpec>),
  } as Record<Field, SettingFieldSpec>,
})

const credentialSchema = z.object({ usuario: z.string().min(1), clave: z.string().min(1) })
export type TollCredential = z.infer<typeof credentialSchema>

export interface TollAccess {
  auto: boolean
  credentials: Map<string, TollCredential>
  mailbox: ConfigCorreoImap | null
}

/** Accesos vigentes, con las claves abiertas: sólo para el servicio de consultas y el cron. */
export async function readTollAccess(): Promise<TollAccess> {
  const { values } = await readSettingsGroup(TOLL_SETTINGS, {})
  const credentials = new Map<string, TollCredential>()
  for (const account of Object.keys(operators)) {
    const stored = values[accountField(account)]
    if (stored) credentials.set(account, credentialSchema.parse(JSON.parse(stored)))
  }
  const { mailHost, mailUser, mailPassword } = values
  return {
    auto: values.auto === "true",
    credentials,
    mailbox:
      mailHost && mailUser && mailPassword
        ? { host: mailHost, puerto: Number(values.mailPort) || 993, usuario: mailUser, clave: mailPassword, carpeta: "INBOX" }
        : null,
  }
}

/** Lo que la pantalla puede saber: qué está guardado, nunca su valor. */
export async function tollSettingsStatus() {
  const { fields, canStoreSecrets } = await readSettingsAdminStatus(TOLL_SETTINGS, {})
  return {
    canStoreSecrets,
    auto: fields.auto.value === "true",
    accounts: Object.keys(operators).filter((account) => fields[accountField(account)]!.configured),
    mailbox: {
      host: fields.mailHost.value ?? "",
      port: fields.mailPort.value ?? "993",
      user: fields.mailUser.value ?? "",
      password: fields.mailPassword.configured,
    },
  }
}
export type TollSettingsStatus = Awaited<ReturnType<typeof tollSettingsStatus>>

/** Cuándo se guardó cada acceso: los intentos fallidos anteriores a una clave nueva no cuentan. */
export async function credentialDates(): Promise<Map<string, string>> {
  const keys = new Map(Object.keys(operators).map((account) => ["flota.peajes.cuenta." + account, account]))
  const rows = await db
    .select({ key: systemSettings.key, updatedAt: systemSettings.updatedAt })
    .from(systemSettings)
    .where(inArray(systemSettings.key, [...keys.keys()]))
  return new Map(rows.map((row) => [keys.get(row.key)!, row.updatedAt]))
}

export const saveTollAccount = (account: string, credential: TollCredential, actor: SettingsActor) =>
  saveSettingsGroup(TOLL_SETTINGS, { set: { [accountField(account)]: JSON.stringify(credential) } }, actor)

export const clearTollAccount = (account: string, actor: SettingsActor) =>
  saveSettingsGroup(TOLL_SETTINGS, { clear: [accountField(account)] }, actor)

export const saveTollMailbox = (
  mailbox: { host: string; port: number; user: string; password: string },
  actor: SettingsActor,
) =>
  saveSettingsGroup(
    TOLL_SETTINGS,
    {
      set: {
        mailHost: mailbox.host,
        mailPort: String(mailbox.port),
        mailUser: mailbox.user,
        mailPassword: mailbox.password,
      },
    },
    actor,
  )

export const saveTollAuto = (auto: boolean, actor: SettingsActor) =>
  saveSettingsGroup(TOLL_SETTINGS, { set: { auto: String(auto) } }, actor)
