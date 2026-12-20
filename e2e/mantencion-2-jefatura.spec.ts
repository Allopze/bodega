import { randomUUID } from "node:crypto"
import { mkdirSync, rmSync, writeFileSync } from "node:fs"
import path from "node:path"
import { expect, test, type Page } from "@playwright/test"
import ExcelJS from "exceljs"
import postgres from "postgres"
import sharp from "sharp"
import { SIN_OT_ALERT_SINCE_ISO } from "../lib/services/mantencion/records-filters"
import { resolveE2eDatabaseUrl } from "./environment"
import { expectPageTitle, login, textoVisible } from "./helpers"

/**
 * §16 E2E 5 · Jefatura de mantención: panel, registros, detalle, Excel y PDF.
 *
 * Con estado y en orden: corre después de las specs del mecánico (`mantencion-1…4`)
 * y no depende de lo que dejaron. Para que el resultado sea determinista siembra
 * SUS PROPIOS registros directo en la base (folios `…-91xx`, que el correlativo
 * real nunca alcanza), con fotos reales en `storage/mantencion/`, en equipos de
 * Biodiversa fuera de los tres que usan las specs de la app («Próximos» a 40.000)
 * y uno de otra faena. Así se verifican las vistas de jefatura sin acoplarlas a
 * cómo se crearon los registros (eso ya lo prueban las specs del mecánico). Siembra además
 * una OT «por asignar» (`OT-QA-JEF-0001`) para la franja «Hoy» del Panel, y la borra al terminar.
 *
 * Los locators siguen «Locators in this repository» de AGENTS.md: `getByRole`
 * (ignora los nodos ocultos de las vistas duplicadas) y `exact: true` cuando un
 * rótulo es prefijo de otro.
 */


/** Texto sin espacios ni mayúsculas, para comparar con lo que extrae `pdf-parse`. */
const flat = (value: string) => value.replace(/\s+/g, "").toLowerCase()

test.describe.configure({ mode: "serial" })
test.setTimeout(180_000)

const JEFE = "jefe.mant@e2e.chome.cl"
const SUPERVISOR = "supervisor@e2e.chome.cl"
const USER = { mec1: "user-mant-mec1-e2e", mec2: "user-mant-mec2-e2e", jefe: "user-mant-jefe-e2e" } as const
/** Una OT «por asignar» sembrada aquí: una cifra en cero ya no es un enlace, y sin ella la franja «Hoy» no tendría el de «Órdenes por asignar». */
const OT_POR_ASIGNAR = "OT-QA-JEF-0001"

interface Seeded { id: string; folio: string; code: string; plate: string }
interface Vehicle { id: string; code: string; plate: string; worksite_id: string; worksite: string }
const rec: Record<"A" | "B" | "C" | "D", Seeded> = {
  A: { id: randomUUID(), folio: "MP-BIO-9101", code: "", plate: "" },
  B: { id: randomUUID(), folio: "MC-BIO-9102", code: "", plate: "" },
  C: { id: randomUUID(), folio: "MP-OTR-9103", code: "", plate: "" },
  D: { id: randomUUID(), folio: "MP-BIO-9104", code: "", plate: "" },
}
const photoIds = { a1: randomUUID(), a2: randomUUID(), b1: randomUUID(), b2: randomUUID(), b3: randomUUID(), c1: randomUUID(), c2: randomUUID() }

const chileDay = (offset = 0) => new Intl.DateTimeFormat("en-CA", { timeZone: "America/Santiago" }).format(new Date(Date.now() + offset * 86_400_000))
/**
 * Cuándo «recibió» la plataforma los cuatro sembrados: una hora ANTES del corte de «Registro sin OT» (`SIN_OT_ALERT_SINCE_ISO`,
 * 2026-12-02 00:00 en Chile). Ninguno tiene OT, y desde el corte un registro de preventiva o correctiva recibido sin OT lleva esa
 * alerta, igual que el salto de lectura o el duplicado. Estas pruebas hablan de las otras alertas —«Por revisar» pone primero lo que
 * tiene alguna, y A es el que no— así que se siembran como los de antes de la regla, que son los únicos que hoy pueden estar sin OT.
 * La regla misma la cubre `mantencion-hitos.spec.ts` (un registro recibido ahora) y la suite PGlite. Un instante fijo, no «ahora»:
 * «ahora» cae después del corte para siempre, a cualquier hora del día, y A quedaría alertado como D.
 */
const RECIBIDO = new Date(Date.parse(SIN_OT_ALERT_SINCE_ISO) - 3_600_000).toISOString()
/** Errores de consola y de página de UNA prueba (§16: la consola de las E2E no debe traer errores). */
function trackConsole(page: Page): string[] {
  const errors: string[] = []
  page.on("console", (message) => { if (message.type() === "error" && !/favicon/i.test(message.text())) errors.push(message.text()) })
  page.on("pageerror", (error) => errors.push(error.message))
  return errors
}

async function parsePdf(buffer: Buffer) {
  const { PDFParse } = await import("pdf-parse")
  const parser = new PDFParse({ data: buffer })
  try {
    const result = await parser.getText()
    return { pageCount: result.total, text: result.text }
  } finally {
    await parser.destroy()
  }
}

/** `menu` = el botón abre un menú «Exportar» y se elige `item` (el Excel de un solo registro). */
async function download(page: Page, button: string, menu?: { trigger: string; item: string }) {
  if (menu) await page.getByRole("button", { name: menu.trigger, exact: true }).click()
  const [file] = await Promise.all([
    page.waitForEvent("download"),
    menu
      ? page.getByRole("menuitem", { name: menu.item, exact: true }).click()
      : page.getByRole("button", { name: button, exact: true }).click(),
  ])
  const workbook = new ExcelJS.Workbook()
  await workbook.xlsx.readFile((await file.path()) as string)
  return { workbook, filename: file.suggestedFilename() }
}

/** Registros vigentes que cuentan los indicadores de Registros firmados (el titular «N registros vigentes del…»). */
async function vigentesCount(page: Page): Promise<number> {
  await page.goto("/mantencion/registros?revision=todos")
  const heading = page.getByRole("heading", { level: 2, name: /^\d+ registros? vigentes?/ })
  const match = /^(\d+)/.exec(await heading.innerText())
  return Number(match?.[1])
}

