import { randomUUID } from "node:crypto"
import { test, expect } from "@playwright/test"
import { login } from "./helpers"
import { withSql } from "./mantencion-3-helpers"

/**
 * E2E: «Traslado de equipos entre faenas».
 *
 * El equipo del spec es `fuel-veh-traslado-e2e` (código `QA-TRAS-1`, sembrado en `e2e/setup-db.ts` en
 * «Faena E2E»): lo traslada a «Faena Restringida E2E» y después anula el traslado, así que termina donde
 * empezó y ningún otro spec depende de dónde queda. El interruptor `submodule.enabled:flota:/flota/traslados`
 * lo enciende el mismo seed (la migración lo deja apagado).
 *
 * Desde 2026-12-02 un equipo con una OT abierta o dado de baja no cambia de faena (la lista y la ficha dicen por qué, y el servidor lo
 * exige igual) y la ficha del equipo ofrece «Cambiar faena» con su historial de traslados.
 *
 * Locators: `getByRole` ignora la copia móvil (tarjetas `md:hidden`) de la lista y del encabezado, por eso
 * no hay `.first()`. El modal se acota con su `dialog`; el botón «Anular» de la fila lleva
 * `aria-label="Anular traslado TR-…"`, así que el del diálogo se pide con `exact: true`.
 */

const VEHICLE_ID = "fuel-veh-traslado-e2e"
const VEHICLE_CODE = "QA-TRAS-1"
const ORIGIN = "Faena E2E"
const DESTINATION = "Faena Restringida E2E"
const OT_ABIERTA = "El equipo tiene una OT abierta; ciérrala antes de cambiarlo de faena"

