import { expect, test } from "@playwright/test"
import { crearOtComoJefatura, type OtCreada } from "./mantencion-ot-helpers"
import { ADMIN_CONTRATO, CORRIDA, MECANICO, NOMBRE_MECANICO, entrarPlataforma, equipoDePrueba, vigilarConsola } from "./notas-pedido-helpers"
import { ACEPTAR_Y_ENVIAR, cambiarDeSesion, comprasDeNota, crearNotaPorUi, estadoDeNota, eventosDeNota } from "./notas-pedido-ciclo-helpers"

/**
 * Quién aprueba una nota de pedido (ADR mantención 0001, D41): el administrador de contrato aprueba lo que piden los mecánicos de su
 * faena, y lo que pide esa misma persona no pasa por aprobación: sale sola a Compras, donde se decide al hacer la orden de compra.
 * También comprueba que no aparece entre los mecánicos asignables.
 */

test.describe.configure({ mode: "serial" })
test.setTimeout(180_000)

const NOMBRE_ADMIN_CONTRATO = "Admin Contrato Biodiversa E2E"

test.describe("Nota de pedido · el administrador de contrato aprueba y pide", () => {
  let ot: OtCreada

  test("0 · se crea la OT de un equipo de su faena", async ({ page }) => {
    const equipo = await equipoDePrueba()
    ot = await crearOtComoJefatura(page, { equipo: equipo.code, mecanico: NOMBRE_MECANICO, falla: `QA_PROPIA Fuga hidráulica ${CORRIDA}` })
  })

  test("1 · al reasignar la OT, el administrador de contrato no aparece como mecánico", async ({ page }) => {
    expect(ot?.otId, "depende del paso 0").toBeTruthy()
    await entrarPlataforma(page, ADMIN_CONTRATO)
    await page.goto(`/mantencion/ot/${ot.otId}`)
    // Ya asignada, «Reasignar» está en «Más acciones».
    await page.getByRole("button", { name: /^Más acciones/ }).click()
    await page.getByRole("menuitem", { name: "Reasignar", exact: true }).click()
    const dialogo = page.getByRole("dialog")
    await expect(dialogo.getByRole("radio", { name: new RegExp(NOMBRE_MECANICO) })).toBeVisible({ timeout: 30_000 })
    await expect(dialogo.getByText(NOMBRE_ADMIN_CONTRATO)).toHaveCount(0)
  })

  test("2 · lo que pide el administrador de contrato sale solo a Compras, sin aprobación", async ({ page }) => {
    expect(ot?.otId, "depende del paso 0").toBeTruthy()
    const errores = vigilarConsola(page)
    await entrarPlataforma(page, ADMIN_CONTRATO)
    const nota = await crearNotaPorUi(page, { descripcion: `QA_PROPIA Manguera del administrador ${CORRIDA}`, ot, cantidad: 2 })

    expect(await estadoDeNota(nota.id)).toBe("en_compra")
    expect((await eventosDeNota(nota.id)).map((evento) => `${evento.from ?? "·"}>${evento.to}`)).toEqual(["·>enviada", "enviada>aceptada", "aceptada>en_compra"])
    const compras = await comprasDeNota(nota.id)
    expect(compras).toHaveLength(1)
    expect(compras[0]).toMatchObject({ workOrderId: ot.otId, worksiteId: nota.worksiteId, requestStatus: "approved" })
    // Nada que aprobar en su pantalla.
    await expect(page.getByRole("heading", { level: 1, name: new RegExp(`^${nota.code}`) })).toBeVisible()
    await expect(page.getByRole("button", { name: ACEPTAR_Y_ENVIAR, exact: true })).toHaveCount(0)
    expect(errores).toEqual([])
  })

  test("3 · lo que pide el mecánico espera al administrador de contrato, que lo acepta", async ({ page }) => {
    expect(ot?.otId, "depende del paso 0").toBeTruthy()
    await entrarPlataforma(page, MECANICO)
    const nota = await crearNotaPorUi(page, { descripcion: `QA_PROPIA Sello del mecánico ${CORRIDA}`, ot })
    expect(await estadoDeNota(nota.id)).toBe("enviada")
    expect(await comprasDeNota(nota.id)).toEqual([])

    await cambiarDeSesion(page, ADMIN_CONTRATO)
    await page.goto(`/mantencion/notas-pedido/${nota.id}`)
    await page.getByRole("button", { name: ACEPTAR_Y_ENVIAR, exact: true }).click()
    await expect.poll(() => estadoDeNota(nota.id), { timeout: 30_000 }).toBe("en_compra")
    expect(await comprasDeNota(nota.id)).toHaveLength(1)
  })
})
