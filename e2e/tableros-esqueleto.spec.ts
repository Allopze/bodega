import { test, expect, type Page } from "@playwright/test"
import { login } from "./helpers"

/**
 * E2E: los tres tableros de Control operacional comparten un esqueleto (crítica UI/UX
 * 2026-11-15). Antes cada uno ponía el período, la faena y la exportación en otro lugar y con
 * otro valor por defecto: Mantención y GPS en el cuerpo y en «últimos 6 meses», Combustible el
 * período en la cabecera, la faena entre los pasos y los gráficos, y «Tu faena: …» en la TopBar
 * al lado de «Todas las faenas».
 *
 * Fija: en la cabecera (`banner`) van, en este orden, la faena (si quien mira ve más de una), el
 * período y —con el permiso de exportar del módulo— «Exportar Excel» del tablero; los tres abren
 * en el mes en curso; y el chip «Tu faena» no convive con el selector.
 *
 * Locators: el `PageHeader` deja una copia de sus acciones para móvil (`lg:hidden`); `getByRole`
 * ignora la oculta, así que buscar dentro de `banner` no tropieza con ella.
 *
 * El Panel de mantención salió de ese esqueleto a propósito (UI-PAN-12): su faena y su período van en la
 * barra de filtros del cuerpo, la misma de sus cuatro pestañas, y la cabecera sólo lleva las exportaciones.
 * Lo fija su propio test, abajo; `page-cabecera.test.tsx` lo cubre en unitario.
 */

const MESES = ["Enero", "Febrero", "Marzo", "Abril", "Mayo", "Junio", "Julio", "Agosto", "Septiembre", "Octubre", "Noviembre", "Diciembre"]

function mesEnCurso(): string {
  // El mes de Chile: la prueba corre en el mismo huso que el servidor de E2E.
  const [year, month] = new Intl.DateTimeFormat("en-CA", { timeZone: "America/Santiago", year: "numeric", month: "2-digit" }).format(new Date()).split("-")
  return `${MESES[Number(month) - 1]} ${year}`
}

const TABLEROS = [
  { ruta: "/combustibles", exporta: true },
  // Con `flota:export` (decisión 2026-11-15) el tablero GPS también exporta sus tablas.
  { ruta: "/flota/indicadores", exporta: true },
] as const

async function cabecera(page: Page) {
  const banner = page.getByRole("banner")
  await expect(banner.getByRole("group", { name: "Período", exact: true })).toBeVisible()
  return banner
}

test.describe("Esqueleto común de los tableros", () => {
  test.beforeEach(async ({ page }) => {
    await login(page)
  })

  for (const { ruta, exporta } of TABLEROS) {
    test(`${ruta}: faena, período y exportación en la cabecera, en el mes en curso`, async ({ page }) => {
      await page.goto(ruta)
      const banner = await cabecera(page)
      const periodo = banner.getByRole("group", { name: "Período", exact: true })

      // Abre en el mes en curso, igual en los tres.
      await expect(periodo).toContainText(mesEnCurso())

      // La faena, si se ofrece, va antes del período; y entonces no hay un «Tu faena» al lado.
      const faena = banner.getByRole("combobox", { name: "Faena del tablero" })
      if (await faena.count()) {
        const [faenaX, periodoX] = await Promise.all([faena.boundingBox(), periodo.boundingBox()])
        expect(faenaX!.x).toBeLessThan(periodoX!.x)
        await expect(banner.getByText(/^Tu faena:/)).toHaveCount(0)
      }

      // Ninguna fila de filtros en el cuerpo duplica la faena.
      await expect(page.getByRole("main").getByRole("combobox", { name: /faena/i })).toHaveCount(0)

      const exportar = banner.getByRole("button", { name: /^Exportar Excel/ })
      if (exporta) {
        await expect(exportar).toBeVisible()
        const [periodoX, exportarX] = await Promise.all([periodo.boundingBox(), exportar.boundingBox()])
        expect(exportarX!.x).toBeGreaterThan(periodoX!.x)
      } else {
        await expect(exportar).toHaveCount(0)
      }
    })
  }

  // UI-PAN-12: la faena y el período van en la barra de filtros del cuerpo (la misma de las cuatro pestañas); la
  // cabecera sólo lleva «Exportar Excel» y no repite la faena ni el período.
  test("/mantencion/panel: faena y período en la barra de filtros, exportación en la cabecera", async ({ page }) => {
    await page.goto("/mantencion/panel")
    const barra = page.locator("[data-looker-filter-bar]")
    await expect(barra.getByRole("group", { name: "Período", exact: true })).toBeVisible()
    // «Hoy» elige una sola faena (SIM-PAN-5): combobox de selección única, no el popover de casillas.
    await expect(barra.getByRole("combobox", { name: "Faena", exact: true })).toBeVisible()

    const banner = page.getByRole("banner")
    await expect(banner.getByRole("button", { name: /^Exportar Excel/ })).toBeVisible()
    await expect(banner.getByRole("group", { name: "Período", exact: true })).toHaveCount(0)
    await expect(banner.getByRole("combobox", { name: "Faena del tablero" })).toHaveCount(0)
    await expect(banner.getByText(/^Tu faena:/)).toHaveCount(0)
  })
})
