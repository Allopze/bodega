"use server"

import { revalidatePath } from "next/cache"
import type { Session } from "next-auth"
import { z } from "zod"
import { db } from "@/db"
import { tollCatalogs, tollProfiles } from "@/db/schema"
import { recordAudit } from "@/lib/audit"
import { can, guardPermission } from "@/lib/auth/can"
import { isGlobalRole } from "@/lib/auth/scope"
import { catalogSchema, profileSchema } from "@/lib/fleet/tolls/catalog"
import { BatchError, receiveBatch } from "@/lib/fleet/tolls/import"
import { isMonth } from "@/lib/fleet/tolls/months"
import { operators } from "@/lib/fleet/tolls/options"
import { cancelPending, cancelQuery, enqueueQueries, missingMonths, rangeMonths } from "@/lib/fleet/tolls/queries"
import {
  clearTollAccount,
  readTollAccess,
  saveTollAccount,
  saveTollMailbox,
  saveTollPause,
  saveTollSchedule,
  tollSettingsStatus,
} from "@/lib/fleet/tolls/settings"
import { suggestProfiles } from "@/lib/fleet/tolls/suggestions"
import { currentCatalog } from "@/lib/fleet/tolls/sync"
import { nanoid } from "@/lib/id"
import { EncryptedSettingsError } from "@/lib/services/encrypted-settings"
import { isRouteOperational } from "@/lib/services/module-toggles"
import { todayInChile } from "@/lib/utils"
import type { ActionState } from "@/lib/validation/masters"

const PORTALS = "/peajes/portales"
const SETTINGS = "/peajes/configuracion"

/** Administrar Peajes exige el permiso y alcance global: los cobros cruzan todas las faenas. */
async function guardManager(path: string): Promise<{ session: Session; error: null } | { session: null; error: ActionState }> {
  const { session, error } = await guardPermission("peajes:manage", path)
  if (error) return { session: null, error }
  if (!(await isRouteOperational(path))) return { session: null, error: { ok: false, message: "Esta pantalla está desactivada." } }
  if (!can(session, "peajes:view") || !isGlobalRole(session))
    return { session: null, error: { ok: false, message: "Se requiere acceso a todas las faenas." } }
  return { session, error: null }
}
const actorOf = (session: Session) => ({ userId: session.user.id, userEmail: session.user.email ?? undefined })
/** Lo que se administra aquí se ve en todas las pantallas de Peajes. */
const refresh = () => revalidatePath("/peajes", "layout")

const NO_KEYRING = "El servidor no tiene llavero de cifrado: no se guardó nada."
const failed = (e: unknown): ActionState => {
  if (e instanceof EncryptedSettingsError) return { ok: false, message: NO_KEYRING }
  if (e instanceof SyntaxError) return { ok: false, message: "El archivo no es JSON válido." }
  return { ok: false, message: "No se pudo guardar. Revisa los datos e intenta nuevamente." }
}

const accountKey = z.string().refine((key) => key in operators, "Selecciona la concesionaria.")
const monthKey = z.string().refine(isMonth, "Selecciona el mes.")

// ── Portales ──────────────────────────────────────────────────────────────────

const accessSchema = z.object({
  account: accountKey,
  user: z.string().trim().min(1, "Escribe el usuario del portal.").max(160),
  password: z.string().min(1, "Escribe la clave del portal.").max(160),
})

/** Guarda el usuario y la clave de una concesionaria. */
export async function saveTollAccess(_: ActionState, data: FormData): Promise<ActionState> {
  const { session, error } = await guardManager(PORTALS)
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
  const { session, error } = await guardManager(PORTALS)
  if (error) return error
  const parsed = accountKey.safeParse(account)
  if (!parsed.success) return { ok: false, message: "Selecciona la concesionaria." }
  await clearTollAccount(parsed.data, actorOf(session))
  await cancelPending(parsed.data)
  refresh()
  return { ok: true, message: `Se borró el acceso de ${operators[parsed.data]![0]}.` }
}

