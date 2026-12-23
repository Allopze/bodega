import { expect, test } from "@playwright/test"
import { cerrarSesion, login } from "./helpers"
import { withSql } from "./mantencion-3-helpers"

/**
 * El administrador de contrato hace en sus faenas todo lo que hacía el jefe de mantención (ADR 0001, D42). Abre sus
 * pantallas, y lo que es de otra faena o de toda la empresa sigue cerrado en el servidor.
 */

const FORBIDDEN = { name: "Sin permisos suficientes", level: 1 } as const

test("abre la flota, las pautas, las compras y los catálogos que eran del jefe de mantención", async ({ page }) => {
  test.setTimeout(180_000)
  await login(page, "admin.contrato@e2e.chome.cl")
  for (const url of [
    "/flota", "/mantencion/pautas", "/mantencion/repuestos", "/compras", "/reportes", "/analitica", "/bodega",
    "/admin/equipos", "/admin/flota-catalogos", "/admin/flota-catalogos/estanques-combustible",
  ]) {
    await page.goto(url)
    await expect(page.locator("main").getByRole("heading", { level: 1 }).first(), url).toBeVisible()
    await expect(page.getByRole("heading", FORBIDDEN), `${url} debe abrir`).toHaveCount(0)
  }
  // Los catálogos de Mantención los cambia el administrador de contrato (antes, sólo quien veía todas las faenas).
  await page.goto("/mantencion/catalogos")
  await expect(page.getByRole("button", { name: /^Renombrar «/ }).first()).toBeVisible()

  // La bandeja DTE es de toda la empresa: ni la página ni el PDF.
  await page.goto("/compras/dte")
  await expect(page.getByRole("heading", FORBIDDEN)).toBeVisible()
  expect((await page.request.get("/api/purchase-orders/dtes/cualquiera/pdf")).status()).toBe(403)
  expect((await page.request.get("/api/reportes/export?tipo=dte_libro_compras&from=2026-01-01&to=2026-01-31")).status()).toBe(403)
  await cerrarSesion(page)
})

test("la flota de otra faena no aparece ni se abre por su URL", async ({ page }) => {
  await login(page, "admin.contrato.cho@e2e.chome.cl")
  await page.goto("/flota")
  const vehicle = page.locator("main a[href^='/flota/']").filter({ hasText: /\S/ })
  await expect(vehicle.first()).toBeVisible()
  const hrefs = await vehicle.evaluateAll((links) => links.map((link) => link.getAttribute("href") ?? ""))
  const foreign = hrefs.map((href) => /^\/flota\/([^/?#]+)/.exec(href)?.[1]).find((id) => id && !["turnos", "conductores", "traslados", "documentos", "mapa"].includes(id))
  expect(foreign, "Cholguan debe tener un equipo en la lista").toBeTruthy()
  await page.goto(`/flota/${foreign}`)
  await expect(page.locator("main")).toContainText("Cholguan")
  await cerrarSesion(page)

  await login(page, "admin.contrato@e2e.chome.cl")
  await page.goto("/flota")
  await expect(page.locator("main").getByRole("heading", { level: 1 }).first()).toBeVisible()
  await expect(page.locator(`main a[href^='/flota/${foreign}']`)).toHaveCount(0)
  await page.goto(`/flota/${foreign}`)
  await expect(page.locator("main")).not.toContainText("Cholguan")
  await cerrarSesion(page)
})

test("al editar una pauta común avisa que otras faenas también la usan", async ({ page }) => {
  await login(page, "admin.contrato@e2e.chome.cl")
  await page.goto("/mantencion/pautas")
  await page.getByRole("link", { name: /Maquinaria pesada/ }).first().click()
  await expect(page.getByText(/También la usan? \d+ equipos? de otras faenas/)).toBeVisible()
})

test("envía un equipo de su faena a una que no administra y puede deshacerlo", async ({ page }) => {
  // Un equipo de Biodiversa sin OT abierta; al final vuelve a su faena, así que ninguna otra spec lo nota.
  const [vehicle] = await withSql((sql) => sql<{ id: string; code: string }[]>`
    select v.id, v.code from fuel_vehicles v join worksites w on w.id = v.worksite_id
    where w.name = 'Biodiversa' and v.is_active and v.operational_status <> 'baja' and v.code is not null
      and not exists (select 1 from mant_work_orders o where o.vehicle_id = v.id and o.status not in ('cerrada', 'anulada'))
    order by v.code desc limit 1`)
  expect(vehicle, "Biodiversa debe tener un equipo sin OT abierta").toBeTruthy()
  const reason = `QA_envío ${Date.now()} a otra faena`

  await login(page, "admin.contrato@e2e.chome.cl")
  await page.goto(`/flota/${vehicle!.id}/flota`)
  await page.getByRole("button", { name: "Cambiar faena", exact: true }).click()
  const dialog = page.getByRole("dialog", { name: "Cambiar faena" })
  await dialog.getByRole("combobox", { name: "A la faena" }).click()
  await page.getByRole("option", { name: "Cholguan", exact: true }).click()
  await dialog.getByRole("textbox", { name: "Motivo" }).fill(reason)
  await dialog.getByRole("textbox", { name: "Autorizado por" }).fill("QA_Gerencia")
  await dialog.getByRole("button", { name: "Trasladar", exact: true }).click()

  // La ficha ya no es suya: queda en la flota con el aviso, no en una página «no encontrada».
  await expect(page.locator("[data-sonner-toast]").filter({ hasText: /TR-\d+/ })).toBeVisible()
  await expect(page).toHaveURL(/\/flota$/)
  await expect(page.locator("main").getByRole("heading", { level: 1 }).first()).toBeVisible()
  await expect(page.locator(`main a[href^='/flota/${vehicle!.id}']`)).toHaveCount(0)

  // En Traslados sigue viendo lo que envió, y puede anularlo.
  await page.goto("/flota/traslados")
  const row = page.getByRole("row").filter({ hasText: reason })
  await expect(row).toContainText("Cholguan")
  await row.getByRole("button", { name: /^Anular traslado TR-/ }).click()
  const voidDialog = page.getByRole("dialog", { name: /^Anular traslado TR-/ })
  await voidDialog.getByRole("textbox", { name: "Motivo de la anulación" }).fill("QA_ se envió por error")
  await voidDialog.getByRole("button", { name: "Anular traslado", exact: true }).click()
  await expect(voidDialog).toBeHidden()
  await page.goto(`/flota/${vehicle!.id}/flota`)
  await expect(page.locator("main")).toContainText("Biodiversa")
  await cerrarSesion(page)
})