test.describe("Traslado de equipos entre faenas", () => {
  test("traslada un equipo, lo ve en la lista y en su recorrido, y al anular vuelve a su faena", async ({ page }) => {
    // Motivos únicos por corrida: si un reintento deja un traslado atrás, no se confunde con el nuevo.
    const run = Date.now()
    const reason = `QA_traslado ${run} por cambio de contrato`
    const voidReason = `QA_anulación ${run} registrado por error`
    const stays = page.locator("#recorrido-faenas").getByRole("listitem")

    await login(page)

    // La ficha parte con una sola estadía: la de alta, en la faena de origen.
    await page.goto(`/flota/${VEHICLE_ID}/flota`)
    await expect(page.getByRole("heading", { name: "Recorrido por faena", level: 2 })).toBeVisible()
    await expect(stays).toHaveCount(1)
    await expect(stays.first()).toContainText(ORIGIN)

    // 1) Registrar el traslado desde Flota.
    await page.goto("/flota")
    await page.getByRole("button", { name: "Trasladar equipos", exact: true }).click()
    const dialog = page.getByRole("dialog", { name: "Trasladar equipos" })
    await expect(dialog).toBeVisible()

    await dialog.getByRole("combobox", { name: "A la faena" }).click()
    await page.getByRole("option", { name: DESTINATION, exact: true }).click()
    await dialog.getByRole("textbox", { name: "Motivo" }).fill(reason)
    await dialog.getByRole("textbox", { name: "Autorizado por" }).fill("QA_Gerencia")

    // El buscador deja sólo este equipo a la vista y la casilla de grupo marca únicamente los visibles.
    await dialog.getByRole("searchbox", { name: "Buscar por código, patente o marca" }).fill(VEHICLE_CODE)
    await dialog.getByRole("checkbox", { name: `Marcar todos los equipos de ${ORIGIN}` }).check()
    await expect(dialog.getByRole("checkbox", { name: `Trasladar ${VEHICLE_CODE}` })).toBeChecked()

    await dialog.getByRole("button", { name: "Trasladar", exact: true }).click()
    await expect(page.locator("[data-sonner-toast]").filter({ hasText: /TR-\d+/ })).toBeVisible()
    await expect(dialog).toBeHidden()

    // 2) La lista de traslados muestra la fila, vigente.
    await page.goto("/flota/traslados")
    const row = page.getByRole("row").filter({ hasText: reason })
    await expect(row).toBeVisible()
    await expect(row).toContainText(VEHICLE_CODE)
    await expect(row).toContainText(DESTINATION)
    await expect(row).toContainText("Vigente")

    // 3) La ficha del equipo cuenta dos estadías: la de origen, cerrada, y la del destino, abierta.
    await page.goto(`/flota/${VEHICLE_ID}/flota`)
    await expect(stays).toHaveCount(2)
    await expect(stays.first()).toContainText(ORIGIN)
    await expect(stays.last()).toContainText(DESTINATION)
    await expect(stays.last()).toContainText(/TR-\d+/)

    // 4) Anular el traslado exige motivo y deja el equipo otra vez con una sola estadía.
    await page.goto("/flota/traslados")
    await page.getByRole("row").filter({ hasText: reason }).getByRole("button", { name: /^Anular traslado TR-/ }).click()
    const voidDialog = page.getByRole("dialog", { name: /^Anular traslado TR-/ })
    await expect(voidDialog).toBeVisible()
    await voidDialog.getByRole("textbox", { name: "Motivo de la anulación" }).fill(voidReason)
    await voidDialog.getByRole("button", { name: "Anular traslado", exact: true }).click()
    await expect(page.locator("[data-sonner-toast]").filter({ hasText: /TR-\d+ anulado/ })).toBeVisible()
    await expect(voidDialog).toBeHidden()

    const voidedRow = page.getByRole("row").filter({ hasText: reason })
    await expect(voidedRow).toContainText("Anulado")
    await expect(voidedRow.getByRole("button", { name: /^Anular traslado/ })).toHaveCount(0)

    await page.goto(`/flota/${VEHICLE_ID}/flota`)
    await expect(stays).toHaveCount(1)
    await expect(stays.first()).toContainText(ORIGIN)
  })

  test("«Cambiar faena» desde la ficha: abre con el equipo ya marcado, deja el traslado en el historial de la ficha y al anular vuelve", async ({ page }) => {
    const run = Date.now()
    const reason = `QA_ficha ${run} cambio de contrato`
    const voidReason = `QA_anulación ficha ${run} registrado por error`
    await login(page)

    await page.goto(`/flota/${VEHICLE_ID}/flota`)
    // La ficha trae su propio botón y su historial: sin traslados todavía, lo dice.
    const historial = page.locator("#traslados")
    await expect(historial.getByRole("heading", { name: "Traslados de faena" })).toBeVisible()
    // (El escenario anterior ya dejó un traslado anulado de este equipo: se cuenta lo que hay antes.)
    const antes = await historial.getByRole("listitem").count()
    await page.getByRole("button", { name: "Cambiar faena", exact: true }).click()
    // El modal se titula «Cambiar faena» (en la lista es «Trasladar equipos») y trae el equipo de la ficha marcado.
    const dialog = page.getByRole("dialog", { name: "Cambiar faena" })
    await expect(dialog).toBeVisible()
    await dialog.getByRole("combobox", { name: "A la faena" }).click()
    await page.getByRole("option", { name: DESTINATION, exact: true }).click()
    await expect(dialog.getByRole("checkbox", { name: `Trasladar ${VEHICLE_CODE}` })).toBeChecked()
    await dialog.getByRole("textbox", { name: "Motivo" }).fill(reason)
    await dialog.getByRole("textbox", { name: "Autorizado por" }).fill("QA_Gerencia")
    await dialog.getByRole("button", { name: "Trasladar", exact: true }).click()
    await expect(page.locator("[data-sonner-toast]").filter({ hasText: /TR-\d+/ })).toBeVisible()
    await expect(dialog).toBeHidden()

    // La ficha lista el traslado: de dónde a dónde, el motivo y quién lo autorizó.
    await page.goto(`/flota/${VEHICLE_ID}/flota`)
    await expect(historial.getByRole("listitem")).toHaveCount(antes + 1)
    const fila = historial.getByRole("listitem").filter({ hasText: reason })
    await expect(fila).toContainText(`De ${ORIGIN} a ${DESTINATION}`)
    await expect(fila).toContainText("Autorizado por QA_Gerencia")

    // Anular el traslado lo deja marcado en el historial y el equipo vuelve a su faena.
    await page.goto("/flota/traslados")
    await page.getByRole("row").filter({ hasText: reason }).getByRole("button", { name: /^Anular traslado TR-/ }).click()
    const voidDialog = page.getByRole("dialog", { name: /^Anular traslado TR-/ })
    await voidDialog.getByRole("textbox", { name: "Motivo de la anulación" }).fill(voidReason)
    await voidDialog.getByRole("button", { name: "Anular traslado", exact: true }).click()
    await expect(voidDialog).toBeHidden()
    await page.goto(`/flota/${VEHICLE_ID}/flota`)
    await expect(historial.getByRole("listitem").filter({ hasText: reason }).getByText("Anulado", { exact: true })).toBeVisible()
    await expect(page.locator("#recorrido-faenas").getByRole("listitem")).toHaveCount(1)
  })

  test.describe("con una OT abierta", () => {
    const otId = randomUUID()
    const folio = `OT-QA-TRAS-${Date.now().toString(36).toUpperCase()}`

    // Una OT necesita que el equipo tenga ficha de mantención: se le da una y una OT «por asignar» sólo mientras dura el escenario.
    test.beforeAll(async () => {
      await withSql(async (sql) => {
        await sql`insert into mant_equipment_profiles (vehicle_id, brand_id)
          select ${VEHICLE_ID}, id from mant_brands order by id limit 1
          on conflict (vehicle_id) do nothing`
        const snapshot = sql.json({ code: VEHICLE_CODE, plate: "E2E-TRAS-1", noPlate: false, type: "Camioneta", brand: "Nissan", model: "Navara", year: 2022, worksite: ORIGIN, unit: "km" })
        await sql`
          insert into mant_work_orders (id, folio, vehicle_id, worksite_id, equipment_snapshot, repair, maintenance, request_date, requested_by_user_id, requester_name, repair_description, status)
          values (${otId}, ${folio}, ${VEHICLE_ID}, 'ws-e2e', ${snapshot}, true, false, ${new Date().toISOString().slice(0, 10)}, 'user-admin-e2e', 'QA_Traslado', 'QA_ Reparación abierta del traslado', 'solicitada')`
      })
    })
    test.afterAll(async () => {
      await withSql(async (sql) => {
        await sql`delete from mant_work_orders where id = ${otId}`
        await sql`delete from mant_equipment_profiles where vehicle_id = ${VEHICLE_ID}`
      })
    })

    test("el equipo no se puede marcar en «Trasladar equipos» ni cambiar de faena desde su ficha, y la lista y la ficha dicen por qué", async ({ page }) => {
      await login(page)

      // La ficha dice por qué no hay «Cambiar faena».
      await page.goto(`/flota/${VEHICLE_ID}/flota`)
      await expect(page.locator("#traslados").getByText(OT_ABIERTA)).toBeVisible()
      await expect(page.getByRole("button", { name: "Cambiar faena", exact: true })).toHaveCount(0)

      // La lista muestra al equipo con su casilla apagada y el motivo bajo su fila.
      await page.goto("/flota")
      await page.getByRole("button", { name: "Trasladar equipos", exact: true }).click()
      const dialog = page.getByRole("dialog", { name: "Trasladar equipos" })
      await expect(dialog).toBeVisible()
      await dialog.getByRole("searchbox", { name: "Buscar por código, patente o marca" }).fill(VEHICLE_CODE)
      await expect(dialog.getByRole("checkbox", { name: `Trasladar ${VEHICLE_CODE}` })).toBeDisabled()
      await expect(dialog.getByText(OT_ABIERTA)).toBeVisible()
      // Marcar el grupo entero no lo arrastra: no hay nada que trasladar.
      await expect(dialog.getByRole("checkbox", { name: `Marcar todos los equipos de ${ORIGIN}` })).not.toBeChecked()

      // Sin la OT abierta, el mismo equipo vuelve a poder cambiar de faena.
      await withSql(async (sql) => {
        await sql`update mant_work_orders set status = 'anulada', void_reason = 'QA_ Fin de la prueba de traslado', voided_at = now(), voided_by_user_id = 'user-admin-e2e' where id = ${otId}`
      })
      await page.goto(`/flota/${VEHICLE_ID}/flota`)
      await expect(page.getByRole("button", { name: "Cambiar faena", exact: true })).toBeVisible()
      await expect(page.locator("#traslados").getByText(OT_ABIERTA)).toHaveCount(0)
    })
  })

  test("un usuario sin permisos de flota no ve «Trasladar equipos» ni puede abrir Flota", async ({ page }) => {
    // `scoped@e2e.chome.cl` (solicitante_faena) no tiene `flota:view` ni `flota:transfer`: Flota lo manda a
    // /forbidden, y la lista de traslados también. Se asegura lo uno y lo otro, no sólo la ausencia del botón.
    await login(page, "scoped@e2e.chome.cl", "scoped2026")
    await page.goto("/flota")
    await expect(page).toHaveURL(/\/forbidden/)
    await expect(page.getByRole("button", { name: "Trasladar equipos", exact: true })).toHaveCount(0)

    await page.goto("/flota/traslados")
    await expect(page).toHaveURL(/\/forbidden/)
    await expect(page.getByRole("button", { name: "Trasladar equipos", exact: true })).toHaveCount(0)
  })
})
