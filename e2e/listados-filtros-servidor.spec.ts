/**
 * Lo que los listados hacían mal con sus filtros (informe de `ListingToolbar`): ordenar o buscar sólo en la página, perder
 * criterios al navegar y exportar más de lo que se ve.
 */
import { expect, test, type Page } from "@playwright/test"
import ExcelJS from "exceljs"
import { login } from "./helpers"
import { withSql } from "./rrhh-helpers"

const RUN = Date.now().toString(36).toUpperCase()
const WS = { id: `ws-lst-${RUN}`, name: `Faena Listados ${RUN}` }
const PLATES = Array.from({ length: 30 }, (_, index) => `L${RUN.slice(-4)}${String(index).padStart(2, "0")}`)
const DOCS = Array.from({ length: 55 }, (_, index) => `Documento ${RUN} ${String(index).padStart(2, "0")}`)
const params = (page: Page) => Object.fromEntries(new URL(page.url()).searchParams)

/** La primera columna «Código» del Excel que descarga la dirección. */
async function exportedCodes(page: Page, url: string): Promise<string[]> {
  const response = await page.request.get(url)
  expect(response.ok(), url).toBe(true)
  const book = new ExcelJS.Workbook()
  await book.xlsx.load(await response.body() as never)
  const codes: string[] = []
  book.worksheets[0]!.eachRow((row, index) => { if (index > 1) codes.push(String(row.getCell(1).value)) })
  return codes
}

test.beforeAll(async () => {
  await withSql(async (sql) => {
    const now = new Date().toISOString()
    const [admin] = await sql`select id from users where email = 'admin@e2e.chome.cl'`
    const [type] = await sql`select id from fuel_equipment_types limit 1`
    const [category] = await sql`select slug from sst_document_categories limit 1`
    await sql`insert into worksites (id, name, code, is_active) values (${WS.id}, ${WS.name}, ${`LST${RUN}`}, true)`
    for (const [index, plate] of PLATES.entries()) {
      await sql`insert into fuel_vehicles (id, plate, type, equipment_type_id, worksite_id, is_active) values (${`${WS.id}-v${index}`}, ${plate}, 'camion', ${type!.id}, ${WS.id}, true)`
    }
    for (const [index, title] of DOCS.entries()) {
      const at = new Date(Date.now() - index * 60_000).toISOString()
      await sql`insert into sst_documents (id, title, category_slug, uploaded_by, created_at, updated_at) values (${`${WS.id}-d${index}`}, ${title}, ${category!.slug}, ${admin!.id}, ${at}, ${at})`
    }
    for (const urgency of ["normal", "critical"]) {
      await sql`insert into purchase_requests (id, code, worksite_id, requester_id, request_type, urgency, status, created_at, updated_at) values (${`${WS.id}-${urgency}`}, ${`SOL-${RUN}-${urgency}`}, ${WS.id}, ${admin!.id}, 'epp', ${urgency}, 'submitted', ${now}, ${now})`
    }
  })
})
test.afterAll(() => withSql(async (sql) => {
  await sql`update sst_documents set status = 'archivado' where id like ${`${WS.id}-%`}`
}))
test.beforeEach(({ page }) => login(page))

test("Inicio lleva a Pendientes con la faena puesta, y limpiar conserva la vista y el orden", async ({ page }) => {
  await page.goto(`/dashboard?vista=trabajo&faena=${WS.id}`)
  await page.waitForURL(/\/pendientes/)
  expect(params(page)).toEqual({ faena: WS.id })
  await page.goto(`/pendientes?vista=equipo&sort=oldest&faena=${WS.id}&priority=high`)
  await page.getByRole("button", { name: "Limpiar filtros" }).first().click()
  await expect.poll(() => params(page)).toEqual({ vista: "equipo", sort: "oldest" })
})

test("Flota ordena toda la lista, no sólo las 25 filas de la página", async ({ page }) => {
  await page.goto(`/flota?faena=${WS.id}&page=2`)
  const plates = async () => (await page.getByRole("table", { name: "Vehículos de la flota" }).locator("tbody tr").allTextContents()).map((text) => PLATES.find((plate) => text.includes(plate)))
  const header = page.getByRole("button", { name: /Ordenar por Vehículo/ })
  await header.click()
  await expect.poll(() => params(page)).toEqual({ faena: WS.id, orden: "plate" })
  await expect.poll(plates).toEqual(PLATES.slice(0, 25))
  await header.click()
  await expect.poll(plates).toEqual([...PLATES].reverse().slice(0, 25))
  await expect(page.getByRole("columnheader", { name: /Vehículo/ })).toHaveAttribute("aria-sort", "descending")
  await page.getByRole("link", { name: "Página siguiente" }).click()
  await expect.poll(plates).toEqual([...PLATES].reverse().slice(25))
  await page.getByRole("button", { name: "Limpiar filtros" }).click()
  await expect.poll(() => params(page)).toEqual({ orden: "plate", dir: "desc" })
})

