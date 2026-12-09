import { test, expect } from "@playwright/test"
import { login, expectPageTitle } from "./helpers"

/**
 * E2E Spec: Ley Karin — denuncia reservada (GOB-07) y acceso desde Incidentes (INC-13).
 *
 * Cubre:
 *   • El acceso «Denunciar acoso o violencia» en Incidentes lleva al formulario de denuncia.
 *   • La denuncia se envía y aparece en «Mis denuncias» sin su contenido.
 *   • Quien investiga abre el contenido sólo declarando un propósito.
 *
 * Aún no se ha corrido: depende de una faena activa y de un usuario con la
 * asignación investigadora en la base e2e.
 */

test.describe("Prevención — Ley Karin: denuncia reservada", () => {
  test.beforeEach(async ({ page }) => {
    await login(page)
  })

  test("Incidentes ofrece el acceso a denunciar acoso o violencia", async ({ page }) => {
    await page.goto("/prevencion/incidentes")
    const link = page.getByRole("link", { name: /Denunciar acoso o violencia/i })
    await expect(link).toBeVisible({ timeout: 30_000 })
    await link.click()
    await expect(page).toHaveURL(/\/prevencion\/casos-reservados\/denunciar/)
  })

  test("la denuncia queda en «Mis denuncias» sin mostrar su contenido", async ({ page }) => {
    await page.goto("/prevencion/casos-reservados/denunciar")
    await expectPageTitle(page, /Denunciar/i)
    const relato = "Relato de prueba e2e de la denuncia reservada"
    await page.getByLabel(/Relato|Descripción/i).first().fill(relato)
    await page.getByRole("button", { name: /Enviar denuncia|Denunciar/i }).click()
    await page.goto("/prevencion/casos-reservados")
    await expect(page.getByText(/Mis denuncias/i).first()).toBeVisible({ timeout: 30_000 })
    // El contenido nunca viaja en la lista.
    await expect(page.getByText(relato)).toHaveCount(0)
  })

  test("abrir el contenido de un caso exige declarar un propósito", async ({ page }) => {
    await page.goto("/prevencion/casos-reservados")
    const first = page.getByRole("link", { name: /CR-|Ver caso|Abrir/i }).first()
    await expect(first).toBeVisible({ timeout: 30_000 })
    await first.click()
    await page.getByRole("button", { name: /Ver contenido|Abrir contenido/i }).click()
    // Sin propósito el formulario no se envía.
    await expect(page.getByText(/propósito/i).first()).toBeVisible()
  })
})
