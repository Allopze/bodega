import { expect, test } from "@playwright/test"
import { login } from "./helpers"

/**
 * E2E (FR-10): con el programa ACTIVO, quien gestiona el programa ve «Importar
 * Excel» y el diálogo explica que la carga crea una revisión en borrador que
 * debe aprobarse antes de regir. Antes el botón sólo existía en borradores y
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

  const trigger = page.getByRole("button", { name: "Importar Excel" })
  await expect(trigger).toBeVisible()
  await trigger.click()

  const dialog = page.getByRole("dialog", { name: "Importar programa desde Excel" })
  await expect(dialog).toBeVisible()
  await expect(dialog).toContainText("crea una revisión en borrador que debe aprobarse antes de regir")
  await expect(dialog.getByRole("button", { name: "Analizar Excel" })).toBeVisible()
})
