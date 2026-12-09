import { test, expect } from "@playwright/test"
import { login, expectPageTitle } from "./helpers"

/**
 * E2E Spec: Chequeo rápido preuso y «No operar» (plan normativo, Tanda 3, línea 3-C).
 *
 * Cubre, a nivel de pantalla:
 *   • la franja «Equipos en No operar» sobre la lista de inspecciones (sólo con paros abiertos);
 *   • el acceso «Chequeo rápido preuso», que exige faena y equipo;
 *   • «Cancelar inspección» dentro del menú «…» del encabezado (CTL-25), no como botón suelto.
 *
 * Aún no se ha corrido: depende de que la plantilla «Chequeo rápido preuso» esté registrada en
 * `lib/sst/definitions/index.ts`, importada y aprobada en la base e2e, y de un equipo de flota en
 * una faena del usuario. Los casos que dependen de esos datos se saltan si no están.
 */

test.describe("Prevención — Chequeo rápido preuso y «No operar»", () => {
  test.beforeEach(async ({ page }) => {
    await login(page)
  })

  test("la lista de inspecciones carga y, si hay equipos detenidos, los dice", async ({ page }) => {
    await page.goto("/prevencion/inspecciones")
    await expectPageTitle(page, /Inspecciones/i)
    const strip = page.getByRole("alert").filter({ hasText: /Equipos en No operar/i })
    if (await strip.count()) {
      await expect(strip.first()).toContainText(/NO OPERAR ESTE EQUIPO/)
      await expect(strip.first().getByRole("link").first()).toBeVisible()
    }
  })

  test("el chequeo rápido pide faena y equipo antes de crear", async ({ page }) => {
    await page.goto("/prevencion/inspecciones")
    const open = page.getByRole("button", { name: "Chequeo rápido preuso" })
    test.skip(!(await open.count()), "La plantilla del chequeo rápido no está aprobada en esta base.")
    await open.click()
    const dialog = page.getByRole("dialog", { name: /Chequeo rápido preuso/i })
    await expect(dialog.getByText(/Equipo inspeccionado/i)).toBeVisible()
    await expect(dialog.getByRole("button", { name: "Crear inspección" })).toBeDisabled()
  })

  test("en una inspección en curso «Cancelar inspección» vive en el menú «…»", async ({ page }) => {
    await page.goto("/prevencion/inspecciones")
    const first = page.locator("a[href^='/prevencion/inspecciones/']").filter({ hasText: /INSP-/ }).first()
    test.skip(!(await first.count()), "No hay inspecciones en la base e2e.")
    await first.click()
    // Nunca un botón suelto junto al título: un toque accidental descartaría el trabajo.
    await expect(page.getByRole("button", { name: "Cancelar inspección", exact: true })).toHaveCount(0)
    const menu = page.getByRole("button", { name: /^Acciones de inspección/ })
    if (await menu.count()) {
      await menu.click()
      await expect(page.getByRole("menuitem", { name: "Cancelar inspección" })).toBeVisible()
    }
  })
})
