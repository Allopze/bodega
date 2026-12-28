import { expect, test } from "@playwright/test"
import { login, selectRadixById } from "./helpers"

/**
 * Región y comuna de una faena (revisión de Administración 2026-12-19): la región se elige de las 16 de Chile
 * y la comuna se sugiere al escribir. Lo elegido se guarda, aparece en la lista y vuelve al abrir «Editar».
 */
const RUN = Date.now().toString(36).slice(-5).toUpperCase()
const NOMBRE = `Faena UBI ${RUN}`

test.setTimeout(120_000)

test("admin: la región se elige de la lista, la comuna se sugiere y ambas se guardan", async ({ page }) => {
  await login(page)
  await page.goto("/admin/faenas")
  await expect(page.getByRole("table", { name: "Faenas activas" })).toBeVisible()

  await page.getByRole("button", { name: /nueva faena/i }).click()
  const dialog = page.getByRole("dialog", { name: "Nueva faena" })
  await dialog.getByRole("textbox", { name: "Nombre" }).fill(NOMBRE)

  // Región: una lista de Chile, no texto libre.
  await selectRadixById(page, "ws-region", "Ñuble")
  const region = dialog.getByRole("combobox", { name: "Región" })
  await expect(region).toHaveText("Ñuble")
  // Al cerrarse, la lista devuelve el foco a «Región» un instante después. Si la comuna ya se escribió, ese cambio
  // de foco la confirma y cierra sus sugerencias: hay que esperarlo.
  await expect(region).toBeFocused()

  // Comuna: sugiere sin tildes ni mayúsculas y entrega el nombre oficial.
  const comuna = dialog.getByRole("combobox", { name: "Comuna" })
  await comuna.fill("chillan")
  await page.getByRole("option", { name: "Chillán", exact: true }).click()
  await expect(comuna).toHaveValue("Chillán")

  await dialog.locator("form").evaluate((el) => (el as HTMLFormElement).requestSubmit())
  await expect(page.locator('[role="dialog"]')).not.toBeVisible({ timeout: 30_000 })

  const fila = page.getByRole("row", { name: new RegExp(`${NOMBRE}.*Ñuble`) })
  await expect(fila).toBeVisible({ timeout: 15_000 })

  // Al editar, los dos valores vuelven.
  await fila.getByRole("button", { name: /Acciones de faena/ }).click()
  await page.getByRole("menuitem", { name: "Editar" }).click()
  const edicion = page.getByRole("dialog", { name: "Editar faena" })
  await expect(edicion.getByRole("combobox", { name: "Región" })).toHaveText("Ñuble")
  await expect(edicion.getByRole("combobox", { name: "Comuna" })).toHaveValue("Chillán")
})
