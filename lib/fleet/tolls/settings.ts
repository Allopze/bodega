/**
 * Accesos a los portales de las concesionarias, el buzón que recibe sus códigos y el interruptor de
 * la consulta automática. Se administran en Administración › Portales de peajes (la pausa, en Peajes › Portales) y se
 * guardan cifrados con el llavero de la aplicación; no hay respaldo en el `.env`.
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

type Field = "auto" | "day" | "hour" | "paused" | "mailHost" | "mailPort" | "mailUser" | "mailPassword" | `account:${string}`

const accountField = (account: string): Field => `account:${account}`

export const TOLL_SETTINGS = defineSettingsGroup<Field>({
  name: "peajes",
  entityType: "fleet_toll_settings",
  entityId: "peajes",
  fields: {
    auto: { key: "flota.peajes.auto", secret: false },
    day: { key: "flota.peajes.dia", secret: false },
    hour: { key: "flota.peajes.hora", secret: false },
    // Cuentas separadas por coma.
    paused: { key: "flota.peajes.pausadas", secret: false },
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

/** Cuándo parte la consulta mensual: desde este día y hora de Chile se pide el mes anterior. */
export interface TollSchedule {
  auto: boolean
  day: number
  hour: number
}
export const DEFAULT_SCHEDULE = { day: 2, hour: 7 }

const inRange = (raw: string | null | undefined, min: number, max: number, fallback: number) => {
  const n = Number(raw || NaN)
  return Number.isInteger(n) && n >= min && n <= max ? n : fallback
}
const schedule = (raw: { auto?: string | null; day?: string | null; hour?: string | null }): TollSchedule => ({
  auto: raw.auto === "true",
  day: inRange(raw.day, 1, 28, DEFAULT_SCHEDULE.day),
  hour: inRange(raw.hour, 0, 23, DEFAULT_SCHEDULE.hour),
})
const pausedAccounts = (raw: string | null | undefined) => (raw ?? "").split(",").filter((key) => key in operators)

export interface TollAccess extends TollSchedule {
  /** Cuentas que nadie quiere consultar por ahora: ni solas ni al pedir lo que falta. */
  paused: Set<string>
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
    ...schedule(values),
    paused: new Set(pausedAccounts(values.paused)),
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
    ...schedule({ auto: fields.auto.value, day: fields.day.value, hour: fields.hour.value }),
    paused: pausedAccounts(fields.paused.value),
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

export const saveTollSchedule = ({ auto, day, hour }: TollSchedule, actor: SettingsActor) =>
  saveSettingsGroup(TOLL_SETTINGS, { set: { auto: String(auto), day: String(day), hour: String(hour) } }, actor)

export async function saveTollPause(account: string, paused: boolean, actor: SettingsActor) {
  const current = new Set((await tollSettingsStatus()).paused)
  if (paused) current.add(account)
  else current.delete(account)
  await saveSettingsGroup(
    TOLL_SETTINGS,
    current.size ? { set: { paused: [...current].sort().join(",") } } : { clear: ["paused"] },
    actor,
  )
}