/**
 * Borra lo que una corrida anterior de ESTA spec dejó sembrado, para poder repetirla sobre una base ya usada. Los folios
 * (`…-91xx`) son fijos y únicos (`mant_records_folio_unique`) pero los ids son aleatorios por corrida, así que se busca por folio.
 * `afterAll` sólo retira la OT: los registros se quedan para las specs siguientes, y por eso la limpieza va ANTES de sembrar.
 * Las pruebas de más abajo observan y anulan, y esas filas (`observations`, `voids`) más las fotos y las actualizaciones de taller
 * son `restrict`: hay que retirarlas primero. Los archivos de las fotos también (sus nombres cambian en cada corrida).
 */
async function limpiarSembrados(sql: postgres.Sql) {
  const folios = Object.values(rec).map((seeded) => seeded.folio)
  const previos = await sql<Array<{ id: string }>>`select id from mant_records where folio in ${sql(folios)}`
  if (previos.length === 0) return
  const ids = previos.map((row) => row.id)
  const fotos = await sql<Array<{ storage_key: string }>>`select storage_key from mant_record_photos where record_id in ${sql(ids)}`
  for (const foto of fotos) rmSync(path.join(process.cwd(), foto.storage_key), { force: true })
  // El PDF que generó la prueba del documento queda en disco con el id del registro.
  const pdfs = await sql<Array<{ pdf_storage_key: string }>>`select pdf_storage_key from mant_records where id in ${sql(ids)} and pdf_storage_key is not null`
  for (const pdf of pdfs) rmSync(path.join(process.cwd(), pdf.pdf_storage_key), { force: true })
  await sql`delete from mant_record_photos where record_id in ${sql(ids)}`
  await sql`delete from mant_record_observations where record_id in ${sql(ids)}`
  await sql`delete from mant_record_voids where record_id in ${sql(ids)}`
  await sql`delete from mant_workshop_updates where record_id in ${sql(ids)}`
  // Items, correctiva, trabajos, repuestos, conductores e hitos caen por cascada.
  await sql`delete from mant_records where id in ${sql(ids)}`
}