/** En pausa nadie consulta la cuenta sola ni al pedir lo que falta; lo que esperaba en la cola se cancela. */
export async function pauseTollAccount(account: string, paused: boolean): Promise<ActionState> {
  const { session, error } = await guardManager(PORTALS)
  if (error) return error
  const parsed = accountKey.safeParse(account)
  if (!parsed.success) return { ok: false, message: "Selecciona la concesionaria." }
  await saveTollPause(parsed.data, paused === true, actorOf(session))
  if (paused) await cancelPending(parsed.data)
  refresh()
  return { ok: true, message: `${operators[parsed.data]![0]} quedó ${paused ? "en pausa" : "activa"}.` }
}

const requestSchema = z.union([
  z.object({ missing: z.string().regex(/^20\d{2}$/) }),
  z.object({ accounts: z.array(accountKey).min(1), from: monthKey, to: monthKey, again: z.boolean() }).refine((r) => r.from <= r.to),
])
export type TollRequest = z.infer<typeof requestSchema>
/** Un año entero de todas las cuentas. Más que eso es un error de dedo: serían días de consultas. */
const MAX_REQUEST = 12 * Object.keys(operators).length

/** Ejecuta el scraper: deja en la cola los meses pedidos y el servicio `peajes` los atiende de a uno. */
export async function requestTollQueries(input: TollRequest): Promise<ActionState> {
  const { session, error } = await guardManager(PORTALS)
  if (error) return error
  const parsed = requestSchema.safeParse(input)
  if (!parsed.success) return { ok: false, message: "Selecciona al menos una concesionaria y revisa los meses." }
  const request = parsed.data
  if ("from" in request) {
    if (request.from > todayInChile().slice(0, 7)) return { ok: false, message: "Ese mes todavía no empieza." }
    const { credentials } = await readTollAccess()
    const without = request.accounts.filter((account) => !credentials.has(account))
    if (without.length)
      return { ok: false, message: `Falta el usuario y la clave de ${without.map((account) => operators[account]![0]).join(", ")}.` }
  }
  const items = "from" in request ? await rangeMonths(request) : await missingMonths(request.missing)
  if (!items.length) return { ok: true, unchanged: true, message: "No falta nada: esos meses ya están recibidos." }
  if (items.length > MAX_REQUEST) return { ok: false, message: `Son ${items.length} consultas. Pide como máximo un año a la vez.` }
  const added = await enqueueQueries(items, session.user.id)
  if (!added) return { ok: true, unchanged: true, message: "Ya estaba en la cola." }
  await recordAudit({ userId: session.user.id, action: "create", entityType: "fleet_toll_query", entityId: nanoid(), newState: { items } })
  refresh()
  return { ok: true, message: added === 1 ? "Consulta en cola." : `${added} consultas en cola.` }
}

/** Entra al portal y sale, sin leer cobros: dice si la clave sirve. */
export async function testTollLogin(account: string): Promise<ActionState> {
  const { session, error } = await guardManager(PORTALS)
  if (error) return error
  const parsed = accountKey.safeParse(account)
  if (!parsed.success) return { ok: false, message: "Selecciona la concesionaria." }
  if (!(await readTollAccess()).credentials.has(parsed.data)) return { ok: false, message: "Guarda primero el usuario y la clave." }
  const added = await enqueueQueries([{ account: parsed.data, month: null }], session.user.id)
  refresh()
  return added ? { ok: true, message: "Prueba de ingreso en cola." } : { ok: true, unchanged: true, message: "La prueba ya estaba en la cola." }
}

export async function stopTollQuery(id: string): Promise<ActionState> {
  const { session, error } = await guardManager(PORTALS)
  if (error) return error
  const result = typeof id === "string" ? await cancelQuery(id) : null
  refresh()
  if (!result) return { ok: true, unchanged: true, message: "La consulta ya había terminado." }
  await recordAudit({ userId: session.user.id, action: "cancel", entityType: "fleet_toll_query", entityId: id, newState: { result } })
  return { ok: true, message: result === "stopping" ? "Se está deteniendo; toma unos segundos." : "Consulta cancelada." }
}

export async function clearTollQueue(): Promise<ActionState> {
  const { session, error } = await guardManager(PORTALS)
  if (error) return error
  const count = await cancelPending()
  refresh()
  if (!count) return { ok: true, unchanged: true, message: "La cola ya estaba vacía." }
  await recordAudit({ userId: session.user.id, action: "cancel", entityType: "fleet_toll_query", entityId: nanoid(), newState: { count } })
  return { ok: true, message: count === 1 ? "Se canceló 1 consulta." : `Se cancelaron ${count} consultas.` }
}

