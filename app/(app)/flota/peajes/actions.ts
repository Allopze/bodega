"use server"

import { revalidatePath } from "next/cache"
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
import { report, filterSchema, summary, tollAssignments, type Filters } from "@/lib/fleet/tolls/report"
import { xlsxToBase64 } from "@/lib/reports/export-module/excel-builder"
import { addExportMetadataSheet } from "@/lib/reports/export-metadata"
import type { ActionState } from "@/lib/validation/masters"
import type { ExportActionResult } from "@/components/ui/export-button"

const path = "/flota/peajes"
export async function configureTolls(_: ActionState, data: FormData): Promise<ActionState> {
  const { session, error } = await guardPermission("flota:manage_tolls", path)
  if (error) return error
  if (!(await isRouteOperational(path))) return { ok: false, message: "Peajes está desactivado." }
  if (!can(session, "flota:view_tolls") || !isGlobalRole(session))
    return { ok: false, message: "Se requiere acceso global." }
  const author = session.user.id,
    id = nanoid()
  try {
    if (data.get("kind") === "profile") {
      const parsed = profileSchema.safeParse(Object.fromEntries(data))
      if (!parsed.success) return { ok: false, message: "Selecciona equipo, categoría, modalidad y fecha." }
      await db.insert(tollProfiles).values({ id, author, ...parsed.data })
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
      } else if (data.get("kind") === "batch") await receiveBatch(raw, author)
      else return { ok: false, message: "Acción inválida." }
    }
    revalidatePath(path)
    return { ok: true }
  } catch (e) {
    return {
      ok: false,
      message:
        e instanceof BatchError
          ? e.message
          : e instanceof SyntaxError
            ? "El archivo no es JSON válido."
            : "No se pudo guardar. Revisa los datos e intenta nuevamente.",
    }
  }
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
  add("Asignaciones de peajes", ["PATENTE", "DESDE", "HASTA", "FAENA", "RESPALDO"], tollAssignments(lines))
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
