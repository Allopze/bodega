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
 * Depende de la faena activa y del investigador designado (Comprador E2E) que siembra la base e2e.
 * El tercer test abre el caso que crea el segundo: corren en orden, en el mismo archivo.
 */

test.describe("Prevención — Ley Karin: denuncia reservada", () => {
  test.describe.configure({ mode: "serial" })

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
    await page.waitForLoadState("networkidle").catch(() => undefined)
    await page.getByRole("combobox", { name: "Faena", exact: true }).click()
    await page.getByRole("option", { name: "Faena E2E", exact: true }).click()
    await page.getByRole("combobox", { name: "Tipo de denuncia", exact: true }).click()
    await page.getByRole("option", { name: "Acoso laboral", exact: true }).click()
    await page.getByLabel("Qué ocurrió").fill(relato)
    await page.getByRole("button", { name: "Enviar denuncia", exact: true }).click()
    await expect(page.getByText("Tu denuncia quedó registrada")).toBeVisible({ timeout: 30_000 })
    await page.goto("/prevencion/casos-reservados")
    await expect(page.getByRole("heading", { name: "Mis denuncias" })).toBeVisible({ timeout: 30_000 })
    // El contenido nunca viaja en la lista.
    await expect(page.getByText(relato)).toHaveCount(0)
  })

  test("abrir el contenido de un caso exige declarar un propósito", async ({ browser }) => {
    const context = await browser.newContext()
    const page = await context.newPage()
    // Quien investiga es la persona designada de la faena (Comprador E2E), no el administrador: sólo ella ve el caso en su lista.
    await login(page, "comprador@e2e.chome.cl")
    await page.goto("/prevencion/casos-reservados")
    const first = page.getByRole("link", { name: /^RES-/ }).first()
    await expect(first).toBeVisible({ timeout: 30_000 })
    // Se abre por su enlace y no con un clic: este spec prueba el propósito, no la navegación de la lista.
    await page.goto((await first.getAttribute("href"))!)
    await expect(page).toHaveURL(/\/prevencion\/casos-reservados\/[^/?]+$/, { timeout: 30_000 })
    await page.waitForLoadState("networkidle").catch(() => undefined)
    // El relato sólo se abre declarando para qué: sin propósito el botón no se habilita.
    const verContenido = page.getByRole("button", { name: "Ver contenido", exact: true })
    await expect(verContenido).toBeDisabled({ timeout: 30_000 })
    const proposito = page.getByLabel("Para qué lo necesitas")
    await proposito.fill("ab")
    await expect(verContenido).toBeDisabled()
    await proposito.fill("Investigación del caso en el E2E")
    await expect(verContenido).toBeEnabled()
    await context.close()
  })
})
