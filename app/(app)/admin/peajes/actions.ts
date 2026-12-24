"use server"

import { revalidatePath } from "next/cache"
import type { Session } from "next-auth"
import { z } from "zod"
import { db } from "@/db"
import { tollCatalogs } from "@/db/schema"
import { guardPermission } from "@/lib/auth/can"
import { accountId, catalogSchema } from "@/lib/fleet/tolls/catalog"
import { askExitCheck, exitSchema, exitsStatus, raiseExit, removeExit, saveExit } from "@/lib/fleet/tolls/exits"
import { operators } from "@/lib/fleet/tolls/options"
import { cancelPending, enqueueLogin } from "@/lib/fleet/tolls/queries"
import {
  clearTollAccount,
  saveTollAccount,
  saveTollMailbox,
  saveTollSchedule,
  tollSettingsStatus,
} from "@/lib/fleet/tolls/settings"
import { currentCatalog } from "@/lib/fleet/tolls/sync"
import { checkTariffs, settleTariffs, tariffProblems } from "@/lib/fleet/tolls/watch"
import { nanoid } from "@/lib/id"
import { EncryptedSettingsError } from "@/lib/services/encrypted-settings"
import { isRouteOperational } from "@/lib/services/module-toggles"
import type { ActionState } from "@/lib/validation/masters"

/**
 * Con qué entra la plataforma a los portales de peajes y con qué tarifas estima. Todo va con `admin:toll_settings`
 * (sólo administrador); pedir y detener consultas es de `peajes:manage` y vive en Peajes › Portales.
 */
const PAGE = "/admin/peajes"

const actorOf = (session: Session) => ({ userId: session.user.id, userEmail: session.user.email ?? undefined })
/** Portales muestra qué accesos hay y cuándo es la consulta mensual; Conciliación estima con el catálogo. */
const refresh = () => {
  revalidatePath(PAGE)
  revalidatePath("/peajes", "layout")
}

const failed = (e: unknown): ActionState => {
  if (e instanceof EncryptedSettingsError) return { ok: false, message: "El servidor no tiene llavero de cifrado: no se guardó nada." }
  if (e instanceof SyntaxError) return { ok: false, message: "El archivo no es JSON válido." }
  return { ok: false, message: "No se pudo guardar. Revisa los datos e intenta nuevamente." }
}

const accessSchema = z.object({
  account: accountId,
  user: z.string().trim().min(1, "Escribe el usuario del portal.").max(160),
  password: z.string().min(1, "Escribe la clave del portal.").max(160),
})

/** Guarda el usuario y la clave de una concesionaria. */
export async function saveTollAccess(_: ActionState, data: FormData): Promise<ActionState> {
  const { session, error } = await guardPermission("admin:toll_settings", PAGE)
  if (error) return error
  const parsed = accessSchema.safeParse(Object.fromEntries(data))
  if (!parsed.success) return { ok: false, message: "Revisa los campos marcados.", fieldErrors: z.flattenError(parsed.error).fieldErrors }
  const { account, user, password } = parsed.data
  try {
    await saveTollAccount(account, { usuario: user, clave: password }, actorOf(session))
  } catch (e) {
    return failed(e)
  }
  refresh()
  return { ok: true }
}

export async function removeTollAccess(account: string): Promise<ActionState> {
  const { session, error } = await guardPermission("admin:toll_settings", PAGE)
  if (error) return error
  const parsed = accountId.safeParse(account)
  if (!parsed.success) return { ok: false, message: "Selecciona la concesionaria." }
  await clearTollAccount(parsed.data, actorOf(session))
  await cancelPending(parsed.data)
  refresh()
  return { ok: true, message: `Se borró el acceso de ${operators[parsed.data]![0]}.` }
}

/** Entra al portal con la clave guardada y sale, sin leer cobros. */
export async function testSavedAccess(account: string): Promise<ActionState> {
  const { session, error } = await guardPermission("admin:toll_settings", PAGE)
  if (error) return error
  // La cola es de Peajes: con el módulo apagado nadie la atiende.
  if (!(await isRouteOperational("/peajes/portales"))) return { ok: false, message: "Peajes está desactivado: no se puede probar el ingreso." }
  const result = await enqueueLogin(account, session.user.id)
  refresh()
  return result
}

const scheduleSchema = z.object({ auto: z.boolean(), day: z.number().int().min(1).max(28), hour: z.number().int().min(0).max(23) })

export async function scheduleTolls(input: z.infer<typeof scheduleSchema>): Promise<ActionState> {
  const { session, error } = await guardPermission("admin:toll_settings", PAGE)
  if (error) return error
  const parsed = scheduleSchema.safeParse(input)
  if (!parsed.success) return { ok: false, message: "Elige un día entre el 1 y el 28, y una hora." }
  await saveTollSchedule(parsed.data, actorOf(session))
  refresh()
  return { ok: true }
}

const mailboxSchema = z.object({
  host: z.string().trim().regex(/^[a-z0-9.-]+$/i, "Revisa el servidor IMAP.").max(200),
  port: z.coerce.number("Revisa el puerto.").int().min(1, "Revisa el puerto.").max(65535, "Revisa el puerto."),
  user: z.email("Revisa el correo."),
  password: z.string().max(160),
})

export async function saveMailbox(_: ActionState, data: FormData): Promise<ActionState> {
  const { session, error } = await guardPermission("admin:toll_settings", PAGE)
  if (error) return error
  const parsed = mailboxSchema.safeParse(Object.fromEntries(data))
  if (!parsed.success) return { ok: false, message: parsed.error.issues[0]!.message }
  try {
    if (!parsed.data.password && !(await tollSettingsStatus()).mailbox.password) return { ok: false, message: "Escribe la clave del correo." }
    await saveTollMailbox(parsed.data, actorOf(session))
  } catch (e) {
    return failed(e)
  }
  refresh()
  return { ok: true }
}