test("siembra de registros propios con fotos reales", async () => {
  const url = resolveE2eDatabaseUrl()
  expect(url, "E2E_DATABASE_URL").toBeTruthy()
  const sql = postgres(url!, { max: 1 })
  try {
    const bio = await sql`
      select v.id, v.code, v.plate, v.worksite_id, w.name as worksite
      from fuel_vehicles v
      join mant_equipment_profiles p on p.vehicle_id = v.id
      join fuel_equipment_types t on t.id = v.equipment_type_id
      join worksites w on w.id = v.worksite_id
      where t.default_meter_type = 'odometer' and v.is_active and w.name = 'Biodiversa'
      order by v.code`
    // Los tres primeros de Biodiversa son los «Próximos» de las specs de la app: no se tocan.
    const [bio1, bio2] = bio.slice(3) as Vehicle[]
    const [other] = (await sql`
      select v.id, v.code, v.plate, v.worksite_id, w.name as worksite
      from fuel_vehicles v
      join mant_equipment_profiles p on p.vehicle_id = v.id
      join fuel_equipment_types t on t.id = v.equipment_type_id
      join worksites w on w.id = v.worksite_id
      where t.default_meter_type = 'odometer' and v.is_active and w.name <> 'Biodiversa'
      order by v.code limit 1`) as unknown as Vehicle[]
    if (!bio1 || !bio2 || !other) throw new Error("La carga inicial no trae equipos km suficientes para sembrar")
    rec.A.code = bio1.code; rec.A.plate = bio1.plate
    rec.D.code = bio1.code; rec.D.plate = bio1.plate
    rec.B.code = bio2.code; rec.B.plate = bio2.plate
    rec.C.code = other.code; rec.C.plate = other.plate
    const [driver] = await sql`select id, name from mant_drivers order by name limit 1`
    if (!driver) throw new Error("La carga inicial no trae conductores")

    const snapshot = (v: { code: string; plate: string; worksite: string }) => sql.json({
      code: v.code, plate: v.plate, noPlate: false, type: "Camión", brand: "Scania", model: "R450", year: 2021, worksite: v.worksite, unit: "km",
    })
    const now = new Date().toISOString()
    await limpiarSembrados(sql)
    await sql`delete from mant_work_orders where folio = ${OT_POR_ASIGNAR}`
    await sql`
      insert into mant_work_orders (id, folio, vehicle_id, worksite_id, equipment_snapshot, repair, maintenance, request_date, requested_by_user_id, requester_name, repair_description, status)
      values (${randomUUID()}, ${OT_POR_ASIGNAR}, ${bio1.id}, ${bio1.worksite_id}, ${snapshot(bio1)}, true, false, ${chileDay(-2)}, ${USER.jefe}, 'QA_Jefatura', 'QA_ Reparación por asignar de la franja Hoy', 'solicitada')`
    const base = (id: string, folio: string, kind: "P" | "C", v: Vehicle, registeredBy: string, executorUserId: string, executorKind: string, executorName: string, workDate: string, reading: number) => ({
      id, folio, kind, vehicle_id: v.id, equipment_snapshot: snapshot(v), worksite_id: v.worksite_id, out_of_worksite: false, reading, unit: "km",
      work_date: workDate, registered_by: registeredBy, executor_kind: executorKind, executor_user_id: executorUserId, executor_name: executorName,
      signed_at: RECIBIDO, received_at: RECIBIDO,
    })
    const preventive = { schedule_version: 1, schedule_name_snapshot: "Camiones y tractos", interval_value: 40_000, suggested_interval_value: 40_000, notes: "Sin novedad en la revisión" }

    await sql`insert into mant_records ${sql({ ...base(rec.A.id, rec.A.folio, "P", bio1, USER.mec1, USER.mec1, "yo", "Mecánico Uno E2E", chileDay(-1), 120_100), ...preventive })}`
    // D: misma máquina, otra pauta elegida a mano, con salto de lectura y marcada como duplicada de A.
    await sql`insert into mant_records ${sql({
      ...base(rec.D.id, rec.D.folio, "P", bio1, USER.mec1, USER.mec1, "yo", "Mecánico Uno E2E", chileDay(-2), 120_050),
      ...preventive, interval_value: 20_000, manual_schedule_reason: "Pedido de la jefatura", reading_jump_alert: true, duplicate_of_record_id: rec.A.id,
    })}`
    await sql`insert into mant_records ${sql({ ...base(rec.B.id, rec.B.folio, "C", bio2, USER.mec2, USER.mec1, "otro_mecanico", "Mecánico Uno E2E", chileDay(-3), 120_300) })}`
    await sql`insert into mant_records ${sql({ ...base(rec.C.id, rec.C.folio, "P", other, USER.jefe, USER.jefe, "yo", "Jefatura Mantención E2E", chileDay(-2), 120_400), ...preventive })}`
    // UI-PAN-6: el hito de cada preventiva se guarda al firmar. D es un salto decidido por jefatura: tocaba el 40.000 y se hizo el 60.000.
    await sql`insert into mant_record_milestones ${sql([
      { record_id: rec.A.id, covered: 40_000, due: 40_000, basis: "migrada", reason: null, decided_by: null, decided_at: null },
      { record_id: rec.C.id, covered: 40_000, due: 40_000, basis: "migrada", reason: null, decided_by: null, decided_at: null },
      { record_id: rec.D.id, covered: 60_000, due: 40_000, basis: "salto", reason: "Pedido de la jefatura", decided_by: USER.jefe, decided_at: now },
    ])}`

    // postgres-js arma las columnas con las claves de la primera fila: todas llevan las mismas.
    const item = (recordId: string, key: string, group: string, name: string, order: number, value: "R" | "NR", reason: string | null = null, warning = false) => ({
      id: randomUUID(), record_id: recordId, item_key: key, group_name: group, item_name: name, sort_order: order, value, reason, manufacturer_warning: warning,
    })
    await sql`insert into mant_record_items ${sql([
      item(rec.A.id, "e2e-1", "Motor", "Revisión aceite motor", 0, "R"),
      item(rec.A.id, "e2e-2", "Motor", "Cambio filtro de aire", 1, "R"),
      item(rec.A.id, "e2e-3", "Frenos", "Pastillas de freno", 2, "NR", "Falta repuesto", true),
      item(rec.D.id, "e2e-1", "Motor", "Revisión aceite motor", 0, "R"),
      item(rec.C.id, "e2e-1", "Motor", "Revisión aceite motor", 0, "R"),
    ])}`
    await sql`insert into mant_record_correctives ${sql({
      record_id: rec.B.id, work_types: sql.json(["Mecánico"]), oils: sql.json([]), description: "Cambio de manguera hidráulica", no_parts: false,
      hours: 3.5, in_workshop: true, workshop_entry_date: chileDay(-3), workshop_reason: "Espera la manguera importada",
    })}`
    const [tipoMecanico] = await sql<Array<{ id: string; name: string }>>`select id, name from mant_work_types order by name limit 1`
    const jobId = randomUUID()
    await sql`insert into mant_record_jobs ${sql({ id: jobId, record_id: rec.B.id, work_type_id: tipoMecanico!.id, work_type_name: tipoMecanico!.name, hours: 3.5, no_parts: false, sort_order: 0 })}`
    await sql`insert into mant_record_parts ${sql({ id: randomUUID(), record_id: rec.B.id, job_id: jobId, quantity: 2, description: "Manguera hidráulica 1/2", sort_order: 0 })}`
    await sql`insert into mant_record_drivers ${sql({ record_id: rec.B.id, driver_id: driver.id, driver_name: driver.name })}`

    // Fotos de verdad en el disco que sirve `/api/mantencion/fotos/{id}`. La segunda de A trae un
    // sello de hace 100 días (respecto de la recepción) y ningún período sin señal: el detalle debe advertirlo (regla 8).
    const directory = path.join(process.cwd(), "storage", "mantencion")
    mkdirSync(directory, { recursive: true })
    const png = await sharp({ create: { width: 640, height: 480, channels: 3, background: "#4b4f54" } }).png().toBuffer()
    const photos: Array<[string, string, string, string]> = [
      [photoIds.a1, rec.A.id, "filtros", RECIBIDO], [photoIds.a2, rec.A.id, "sticker", new Date(Date.parse(RECIBIDO) - 100 * 86_400_000).toISOString()],
      [photoIds.b1, rec.B.id, "correctiva", RECIBIDO], [photoIds.b2, rec.B.id, "correctiva", RECIBIDO], [photoIds.b3, rec.B.id, "correctiva", RECIBIDO],
      [photoIds.c1, rec.C.id, "filtros", RECIBIDO], [photoIds.c2, rec.C.id, "sticker", RECIBIDO],
    ]
    // `sort_order` es único por registro: el servicio lo asigna por índice y la base
    // (migración 0371) ahora lo exige. El fixture debe hacer lo mismo.
    const nextOrder = new Map<string, number>()
    for (const [id, recordId, kind, stampedAt] of photos) {
      const sortOrder = nextOrder.get(recordId) ?? 0
      nextOrder.set(recordId, sortOrder + 1)
      writeFileSync(path.join(directory, `${id}.png`), png)
      await sql`insert into mant_record_photos ${sql({
        id, record_id: recordId, kind, sort_order: sortOrder, storage_key: `storage/mantencion/${id}.png`, mime_type: "image/png", sha256: "0".repeat(64),
        bytes: png.length, width: 640, height: 480, stamped_at: stampedAt, uploaded_by: USER.mec1,
      })}`
    }
  } finally {
    await sql.end()
  }
})

test.afterAll(async () => {
  const url = resolveE2eDatabaseUrl()
  const sql = postgres(url!, { max: 1 })
  try {
    await sql`delete from mant_work_orders where folio = ${OT_POR_ASIGNAR}`
  } finally {
    await sql.end()
  }
})

