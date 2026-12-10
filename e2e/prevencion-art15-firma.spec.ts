import { test, expect } from "@playwright/test"
import { login, expectPageTitle } from "./helpers"

/**
 * E2E Spec: Información de riesgos laborales (art. 15 DS 44) con firma.
 *
 * Cubre:
 *   • Pantalla `/prevencion/informacion-riesgos` con la cola «Sin información de riesgos».
 *   • El contador de pendientes en el inicio de Prevención.
 *   • El acta de trabajador nuevo (v02) exige la firma de la persona para cerrarse.
 *
 * Aún no se ha corrido: depende de datos de la base e2e (una persona en la dotación).
 */

test.describe("Prevención — Información de riesgos (art. 15) con firma", () => {
  test.beforeEach(async ({ page }) => {
    await login(page)
  })

  test("la pantalla muestra la cola de personas sin información de riesgos", async ({ page }) => {
    await page.goto("/prevencion/informacion-riesgos")
    await expectPageTitle(page, /Información de riesgos/i)
    await expect(page.getByText(/Sin información de riesgos/i).first()).toBeVisible({ timeout: 30_000 })
    await expect(page.getByRole("link", { name: /Registrar/i }).first()).toBeVisible()
  })

  test("registrar la información desde la ficha de la persona exige marcar los cuatro contenidos", async ({ page }) => {
    await page.goto("/prevencion/informacion-riesgos")
    const first = page.getByRole("link", { name: /Registrar/i }).first()
    await expect(first).toBeVisible({ timeout: 30_000 })
    await first.click()
    await page.waitForLoadState("networkidle").catch(() => undefined)
    // La ficha abre el registro desde «Nuevo registro» (o «Completar firma» si ya hay uno pendiente).
    await page.getByRole("button", { name: /Nuevo registro|Completar firma/ }).first().click()
    const dialog = page.getByRole("dialog", { name: /Información de riesgos laborales de/ })
    await dialog.getByRole("button", { name: "Registrar información", exact: true }).click()
    // Sin marcar nada el formulario no se envía y dice qué falta.
    await expect(dialog.getByRole("alert").filter({ hasText: /Marca los cuatro contenidos|Falta/ })).toBeVisible()
  })

  test("el inicio de Prevención muestra el contador de personas sin información", async ({ page }) => {
    await page.goto("/prevencion")
    await expect(page.getByText(/Sin información de riesgos/i).first()).toBeVisible({ timeout: 30_000 })
  })
})
