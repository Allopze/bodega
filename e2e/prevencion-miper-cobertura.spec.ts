import { test, expect, type Browser, type BrowserContext, type Page } from "@playwright/test"
import { expectPageTitle, login } from "./helpers"
import { cabecera } from "./miper-helpers"

/**
 * E2E MIPER — cobertura respecto de la faena, vista «Por puesto» y relojes
 * visibles (RIE-01, RIE-02, RIE-07, RIE-09). NO se corrió al escribirla: la
 * revisa quien la ejecute con la base e2e.
 *
 * Recorrido, como admin (alcance global y los permisos de la MIPER) sobre una
 * MIPER nueva del período 2031 de «Faena E2E»:
 *   1. Inicio de una MIPER vacía de riesgos conocidos trae «Cobertura de la
 *      MIPER»; sin factores del art. 7 con filas, la fila «Factores…» dice «Faltan».
 *   2. «Crear la tarea» del factor Calor abre «Nueva tarea» con la plantilla de
 *      Chome precargada; al crearla, el factor Calor deja de faltar.
 *   3. El conmutador de Riesgos suma «Por puesto» y la vista lista el puesto.
 *   4. El encabezado dice «Vigente hasta …» sólo con la MIPER sellada: un
 *      borrador no la tiene.
 *   5. La administración de factores muestra «Calor» con su referencia al art. 7.
 *
 * Las cifras de la cobertura dependen de la nómina de la base compartida: no se
 * comparan con números fijos sino con lo que dice el propio faltante.
 */
const PERIOD = "2031"
const contexts: BrowserContext[] = []
let miperUrl = ""

async function admin(browser: Browser): Promise<Page> {
  const context = await browser.newContext()
  contexts.push(context)
  const page = await context.newPage()
  await login(page)
  return page
}

test.afterEach(async () => {
  await Promise.all(contexts.splice(0).map((context) => context.close()))
})

test.describe.configure({ mode: "serial" })

test("Inicio trae «Cobertura de la MIPER» y crear la tarea de Calor desde ahí usa la plantilla de Chome", async ({ browser }) => {
  const page = await admin(browser)
  await page.goto("/prevencion/miper")
  await expectPageTitle(page, "MIPER")
  await cabecera(page).getByRole("button", { name: "Crear matriz", exact: true }).click()
  await page.getByRole("dialog", { name: "Crear matriz de riesgos" }).getByRole("button", { name: /^Completar en la plataforma/ }).click()
  const dialog = page.getByRole("dialog", { name: "Nueva MIPER" })
  await dialog.getByRole("combobox").click()
  await page.getByRole("option", { name: "Faena E2E", exact: true }).click()
  await dialog.getByLabel("Período").fill(PERIOD)
  await dialog.getByRole("radio", { name: "Matriz vacía" }).check()
  await dialog.getByLabel("Motivo").fill("Prueba de la cobertura de la MIPER respecto de la faena.")
  await dialog.getByRole("button", { name: "Crear borrador" }).click()
  await expect(page).toHaveURL(/\/prevencion\/miper\/riskmatrix-[^?]+\?tab=resumen&ficha=1/)
  miperUrl = page.url().split("?")[0]!

  // Una MIPER sin filas muestra el vacío de Inicio: hace falta un primer riesgo para ver la tarjeta.
  await page.goto(`${miperUrl}?tab=matriz`)
  await cabecera(page).getByRole("button", { name: "Nueva tarea", exact: true }).click()
  const nueva = page.getByRole("dialog", { name: "Nueva tarea" })
  await nueva.getByRole("combobox", { name: "Actividad", exact: true }).fill("Mantención de equipos")
  await nueva.getByRole("combobox", { name: "Actividad", exact: true }).blur()
  await nueva.getByRole("combobox", { name: "Tarea", exact: true }).fill("Revisión mecánica")
  await nueva.getByRole("combobox", { name: "Tarea", exact: true }).blur()
  await nueva.getByRole("combobox", { name: "Puesto de trabajo", exact: true }).fill("Mecánico E2E")
  await nueva.getByRole("combobox", { name: "Puesto de trabajo", exact: true }).blur()
  await nueva.getByRole("button", { name: "Crear tarea", exact: true }).click()
  await expect(page).toHaveURL(/fila=[^&]+&paso=identificacion/)

  await page.goto(`${miperUrl}?tab=resumen`)
  const tarjeta = page.getByRole("region", { name: "Cobertura de la MIPER" })
  await expect(tarjeta).toBeVisible()
  // Sin ninguna fila de Calor, ese factor falta y se puede crear su tarea.
  await expect(tarjeta.getByText("Factores del art. 7 sin ninguna fila")).toBeVisible()
  await tarjeta.getByText("Factores del art. 7 sin ninguna fila").click()
  await tarjeta.getByRole("button", { name: "Crear la tarea: Calor", exact: true }).click()
  const plantilla = page.getByRole("dialog", { name: "Nueva tarea" })
  await expect(plantilla.getByText(/Plantilla «Todos los puestos» \(referencia de Chome\)/)).toBeVisible()
  await expect(plantilla.getByRole("combobox", { name: "Primer peligro", exact: true })).toHaveValue("Exposición a calor")
  await plantilla.getByRole("button", { name: "Crear tarea", exact: true }).click()
  await expect(page).toHaveURL(/fila=[^&]+&paso=identificacion/)

  // La fila nueva ya trae el factor Calor: deja de faltar.
  await page.goto(`${miperUrl}?tab=resumen`)
  await page.getByRole("region", { name: "Cobertura de la MIPER" }).getByText("Factores del art. 7 sin ninguna fila").click()
  await expect(page.getByRole("button", { name: "Crear la tarea: Calor", exact: true })).toHaveCount(0)
})

test("Riesgos suma «Por puesto» y un borrador no declara «Vigente hasta»", async ({ browser }) => {
  test.skip(!miperUrl, "depende de la MIPER del primer test")
  const page = await admin(browser)
  await page.goto(`${miperUrl}?tab=matriz`)
  await page.getByRole("button", { name: "Por puesto", exact: true }).click()
  await expect(page).toHaveURL(/vista=puesto/)
  await expect(page.getByRole("heading", { level: 3, name: "Mecánico E2E" })).toBeVisible()
  await expect(page.getByRole("heading", { level: 3, name: "Cargos de la nómina sin evaluar" })).toBeVisible()
  // El borrador aún no tiene vigencia: el encabezado no la inventa.
  await expect(cabecera(page).getByText(/Vigente hasta/)).toHaveCount(0)
})

test("la administración de factores muestra Calor con su referencia al art. 7 DS 44", async ({ browser }) => {
  const page = await admin(browser)
  await page.goto("/prevencion/miper/factores")
  await expect(page.getByRole("columnheader", { name: "Referencia normativa" })).toBeVisible()
  const fila = page.getByRole("row", { name: /Calor \(altas temperaturas/ })
  await expect(fila).toContainText("98 bis DS 594")
})
