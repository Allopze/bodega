import { test, expect } from "@playwright/test"
import { login } from "./helpers"

/**
 * E2E: evaluación anual de efectividad del programa (PRG-05, art. 14 DS 44).
 * Usa el fixture `pdtp-2024-e2e` (e2e/setup-db.ts), que ya trae la evaluación 2024
 * firmada porque `pdtp-cierre-anual.spec.ts` cierra ese año y el orden entre
 * archivos no está garantizado. Por eso el llenado sólo corre si el formulario
 * sigue abierto; la validación y la firma las cubren los tests PGlite del
 * servicio. Este spec comprueba la vista firmada y el paso al programa siguiente.
 */
const EVALUATION_URL = "/prevencion/pdtp/pdtp-2024-e2e/evaluacion-anual"

test.describe("PDTP — evaluación anual", () => {
  test.beforeEach(async ({ page }) => {
    await login(page)
  })

  test("pide conclusiones suficientes y firma la evaluación, que queda de sólo lectura", async ({ page }) => {
    await page.goto(EVALUATION_URL)
    await expect(page.getByRole("heading", { name: /Evaluación anual/ }).first()).toBeVisible()

    const conclusions = page.getByRole("textbox", { name: "Conclusiones" })
    if (await conclusions.count() > 0) {
      await conclusions.fill("corto")
      await page.getByRole("button", { name: /Firmar evaluación/ }).click()
      await expect(page.getByText(/al menos 20 caracteres/)).toBeVisible()

      await conclusions.fill("Se cumplió el programa del año; queda reforzar la capacitación en terreno.")
      await page.getByRole("button", { name: /Firmar evaluación/ }).click()
      await page.getByRole("button", { name: "Firmar 2024", exact: true }).click()
    }

    await expect(page.getByText(/Evaluación firmada/).first()).toBeVisible({ timeout: 15_000 })
    await expect(page.getByRole("textbox", { name: "Conclusiones" })).toHaveCount(0)
    await expect(page.getByRole("link", { name: /(Crear|Abrir) el programa 2025/ })).toBeVisible()
  })
})