// ── Configuración ─────────────────────────────────────────────────────────────

const scheduleSchema = z.object({ auto: z.boolean(), day: z.number().int().min(1).max(28), hour: z.number().int().min(0).max(23) })

export async function scheduleTolls(input: z.infer<typeof scheduleSchema>): Promise<ActionState> {
  const { session, error } = await guardManager(SETTINGS)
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

const files = (data: FormData) => data.getAll("file").filter((f): f is File => f instanceof File && f.size > 0)
const MAX_UPLOAD = 20 * 1024 * 1024

/** Carga un archivo de cobros; devuelve el motivo si no se pudo. */
async function importFile(file: File, author: string): Promise<string | null> {
  try {
    await receiveBatch(await file.text(), author)
    return null
  } catch (e) {
    if (e instanceof BatchError) return e.message
    if (e instanceof SyntaxError) return "El archivo no es JSON válido."
    throw e
  }
}

/** Cada formulario de Configuración manda su `kind`. Devuelve el motivo si los datos no sirven. */
const SAVE: Record<string, (data: FormData, session: Session) => Promise<string | null>> = {
  async mailbox(data, session) {
    const parsed = mailboxSchema.safeParse(Object.fromEntries(data))
    if (!parsed.success) return parsed.error.issues[0]!.message
    if (!parsed.data.password && !(await tollSettingsStatus()).mailbox.password) return "Escribe la clave del correo."
    await saveTollMailbox(parsed.data, actorOf(session))
    return null
  },
  async profile(data, session) {
    const parsed = profileSchema.safeParse(Object.fromEntries(data))
    if (!parsed.success) return "Selecciona equipo, categoría, modalidad y fecha."
    await db.insert(tollProfiles).values({ id: nanoid(), author: session.user.id, ...parsed.data })
    return null
  },
  async suggested(_data, session) {
    // Se vuelve a calcular aquí: el formulario no manda categorías, sólo confirma.
    const clear = (await suggestProfiles()).filter((s) => s.clear)
    if (!clear.length) return "No quedan perfiles por registrar. Actualiza la página."
    await db.insert(tollProfiles).values(
      clear.map((s) => ({ id: nanoid(), author: session.user.id, vehicleId: s.vehicleId, category: s.category, payment: "TAG", since: s.since })),
    )
    return null
  },
  async batch(data, session) {
    const uploads = files(data)
    if (!uploads.length || uploads.reduce((sum, f) => sum + f.size, 0) > MAX_UPLOAD) return "Selecciona uno o más JSON que sumen hasta 20 MB."
    const problems: string[] = []
    for (const file of uploads) {
      // Repetir la carga no duplica: los que ya entraron se reconocen por su contenido.
      const problem = await importFile(file, session.user.id)
      if (problem) problems.push(uploads.length > 1 ? `${file.name}: ${problem}` : problem)
    }
    return problems.length ? problems.join(" ") : null
  },
  async catalog(data, session) {
    const [file] = files(data)
    if (!file || file.size > MAX_UPLOAD) return "Selecciona un JSON de hasta 20 MB."
    const catalog = catalogSchema.safeParse(JSON.parse(await file.text()))
    if (!catalog.success) return "Revisa el catálogo en " + catalog.error.issues[0]?.path.join(".")
    const previous = await currentCatalog()
    const dropped = previous.catalog.points.some((p) => !catalog.data.points.some((n) => n.id === p.id && n.account === p.account))
    if (previous.id !== data.get("version") || dropped) return "Actualiza la página y conserva los identificadores históricos."
    await db.insert(tollCatalogs).values({ id: nanoid(), author: session.user.id, catalog: catalog.data })
    return null
  },
}

export async function configureTolls(_: ActionState, data: FormData): Promise<ActionState> {
  const { session, error } = await guardManager(SETTINGS)
  if (error) return error
  const kind = String(data.get("kind"))
  if (!Object.hasOwn(SAVE, kind)) return { ok: false, message: "Acción inválida." }
  try {
    const problem = await SAVE[kind]!(data, session)
    // Una carga de varios archivos pudo dejar algunos adentro aunque otro haya fallado.
    refresh()
    return problem ? { ok: false, message: problem } : { ok: true }
  } catch (e) {
    return failed(e)
  }
}
