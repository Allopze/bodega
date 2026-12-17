import { test, expect } from "@playwright/test"
import { login } from "./helpers"

/**
 * E2E Spec: Comité Paritario de Higiene y Seguridad (CPHS - DS 54).
 *
 * Covers:
 *   • Carga del módulo CPHS (actas, elecciones, acuerdos).
 */
test.describe("Prevención — Comité Paritario CPHS", () => {
  test.beforeEach(async ({ page }) => {
    await login(page)
  })

  test("la vista principal de CPHS carga correctamente", async ({ page }) => {
    await page.goto("/prevencion/cphs")
    await expect(page).toHaveURL(/\/prevencion\/cphs/)

    // Título de la página. e67f32de3 renombró «CPHS y gobernanza» a «Comités paritarios» (plural: no
    // calza «Comité Paritario»), y un solo nombre es lo que se quiere probar.
    await expect(page.getByRole("heading", { level: 1, name: "Comités paritarios" })).toBeVisible()
  })
})
