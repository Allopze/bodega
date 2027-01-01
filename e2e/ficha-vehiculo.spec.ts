import { test, expect, type Page } from "@playwright/test"
import { login } from "./helpers"
import { anularOtsEnContextoPropio } from "./mantencion-ot-helpers"

/**
 * E2E: la ficha única del vehículo (crítica UI/UX de Control operacional, 2026-11-15, paso 4a).
 *
 * Antes había tres fichas por vehículo —Flota, Mantención y Combustible— con los datos del
 * equipo repetidos y botones para saltar entre ellas. Ahora hay una dirección, `/flota/[id]`,
 * con «Resumen» y una pestaña por área; las direcciones viejas redirigen a su pestaña y
 * conservan la query.
 *
 * El administrador ve las tres áreas. Lo que ve cada perfil (una sola área sin pestañas, 404 en
 * otra faena) lo fijan `lib/services/vehicle-ficha.test.ts` y `app/(app)/flota/[id]/ficha.test.tsx`.
 *
 * Locators: `getByRole` ignora la copia móvil (`lg:hidden`) de las acciones del `PageHeader`.
 */

const VEHICLE = "fuel-veh-e2e"
/** Éste sí está en Mantención: admite órdenes. */
const MAINTAINED = "fuel-veh-insp-e2e"

const fichaTabs = (page: Page) => page.getByRole("navigation", { name: /^Ficha de / })