test("el panel abre con la franja «Hoy» y cada cifra lleva a su subconjunto", async ({ page }) => {
  const consoleErrors = trackConsole(page)
  await login(page, JEFE)
  await page.goto("/mantencion/panel")
  await expectPageTitle(page, "Panel de mantención")

  // Los Indicadores son el Panel (2026-11-14): lo pendiente va en una franja, no en tarjetas.
  expect(await page.locator("[data-kpi-card]").count()).toBe(0)
  const today = page.getByRole("region", { name: "Pendientes de hoy" })
  // Una cifra con algo que ver es un enlace; en cero no lo es («Ninguna» no abre una lista vacía).
  await expect(today.getByRole("link", { name: /^Órdenes por asignar/ })).toBeVisible()
  await expect(today.getByRole("link", { name: /^Equipos en taller/ })).toBeVisible()
  // «Registros por revisar» es lo que le toca a quien mira (la cifra del menú): el supervisor de Biodiversa revisa primero los
  // de su faena, así que para la jefatura puede ser «Ninguno» y entonces no es un enlace. Su destino se prueba con el supervisor.
  await expect(today.getByText("Registros por revisar", { exact: true })).toBeVisible()

  // Cada cifra lleva a su subconjunto, no al total.
  await today.getByRole("link", { name: /^Órdenes por asignar/ }).click()
  await expect(page).toHaveURL(/\/mantencion\/ot\?estado=solicitada/)
  // La OT sembrada «por asignar» es de la lista a la que lleva la cifra.
  await expect(page.getByRole("link", { name: `Ver la OT ${OT_POR_ASIGNAR}`, exact: true })).toBeVisible()
  await page.goto("/mantencion/panel")
  await page.getByRole("region", { name: "Pendientes de hoy" }).getByRole("link", { name: /^Equipos en taller/ }).click()
  await expect(page).toHaveURL(/\/mantencion\/equipos\?taller=1/)
  // La correctiva abierta sembrada deja su equipo en la lista de Equipos en taller.
  await expect(textoVisible(page, rec.B.code).first()).toBeVisible()

  // Debajo de la franja van los gráficos del período.
  await page.goto("/mantencion/panel")
  // Imagen con nombre, o grupo con nombre si sus barras enlazan (paso 6).
  await expect(page.getByRole("img", { name: /Equipos por estado de pauta hoy/ }).or(page.getByRole("group", { name: /Equipos por estado de pauta hoy/ }))).toBeVisible()
  expect(consoleErrors, `errores de consola: ${consoleErrors.join(" | ")}`).toEqual([])
})

test("«Registros por revisar» lleva a quien revisa a la lista de lo que le toca", async ({ page }) => {
  const consoleErrors = trackConsole(page)
  // El supervisor de Biodiversa revisa A, B y D (ninguno es suyo): la cifra del Panel es la del menú y es un enlace.
  await login(page, SUPERVISOR)
  await page.goto("/mantencion/panel")
  await expectPageTitle(page, "Panel de mantención")
  const review = page.getByRole("region", { name: "Pendientes de hoy" }).getByRole("link", { name: /^Registros por revisar/ })
  await expect(review).toBeVisible()
  // R4 (crítica 2026-12-01): siempre abre la cola «Por revisar» de Registros, que lista todos los pendientes; si hay
  // pendientes que revisa otra persona, la franja dice «De N pendientes; M los revisa otra persona» y la cola lo repite.
  await review.click()
  await expect(page).toHaveURL(/\/mantencion\/registros\?revision=pendiente/)
  await expect(page.getByRole("navigation", { name: "Revisión de los registros" }).getByRole("link", { name: /^Por revisar/ })).toHaveAttribute("aria-current", "page")
  expect(consoleErrors, `errores de consola: ${consoleErrors.join(" | ")}`).toEqual([])
})

// El libro viejo del panel (30 días fijos, siete hojas) se retiró el 2026-11-15: «Exportar Excel» es el
// del tablero, una hoja por gráfico con el período de la pantalla, y «Metadatos» al final.
test("el panel exporta las tablas de sus gráficos, una hoja por gráfico", async ({ page }) => {
  await login(page, JEFE)
  await page.goto("/mantencion/panel")
  const { workbook, filename } = await download(page, "Exportar Excel: Panel de mantención, resumen y una hoja por tabla, con la hoja Trabajos")
  expect(filename).toMatch(/^panel_de_mantencion_\d{4}-\d{2}-\d{2}\.xlsx$/)
  const names = workbook.worksheets.map((sheet) => sheet.name)
  expect(names.length).toBeGreaterThan(1)
  // Trinorma (R5): además de una hoja por gráfico, el servidor agrega «Trabajos» (historial + OT).
  expect(names).toContain("Trabajos")
  expect(names.at(-1)).toBe("Metadatos")
})

