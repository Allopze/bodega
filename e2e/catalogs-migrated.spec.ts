import { test, expect, type Page } from "@playwright/test"
import { login } from "./helpers"

/**
 * Las acciones de cada fila viven en un menú «⋯» con texto (TB4): se abre el de la fila y se elige la acción.
 * La tabla y la tarjeta del teléfono conviven en el DOM; `getByRole` sólo ve la que el CSS deja visible.
 */
async function chooseRowAction(page: Page, rowLabel: string, action: string) {
  await page.getByRole("button", { name: `Acciones de ${rowLabel}` }).click()
  await page.getByRole("menuitem", { name: action, exact: true }).click()
}

const catalogRoutes = [
  { path: "/admin/faenas", title: "Faenas" },
  { path: "/admin/trabajadores", title: "Trabajadores" },
  { path: "/admin/proveedores", title: "Proveedores" },
  { path: "/admin/centros-costo", title: "Centros de costo" },
  { path: "/admin/productos", title: "Productos" },
  { path: "/admin/productos/familias", title: "Familias EPP" },
  { path: "/admin/flota-catalogos/vehiculos", title: "Vehículos" },
  { path: "/admin/flota-catalogos/proveedores-combustible", title: "Proveedores de combustible" },
  { path: "/admin/flota-catalogos/propietarios", title: "Propietarios de flota" },
]

