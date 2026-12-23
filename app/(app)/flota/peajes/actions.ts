"use server"

import { revalidatePath } from "next/cache"
import { z } from "zod"
import { db } from "@/db"
import { tollCatalogs, tollProfiles } from "@/db/schema"
import { can, guardPermission } from "@/lib/auth/can"
import { serviceWorksiteScope, isGlobalRole } from "@/lib/auth/scope"
import { recordAudit } from "@/lib/audit"
import { isRouteOperational } from "@/lib/services/module-toggles"
import { nanoid } from "@/lib/id"
import { catalogSchema, profileSchema } from "@/lib/fleet/tolls/catalog"
import { currentCatalog } from "@/lib/fleet/tolls/sync"
import { BatchError, receiveBatch } from "@/lib/fleet/tolls/import"
import { operators } from "@/lib/fleet/tolls/options"
import { enqueueQueries, missingMonths } from "@/lib/fleet/tolls/queries"
import {
  clearTollAccount,
  readTollAccess,
  saveTollAccount,
  saveTollAuto,
  saveTollMailbox,
  tollSettingsStatus,
} from "@/lib/fleet/tolls/settings"
import { EncryptedSettingsError } from "@/lib/services/encrypted-settings"
import { todayInChile } from "@/lib/utils"
import { suggestProfiles } from "@/lib/fleet/tolls/suggestions"
import { report, filterSchema, summary, type Filters } from "@/lib/fleet/tolls/report"
import { xlsxToBase64 } from "@/lib/reports/export-module/excel-builder"
import { addExportMetadataSheet } from "@/lib/reports/export-metadata"
import type { ActionState } from "@/lib/validation/masters"
import type { ExportActionResult } from "@/components/ui/export-button"

const path = "/flota/peajes"

/** Administrar Peajes exige el permiso y alcance global: los cobros cruzan todas las faenas. */
async function guardManager() {
  const { session, error } = await guardPermission("flota:manage_tolls", path)
  if (error) return { error }
  if (!(await isRouteOperational(path))) return { error: { ok: false, message: "Peajes está desactivado." } }
  if (!can(session, "flota:view_tolls") || !isGlobalRole(session))
    return { error: { ok: false, message: "Se requiere acceso global." } }
  return { session }
}

const accountSchema = z.object({
  account: z.string().refine((key) => key in operators, "Selecciona la concesionaria."),
  user: z.string().trim().min(1, "Escribe el usuario del portal.").max(160),
  password: z.string().min(1, "Escribe la clave del portal.").max(160),
})
const mailboxSchema = z.object({
  host: z.string().trim().regex(/^[a-z0-9.-]+$/i, "Revisa el servidor IMAP.").max(200),
  port: z.coerce.number("Revisa el puerto.").int().min(1, "Revisa el puerto.").max(65535, "Revisa el puerto."),
  user: z.email("Revisa el correo."),
  password: z.string().max(160),
})

/** Guarda o borra un acceso. Devuelve el motivo si los datos no sirven. */
async function configureAccess(data: FormData, actor: { userId: string; userEmail?: string }): Promise<string | null> {
  const fields = Object.fromEntries(data)
  if (data.get("kind") === "mailbox") {
    const parsed = mailboxSchema.safeParse(fields)
    if (!parsed.success) return parsed.error.issues[0]!.message
    if (!parsed.data.password && !(await tollSettingsStatus()).mailbox.password) return "Escribe la clave del correo."
    await saveTollMailbox(parsed.data, actor)
    return null
  }
  if (data.get("clear") === "on") {
    if (fields.user || fields.password) return "Escribe un acceso nuevo o borra el guardado, no las dos cosas."
    const account = accountSchema.shape.account.safeParse(fields.account)
    if (!account.success) return account.error.issues[0]!.message
    await clearTollAccount(account.data, actor)
    return null
  }
  const parsed = accountSchema.safeParse(fields)
  if (!parsed.success) return parsed.error.issues[0]!.message
  await saveTollAccount(parsed.data.account, { usuario: parsed.data.user, clave: parsed.data.password }, actor)
  return null
}

