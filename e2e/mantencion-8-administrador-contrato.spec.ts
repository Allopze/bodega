import { expect, test } from "@playwright/test"
import { cerrarSesion, login } from "./helpers"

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