test("registros: indicadores con su rango, filtros en la URL y orden por columna", async ({ page }) => {
  const consoleErrors = trackConsole(page)
  await login(page, JEFE)
  await page.goto("/mantencion/registros")
  await expectPageTitle(page, "Registros firmados")
  // «Por revisar» es la cola: abre ordenada por alerta y sin las cifras de gestión encima (viven en «Todos»).
  const indicatorsHeading = page.getByRole("heading", { level: 2, name: /^\d+ registros? vigentes? del \d{2}-\d{2}-\d{4} al \d{2}-\d{2}-\d{4}/ })
  await expect(indicatorsHeading).toHaveCount(0)
  await expect(page.getByRole("columnheader", { name: /^Alerta/ })).toHaveAttribute("aria-sort", "descending")
  // Por fecha, los cuatro sembrados (los más recientes) caen en la primera página.
  await page.getByRole("link", { name: /^Fecha/ }).click()
  await expect(page).toHaveURL(/orden=fecha/)
  for (const seeded of [rec.A, rec.B, rec.C, rec.D]) {
    await expect(page.getByRole("link", { name: `Ver el registro ${seeded.folio}` })).toBeVisible()
  }

  // La revisión son pestañas sobre la tabla, con su contador, y no un filtro escondido en «Más filtros».
  const tabs = page.getByRole("navigation", { name: "Revisión de los registros" })
  await expect(tabs.getByRole("link", { name: /^Por revisar \d+$/ })).toBeVisible()
  await expect(tabs.getByRole("link", { name: /^Observados \d+$/ })).toBeVisible()
  await expect(tabs.getByRole("link", { name: /^Revisados \d+$/ })).toBeVisible()
  // Abre en «Por revisar» (la primera) y «Todos» es la última, con `revision=todos`.
  await expect(page).toHaveURL(/revision=pendiente/)
  await expect(tabs.getByRole("link", { name: /^Por revisar/ })).toHaveAttribute("aria-current", "page")
  await tabs.getByRole("link", { name: /^Observados/ }).click()
  await expect(page).toHaveURL(/revision=observado/)
  // Los cuatro sembrados siguen pendientes: no están en «Observados».
  await expect(page.getByRole("link", { name: `Ver el registro ${rec.A.folio}` })).toHaveCount(0)
  await tabs.getByRole("link", { name: /^Por revisar/ }).click()
  await expect(page).toHaveURL(/revision=pendiente/)
  await expect(page.getByRole("link", { name: `Ver el registro ${rec.A.folio}` })).toBeVisible()
  await tabs.getByRole("link", { name: "Todos", exact: true }).click()
  await expect(page).toHaveURL(/revision=todos/)
  await expect(tabs.getByRole("link", { name: "Todos", exact: true })).toHaveAttribute("aria-current", "page")
  await expect(indicatorsHeading).toBeVisible()
  await page.getByRole("button", { name: "Más filtros", exact: true }).click()
  await expect(page.getByRole("combobox", { name: "Revisión" })).toHaveCount(0)
  await page.keyboard.press("Escape")

  // Tipo (lista) → sólo la correctiva. El selector de la barra ya lo dice, así que no hay pastilla; se quita eligiendo «Todos los tipos».
  const tipo = page.getByRole("combobox", { name: "Filtrar por tipo de mantención" })
  await tipo.click()
  await page.getByRole("option", { name: "Correctiva", exact: true }).click()
  await expect(page).toHaveURL(/tipo=C/)
  await expect(page.getByRole("link", { name: `Ver el registro ${rec.B.folio}` })).toBeVisible()
  await expect(page.getByRole("link", { name: `Ver el registro ${rec.A.folio}` })).toHaveCount(0)
  await expect(tipo).toContainText("Correctiva")
  await expect(page.getByRole("button", { name: "Eliminar filtro Tipo" })).toHaveCount(0)
  await tipo.click()
  await page.getByRole("option", { name: "Todos los tipos", exact: true }).click()
  await expect(page).not.toHaveURL(/tipo=C/)

  // Búsqueda en el servidor: código o patente del equipo, y también el folio.
  const search = page.getByRole("searchbox", { name: "Folio, código o patente" })
  await search.fill(rec.C.code)
  await expect(page).toHaveURL(/equipo=/)
  await expect(page.getByRole("link", { name: `Ver el registro ${rec.C.folio}` })).toBeVisible()
  await expect(page.getByRole("link", { name: `Ver el registro ${rec.B.folio}` })).toHaveCount(0)
  // El folio es lo que va impreso en el registro: se encuentra con o sin guiones y sin importar las mayúsculas.
  const folioCompacto = rec.B.folio.toLowerCase().replaceAll("-", "")
  await search.fill(folioCompacto)
  await expect(page).toHaveURL(new RegExp(`equipo=${folioCompacto}`))
  await expect(page.getByRole("link", { name: `Ver el registro ${rec.B.folio}` })).toBeVisible()
  await expect(page.getByRole("link", { name: `Ver el registro ${rec.C.folio}` })).toHaveCount(0)
  // La búsqueda se lee en su propio campo: no hay pastilla, pero cuenta como filtro y «Limpiar filtros» sigue a la vista.
  await expect(search).toHaveValue(folioCompacto)
  await expect(page.getByRole("button", { name: "Eliminar filtro Búsqueda" })).toHaveCount(0)
  await expect(page.getByRole("button", { name: "Limpiar filtros", exact: true })).toBeVisible()
  // Sin coincidencia, el vacío habla de la búsqueda (no de «otro período») y ofrece quitarla.
  await search.fill("mp-xyz-0000")
  await expect(page.getByRole("heading", { level: 2, name: "No hay un registro con ese folio, código o patente" })).toBeVisible()
  await page.getByRole("link", { name: "Quitar la búsqueda", exact: true }).click()
  await expect(page).not.toHaveURL(/equipo=/)
  await expect(page.getByRole("heading", { level: 2, name: "No hay un registro con ese folio, código o patente" })).toHaveCount(0)

  // «Más filtros»: alerta de salto de lectura → sólo D.
  await page.goto("/mantencion/registros")
  await page.getByRole("button", { name: "Más filtros", exact: true }).click()
  await page.getByRole("combobox", { name: "Alerta" }).click()
  await page.getByRole("option", { name: "Salto de lectura", exact: true }).click()
  await expect(page).toHaveURL(/alerta=salto/)
  await page.keyboard.press("Escape")
  await expect(page.getByRole("link", { name: `Ver el registro ${rec.D.folio}` })).toBeVisible()
  await expect(page.getByRole("link", { name: `Ver el registro ${rec.A.folio}` })).toHaveCount(0)
  await expect(page.getByRole("button", { name: /^Más filtros \(1 activo\)/ })).toBeVisible()

  // «Hecho por» ≠ «Registrado por» (regla 10): B lo hizo el mecánico 1 pero lo registró el 2.
  await page.goto(`/mantencion/registros?hecho=u:${USER.mec1}`)
  await expect(page.getByRole("link", { name: `Ver el registro ${rec.B.folio}` })).toBeVisible()
  await page.goto(`/mantencion/registros?registro=${USER.mec2}`)
  await expect(page.getByRole("link", { name: `Ver el registro ${rec.B.folio}` })).toBeVisible()
  await expect(page.getByRole("link", { name: `Ver el registro ${rec.A.folio}` })).toHaveCount(0)

  // Orden por la columna Folio.
  await page.goto("/mantencion/registros")
  await page.getByRole("link", { name: /^Folio/ }).click()
  await expect(page).toHaveURL(/orden=folio/)
  await expect(page.getByRole("columnheader", { name: /^Folio/ })).toHaveAttribute("aria-sort", /ascending|descending/)
  expect(consoleErrors, `errores de consola: ${consoleErrors.join(" | ")}`).toEqual([])
})