export async function configureTolls(_: ActionState, data: FormData): Promise<ActionState> {
  const { session, error } = await guardManager()
  if (error) return error
  const author = session.user.id,
    id = nanoid()
  try {
    if (data.get("kind") === "profile") {
      const parsed = profileSchema.safeParse(Object.fromEntries(data))
      if (!parsed.success) return { ok: false, message: "Selecciona equipo, categoría, modalidad y fecha." }
      await db.insert(tollProfiles).values({ id, author, ...parsed.data })
    } else if (data.get("kind") === "suggested") {
      // Se vuelve a calcular aquí: el formulario no manda categorías, sólo confirma.
      const clear = (await suggestProfiles()).filter((s) => s.clear)
      if (!clear.length) return { ok: false, message: "No quedan perfiles por registrar. Actualiza la página." }
      await db.insert(tollProfiles).values(
        clear.map((s) => ({
          id: nanoid(),
          author,
          vehicleId: s.vehicleId,
          category: s.category,
          payment: "TAG",
          since: s.since,
        })),
      )
    } else if (data.get("kind") === "account" || data.get("kind") === "mailbox") {
      const problem = await configureAccess(data, { userId: author, userEmail: session.user.email ?? undefined })
      if (problem) return { ok: false, message: problem }
    } else if (data.get("kind") === "batch") {
      const files = data.getAll("file").filter((f): f is File => f instanceof File && f.size > 0)
      if (!files.length || files.reduce((sum, f) => sum + f.size, 0) > 20 * 1024 * 1024)
        return { ok: false, message: "Selecciona uno o más JSON que sumen hasta 20 MB." }
      const problems: string[] = []
      for (const file of files) {
        // Repetir la carga no duplica: los que ya entraron se reconocen por su contenido.
        const problem = await importFile(file, author)
        if (problem) problems.push(files.length > 1 ? `${file.name}: ${problem}` : problem)
      }
      if (problems.length) {
        revalidatePath(path)
        return { ok: false, message: problems.join(" ") }
      }
    } else {
      const file = data.get("file")
      if (!(file instanceof File) || !file.size || file.size > 20 * 1024 * 1024)
        return { ok: false, message: "Selecciona un JSON de hasta 20 MB." }
      const raw = await file.text()
      if (data.get("kind") === "catalog") {
        const catalog = catalogSchema.safeParse(JSON.parse(raw))
        if (!catalog.success)
          return { ok: false, message: "Revisa el catálogo en " + catalog.error.issues[0]?.path.join(".") }
        const previous = await currentCatalog()
        if (
          previous.id !== data.get("version") ||
          previous.catalog.points.some(
            (p) => !catalog.data.points.some((n) => n.id === p.id && n.account === p.account),
          )
        )
          return { ok: false, message: "Actualiza la página y conserva los identificadores históricos." }
        await db.insert(tollCatalogs).values({ id, author, catalog: catalog.data })
      } else return { ok: false, message: "Acción inválida." }
    }
    revalidatePath(path)
    return { ok: true }
  } catch (e) {
    if (e instanceof EncryptedSettingsError) return { ok: false, message: "El servidor no tiene llavero de cifrado: no se guardó nada." }
    return {
      ok: false,
      message:
        e instanceof SyntaxError
          ? "El archivo no es JSON válido."
          : "No se pudo guardar. Revisa los datos e intenta nuevamente.",
    }
  }
}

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

export async function setTollAuto(on: boolean): Promise<ActionState> {
  const { session, error } = await guardManager()
  if (error) return error
  await saveTollAuto(on === true, { userId: session.user.id, userEmail: session.user.email ?? undefined })
  revalidatePath(path)
  return { ok: true, message: on ? "Los portales se consultarán cada mes." : "La consulta mensual quedó apagada." }
}

const requestSchema = z.union([
  z.object({ account: z.string().refine((key) => key in operators), month: z.string().regex(/^20\d{2}-(0[1-9]|1[0-2])$/) }),
  z.object({ year: z.string().regex(/^20\d{2}$/) }),
])

