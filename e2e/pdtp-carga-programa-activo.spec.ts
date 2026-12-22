import { expect, test } from "@playwright/test"
import { login } from "./helpers"

/**
 * E2E (FR-10): con el programa ACTIVO, quien gestiona el programa tiene «Importar
 * Excel» en «Más acciones» y el diálogo explica que la carga crea una revisión en
 * borrador que debe aprobarse antes de regir. Antes sólo existía en borradores y
 * cargar la planilla en el programa vigente fallaba con «ya entró a revisión y
 * su contenido está bloqueado».
 *
 * Es de sólo lectura a propósito: subir el Excel abriría una revisión v+1 en
 * `pdtp-prog-e2e` y descuadraría a los demás specs que cuentan con esa
 * versión. El recorrido con escritura (preparar, aplicar, programa activo
 * intacto) lo cubre `lib/__tests__/prevention-pdtp.test.ts`.
 */

const PROGRAM_ID = "pdtp-prog-e2e"

test("el programa activo ofrece importar Excel y explica que crea una revisión pendiente", async ({ page }) => {
  await login(page)
  await page.goto(`/prevencion/pdtp/${PROGRAM_ID}`)

  const menu = page.getByRole("button", { name: "Más acciones", exact: true })
  await menu.click()
  await page.getByRole("menuitem", { name: "Importar Excel" }).click()

  const dialog = page.getByRole("dialog", { name: "Importar programa desde Excel" })
  await expect(dialog).toBeVisible()
  await expect(dialog).toContainText("crea una revisión en borrador que debe aprobarse antes de regir")
  await expect(dialog.getByRole("button", { name: "Analizar Excel" })).toBeVisible()

  // El ítem ya no existe al cerrar: el foco vuelve al botón del menú, no al inicio de la página.
  await page.keyboard.press("Escape")
  await expect(dialog).toBeHidden()
  await expect(menu).toBeFocused()
})

test("la ficha del programa activo deja a la vista lo mensual y lo del fiscalizador, y el resto en «Más acciones»", async ({ page }) => {
  await login(page)
  await page.goto(`/prevencion/pdtp/${PROGRAM_ID}?faena=ws-e2e`)
  const barra = page.getByRole("banner")

  await expect(barra.getByRole("button", { name: "Cerrar mes" })).toBeVisible()
  await expect(barra.getByRole("link", { name: /^Descargar RE-36/ })).toBeVisible()
  await expect(barra.getByRole("link", { name: "Descargar para fiscalización (Excel)" })).toBeVisible()
  await expect(barra.getByRole("button", { name: "Importar Excel" })).toHaveCount(0)
  await expect(barra.getByRole("link", { name: "Aprobar ejecuciones" })).toHaveCount(0)

  await barra.getByRole("button", { name: "Más acciones", exact: true }).click()
  await page.getByRole("menuitem", { name: "Aprobar ejecuciones" }).click()
  await expect(page).toHaveURL(new RegExp(`/prevencion/pdtp/aprobaciones\\?programId=${PROGRAM_ID}`))
})

test("en un borrador «Importar Excel» sigue a la vista", async ({ page }) => {
  await login(page)
  await page.goto("/prevencion/pdtp/pdtp-draft-e2e")
  const barra = page.getByRole("banner")
  await expect(barra.getByRole("button", { name: "Importar Excel" })).toBeVisible()
  await barra.getByRole("button", { name: "Más acciones", exact: true }).click()
  await expect(page.getByRole("menuitem", { name: "Importar Excel" })).toHaveCount(0)
})