test("registros: el Excel trae sus cinco hojas, fechas reales y la autoría «en nombre de»", async ({ page }) => {
  await login(page, JEFE)
  await page.goto("/mantencion/registros?revision=todos")
  const { workbook, filename } = await download(page, "Exportar Excel")
  expect(filename).toMatch(/^registros-mantencion-\d{4}-\d{2}-\d{2}\.xlsx$/)
  expect(workbook.worksheets.map((sheet) => sheet.name)).toEqual(expect.arrayContaining([
    "Registros", "Ítems de preventivas", "Trabajos", "Repuestos", "Cambios de aceite", "Conductores", "Actualizaciones de taller", "Metadatos",
  ]))

  const sheet = workbook.getWorksheet("Registros")!
  const headers = (sheet.getRow(1).values as unknown[]).slice(1) as string[]
  const column = (name: string) => headers.indexOf(name) + 1
  expect(sheet.getRow(1).font?.bold).toBe(true)
  expect(sheet.views[0]).toMatchObject({ state: "frozen", ySplit: 1 })
  expect(sheet.autoFilter).toBeTruthy()

  let sawDates = false
  let authorship = ""
  sheet.eachRow((row, index) => {
    if (index === 1) return
    for (const name of ["Fecha del trabajo", "Firmado el", "Recibido en la plataforma"]) {
      const cell = row.getCell(column(name))
      expect(cell.value, `${name} debe ser una fecha`).toBeInstanceOf(Date)
      expect(cell.type).toBe(ExcelJS.ValueType.Date)
      sawDates = true
    }
    expect(typeof row.getCell(column("Lectura")).value).toBe("number")
    if (row.getCell(1).value === rec.B.folio) authorship = String(row.getCell(column("Detalle de autoría")).value)
  })
  expect(sawDates).toBe(true)
  expect(authorship).toBe("Registrado por Mecánico Dos E2E en nombre de Mecánico Uno E2E")
})

test("detalle: datos, alertas, firmas y visor de fotos a pantalla completa", async ({ page }) => {
  const consoleErrors = trackConsole(page)
  await login(page, JEFE)
  await page.goto("/mantencion/registros?revision=todos")
  await page.getByRole("link", { name: `Ver el registro ${rec.A.folio}` }).click()
  // Desde la lista, el detalle recuerda de dónde viene (`?lista=`) para ofrecer anterior y siguiente.
  await expect(page).toHaveURL(new RegExp(`/mantencion/registros/${rec.A.id}\\?lista=`))
  const listNav = page.getByRole("navigation", { name: "Lista de registros" })
  await expect(listNav.getByRole("link", { name: "Volver a la lista" })).toBeVisible()
  await expect(listNav).toContainText(/\d+ de \d+/)
  await expectPageTitle(page, /^Preventiva 40\.000 km · /)

  await expect(page.getByRole("heading", { level: 2, name: "Resultado de la pauta", exact: true })).toBeVisible()
  await expect(page.getByText(/Pastillas de freno \(Falta repuesto\)/)).toBeVisible()
  await expect(page.getByText(/Confirmar con la pauta del fabricante/)).toBeVisible()
  // Regla 8: sello y recepción separados más de 72 h sin período sin señal. El aviso nombra la foto,
  // dice qué hacer y enlaza a ella: nada vive sólo en un `title`.
  const photoAlert = page.getByRole("list", { name: "Alertas del registro" })
  await expect(photoAlert).toContainText("La fecha de una foto no cuadra")
  await expect(photoAlert).toContainText("«Sticker de mantención»")
  await expect(photoAlert).toContainText("Pide una foto nueva o confirma con el mecánico.")
  await expect(photoAlert.getByRole("link", { name: "Ver la foto" })).toHaveAttribute("href", `#foto-${photoIds.a2}`)
  // La firma (quién y cuándo) vive en «Datos del registro»: ya no hay una tarjeta «Firma del mecánico» aparte (UI-REG-14).
  await expect(page.getByRole("heading", { level: 2, name: "Datos del registro" })).toBeVisible()
  await expect(page.getByText("Firmado el", { exact: true })).toBeVisible()
  await expect(page.getByRole("heading", { name: "Firma del mecánico" })).toHaveCount(0)
  await expect(page.getByText(/segunda etapa/)).toHaveCount(0)
  await expect(page.getByRole("heading", { level: 2, name: "Notas del mecánico" })).toBeVisible()

  // Visor: abrir, cambiar de foto con flecha y con botón, acercar, foco atrapado y Esc.
  const thumb = page.getByRole("button", { name: /Filtros usados/ })
  await thumb.click()
  const dialog = page.getByRole("dialog")
  await expect(dialog).toBeVisible()
  await expect(dialog.getByRole("img", { name: /Filtros usados/ })).toBeVisible()
  await expect(dialog).toContainText("1 de 2")
  await expect(dialog).toContainText("Sello")
  await page.keyboard.press("ArrowRight")
  await expect(dialog).toContainText("2 de 2")
  await expect(dialog.getByRole("img", { name: /Sticker de mantención/ })).toBeVisible()
  await dialog.getByRole("button", { name: "Foto anterior", exact: true }).click()
  await expect(dialog).toContainText("1 de 2")
  await dialog.getByRole("button", { name: "Acercar", exact: true }).click()
  await expect(dialog.getByRole("button", { name: "Ajustar a la pantalla", exact: true })).toBeEnabled()
  for (let i = 0; i < 8; i += 1) await page.keyboard.press("Tab")
  expect(await page.evaluate(() => document.querySelector('[role="dialog"]')?.contains(document.activeElement))).toBe(true)
  await page.keyboard.press("Escape")
  await expect(dialog).toBeHidden()
  await expect(thumb).toBeFocused()

  // D lleva las tres etiquetas de alerta y el enlace a la preventiva que duplica. Su «intervalo a mano» es ahora el SALTO de hito que decidió jefatura.
  await page.goto(`/mantencion/registros/${rec.D.id}`)
  const alerts = page.getByRole("list", { name: "Alertas del registro" })
  await expect(alerts).toContainText("Salto de lectura")
  await expect(alerts).toContainText("Salto de hito")
  await expect(alerts).toContainText("Posible preventiva duplicada")
  await expect(alerts.getByRole("link", { name: new RegExp(rec.A.folio) })).toHaveAttribute("href", `/mantencion/registros/${rec.A.id}`)
  await expect(page.getByText(/Motivo: Pedido de la jefatura/).first()).toBeVisible()
  // El detalle dice qué hito cubrió, qué tocaba y quién lo decidió.
  await expect(page.getByText(/Cubre la de 60\.000 km y la de 40\.000 km \(que tocaba\) · decidido por Jefatura Mantención E2E/)).toBeVisible()

  // B se registró en nombre de otro mecánico y trae su trabajo, repuestos, taller y las tres fotos.
  await page.goto(`/mantencion/registros/${rec.B.id}`)
  await expect(page.getByText("Registrado por Mecánico Dos E2E en nombre de Mecánico Uno E2E")).toBeVisible()
  await expect(page.getByText("Manguera hidráulica 1/2")).toBeVisible()
  await expect(page.getByRole("button", { name: /Foto del trabajo 3 de 3/ })).toBeVisible()
  await expect(page.getByText("Aún en taller", { exact: true })).toBeVisible()

  expect(consoleErrors, `errores de consola: ${consoleErrors.join(" | ")}`).toEqual([])
})

