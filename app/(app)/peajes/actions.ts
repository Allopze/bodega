"use server"

import { revalidatePath } from "next/cache"
import type { Session } from "next-auth"
import { z } from "zod"
import { db } from "@/db"
import { tollProfiles } from "@/db/schema"
import { recordAudit } from "@/lib/audit"
import { can, guardPermission } from "@/lib/auth/can"
import { isGlobalRole } from "@/lib/auth/scope"
import { accountId, profileSchema } from "@/lib/fleet/tolls/catalog"
import { BatchError, receiveBatch } from "@/lib/fleet/tolls/import"
import { isMonth } from "@/lib/fleet/tolls/months"
import { operators } from "@/lib/fleet/tolls/options"
import { cancelPending, cancelQuery, enqueueLogin, enqueueQueries, missingMonths, rangeMonths } from "@/lib/fleet/tolls/queries"
import { readTollAccess, saveTollPause } from "@/lib/fleet/tolls/settings"
import { suggestProfiles } from "@/lib/fleet/tolls/suggestions"
import { nanoid } from "@/lib/id"
import { isRouteOperational } from "@/lib/services/module-toggles"
import { todayInChile } from "@/lib/utils"
import type { ActionState } from "@/lib/validation/masters"

const PORTALS = "/peajes/portales"
const PROFILES = "/peajes/perfiles"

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

const monthKey = z.string().refine(isMonth, "Selecciona el mes.")

// ── Portales ──────────────────────────────────────────────────────────────────

/** En pausa nadie consulta la cuenta sola ni al pedir lo que falta; lo que esperaba en la cola se cancela. */
export async function pauseTollAccount(account: string, paused: boolean): Promise<ActionState> {
  const { session, error } = await guardManager(PORTALS)
  if (error) return error
  const parsed = accountId.safeParse(account)
  if (!parsed.success) return { ok: false, message: "Selecciona la concesionaria." }
  await saveTollPause(parsed.data, paused === true, actorOf(session))
  if (paused) await cancelPending(parsed.data)
  refresh()
  return { ok: true, message: `${operators[parsed.data]![0]} quedó ${paused ? "en pausa" : "activa"}.` }
}

const requestSchema = z.union([
  z.object({ missing: z.string().regex(/^20\d{2}$/) }),
  z.object({ accounts: z.array(accountId).min(1), from: monthKey, to: monthKey, again: z.boolean() }).refine((r) => r.from <= r.to),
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
  const parsed = accountId.safeParse(account)
  if (!parsed.success) return { ok: false, message: "Selecciona la concesionaria." }
  const result = await enqueueLogin(parsed.data, session.user.id)
  refresh()
  return result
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

const MAX_UPLOAD = 20 * 1024 * 1024
const NOT_SAVED: ActionState = { ok: false, message: "No se pudo guardar. Revisa los datos e intenta nuevamente." }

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

/** Meses que se leyeron fuera de la plataforma. */
export async function importBatches(_: ActionState, data: FormData): Promise<ActionState> {
  const { session, error } = await guardManager(PORTALS)
  if (error) return error
  const uploads = data.getAll("file").filter((f): f is File => f instanceof File && f.size > 0)
  if (!uploads.length || uploads.reduce((sum, f) => sum + f.size, 0) > MAX_UPLOAD)
    return { ok: false, message: "Selecciona uno o más JSON que sumen hasta 20 MB." }
  const problems: string[] = []
  try {
    for (const file of uploads) {
      // Repetir la carga no duplica: los que ya entraron se reconocen por su contenido.
      const problem = await importFile(file, session.user.id)
      if (problem) problems.push(uploads.length > 1 ? `${file.name}: ${problem}` : problem)
    }
  } catch {
    problems.push(NOT_SAVED.message!)
  }
  // Pudieron entrar algunos archivos aunque otro haya fallado.
  refresh()
  return problems.length ? { ok: false, message: problems.join(" ") } : { ok: true }
}

// ── Perfiles de los vehículos ─────────────────────────────────────────────────

export async function saveProfile(_: ActionState, data: FormData): Promise<ActionState> {
  const { session, error } = await guardManager(PROFILES)
  if (error) return error
  const parsed = profileSchema.safeParse(Object.fromEntries(data))
  if (!parsed.success) return { ok: false, message: "Selecciona equipo, categoría, modalidad y fecha." }
  try {
    await db.insert(tollProfiles).values({ id: nanoid(), author: session.user.id, ...parsed.data })
  } catch {
    return NOT_SAVED
  }
  refresh()
  return { ok: true }
}

/** Registra los perfiles que se deducen de lo cobrado. */
export async function registerSuggested(): Promise<ActionState> {
  const { session, error } = await guardManager(PROFILES)
  if (error) return error
  try {
    // Se vuelve a calcular aquí: el formulario no manda categorías, sólo confirma.
    const clear = (await suggestProfiles()).filter((s) => s.clear)
    if (!clear.length) return { ok: false, message: "No quedan perfiles por registrar. Actualiza la página." }
    await db.insert(tollProfiles).values(
      clear.map((s) => ({ id: nanoid(), author: session.user.id, vehicleId: s.vehicleId, category: s.category, payment: "TAG", since: s.since })),
    )
  } catch {
    return NOT_SAVED
  }
  refresh()
  return { ok: true }
}
