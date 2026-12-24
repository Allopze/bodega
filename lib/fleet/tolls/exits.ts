/**
 * Salidas de respaldo: equipos con SSH por los que sale una consulta cuando el portal no le abre al servidor.
 *
 * La plataforma entra con una llave propia, creada con la primera salida. La parte privada se guarda cifrada y la
 * pública se muestra en Administración › Portales de peajes, con el comando que la autoriza sólo para navegar.
 */
import { generateKeyPairSync, randomBytes } from "node:crypto"
import { eq } from "drizzle-orm"
import { z } from "zod"
import { db } from "@/db"
import { systemSettings } from "@/db/schema"
import { nanoid } from "@/lib/id"
import {
  defineSettingsGroup,
  readSettingsAdminStatus,
  readSettingsGroup,
  saveSettingsGroup,
  type SettingsActor,
} from "@/lib/services/encrypted-settings"

export const EXIT_SETTINGS = defineSettingsGroup<"exits" | "privateKey" | "publicKey">({
  name: "salidas de peajes",
  entityType: "fleet_toll_exits",
  entityId: "peajes",
  fields: {
    // Lista JSON, en el orden en que se intentan.
    exits: { key: "flota.peajes.salidas", secret: false },
    privateKey: { key: "flota.peajes.salidas.llave", secret: true },
    publicKey: { key: "flota.peajes.salidas.publica", secret: false },
  },
})

/** Servidor y usuario terminan como argumentos de `ssh`: sólo pasan letras, números y los signos de un nombre. */
export const exitSchema = z.object({
  /** Cambia al editar la salida: lo que se sabía de la anterior no vale para la nueva. */
  id: z.string().min(1),
  name: z.string().trim().min(1, "Escribe un nombre.").max(40, "Usa hasta 40 letras."),
  host: z.string().trim().max(200).regex(/^[a-z0-9]([a-z0-9.-]*[a-z0-9])?$/i, "Escribe el nombre o la IP, sin https://."),
  port: z.coerce.number("Revisa el puerto.").int("Revisa el puerto.").min(1, "Revisa el puerto.").max(65535, "Revisa el puerto."),
  user: z.string().trim().max(60).regex(/^[a-z_][a-z0-9_.-]*$/i, "Revisa el usuario."),
  /** El equipo no publica el puerto SSH: se llega con `cloudflared`. */
  cloudflare: z.boolean(),
})
export type TollExit = z.infer<typeof exitSchema>

const parseExits = (raw: string | null | undefined) => z.array(exitSchema).parse(JSON.parse(raw || "[]"))

/** Llave Ed25519 en el formato de OpenSSH: el PKCS8 de Node no lo leen todas las versiones de `ssh`. */
export function createSshKey(): { privateKey: string; publicKey: string } {
  const jwk = generateKeyPairSync("ed25519").privateKey.export({ format: "jwk" })
  const pub = Buffer.from(jwk.x!, "base64url")
  const seed = Buffer.from(jwk.d!, "base64url")
  const number = (n: number) => {
    const bytes = Buffer.alloc(4)
    bytes.writeUInt32BE(n)
    return bytes
  }
  const field = (value: string | Buffer) => Buffer.concat([number(Buffer.byteLength(value)), Buffer.from(value as string)])
  const type = field("ssh-ed25519")
  const blob = Buffer.concat([type, field(pub)])
  const check = randomBytes(4)
  const secret = Buffer.concat([check, check, type, field(pub), field(Buffer.concat([seed, pub])), field("peajes")])
  const padding = Buffer.from(Array.from({ length: (8 - (secret.length % 8)) % 8 }, (_, i) => i + 1))
  const body = Buffer.concat([
    Buffer.from("openssh-key-v1\0"),
    field("none"),
    field("none"),
    field(""),
    number(1),
    field(blob),
    field(Buffer.concat([secret, padding])),
  ])
  const lines = body.toString("base64").match(/.{1,70}/g)!.join("\n")
  return {
    privateKey: `-----BEGIN OPENSSH PRIVATE KEY-----\n${lines}\n-----END OPENSSH PRIVATE KEY-----\n`,
    publicKey: `ssh-ed25519 ${blob.toString("base64")}`,
  }
}

/** Autoriza la llave sólo para abrir páginas https: sin consola, sin archivos y sin otros puertos. */
const authorizeCommand = (publicKey: string) =>
  `mkdir -p ~/.ssh && printf '\\n%s\\n' 'restrict,port-forwarding,permitopen="*:443",command="/bin/false" ${publicKey} plataforma-peajes' >> ~/.ssh/authorized_keys && chmod 700 ~/.ssh && chmod 600 ~/.ssh/authorized_keys`

/** Lo que el servicio va aprendiendo de las salidas. Vive aparte de la configuración: cambia sin que nadie la edite. */
const STATE_KEY = "fleet.tolls.exits"
type ExitState = {
  exits: Record<string, { askedAt?: string; at?: string; error?: string | null; hostKey?: string }>
  /** Por dónde abrió cada concesionaria la última vez que el servidor no pudo. */
  last: Record<string, { exit: string; at: string }>
}
const parseState = (raw: string | undefined): ExitState => ({ exits: {}, last: {}, ...(JSON.parse(raw || "{}") as Partial<ExitState>) })

async function readState(): Promise<ExitState> {
  const [row] = await db.select({ value: systemSettings.value }).from(systemSettings).where(eq(systemSettings.key, STATE_KEY))
  return parseState(row?.value)
}

