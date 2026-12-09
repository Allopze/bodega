import { test, expect } from "@playwright/test"
import { login } from "./helpers"

/**
 * E2E: izaje (Tanda 3, CTL-01).
 *
 * El catálogo de accesorios (`/prevencion/permisos/izaje`) no necesita datos
 * previos. El bloqueo de habilitación necesita DOS permisos de izaje en estado
 * «aprobado» sembrados en `ws-e2e` (los carga la línea de permisos, 3-B, con el
 * tipo de categoría `izaje`):
 *
 * - `pt-e2e-izaje-sin-plan`: sin plan de izaje.
 * - `pt-e2e-izaje-con-plan`: con plan completo (operador, rigger, accesorios
 *   vigentes y utilización bajo el 100 %).
 *
 * Mientras esos permisos no existan en el fixture, los dos casos de habilitación
 * fallan en el `goto` por la ruta: hay que sembrarlos antes de correr el spec.
 */
test.describe("Prevención — izaje", () => {
  test.beforeEach(async ({ page }) => {
    await login(page)
  })

  test("el catálogo de accesorios abre con su alerta, su tabla o su estado vacío", async ({ page }) => {
    await page.goto("/prevencion/permisos/izaje")
    await expect(page.getByRole("heading", { level: 1, name: "Accesorios de izaje" })).toBeVisible()
    await expect(page.getByRole("button", { name: "Registrar accesorio" }).first()).toBeVisible()
  })

  test("un permiso de izaje sin plan no se puede habilitar", async ({ page }) => {
    await page.goto("/prevencion/permisos/pt-e2e-izaje-sin-plan")
    await expect(page.getByText("Falta el plan de izaje")).toBeVisible()
    await page.getByRole("button", { name: "Habilitar" }).click()
    await expect(page.getByText(/falta el plan de izaje/i).first()).toBeVisible({ timeout: 30_000 })
    await expect(page.getByText("Habilitado", { exact: true })).toHaveCount(0)
  })

  test("un permiso de izaje con el plan completo se habilita", async ({ page }) => {
    await page.goto("/prevencion/permisos/pt-e2e-izaje-con-plan")
    await expect(page.getByText(/Utilización \d+(\.\d)? %/)).toBeVisible()
    await expect(page.getByText("El plan de izaje no permite habilitar el permiso")).toHaveCount(0)
    await page.getByRole("button", { name: "Habilitar" }).click()
    await expect(page.getByText("Habilitado", { exact: true }).first()).toBeVisible({ timeout: 30_000 })
  })
})