test.describe("Ficha única del vehículo", () => {
  test.beforeEach(async ({ page }) => {
    await login(page)
  })

  test("abre en el Resumen con una pestaña por área y accesos a las tareas del equipo", async ({ page }) => {
    await page.goto(`/flota/${VEHICLE}`)
    const tabs = fichaTabs(page)
    await expect(tabs).toBeVisible()
    for (const name of ["Resumen", "Flota", "Mantención", "Combustible"]) {
      await expect(tabs.getByRole("link", { name, exact: true })).toBeVisible()
    }
    await expect(tabs.getByRole("link", { name: "Resumen", exact: true })).toHaveAttribute("aria-current", "page")
    // El equipo y lo que tiene pendiente van primero (ficha con el camión, 2026-12-31); después, la preventiva y los documentos.
    await expect(page.getByRole("region", { name: "El equipo" }).getByRole("group", { name: /^Partes de / }).getByRole("button")).toHaveCount(6)
    await expect(page.getByRole("region", { name: "Órdenes de trabajo" }).getByRole("heading", { name: /^Órdenes abiertas/ })).toBeVisible()
    await expect(page.getByRole("link", { name: "Historial de estado", exact: true })).toHaveAttribute("href", `/flota/${VEHICLE}/flota#historial-estado`)
    await expect(page.getByRole("link", { name: /Incorporar a Mantención/ })).toHaveAttribute("href", `/mantencion/equipos/incorporar?vehiculo=${VEHICLE}`)
    await expect(page.getByRole("region", { name: "Documentos" }).getByRole("link")).toHaveAttribute("href", `/flota/${VEHICLE}/flota#documentos`)
    // La ficha no tiene una lista que el buscador de la TopBar pueda filtrar.
    await expect(page.getByRole("searchbox", { name: "Filtrar en esta página" })).toHaveCount(0)
  })

  test("en móvil se puede cancelar y luego confirmar la ubicación sin cambiar la faena", async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 })
    await page.goto(`/flota/${VEHICLE}`)
    await fichaTabs(page).waitFor()
    const trigger = page.getByRole("button", { name: "Confirmar ubicación", exact: true })
    // En un reintento el equipo de prueba puede seguir marcado.
    if (!(await trigger.isVisible())) {
      await page.getByRole("button", { name: "Más acciones", exact: true }).click()
      await page.getByRole("menuitem", { name: "Propietario y ubicación" }).click()
      const editor = page.getByRole("dialog", { name: "Propietario y ubicación" })
      await editor.getByRole("checkbox", { name: "Ubicación por confirmar" }).check()
      await editor.getByRole("button", { name: "Guardar", exact: true }).click()
      await expect(editor).toBeHidden()
    }
    await trigger.click()
    const question = page.getByRole("dialog", { name: /¿Está (E2E-01|E2E-FUEL-1) en Faena E2E/ })
    await question.getByRole("button", { name: "Cancelar" }).click()
    await expect(question).toBeHidden()
    await trigger.click()
    await question.getByRole("button", { name: "Sí, confirmar ubicación" }).click()
    // Mientras el diálogo está abierto, el disparador queda fuera del árbol accesible.
    // Espera el cierre tras el guardado antes de comprobar que ya no aparece y recargar.
    await expect(question).toBeHidden()
    await expect(trigger).toHaveCount(0)
    await page.reload()
    await expect(fichaTabs(page)).toBeVisible()
    await expect(trigger).toHaveCount(0)
    await expect(page.getByRole("definition").filter({ hasText: "Faena E2E" })).toBeVisible()
    const shell = page.locator("[data-shell-scroll]")
    expect(await shell.evaluate((el) => el.scrollWidth - el.clientWidth)).toBe(0)
  })

  test("los accesos del resumen llevan el foco a la sección visible incluso al volver a la misma pestaña", async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 })
    await page.goto(`/flota/${VEHICLE}?periodo=2026-10`)
    const summary = page.getByRole("region", { name: "El equipo" })
    const shortcuts = [
      () => page.getByRole("region", { name: "Documentos" }).getByRole("link"),
      () => page.getByRole("link", { name: "Historial de estado", exact: true }),
      () => page.getByRole("link", { name: /^Combustible.+(Revisar|Ver) / }),
    ]
    for (const shortcut of shortcuts) {
      const link = shortcut()
      const href = await link.getAttribute("href")
      expect(href).toMatch(/#(documentos|historial-estado|cargas|pendiente-title|rendimiento)$/)
      await link.click()
      const target = page.locator(new URL(href!, page.url()).hash)
      await expect(target).toBeFocused()
      await expect(target).toBeInViewport()
      await fichaTabs(page).getByRole("link", { name: "Resumen", exact: true }).click()
      await expect(summary).toBeVisible()
      await expect(page).toHaveURL(new RegExp(`/flota/${VEHICLE}\\?periodo=2026-10$`))
    }
  })

  test("una falla se pide desde su parte, se queda en la ficha y la parte queda marcada", async ({ page, browser }) => {
    await page.goto(`/flota/${MAINTAINED}`)
    const parts = page.getByRole("region", { name: "El equipo" }).getByRole("group", { name: /^Partes de / })
    const orders = page.getByRole("region", { name: "Órdenes de trabajo" })
    await parts.getByRole("button", { name: /^Hidráulico/ }).click()
    await expect(orders.getByRole("heading", { name: "Hidráulico" })).toBeVisible()
    await orders.getByRole("button", { name: /^Crear (otra orden|orden de hidráulica)$/ }).click()
    const dialog = page.getByRole("dialog", { name: "Nueva orden de trabajo" })
    await expect(dialog.getByRole("button", { name: "Hidráulico", exact: true })).toHaveAttribute("aria-pressed", "true")
    const falla = `QA_ Pierde aceite el cilindro ${Date.now()}`
    await dialog.getByRole("textbox", { name: /Reparación/ }).fill(falla)
    await dialog.getByRole("radio", { name: "No, queda detenido" }).click()
    await dialog.getByRole("button", { name: "Crear orden", exact: true }).click()
    await expect(dialog).toBeHidden({ timeout: 30_000 })
    await expect(page).toHaveURL(new RegExp(`/flota/${MAINTAINED}$`))
    const row = orders.getByRole("button", { name: new RegExp(falla) })
    await expect(row).toContainText("Equipo detenido")
    await expect(parts.getByRole("button", { name: "Hidráulico con una falla que detiene el equipo" })).toBeVisible()

    // Se anula para no dejarle una orden abierta al equipo que usan otras pruebas.
    await row.click()
    const link = orders.getByRole("link", { name: /^Abrir OT-/ }).first()
    const folio = /OT-[A-Z]+-\d{4}/.exec(await link.innerText())![0]
    const otId = (await link.getAttribute("href"))!.split("/").pop()!
    await anularOtsEnContextoPropio(browser, test.info().project.use.baseURL ?? "http://localhost:3100", [{ folio, otId }], "QA_ Fin de la prueba de la ficha")
  })

  test("«Ir a…» encuentra el equipo por su código, escrito de cualquier forma, y abre su ficha", async ({ page }) => {
    await page.goto(`/flota/${VEHICLE}`)
    await fichaTabs(page).waitFor()
    await page.keyboard.press("ControlOrMeta+k")
    const search = page.getByRole("combobox", { name: "Buscar páginas" })
    await search.fill("e2e insp 1")
    await expect(page.getByRole("option").first()).toHaveAccessibleName(/^E2E-INSP-1 /)
    await search.press("Enter")
    await expect(page).toHaveURL(new RegExp(`/flota/${MAINTAINED}$`))
    await expect(fichaTabs(page)).toBeVisible()
  })

  test("las pestañas son rutas: cada una se marca activa y ninguna ofrece el buscador de la shell", async ({ page }) => {
    await page.goto(`/flota/${VEHICLE}`)
    for (const [name, path] of [["Flota", "flota"], ["Mantención", "mantencion"], ["Combustible", "combustible"]] as const) {
      await fichaTabs(page).getByRole("link", { name, exact: true }).click()
      await expect(page).toHaveURL(new RegExp(`/flota/${VEHICLE}/${path}`))
      await expect(fichaTabs(page).getByRole("link", { name, exact: true })).toHaveAttribute("aria-current", "page")
      await expect(page.getByRole("searchbox", { name: "Filtrar en esta página" })).toHaveCount(0)
    }
    // Flota ya no tiene los botones que llevaban a las otras dos fichas.
    await page.goto(`/flota/${VEHICLE}/flota`)
    await expect(page.getByRole("link", { name: "Ficha de mantención", exact: true })).toHaveCount(0)
  })

  test("las direcciones viejas llevan a su pestaña sin perder la query", async ({ page }) => {
    // Un 308 de borde, no un 200 que redirige en el cliente: con el `loading.tsx` de Equipos, la página vieja
    // respondía con el esqueleto de la lista y una segunda carga detrás (crítica 2026-11-15).
    const vieja = await page.request.get(`/mantencion/equipos/${VEHICLE}?vida=40`, { maxRedirects: 0 })
    expect(vieja.status()).toBe(308)
    expect(vieja.headers()["location"]).toMatch(new RegExp(`/flota/${VEHICLE}/mantencion\\?vida=40$`))
    for (const hermana of ["nuevo", "importar", "incorporar"]) {
      expect((await page.request.get(`/mantencion/equipos/${hermana}`, { maxRedirects: 0 })).headers()["location"] ?? "", hermana).not.toContain("/flota/")
    }
    await page.goto(`/mantencion/equipos/${VEHICLE}?vida=40`)
    await expect(page).toHaveURL(new RegExp(`/flota/${VEHICLE}/mantencion\\?vida=40$`))
    await page.goto(`/combustibles/consumo/equipos/${VEHICLE}?periodo=2026-10`)
    await expect(page).toHaveURL(new RegExp(`/flota/${VEHICLE}/combustible\\?periodo=2026-10$`))
    // El período de Combustible viaja al cambiar de pestaña.
    await fichaTabs(page).getByRole("link", { name: "Resumen", exact: true }).click()
    await expect(page).toHaveURL(new RegExp(`/flota/${VEHICLE}\\?periodo=2026-10$`))
  })
})