test("PDF: páginas, folio, firma de jefatura pendiente y el mismo archivo en la segunda descarga", async ({ page }) => {
  await login(page, JEFE)
  const url = `/api/mantencion/registros/${rec.A.id}/pdf`
  const first = await page.request.get(url)
  expect(first.status()).toBe(200)
  expect(first.headers()["content-type"]).toContain("application/pdf")
  expect(first.headers()["content-disposition"]).toContain(rec.A.folio)
  const bytes = await first.body()
  expect(bytes.subarray(0, 5).toString("ascii")).toBe("%PDF-")

  const { pageCount, text } = await parsePdf(bytes)
  expect(pageCount).toBeGreaterThanOrEqual(1)
  expect(text).toContain(rec.A.folio)
  // La hoja imprime rótulos en mayúsculas y con espaciado entre letras: el texto extraído del PDF
  // los trae así («ANUL ADO»), de modo que se comparan sin espacios ni mayúsculas.
  expect(flat(text)).toContain(flat("Firma jefatura"))
  expect(text).toContain("Pastillas de freno")
  expect(text).toContain("Falta repuesto")
  // «Página X de Y» en cada hoja, con Y = el total real.
  expect(text).toMatch(/Página\s+1\s+de\s+\d+/)
  const total = Number(/Página\s+1\s+de\s+(\d+)/.exec(text)?.[1])
  expect(total).toBe(pageCount)
  expect(text).not.toContain("ANULADO")

  // Archivado: la segunda descarga entrega EL MISMO archivo, no uno re-impreso.
  const second = await page.request.get(url)
  expect(second.status()).toBe(200)
  expect(Buffer.compare(bytes, await second.body())).toBe(0)
})

test("Excel de un solo registro desde su detalle", async ({ page }) => {
  await login(page, JEFE)
  await page.goto(`/mantencion/registros/${rec.D.id}`)
  // Desde el detalle el Excel está en «Más acciones» (la cabecera deja a la vista la acción principal).
  const { workbook, filename } = await download(page, "Exportar Excel", { trigger: "Más acciones", item: "Exportar Excel" })
  expect(filename).toContain(rec.D.folio)
  expect(workbook.getWorksheet("Registros")!.rowCount).toBe(2)
})

test("la cola de revisión: anterior y siguiente, «Marcar revisado y siguiente» y el aviso al terminar", async ({ page }) => {
  await login(page, JEFE)
  // A y D comparten equipo: es la pareja de pendientes que ninguna otra spec toca.
  const queue = `/mantencion/registros?revision=pendiente&equipo=${encodeURIComponent(rec.A.code)}`
  await page.goto(queue)
  await expect(page.getByRole("link", { name: `Ver el registro ${rec.A.folio}` })).toBeVisible()
  await page.getByRole("link", { name: `Ver el registro ${rec.D.folio}` }).click()
  await expect(page).toHaveURL(new RegExp(`/mantencion/registros/${rec.D.id}\\?lista=`))

  // «Por revisar» pone primero lo que tiene alerta: D (salto de lectura, duplicado) va antes que A, que no tiene.
  // D no tiene anterior; el siguiente es A. Recorrer no apila historial (`replace`).
  const nav = page.getByRole("navigation", { name: "Lista de registros" })
  await expect(nav).toContainText("1 de 2")
  await expect(nav.getByRole("button", { name: "Anterior", exact: true })).toBeDisabled()
  await nav.getByRole("link", { name: new RegExp(`^Siguiente: ${rec.A.folio}`) }).click()
  await expect(page).toHaveURL(new RegExp(`/mantencion/registros/${rec.A.id}\\?lista=`))
  await expect(nav).toContainText("2 de 2")
  await nav.getByRole("link", { name: new RegExp(`^Anterior: ${rec.D.folio}`) }).click()
  await expect(page).toHaveURL(new RegExp(`/mantencion/registros/${rec.D.id}\\?lista=`))

  // «Volver a la lista» vuelve a ella con sus filtros.
  await nav.getByRole("link", { name: "Volver a la lista" }).click()
  await expect(page).toHaveURL(/revision=pendiente/)
  await expect(page).toHaveURL(/equipo=/)
  await page.getByRole("link", { name: `Ver el registro ${rec.D.folio}` }).click()

  // La acción principal sigue con el siguiente de la lista, sin pedir confirmación.
  await page.getByRole("button", { name: "Marcar revisado y siguiente", exact: true }).click()
  await expect(page).toHaveURL(new RegExp(`/mantencion/registros/${rec.A.id}\\?lista=`))
  await expect(nav).toContainText("1 de 1")
  // Revisada, D salió de «Por revisar»: A es el último. Al marcarlo no queda ninguno y vuelve a la lista.
  await page.getByRole("button", { name: "Marcar revisado y siguiente", exact: true }).click()
  await expect(page).toHaveURL(/\/mantencion\/registros\?/)
  await expect(page.getByText(/No quedan registros por revisar/)).toBeVisible()
})

test("observar un registro propio, sin poder marcarlo revisado", async ({ page }) => {
  await login(page, JEFE)
  // C (otra faena): A y D ya se revisaron en la cola de arriba.
  await page.goto(`/mantencion/registros/${rec.C.id}`)
  await page.getByRole("button", { name: "Observar", exact: true }).click()
  const dialog = page.getByRole("dialog", { name: /^Observar / })
  await expect(dialog).toBeVisible()
  // Enviar con el texto vacío no es posible.
  await expect(dialog.getByRole("button", { name: "Enviar observación", exact: true })).toBeDisabled()
  await dialog.getByLabel("¿Qué hay que revisar?").fill("Falta la foto legible del sticker E2E")
  await dialog.getByRole("button", { name: "Enviar observación", exact: true }).click()
  await expect(dialog).toBeHidden()
  await expect(page.getByText("Falta la foto legible del sticker E2E")).toBeVisible()
  await expect(page.getByText("Aún sin respuesta del mecánico.")).toBeVisible()
  await expect(page.getByText("Observado", { exact: true })).toBeVisible()

  // C lo firmó y ejecutó la propia jefatura: nadie revisa lo suyo (2026-11-26), así que el botón no se ofrece.
  // Marcar revisado lo cubre la cola de arriba con A y D, que son de un mecánico.
  await expect(page.getByRole("button", { name: /^Marcar revisado/ })).toHaveCount(0)
})

