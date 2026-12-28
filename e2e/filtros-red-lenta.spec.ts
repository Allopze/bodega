/**
 * Con señal de faena la página nueva tarda segundos, y en esa espera la persona sigue eligiendo. Cada control partía de lo que se veía
 * y borraba el cambio anterior: el buscador de Equipos quitaba «Mostrar dados de baja» recién marcada (2026-12-28).
 *
 * El mecanismo se prueba en `lib/__tests__/hooks-use-url-navigation.test.tsx` con un router simulado; aquí, con el de Next, que es quien
 * descarta la navegación en curso. Una pantalla por cada manera de filtrar: selectores y buscador, pestañas, la hoja «Más filtros» y la
 * barra del tablero.
 */
import { expect, test, type Page } from "@playwright/test"
import { login } from "./helpers"

/** Los parámetros de la dirección, sin importar el orden. */
const parametros = (page: Page) => Object.fromEntries(new URL(page.url()).searchParams)

/** Retiene cada página nueva; las que Next precarga pasan de largo. Devuelve cuántas se han pedido. */
async function conRedLenta(page: Page) {
  let pedidas = 0
  await page.route((url) => url.searchParams.has("_rsc"), async (route) => {
    if (route.request().headers()["next-router-prefetch"]) return route.continue()
    pedidas += 1
    await new Promise((resolve) => setTimeout(resolve, 1_500))
    // Next cancela la que deja de servirle: ya no hay a quién responder.
    await route.continue().catch(() => {})
  })
  return () => pedidas
}

async function elegir(page: Page, selector: string, opcion: string) {
  await page.getByRole("combobox", { name: selector }).click()
  await page.getByRole("option", { name: opcion, exact: true }).click()
}

test.describe("filtros con red lenta", () => {
  test.beforeEach(async ({ page }) => { await login(page) })

  test("dos selectores y una búsqueda seguidos quedan los tres", async ({ page }) => {
    await page.goto("/ti/activos")
    const pedidas = await conRedLenta(page)
    await elegir(page, "Filtrar por estado", "Disponible")
    await elegir(page, "Filtrar por faena", "Faena E2E")
    const buscador = page.getByRole("searchbox", { name: "Buscar activos" })
    await buscador.fill("lenovo")
    expect(parametros(page), "todavía no llega ninguna").toEqual({})
    await expect.poll(() => parametros(page), { timeout: 15_000 }).toMatchObject({ faena: "ws-e2e", q: "lenovo", estado: expect.any(String) })
    await expect(buscador).toHaveValue("lenovo")
    expect(pedidas()).toBeGreaterThanOrEqual(3)
  })

  test("una pestaña conserva la faena recién elegida, y lo que se escribe mientras carga no se borra", async ({ page }) => {
    await page.goto("/solicitudes")
    await conRedLenta(page)
    await elegir(page, "Filtrar por faena", "Faena E2E")
    await page.getByRole("navigation", { name: "Etapa de la solicitud" }).getByRole("link").nth(1).click()
    const buscador = page.getByRole("searchbox", { name: "Buscar", exact: true })
    await buscador.pressSequentially("SOL ")
    await expect.poll(() => parametros(page), { timeout: 15_000 }).toMatchObject({ faena: "ws-e2e", estado: expect.any(String), q: "SOL" })
    await expect(buscador).toHaveValue("SOL ")
  })

  test("«Atrás» deshace una pestaña a la vez, aunque mientras cargaba se haya filtrado o buscado encima", async ({ page }) => {
    await page.goto("/solicitudes")
    await conRedLenta(page)
    const pestanas = page.getByRole("navigation", { name: "Etapa de la solicitud" }).getByRole("link")
    const buscador = page.getByRole("searchbox", { name: "Buscar", exact: true })
    await pestanas.nth(1).click()
    await elegir(page, "Filtrar por faena", "Faena E2E")
    await expect.poll(() => parametros(page), { timeout: 15_000 }).toEqual({ faena: "ws-e2e", estado: expect.any(String) })
    const primera = parametros(page)
    await pestanas.nth(2).click()
    await expect.poll(() => parametros(page), { timeout: 15_000 }).not.toEqual(primera)

    await buscador.fill("SOL")
    await buscador.press("Enter")
    await page.goBack()
    await expect(buscador, "la búsqueda que venía se descarta").toHaveValue("")
    expect(parametros(page)).toEqual(primera)
    await page.goBack()
    await expect.poll(() => page.url()).toMatch(/\/solicitudes$/)
  })

  test("lo marcado en «Más filtros» queda aunque la hoja se cierre antes de que cargue", async ({ page }) => {
    await page.goto("/combustibles/cargas")
    await conRedLenta(page)
    await page.getByRole("button", { name: /^Más filtros/ }).click()
    const hoja = page.getByRole("dialog", { name: "Más filtros" })
    // `click` y no `check`: la casilla se pinta marcada cuando llega la página.
    await hoja.getByRole("checkbox", { name: "Sólo con observaciones" }).click()
    await hoja.getByRole("button", { name: "Listo" }).click()
    await expect(hoja).toBeHidden()
    await elegir(page, "Filtrar por faena", "Faena E2E")
    await expect.poll(() => parametros(page), { timeout: 15_000 }).toMatchObject({ observaciones: "si", faena: "ws-e2e" })
  })

  test("en el tablero, el período conserva la faena recién elegida", async ({ page }) => {
    await page.goto("/dashboard")
    await conRedLenta(page)
    await elegir(page, "Faena del tablero", "Faena E2E")
    await page.getByRole("group", { name: "Período del tablero" }).getByRole("link", { name: "Trimestre" }).click()
    await expect.poll(() => parametros(page), { timeout: 15_000 }).toEqual({ faena: "ws-e2e", periodo: "trimestre" })
  })
})
