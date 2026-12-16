import { test, expect } from "@playwright/test"
import { cerrarSesion, login, textoVisible } from "./helpers"
import { withSql } from "./mantencion-3-helpers"

test.describe("Flota module", () => {
  test.beforeEach(async ({ page }) => {
    await login(page)
  })

  test("overview page loads", async ({ page }) => {
    await page.goto("/flota")
    await expect(page.getByRole("heading", { name: "Vehículos", exact: true })).toBeVisible()
  })

  test("vehicle detail page loads", async ({ page }) => {
    await page.goto("/flota/fuel-veh-e2e")
    // La ficha única se titula con el código interno si el vehículo lo tiene, con la patente debajo; sin código, con la
    // patente (`VehicleIdentity`, crítica 2026-11-15). Otra especificación le asigna «E2E-01», así que vale cualquiera.
    await expect(page.getByRole("heading", { level: 1, name: /^(E2E-01|E2E-FUEL-1)$/ })).toBeVisible({ timeout: 10_000 })
    await expect(textoVisible(page, /E2E-FUEL-1/).first()).toBeVisible()
  })

  test("la lista abre cada vehículo desde un enlace real, no desde una fila con rol de enlace", async ({ page }) => {
    await page.goto("/flota")
    await expect(page.locator('tr[role="link"]')).toHaveCount(0)
    const tabla = page.getByRole("table", { name: "Vehículos de la flota" })
    await expect(tabla).toBeVisible()
    const enlace = tabla.getByRole("link", { name: /^Ver ficha de / }).first()
    await expect(enlace).toHaveAttribute("href", /^\/flota\/[^/]+$/)
  })

  test("los filtros viven en la URL: el buscador y el selector de estado se alinean al quitar el filtro", async ({ page }) => {
    await page.goto("/flota")
    const buscar = page.getByRole("searchbox", { name: "Buscar" })
    await buscar.fill("E2E-FUEL-1")
    // Se aplica solo, sin enviar un formulario ni recargar la página.
    await expect(page).toHaveURL(/[?&]q=E2E-FUEL-1/)

    await page.getByRole("button", { name: "Limpiar filtros" }).click()
    await expect(page).not.toHaveURL(/[?&]q=/)
    await expect(buscar).toHaveValue("")
  })

  test("Monitoreo GPS tiene su propia búsqueda de la shell y no ofrece la pestaña «Historial»", async ({ page }) => {
    await page.goto("/flota/monitoreo")
    await expect(page.getByRole("heading", { name: "Monitoreo GPS", exact: true })).toBeVisible()
    await expect(page.getByRole("tab", { name: "Historial" })).toHaveCount(0)
    await expect(page.getByRole("searchbox", { name: "Filtrar en esta página" })).toBeVisible()
  })

  test("Conductores y Monitoreo conservan el buscador de la barra superior", async ({ page }) => {
    for (const ruta of ["/flota/conductores", "/flota/monitoreo"]) {
      await page.goto(ruta)
      await expect(page.getByRole("searchbox", { name: "Filtrar en esta página" }), ruta).toBeVisible()
    }
  })

  test("el filtro por faena vive en la URL (?faena=), marca su chip y una faena que no está en el selector se ignora", async ({ page }) => {
    await page.goto("/flota")
    await page.getByRole("combobox", { name: "Faena" }).click()
    await page.getByRole("option", { name: "Faena E2E", exact: true }).click()
    // Se aplica solo: la URL lleva el id de la faena y la lista queda con equipos de ella.
    await expect(page).toHaveURL(/[?&]faena=ws-e2e(&|$)/)
    const tabla = page.getByRole("table", { name: "Vehículos de la flota" })
    await expect(tabla.getByRole("link", { name: /^Ver ficha de / }).first()).toBeVisible()
    await expect(tabla).not.toContainText("Faena Restringida E2E")

    // Una faena inventada en la URL no filtra nada ni deja un chip: la página la descarta.
    await page.goto("/flota?faena=no-existe")
    await expect(tabla.getByRole("link", { name: /^Ver ficha de / }).first()).toBeVisible()
    await expect(page.getByRole("combobox", { name: "Faena" })).toContainText("Todas las faenas")
  })

  test.describe("baja y reactivación desde la ficha", () => {
    // Equipo propio del escenario: darlo de baja lo saca de la flota activa y cierra su estadía, así que no se toca ninguno compartido.
    const ID = "fuel-veh-baja-e2e"
    const CODE = "QA-BAJA-1"

    test.beforeAll(async () => {
      await withSql(async (sql) => {
        await sql`delete from fuel_vehicles where id = ${ID}`
        await sql`
          insert into fuel_vehicles (id, plate, code, type, equipment_type_id, meter_type, performance_unit, brand, model, year, worksite_id, operational_status, is_active, created_at, updated_at)
          values (${ID}, 'E2E-BAJA-1', ${CODE}, 'camioneta', 'fet-camioneta', 'odometer', 'km_per_liter', 'Nissan', 'Navara', 2022, 'ws-e2e', 'operativo', true, now(), now())`
      })
    })
    test.afterAll(async () => {
      await withSql(async (sql) => {
        // El equipo nace con su estadía de alta; baja y reactivación suman intervalos de estado: se borran con él.
        await sql`delete from fuel_vehicle_operational_intervals where vehicle_id = ${ID}`
        await sql`delete from fuel_vehicles where id = ${ID}`
      })
    })

    test("dar de baja pide fecha y motivo, deja el equipo «Dado de baja» con su motivo y sólo el administrador lo reactiva", async ({ page }) => {
      await page.goto(`/flota/${ID}`)
      await expect(page.getByRole("heading", { level: 1, name: new RegExp(CODE) })).toBeVisible({ timeout: 30_000 })
      await expect(page.getByText("Operativo").first()).toBeVisible()

      // La baja exige un motivo de al menos 10 caracteres: con uno corto el servidor lo dice y nada cambia.
      // Baja y reactivación viven en «Más acciones» de la ficha (UIUX-198).
      const moreActions = page.getByRole("button", { name: "Más acciones", exact: true }).filter({ visible: true })
      // El diálogo se abre desde un ítem de menú que desaparece al cerrarse el menú: al cancelar, el foco vuelve a
      // «Más acciones» y no al `<body>` (revisión UI/UX 2026-12-08; lo resuelve `useReturnFocus` de `DialogContent`).
      await moreActions.click()
      await page.getByRole("menuitem", { name: "Dar de baja", exact: true }).click()
      const baja = page.getByRole("dialog", { name: `Dar de baja ${CODE}` })
      await expect(baja).toBeVisible()
      await baja.getByRole("button", { name: "Cancelar", exact: true }).click()
      await expect(baja).toBeHidden()
      await expect(moreActions).toBeFocused()

      await moreActions.click()
      await page.getByRole("menuitem", { name: "Dar de baja", exact: true }).click()
      await expect(baja).toBeVisible()
      await baja.getByLabel("Motivo", { exact: false }).fill("corto")
      await baja.getByRole("button", { name: "Dar de baja", exact: true }).click()
      await expect(baja.getByText("Explica el motivo en al menos 10 caracteres")).toBeVisible({ timeout: 30_000 })
      await expect(baja).toBeVisible()

      const motivo = "QA_ Siniestro sin reparación posible, sale de la flota"
      await baja.getByLabel("Motivo", { exact: false }).fill(motivo)
      await baja.getByRole("button", { name: "Dar de baja", exact: true }).click()
      await expect(baja).toBeHidden({ timeout: 30_000 })

      // La ficha dice desde cuándo y por qué, ya no ofrece «Dar de baja» y el equipo figura «Dado de baja».
      await expect(page.getByText(/Dado de baja desde/)).toBeVisible({ timeout: 30_000 })
      await expect(page.getByText(motivo)).toBeVisible()
      await page.getByRole("button", { name: "Más acciones", exact: true }).filter({ visible: true }).click()
      await expect(page.getByRole("menuitem", { name: "Dar de baja", exact: true })).toHaveCount(0)
      await page.keyboard.press("Escape")
      // El estado de cabecera se muestra como insignia junto a la faena registrada.
      await expect(page.getByRole("definition").filter({ hasText: /^Dado de baja$/ })).toBeVisible()

      // Reactivar es excepcional y con motivo: el equipo vuelve «Operativo» y la ficha recupera «Dar de baja».
      await page.getByRole("button", { name: "Más acciones", exact: true }).filter({ visible: true }).click()
      await page.getByRole("menuitem", { name: "Reactivar equipo", exact: true }).click()
      const reactivar = page.getByRole("dialog", { name: `Reactivar ${CODE}` })
      await reactivar.getByLabel("Motivo de la reactivación").fill("QA_ Se recuperó el equipo y vuelve a la faena")
      await reactivar.getByRole("button", { name: "Reactivar equipo", exact: true }).click()
      await expect(reactivar).toBeHidden({ timeout: 30_000 })
      await expect(page.getByText(/Dado de baja desde/)).toHaveCount(0, { timeout: 30_000 })
      await page.getByRole("button", { name: "Más acciones", exact: true }).filter({ visible: true }).click()
      await expect(page.getByRole("menuitem", { name: "Dar de baja", exact: true })).toBeVisible()
      await page.keyboard.press("Escape")
      await expect(page.getByText("Operativo").first()).toBeVisible()
    })

    test("quien no tiene flota:decommission ni flota:reactivate no ve las acciones de la ficha", async ({ page }) => {
      // El supervisor de Mantención ve la ficha del equipo de su faena pero no administra la flota: la ficha no dibuja la línea de estado.
      await cerrarSesion(page)
      await login(page, "supervisor@e2e.chome.cl")
      await page.goto("/flota/fuel-veh-e2e")
      await expect(page.getByRole("heading", { level: 1 })).toBeVisible({ timeout: 30_000 })
      const more = page.getByRole("button", { name: "Más acciones", exact: true }).filter({ visible: true })
      if (await more.count()) await more.click()
      await expect(page.getByRole("menuitem", { name: "Dar de baja", exact: true })).toHaveCount(0)
      await expect(page.getByRole("menuitem", { name: "Reactivar equipo", exact: true })).toHaveCount(0)
    })
  })
})