test("anular exige motivo, ofrece el registro corregido y desaparece de los cálculos", async ({ page }) => {
  const consoleErrors = trackConsole(page)
  await login(page, JEFE)
  const before = await vigentesCount(page)
  expect(before).toBeGreaterThanOrEqual(4)

  await page.goto(`/mantencion/registros/${rec.A.id}`)
  await page.getByRole("button", { name: "Anular", exact: true }).click()
  const confirm = page.getByRole("dialog", { name: /^Anular / })
  await expect(confirm).toBeVisible()
  // Sin motivo (o con uno corto) el botón con el verbo no se habilita.
  await expect(confirm.getByRole("button", { name: "Anular registro", exact: true })).toBeDisabled()
  await confirm.getByLabel("Motivo de la anulación").fill("corto")
  await expect(confirm.getByRole("button", { name: "Anular registro", exact: true })).toBeDisabled()
  await confirm.getByLabel("Motivo de la anulación").fill("Se registró en el equipo equivocado (E2E)")
  await confirm.getByRole("button", { name: "Anular registro", exact: true }).click()

  const after = page.getByRole("dialog", { name: "Registro anulado" })
  await expect(after).toBeVisible()
  // `rec.A` es una preventiva sin OT: el enlace lleva sólo el registro. Con OT, la app recibe también `&ot=<id>` (UI-APP-11).
  await expect(after.getByRole("link", { name: "Crear registro corregido" })).toHaveAttribute("href", `/m/mantencion?corregir=${rec.A.id}`)
  // «Cerrar» existe dos veces (el botón del pie y la X del diálogo): da igual cuál.
  await after.getByRole("button", { name: "Cerrar", exact: true }).first().click()

  // Sigue visible, marcado, con su motivo; ya no ofrece anular ni observar.
  await expect(page.getByText(/Motivo: Se registró en el equipo equivocado \(E2E\)/)).toBeVisible()
  await expect(page.getByRole("button", { name: "Anular", exact: true })).toHaveCount(0)
  await expect(page.getByRole("button", { name: "Observar", exact: true })).toHaveCount(0)

  // Fuera de los cálculos: los indicadores de Registros bajan en uno…
  expect(await vigentesCount(page)).toBe(before - 1)
  // …la lista lo conserva marcado, pero «vigentes» ya no lo trae.
  await page.goto("/mantencion/registros?revision=todos")
  await expect(page.getByRole("link", { name: `Ver el registro ${rec.A.folio}` })).toBeVisible()
  await page.goto("/mantencion/registros?revision=todos&estado=vigente")
  await expect(page.getByRole("link", { name: `Ver el registro ${rec.A.folio}` })).toHaveCount(0)
  await page.goto("/mantencion/registros?estado=anulado")
  await expect(page.getByRole("link", { name: `Ver el registro ${rec.A.folio}` })).toBeVisible()
  await expect(page.getByRole("link", { name: `Ver el registro ${rec.D.folio}` })).toHaveCount(0)

  expect(consoleErrors, `errores de consola: ${consoleErrors.join(" | ")}`).toEqual([])
})

test("el PDF de un registro anulado se vuelve a generar y dice ANULADO con su motivo", async ({ page }) => {
  await login(page, JEFE)
  const response = await page.request.get(`/api/mantencion/registros/${rec.A.id}/pdf`)
  expect(response.status()).toBe(200)
  const { text } = await parsePdf(await response.body())
  expect(flat(text)).toContain("anulado")
  expect(text).toContain("Se registró en el equipo equivocado (E2E)")
  expect(text).toContain(rec.A.folio)
})

test("el supervisor de Biodiversa ve su faena, no la ajena, y no puede anular", async ({ page }) => {
  await login(page, SUPERVISOR)
  await page.goto("/mantencion/registros")
  await expect(page.getByRole("link", { name: `Ver el registro ${rec.B.folio}` })).toBeVisible()
  await expect(page.getByRole("link", { name: `Ver el registro ${rec.C.folio}` })).toHaveCount(0)

  // El registro de otra faena responde 404 por su URL y por su PDF; el de la suya sí se descarga.
  // `notFound()` en una respuesta con streaming llega con HTTP 200: se verifica la página.
  await page.goto(`/mantencion/registros/${rec.C.id}`)
  await expect(page.getByRole("heading", { name: "No encontramos este registro", level: 1 })).toBeVisible()
  expect((await page.request.get(`/api/mantencion/registros/${rec.C.id}/pdf`)).status()).toBe(404)
  expect((await page.request.get(`/api/mantencion/registros/${rec.D.id}/pdf`)).status()).toBe(200)

  // Puede observar (su faena), pero anular es sólo de jefatura. Marcar revisado SÍ es suyo desde el 2026-11-26
  // (`mant:records:review` por defecto, para que su cola de «Mis pendientes» llegue a cero): el botón depende de que el
  // registro siga pendiente, y eso lo cubren `pendientes-mantencion.spec.ts` y las pruebas del servicio.
  await page.goto(`/mantencion/registros/${rec.B.id}`)
  await expect(page.getByRole("button", { name: "Observar", exact: true })).toBeVisible()
  await expect(page.getByRole("button", { name: "Anular", exact: true })).toHaveCount(0)

  // El panel de un supervisor es el de su faena: no ofrece otras faenas para elegir. Ni el combobox de «Hoy» ni el
  // selector múltiple de las demás pestañas (el Panel abre en una u otra según los datos del día).
  await page.goto("/mantencion/panel")
  await expectPageTitle(page, "Panel de mantención")
  await expect(page.locator("[data-looker-filter-bar]")).toBeVisible()
  await expect(page.getByRole("combobox", { name: "Faena" })).toHaveCount(0)
  await expect(page.getByRole("button", { name: /^Faena:/ })).toHaveCount(0)
})