/** La pantalla pide pruebas mientras el servicio anota resultados: la fila se bloquea para no pisarse. */
const changeState = (change: (state: ExitState) => void) =>
  db.transaction(async (tx) => {
    await tx.insert(systemSettings).values({ key: STATE_KEY, value: "{}" }).onConflictDoNothing()
    const [row] = await tx.select({ value: systemSettings.value }).from(systemSettings).where(eq(systemSettings.key, STATE_KEY)).for("update")
    const state = parseState(row?.value)
    change(state)
    await tx
      .update(systemSettings)
      .set({ value: JSON.stringify(state), updatedAt: new Date().toISOString() })
      .where(eq(systemSettings.key, STATE_KEY))
  })

/** Lo que ve la pantalla. La llave privada nunca sale de aquí. */
export async function exitsStatus() {
  const [{ fields }, state] = await Promise.all([readSettingsAdminStatus(EXIT_SETTINGS, {}), readState()])
  const publicKey = fields.publicKey.value
  return {
    authorize: publicKey ? authorizeCommand(publicKey) : null,
    exits: parseExits(fields.exits.value).map((exit) => {
      const { askedAt, at, error } = state.exits[exit.id] ?? {}
      return { ...exit, testing: Boolean(askedAt), at: at ?? null, error: error ?? null }
    }),
  }
}
export type ExitRow = Awaited<ReturnType<typeof exitsStatus>>["exits"][number]

async function saveExits(change: (exits: TollExit[]) => TollExit[], actor: SettingsActor) {
  const { fields } = await readSettingsAdminStatus(EXIT_SETTINGS, {})
  const exits = change(parseExits(fields.exits.value))
  // Sin salidas la llave no sirve de nada: se borra, y la próxima parte con una nueva.
  if (!exits.length) await saveSettingsGroup(EXIT_SETTINGS, { clear: ["exits", "privateKey", "publicKey"] }, actor)
  else {
    const hasKey = fields.privateKey.configured && fields.publicKey.configured
    await saveSettingsGroup(EXIT_SETTINGS, { set: { exits: JSON.stringify(exits), ...(hasKey ? {} : createSshKey()) } }, actor)
  }
  await changeState((state) => {
    state.exits = Object.fromEntries(Object.entries(state.exits).filter(([id]) => exits.some((exit) => exit.id === id)))
  })
}

/** Agrega una salida al final o, con `replaces`, cambia esa en su lugar. */
export const saveExit = (exit: Omit<TollExit, "id">, replaces: string | null, actor: SettingsActor) =>
  saveExits((exits) => {
    const next = { ...exit, id: nanoid() }
    return exits.some(({ id }) => id === replaces) ? exits.map((old) => (old.id === replaces ? next : old)) : [...exits, next]
  }, actor)

export const removeExit = (id: string, actor: SettingsActor) => saveExits((exits) => exits.filter((exit) => exit.id !== id), actor)

/** La intenta antes que la anterior de la lista. */
export const raiseExit = (id: string, actor: SettingsActor) =>
  saveExits((exits) => {
    const at = exits.findIndex((exit) => exit.id === id)
    return at < 1 ? exits : [...exits.slice(0, at - 1), exits[at]!, exits[at - 1]!, ...exits.slice(at + 1)]
  }, actor)

export const askExitCheck = (id: string) =>
  changeState((state) => {
    state.exits[id] = { ...state.exits[id], askedAt: new Date().toISOString() }
  })

/** Una salida con lo que hace falta para entrar. */
export type ExitAccess = TollExit & { privateKey: string; hostKey?: string }

async function readExits(): Promise<{ exits: ExitAccess[]; state: ExitState }> {
  const [{ values }, state] = await Promise.all([readSettingsGroup(EXIT_SETTINGS, {}), readState()])
  const { privateKey } = values
  if (!privateKey) return { exits: [], state }
  return { exits: parseExits(values.exits).map((exit) => ({ ...exit, privateKey, hostKey: state.exits[exit.id]?.hostKey })), state }
}

export async function exitsToCheck(): Promise<ExitAccess[]> {
  const { exits, state } = await readExits()
  return exits.filter((exit) => state.exits[exit.id]?.askedAt)
}

/** Anota cómo respondió una salida y, la primera vez, la identidad de su equipo. */
export const recordExit = (id: string, { error, hostKey }: { error: string | null; hostKey?: string }) =>
  changeState((state) => {
    state.exits[id] = { at: new Date().toISOString(), error, hostKey: state.exits[id]?.hostKey ?? hostKey }
  })

/** Cada cuánto se vuelve a probar con el servidor una concesionaria que abrió por una salida. */
const REMEMBER_MS = 24 * 3_600_000

/**
 * Por dónde intentar una consulta, en orden; `null` es el propio servidor. Parte por él, salvo que en el último día la
 * concesionaria sólo haya abierto por una salida: varios meses seguidos no esperan cada vez la misma falla.
 */
export async function exitRoute(account: string, now = Date.now()): Promise<(ExitAccess | null)[]> {
  const { exits, state } = await readExits()
  const last = state.last[account]
  const first = last && now - Date.parse(last.at) < REMEMBER_MS ? exits.find((exit) => exit.id === last.exit) : undefined
  return first ? [first, null, ...exits.filter((exit) => exit !== first)] : [null, ...exits]
}

/** Recuerda por dónde abrió. La fecha es la de la primera vez, para volver a probar con el servidor al día siguiente. */
export async function rememberExit(account: string, exit: TollExit | null, now = Date.now()) {
  const last = (await readState()).last[account]
  if (exit ? last?.exit === exit.id && now - Date.parse(last.at) < REMEMBER_MS : !last) return
  await changeState((state) => {
    if (exit) state.last[account] = { exit: exit.id, at: new Date(now).toISOString() }
    else delete state.last[account]
  })
}