/** Agrega o cambia una salida de respaldo. El primer equipo con SSH crea la llave con la que entra la plataforma. */
export async function saveTollExit(_: ActionState, data: FormData): Promise<ActionState> {
  const { session, error } = await guardPermission("admin:toll_settings", PAGE)
  if (error) return error
  const parsed = exitSchema.safeParse({ ...Object.fromEntries(data), cloudflare: data.has("cloudflare") })
  if (!parsed.success) return { ok: false, message: "Revisa los campos marcados.", fieldErrors: z.flattenError(parsed.error).fieldErrors }
  const replaces = String(data.get("id") ?? "") || null
  const password = String(data.get("password") ?? "")
  try {
    const { exits } = await exitsStatus()
    if (replaces && !exits.some((exit) => exit.id === replaces)) return { ok: false, message: "Esa salida cambió. Cierra y vuelve a intentarlo." }
    if (exits.some((exit) => exit.id !== replaces && exit.name.toLowerCase() === parsed.data.name.toLowerCase()))
      return { ok: false, message: "Revisa los campos marcados.", fieldErrors: { name: ["Ya hay una salida con ese nombre."] } }
    // Al editar un proxy, la clave vacía conserva la guardada.
    if (parsed.data.kind === "proxy" && !password && !exits.some((exit) => exit.id === replaces && exit.kind === "proxy"))
      return { ok: false, message: "Revisa los campos marcados.", fieldErrors: { password: ["Escribe la clave del proxy."] } }
    await saveExit(parsed.data, password, replaces, actorOf(session))
  } catch (e) {
    return failed(e)
  }
  refresh()
  return { ok: true }
}

const exitId = z.string().min(1).max(40)

export async function removeTollExit(id: string): Promise<ActionState> {
  const { session, error } = await guardPermission("admin:toll_settings", PAGE)
  if (error) return error
  const parsed = exitId.safeParse(id)
  if (!parsed.success) return { ok: false, message: "Selecciona la salida." }
  try {
    await removeExit(parsed.data, actorOf(session))
  } catch (e) {
    return failed(e)
  }
  refresh()
  return { ok: true, message: "Salida quitada" }
}

/** La intenta antes que la que tiene arriba. */
export async function raiseTollExit(id: string): Promise<ActionState> {
  const { session, error } = await guardPermission("admin:toll_settings", PAGE)
  if (error) return error
  const parsed = exitId.safeParse(id)
  if (!parsed.success) return { ok: false, message: "Selecciona la salida." }
  await raiseExit(parsed.data, actorOf(session))
  refresh()
  return { ok: true, message: "Orden cambiado" }
}

/** Pide al servicio que abra un portal por ahí. */
export async function testTollExit(id: string): Promise<ActionState> {
  const { error } = await guardPermission("admin:toll_settings", PAGE)
  if (error) return error
  if (!(await isRouteOperational("/peajes/portales"))) return { ok: false, message: "Peajes está desactivado: no se puede probar la salida." }
  const parsed = exitId.safeParse(id)
  if (!parsed.success || !(await exitsStatus()).exits.some((exit) => exit.id === parsed.data)) return { ok: false, message: "Esa salida ya no existe." }
  await askExitCheck(parsed.data)
  refresh()
  return { ok: true, message: "Prueba pedida" }
}

const MAX_CATALOG = 20 * 1024 * 1024

export async function publishCatalog(_: ActionState, data: FormData): Promise<ActionState> {
  const { session, error } = await guardPermission("admin:toll_settings", PAGE)
  if (error) return error
  const file = data.get("file")
  if (!(file instanceof File) || !file.size || file.size > MAX_CATALOG) return { ok: false, message: "Selecciona un JSON de hasta 20 MB." }
  try {
    const catalog = catalogSchema.safeParse(JSON.parse(await file.text()))
    if (!catalog.success) return { ok: false, message: "Revisa el catálogo en " + catalog.error.issues[0]?.path.join(".") }
    const previous = await currentCatalog()
    const dropped = previous.catalog.points.some((p) => !catalog.data.points.some((n) => n.id === p.id && n.account === p.account))
    if (previous.id !== data.get("version") || dropped)
      return { ok: false, message: "Actualiza la página y conserva los identificadores históricos." }
    await db.insert(tollCatalogs).values({ id: nanoid(), author: session.user.id, catalog: catalog.data })
    await settleTariffs(previous.catalog, catalog.data)
  } catch (e) {
    return failed(e)
  }
  refresh()
  return { ok: true }
}

/** Revisa en el acto los tarifarios del MOP; el cron lo hace una vez al día. */
export async function refreshTariffs(): Promise<ActionState> {
  const { error } = await guardPermission("admin:toll_settings", PAGE)
  if (error) return error
  let result: Awaited<ReturnType<typeof checkTariffs>>
  try {
    result = await checkTariffs(new Date(), true)
  } catch (e) {
    return failed(e)
  }
  refresh()
  const { state, loaded } = result
  if (loaded.length) return { ok: true, message: `Tarifas nuevas de ${loaded.map((account) => operators[account]![0]).join(", ")}` }
  if (state.failedSince) return { ok: false, message: "El sitio del MOP no respondió. Las tarifas siguen como estaban." }
  const problems = tariffProblems(state).length
  return { ok: true, unchanged: true, message: problems ? `${problems === 1 ? "Un tarifario no se pudo" : `${problems} tarifarios no se pudieron`} leer` : "No hay tarifas nuevas" }
}