test.describe("Catálogos administrativos migrados", () => {
  test.beforeEach(async ({ page }) => {
    await login(page)
  })

  for (const route of catalogRoutes) {
    test(`${route.title} tiene una ruta administrativa navegable`, async ({ page }) => {
      await page.goto(route.path)
      await expect(page.getByRole("heading", { name: route.title }).first()).toBeVisible()
      await expect(page.getByPlaceholder("Filtrar en esta página...")).toBeVisible()
    })
  }

  /*
   * 2026-11-12: «Catálogo de EPP» dejó de ser un ítem del menú y pasó a ser la
   * pestaña «Familias EPP» de Productos; «Catálogos de productos» se retiró.
   * Los enlaces guardados a /admin/epps tienen que seguir llegando.
   */
  test("Productos y Familias EPP son pestañas de una misma entrada del menú", async ({ page }) => {
    await page.goto("/admin/epps")
    await expect(page).toHaveURL(/\/admin\/productos\/familias$/)
    const tabs = page.getByRole("navigation", { name: "Vistas del catálogo de productos" })
    await expect(tabs.getByRole("link", { name: "Familias EPP" })).toHaveAttribute("aria-current", "page")

    await tabs.getByRole("link", { name: "Productos", exact: true }).click()
    await expect(page).toHaveURL(/\/admin\/productos$/)
    await expect(tabs.getByRole("link", { name: "Productos", exact: true })).toHaveAttribute("aria-current", "page")

    const sidebar = page.getByRole("navigation", { name: "Navegación", exact: true })
    await expect(sidebar.getByRole("link", { name: "Catálogo de EPP" })).toHaveCount(0)
    await expect(sidebar.getByRole("link", { name: "Catálogos de productos" })).toHaveCount(0)

    const retired = await page.goto("/admin/catalogos-productos")
    expect(retired?.status()).toBe(404)
  })

  test("el hub de flota enlaza las superficies canónicas", async ({ page }) => {
    await page.goto("/admin/flota-catalogos")
    await expect(page.getByRole("heading", { name: "Catálogos de flota" })).toBeVisible()
    // Acotado a `<main>`: desde que el panel lateral de administración lista los
    // hijos de "Catálogos de flota", cada destino existe dos veces y ambas
    // visibles, así que filtrar por visibilidad no desempata. Lo que esta prueba
    // afirma es lo que ofrece el hub, no lo que ofrece el panel.
    const hub = page.getByRole("main")
    await expect(hub.getByRole("link", { name: /Vehículos/ })).toHaveAttribute("href", "/admin/flota-catalogos/vehiculos")
    await expect(hub.getByRole("link", { name: /Proveedores de combustible/ })).toHaveAttribute("href", "/admin/flota-catalogos/proveedores-combustible")
    await expect(hub.getByRole("link", { name: /Propietarios/ })).toHaveAttribute("href", "/admin/flota-catalogos/propietarios")
  })

  test("propietarios de flota mantienen crear, duplicado, renombrar, cambiar tipo y ciclo de estado", async ({ page }) => {
    // El nombre es único sin distinguir mayúsculas ni tildes: un sufijo por intento evita que un
    // retry choque con la empresa que el intento anterior sí alcanzó a crear.
    const unique = Date.now().toString().slice(-6)
    const name = `QA_Propietario E2E ${unique}`
    const renamed = `QA_Propietario E2E ${unique} Renombrado`

    await page.goto("/admin/flota-catalogos/propietarios")
    await page.getByRole("button", { name: "Nueva empresa" }).first().click()
    const dialog = page.getByRole("dialog")
    await expect(dialog).toBeVisible()
    await dialog.getByLabel("Nombre").fill(name)
    // El tipo ya no viene preseleccionado («Tercero» por defecto): se elige a propósito.
    await dialog.getByRole("combobox", { name: /Tipo/ }).click()
    await page.getByRole("option", { name: "Tercero" }).click()
    await dialog.getByRole("button", { name: "Crear empresa" }).click()
    await expect(dialog).toBeHidden()
    await expect(page.getByRole("cell", { name, exact: true })).toBeVisible()

    // En el catálogo, repetir un nombre (aunque cambien las mayúsculas) es un error, no una reutilización.
    await page.getByRole("button", { name: "Nueva empresa" }).first().click()
    await dialog.getByLabel("Nombre").fill(name.toUpperCase())
    await dialog.getByRole("combobox", { name: /Tipo/ }).click()
    await page.getByRole("option", { name: "Tercero" }).click()
    await dialog.getByRole("button", { name: "Crear empresa" }).click()
    await expect(dialog).toContainText("Ya existe una empresa con ese nombre.")
    await dialog.getByRole("button", { name: "Cancelar" }).click()
    await expect(dialog).toBeHidden()

    await chooseRowAction(page, `empresa ${name}`, "Editar")
    await expect(dialog).toBeVisible()
    await dialog.getByLabel("Nombre").fill(renamed)
    await dialog.getByRole("combobox", { name: /Tipo/ }).click()
    await page.getByRole("option", { name: "Financiera" }).click()
    await dialog.getByRole("button", { name: "Guardar cambios" }).click()
    await expect(dialog).toBeHidden()
    const row = page.getByRole("row", { name: new RegExp(renamed) })
    await expect(row).toContainText("Financiera")
    await expect(page.getByRole("cell", { name, exact: true })).toHaveCount(0)

    // Sin equipos asignados, desactivar es directo (sin confirmación); reactivar nunca pregunta.
    await chooseRowAction(page, `empresa ${renamed}`, "Desactivar")
    await expect(row).toContainText("Inactivo")
    await chooseRowAction(page, `empresa ${renamed}`, "Activar")
    await expect(row).toContainText("Activo")
    await expect(row).not.toContainText("Inactivo")
  })

  test("vehículos mantienen edición, desactivación y reactivación", async ({ page }) => {
    await page.goto("/admin/flota-catalogos/vehiculos")
    // La carga inicial de mantención siembra 120 equipos: la lista pagina de a 25
    // y E2E-FUEL-1 no cae en la primera página. Se filtra como lo haría un usuario.
    await page.getByRole("searchbox", { name: "Filtrar en esta página" }).fill("E2E-FUEL-1")
    await expect(page.getByRole("cell", { name: "E2E-FUEL-1" }).first()).toBeVisible()

    await chooseRowAction(page, "vehículo E2E-FUEL-1", "Editar")
    const dialog = page.getByRole("dialog")
    await expect(dialog).toBeVisible()
    await expect(dialog.getByRole("tab", { name: "General" })).toBeVisible()
    await dialog.getByRole("tab", { name: "Combustible" }).click()
    await dialog.locator('input[name="compatibleProductIds"][value="fuel-diesel"]').check()
    await dialog.getByRole("tab", { name: "General" }).click()
    await dialog.getByLabel("Modelo").fill("Hilux E2E Validado")
    await dialog.getByRole("button", { name: "Guardar cambios" }).click()
    await expect(dialog).toBeHidden()

    await chooseRowAction(page, "vehículo E2E-FUEL-1", "Desactivar")
    await expect(page.getByRole("dialog")).toContainText("¿Desactivar vehículo?")
    await page.getByRole("dialog").getByLabel("Motivo").fill("Baja temporal para validar el ciclo E2E")
    await page.getByRole("dialog").getByRole("button", { name: "Desactivar" }).click()
    await page.getByRole("button", { name: /^Inactivos/ }).click()
    await expect(page.getByRole("button", { name: "Acciones de vehículo E2E-FUEL-1" })).toBeVisible()

    await chooseRowAction(page, "vehículo E2E-FUEL-1", "Activar")
    await expect(page.getByRole("dialog")).toContainText("¿Activar vehículo?")
    await page.getByRole("dialog").getByLabel("Motivo").fill("Reactivación para completar el ciclo E2E")
    await page.getByRole("dialog").getByRole("button", { name: "Activar", exact: true }).click()
    // La pantalla sigue en la pestaña «Inactivos» (antes la devolvía a
    // «Activos» el remontaje de la plataforma al revalidar): el vehículo
    // reactivado se busca donde quedó.
    await expect(page.getByRole("button", { name: /^Inactivos 0/ })).toBeVisible()
    await page.getByRole("button", { name: /^Activos \d/ }).click()
    await expect(page.getByRole("button", { name: "Acciones de vehículo E2E-FUEL-1" })).toBeVisible()
  })

  test("proveedores de combustible mantienen crear y ciclo de estado", async ({ page }) => {
    // fuel_suppliers.rut es unique: si un retry reintenta con el mismo RUT
    // tras un intento previo que sí alcanzó a crear el proveedor, la segunda
    // creación falla por duplicado y el diálogo queda abierto con un error
    // que nada tiene que ver con la causa original. Un sufijo único por
    // intento evita ese falso negativo en retries.
    const unique = Date.now().toString().slice(-6)
    const supplierName = `Proveedor Catálogo E2E ${unique}`

    await page.goto("/admin/flota-catalogos/proveedores-combustible")
    await page.getByRole("button", { name: "Nuevo proveedor" }).first().click()
    const dialog = page.getByRole("dialog")
    await expect(dialog).toBeVisible()
    await dialog.getByLabel("Razón social").fill(supplierName)
    await dialog.getByLabel("RUT").fill(`76.444.${unique}-6`)
    await dialog.getByLabel("Correo").fill(`catalogo-e2e-${unique}@chome.cl`)
    await dialog.getByRole("button", { name: "Crear proveedor" }).click()
    await expect(dialog).toBeHidden()
    await expect(page.getByRole("cell", { name: supplierName, exact: true })).toBeVisible()

    // Desactivar un proveedor exige motivo desde la auditoría de combustibles (2026-11-28, TRV-4): el
    // botón de confirmar queda deshabilitado hasta tener los 10 caracteres mínimos.
    await chooseRowAction(page, `proveedor de combustible ${supplierName}`, "Desactivar")
    const confirmacion = page.getByRole("dialog")
    await expect(confirmacion).toContainText("¿Desactivar proveedor?")
    await expect(confirmacion.getByRole("button", { name: "Desactivar" })).toBeDisabled()
    await confirmacion.getByLabel("Motivo de la desactivación").fill("Baja temporal para validar el ciclo E2E")
    await confirmacion.getByRole("button", { name: "Desactivar" }).click()
    const supplierRow = page.getByRole("row", { name: new RegExp(supplierName) })
    await expect(supplierRow).toContainText("Inactivo")
    await chooseRowAction(page, `proveedor de combustible ${supplierName}`, "Activar")
    await expect(supplierRow).not.toContainText("Inactivo")
  })
})

test.describe("Propietarios de flota — el servidor decide el acceso", () => {
  test("quien no administra catálogos de flota no entra a la pantalla ni por URL", async ({ browser }) => {
    const context = await browser.newContext()
    const page = await context.newPage()
    // `scoped@e2e.chome.cl` es un usuario legítimo sin administración (rol de solicitante de faena).
    // El login NO se traga el error: con una clave equivocada la sesión no existe, la ruta
    // redirige a /login y la prueba daría verde sin haber probado la barrera de permisos.
    await login(page, "scoped@e2e.chome.cl", "scoped2026")
    await page.goto("/admin/flota-catalogos/propietarios")

    await expect(page).toHaveURL(/\/forbidden$/)
    await expect(page.getByRole("heading", { name: "Propietarios de flota" })).toHaveCount(0)
    await expect(page.getByRole("button", { name: "Nueva empresa" })).toHaveCount(0)
    await context.close()
  })
})
