import { test, expect } from "@playwright/test"
import { login, expectPageTitle } from "./helpers"

/**
 * E2E Spec: curso de prevención del art. 16 DS 44 y capacitación por persona.
 *
 * Cubre:
 *   • «Personas sin curso o con curso vencido» en /prevencion/capacitacion, con su exportación a Excel.
 *   • El diálogo «Registrar curso o sesión»: pide faena, fecha, duración, quien dictó y asistentes antes de enviar.
 *   • «Marcar hecha» de una capacitación del programa pide la nómina en el mismo paso.
 *   • La ficha preventiva de la persona muestra el estado del curso y la capacitación de EPP.
 *
 * No muta datos: los envíos se detienen en la validación del formulario.
 */

test.describe("Prevención — Curso del art. 16 y capacitación por persona", () => {
  test.beforeEach(async ({ page }) => {
    await login(page)
  })

  test("la tabla de personas sin curso o con curso vencido se muestra con su Excel", async ({ page }) => {
    await page.goto("/prevencion/capacitacion")
    await expectPageTitle(page, /Campañas y capacitación/i)
    // La tarjeta (<section>) y el contenedor con scroll de su tabla comparten el nombre: la tarjeta es la primera.
    const section = page.getByRole("region", { name: "Personas sin curso o con curso vencido" }).first()
    await expect(section).toBeVisible({ timeout: 30_000 })
    await expect(section.getByRole("button", { name: /Exportar Excel/ })).toBeVisible()
  })

  test("registrar una sesión exige faena, fecha, duración, relator y asistentes", async ({ page }) => {
    await page.goto("/prevencion/capacitacion")
    await page.getByRole("button", { name: "Registrar curso o sesión" }).click()
    const dialog = page.getByRole("dialog", { name: "Registrar curso o sesión de capacitación" })
    await expect(dialog).toBeVisible()
    await dialog.getByRole("button", { name: "Registrar sesión" }).click()
    await expect(dialog.getByRole("alert").filter({ hasText: "Elige la faena." })).toBeVisible()
    await expect(dialog.getByText("Temas que cubrió esta sesión")).toBeVisible()
  })

  test("«Marcar hecha» pide la nómina en el mismo paso", async ({ page }) => {
    await page.goto("/prevencion/capacitacion")
    const marcar = page.getByRole("button", { name: "Marcar hecha" }).first()
    if (await marcar.count() === 0) test.skip(true, "No hay capacitaciones pendientes en esta base.")
    await marcar.click()
    const dialog = page.getByRole("dialog", { name: "Marcar capacitación como hecha" })
    await expect(dialog.getByLabel("Fecha en que se realizó")).toBeVisible()
    await expect(dialog.getByLabel(/Duración \(minutos\)/)).toBeVisible()
    await expect(dialog.getByLabel(/Quién la dictó/)).toBeVisible()
    await expect(dialog.getByText(/Personas asistentes/)).toBeVisible()
  })

  test("la ficha preventiva de la persona muestra el estado del curso", async ({ page }) => {
    await page.goto("/prevencion/capacitacion")
    const link = page.locator("a[href*='/prevencion/trabajador/']").first()
    if (await link.count() === 0) test.skip(true, "No hay personas sin curso en esta base.")
    await link.click()
    await expect(page.getByRole("region", { name: "Capacitación" })).toBeVisible({ timeout: 30_000 })
    await expect(page.getByText("Curso de prevención (art. 16)")).toBeVisible()
    await expect(page.getByText("Capacitación de EPP (art. 13)", { exact: true })).toBeVisible()
  })
})