/** Pide un mes de una cuenta, o todo lo que falta de un año. El servicio `peajes` las atiende de a una. */
export async function requestTollQueries(input: z.infer<typeof requestSchema>): Promise<ActionState> {
  const { session, error } = await guardManager()
  if (error) return error
  const parsed = requestSchema.safeParse(input)
  if (!parsed.success) return { ok: false, message: "Selecciona una concesionaria y un mes." }
  if ("account" in parsed.data) {
    if (parsed.data.month > todayInChile().slice(0, 7)) return { ok: false, message: "Ese mes todavía no empieza." }
    if (!(await readTollAccess()).credentials.has(parsed.data.account))
      return { ok: false, message: "Guarda primero el usuario y la clave de esa concesionaria en Configuración." }
  }
  const items = "account" in parsed.data ? [parsed.data] : await missingMonths(parsed.data.year)
  const added = await enqueueQueries(items, session.user.id)
  if (!added) return { ok: true, message: "Ya estaba en la cola." }
  await recordAudit({
    userId: session.user.id,
    action: "create",
    entityType: "fleet_toll_query",
    entityId: nanoid(),
    newState: { items },
  })
  revalidatePath(path)
  return { ok: true, message: added === 1 ? "Consulta en cola." : added + " consultas en cola." }
}

export async function exportTolls(filters: Filters): Promise<ExportActionResult> {
  const { session, error } = await guardPermission("flota:view_tolls", path)
  if (error) return error
  if (!(await isRouteOperational(path))) return { ok: false, message: "Peajes está desactivado." }
  const parsed = filterSchema.safeParse(filters)
  if (!can(session, "flota:export") || !parsed.success)
    return { ok: false, message: "No se puede exportar esta consulta." }
  const f = parsed.data
  const { lines, coverage } = await report(serviceWorksiteScope(session), f)
  if (lines.length > 50000) return { ok: false, message: "Acota el período a menos de 50.000 filas." }
  const Excel = await import("exceljs")
  const book = new Excel.Workbook()
  function add(name: string, headers: string[], rows: (string | number | null)[][]) {
    const sheet = book.addWorksheet(name)
    sheet.columns = headers.map((header) => ({ header, width: 23 }))
    sheet.addRows(rows)
    sheet.getRow(1).font = { bold: true }
    sheet.views = [{ state: "frozen", ySplit: 1 }]
    sheet.autoFilter = { from: { row: 1, column: 1 }, to: { row: 1, column: headers.length } }
  }
  for (const [key, title] of [
    ["site", "Faena"],
    ["plate", "Patente"],
    ["operator", "Concesionaria"],
  ] as const)
    add(
      title,
      [title, "Pasadas GPS", "Estimado CLP", "Cobros CLP", "Diferencia conciliada", "Pendientes"],
      summary(lines, key).map((g) => [g.name, g.passes, g.estimate, g.charge, g.difference, g.pending]),
    )
  for (const title of ["Pasadas", "Conciliación", "Pendientes"]) {
    const items = lines.filter((l) =>
      title === "Pasadas" ? l.provider : title === "Pendientes" ? l.status === "Pendiente" : true,
    )
    add(
      title,
      [
        "Día Chile",
        "Hora GPS Chile",
        "Hora del cobro",
        "Faena",
        "Patente",
        "Concesionaria",
        "Punto",
        "Sentido",
        "Categoría",
        "Proveedor",
        "Confianza",
        "Categoría cobrada",
        "Tarifa",
        "Estimado CLP",
        "Cobro CLP",
        "Estado",
        "Lote",
        "Revisión",
        "Fuente",
      ],
      items.map((l) => [
        l.day,
        l.provider ? l.time : "",
        l.chargeTime === "" ? "Sin hora" : (l.chargeTime ?? ""),
        l.site,
        l.plate,
        l.operator,
        l.point,
        l.direction,
        l.category,
        l.provider,
        l.confidence,
        l.billedCategory ?? "",
        l.rule,
        l.estimate,
        l.charge,
        l.status,
        l.revision ? (l.official ? "Definitivo" : "Preliminar") : "",
        l.revision,
        l.source,
      ]),
    )
  }
  add(
    "Cobertura",
    ["Mes", "Cuenta", "Estado", "Lote"],
    coverage
      .filter((c) => !f.cuenta || c.account === f.cuenta)
      .map((c) => [c.month, c.account, c.state, c.official ? "Definitivo" : "Preliminar"]),
  )
  await addExportMetadataSheet(book, session, { filters: f, rowCount: lines.length, from: f.from, to: f.to })
  const base64 = await xlsxToBase64(book)
  await recordAudit({
    userId: session.user.id,
    action: "export",
    entityType: "fleet_tolls_export",
    entityId: nanoid(),
    newState: { filters: f, rowCount: lines.length },
  })
  return { ok: true, data: { base64, filename: "peajes_" + f.from + "_" + f.to + ".xlsx" } }
}
