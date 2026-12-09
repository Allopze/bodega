import { test, expect } from "@playwright/test"
import { login, expectPageTitle } from "./helpers"

/**
 * E2E Spec: reporte de incidente con criterios de accidente grave (INC-01, INC-02).
 *
 * Cubre:
 *   • Un criterio de grave sin lesión aparente muestra la tarjeta de emergencia con el
 *     enlace `tel:` a la SEREMI de Salud e Inspección del Trabajo (600 42 000 22).
 *   • El criterio exige medidas inmediatas y deja marcada «Operación suspendida».
 *   • En accidente de trayecto la pregunta y la tarjeta no aparecen.
 */

test.describe("Prevención — Reporte de accidente grave: avisos", () => {
  test.beforeEach(async ({ page }) => {
    await login(page)
  })

  test("un criterio de grave sin lesión aparente muestra la tarjeta de emergencia con el teléfono", async ({ page }) => {
    await page.goto("/prevencion/incidentes/reportar")
    await expectPageTitle(page, /Reportar incidente/i)

    await expect(page.getByRole("link", { name: /Llamar al 600 42 000 22/ })).toHaveCount(0)

    await page.getByRole("checkbox", { name: /Caída de más de 1,8 m/ }).check()

    const llamar = page.getByRole("link", { name: /Llamar al 600 42 000 22/ })
    await expect(llamar).toBeVisible()
    await expect(llamar).toHaveAttribute("href", "tel:6004200022")
    await expect(page.getByRole("alert").filter({ hasText: /no reemplaza el aviso por teléfono/ })).toBeVisible()

    await expect(page.getByRole("checkbox", { name: "Operación suspendida" })).toBeChecked()
    await expect(page.getByRole("textbox", { name: /Medidas inmediatas/ })).toBeVisible()
  })

  test("«No lo sé» avisa a Prevención y en accidente de trayecto no se pregunta por criterios", async ({ page }) => {
    await page.goto("/prevencion/incidentes/reportar")

    await page.getByRole("checkbox", { name: /No lo sé: avisar a Prevención ahora/ }).check()
    await expect(page.getByRole("link", { name: /Llamar al 600 42 000 22/ })).toBeVisible()

    await page.getByRole("combobox", { name: "Tipo de evento" }).click()
    await page.getByRole("option", { name: "Accidente de trayecto" }).click()

    await expect(page.getByRole("checkbox", { name: /Caída de más de 1,8 m/ })).toHaveCount(0)
    await expect(page.getByRole("link", { name: /Llamar al 600 42 000 22/ })).toHaveCount(0)
  })
})