test("Registro documental pagina y busca en toda la lista", async ({ page }) => {
  await page.goto("/prevencion/documentacion")
  await expect(page.getByRole("searchbox", { name: "Filtrar en esta página" })).toHaveCount(0)
  await page.getByRole("link", { name: "Página siguiente" }).click()
  await expect(page.getByText(DOCS[54]!).first()).toBeVisible()
  await page.goto("/prevencion/documentacion")
  await page.getByRole("searchbox", { name: "Buscar documento o carpeta" }).fill(DOCS[54]!.toLowerCase())
  await expect.poll(() => params(page).q).toBe(DOCS[54]!.toLowerCase())
  await expect(page.getByText(DOCS[54]!).first()).toBeVisible()
  await expect(page.getByText(DOCS[0]!)).toHaveCount(0)
  await page.goto("/prevencion/documentacion?page=999")
  await expect(page.getByRole("navigation", { name: "Paginación" })).toBeVisible()
})

test("el Excel de Solicitudes trae la urgencia elegida", async ({ page }) => {
  await page.goto(`/solicitudes?faena=${WS.id}&urgencia=critical`)
  const href = await page.locator('a[href^="/api/reportes/export?tipo=solicitudes"]').first().getAttribute("href")
  expect(await exportedCodes(page, href!)).toEqual([`SOL-${RUN}-critical`])
})

test("el Excel de Entregas lleva la búsqueda", async ({ page }) => {
  await page.goto("/entregas?q=nadie-se-llama-asi")
  const href = await page.locator('a[href^="/api/entregas/export"]').first().getAttribute("href")
  expect(href).toContain("q=nadie-se-llama-asi")
  expect(await exportedCodes(page, href!)).toEqual([])
})

test("Seguimiento conserva «OC pendiente» y la búsqueda al ir y volver de pestaña", async ({ page }) => {
  await page.goto(`/seguimiento?faena=${WS.id}&oc_pendiente=true&q=casco`)
  await page.getByRole("link", { name: "Buscar por código" }).click()
  await page.waitForURL(/tab=documento/)
  await page.getByRole("link", { name: "Solicitudes", exact: true }).last().click()
  await expect.poll(() => params(page)).toEqual({ faena: WS.id, oc_pendiente: "true", q: "casco" })
})

test("limpiar en Puntos de cobertura no saca de la pestaña", async ({ page }) => {
  await page.goto(`/admin/inventario-faena?vista=puntos&faena=${WS.id}`)
  await page.getByRole("button", { name: "Limpiar filtros" }).first().click()
  await expect.poll(() => params(page)).toEqual({ vista: "puntos" })
})

test("cada lista que se filtra por texto tiene con qué hacerlo", async ({ page }) => {
  await page.goto("/prevencion/pdtp/cobertura")
  await expect(page.getByRole("searchbox", { name: "Filtrar en esta página" })).toBeVisible()
  await page.goto("/prevencion/emergencias")
  await page.getByRole("searchbox", { name: "Filtrar en esta página" }).fill("nada-se-llama-asi")
  await expect(page.getByRole("table", { name: "Planes de emergencia" }).locator("tbody tr")).toHaveCount(1)
  // Taxonomía: sin el del TopBar, cada tabla trae el suyo.
  await page.goto("/admin/taxonomia-sst")
  const own = page.getByRole("searchbox", { name: "Buscar en la tabla" }).first()
  await own.fill("nada-se-llama-asi")
  await expect(page.getByText("Sin categorías").first()).toBeVisible()
})

test("Pendientes de facturar abre la propuesta pedida, con su chip para quitarla", async ({ page }) => {
  await page.goto("/facturacion/propuestas?propuesta=no-existe")
  await expect(page.getByText("Sin propuestas con estos filtros")).toBeVisible()
  await page.getByRole("button", { name: "Eliminar filtro Propuesta" }).click()
  await expect.poll(() => params(page)).toEqual({})
})

test("«Tu faena» no convive con el selector de faena de la lista", async ({ page }) => {
  test.slow()
  const chip = page.getByRole("banner").getByText(/^Tu faena:/)
  // Sin selector sí se ve: así se sabe que la sesión tiene faena y que abajo se oculta por el selector.
  await page.goto("/admin/usuarios")
  await expect(chip).toBeVisible()
  for (const path of [
    "/prevencion/capa", "/prevencion/incidentes", "/prevencion/inspecciones", "/prevencion/permisos",
    "/prevencion/coordinacion", "/prevencion/constancias", "/prevencion/indicadores", "/prevencion/pdtp/obligaciones",
    "/ti/tickets", "/ti/asignaciones", "/ti/garantias", "/ti/bajas", "/ti/mantenciones",
    "/admin/contenedores", "/admin/inventario-faena",
  ]) {
    await page.goto(path)
    await expect(page.getByRole("heading", { level: 1 }).first(), path).toBeVisible()
    await expect(chip, path).toHaveCount(0)
  }
})
