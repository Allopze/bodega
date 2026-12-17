import { expect, test, type Page } from "@playwright/test"
import { login, selectRadixById } from "./helpers"

/**
 * M2/M27 (D51): borrador local de la solicitud, la entrega y la recepción cuando la señal se cae o la página se recarga.
 *
 * Lo tecleado queda en el equipo (clave `chome:draft:<formulario>`), se restaura al volver y NUNCA se envía solo: el aviso
 * dice «Guardado en este teléfono … Aún no se envió». La firma, los archivos y la «Carga inicial» no viajan al borrador. El
 * detalle de cada regla (clave, dueño, vínculos revalidados, id de envío) lo fijan los tests de jsdom de cada formulario
 * (`request-form-borrador`, `delivery-form-borrador`, `receipt-form-borrador`); aquí se mira el recorrido real.
 */

const DRAFT_PREFIX = "chome:draft:"
const SAVED_NOTICE = /Guardado en este teléfono.*Aún no se envió/

/** Lo que hay guardado en el equipo para los borradores de formularios, tal cual (texto crudo). */
async function storedDrafts(page: Page) {
  return page.evaluate((prefix) => Object.keys(localStorage)
    .filter((key) => key.startsWith(prefix))
    .map((key) => ({ key: key.slice(prefix.length), raw: localStorage.getItem(key) ?? "" })), DRAFT_PREFIX)
}

/** Un corte de señal real: el envío falla en la red, no en el servidor. */
async function sinSenal(page: Page, accion: () => Promise<void>) {
  await page.context().setOffline(true)
  try {
    await accion()
  } finally {
    await page.context().setOffline(false)
  }
}

test.describe("Borradores locales sin señal", () => {
  test.beforeEach(async ({ page }) => {
    await login(page)
  })

  test("solicitud: lo tecleado sobrevive a un envío sin señal y a una recarga, y se puede descartar", async ({ page }) => {
    const NOTA = "E2E borrador local de la solicitud"
    await page.goto("/solicitudes/nueva?tipo=epp")
    await expect(page.getByRole("heading", { name: /nueva solicitud/i })).toBeVisible()

    // Abrirla sin tocar nada no deja ningún borrador.
    expect((await storedDrafts(page)).filter((draft) => draft.key.startsWith("solicitud-nueva"))).toEqual([])

    await selectRadixById(page, "worksiteId", "Faena E2E")
    await page.locator("#notes").fill(NOTA)
    const picker = page.getByPlaceholder(/Buscar en catálogo o escribir producto/i)
    await picker.fill("Casco Preflight E2E")
    const option = page.getByRole("option", { name: /Casco Preflight E2E/ })
    await expect(option.first()).toBeVisible({ timeout: 15_000 })
    await option.first().click()
    await page.locator('input[id^="qty-"]').first().fill("2")
    await expect(page.getByText(SAVED_NOTICE)).toBeVisible()

    // Sin señal: el envío falla pero nada de lo tecleado se pierde, y el aviso no dice «enviado».
    await sinSenal(page, async () => {
      await page.getByRole("button", { name: /crear y enviar a aprobación/i }).click()
      await expect(page.getByText(/Sin conexión: tus datos siguen aquí/).first()).toBeVisible({ timeout: 15_000 })
    })
    await expect(page.locator("#notes")).toHaveValue(NOTA)

    // La copia local no lleva archivos ni firmas.
    const drafts = await storedDrafts(page)
    const draft = drafts.find((candidate) => candidate.key.startsWith("solicitud-nueva"))
    expect(draft?.raw).toContain(NOTA)
    expect(draft?.raw).not.toMatch(/firma|signature|data:image|data:application/i)

    // Recarga: vuelve todo, y sigue sin enviarse.
    await page.reload()
    await expect(page.locator("#notes")).toHaveValue(NOTA, { timeout: 15_000 })
    await expect(page.getByText("Casco Preflight E2E").first()).toBeVisible()
    await expect(page.getByText(SAVED_NOTICE)).toBeVisible()

    await page.getByRole("button", { name: "Descartar borrador" }).click()
    await expect(page.locator("#notes")).toHaveValue("")
    await expect.poll(async () => (await storedDrafts(page)).filter((candidate) => candidate.key.startsWith("solicitud-nueva"))).toEqual([])
  })

  test("entrega: «Recibido por», notas y líneas vuelven tras recargar; la firma se vuelve a pedir", async ({ page }) => {
    const RECIBE = "Supervisor E2E borrador"
    await page.goto("/entregas?nueva=1")
    const sheet = page.getByRole("dialog", { name: "Registrar entrega" })
    // El panel es cliente puro: un clic anterior a la hidratación se pierde, de ahí el `toPass`.
    await expect(async () => {
      if (!(await sheet.isVisible())) await page.getByRole("button", { name: "Registrar entrega" }).first().click()
      await expect(sheet).toBeVisible({ timeout: 5_000 })
    }).toPass({ timeout: 60_000 })

    await selectRadixById(page, "deliveryWorker", /Trabajador E2E.*Faena E2E/)
    await selectRadixById(page, "deliveryProduct", /Casco EPP E2E/)
    await page.locator("#deliveryPendingQuantity").fill("1")
    await page.getByRole("button", { name: "Agregar" }).click()
    await sheet.getByLabel("Recibido por").fill(RECIBE)
    await sheet.getByLabel("Notas").fill("E2E borrador local de la entrega")
    await expect(sheet.getByText(SAVED_NOTICE)).toBeVisible()

    // El envío exige la firma de quien recibe (no se trazó): el borrador es lo único que hay hasta entonces.
    const draft = (await storedDrafts(page)).find((candidate) => candidate.key.startsWith("entrega-nueva"))
    expect(draft?.raw).toContain(RECIBE)
    // La firma de quien recibe no viaja al borrador.
    expect(draft?.raw).not.toMatch(/firma|signature|data:image|proofFile|initialLoad/i)

    await page.reload()
    const reopened = page.getByRole("dialog", { name: "Registrar entrega" })
    await expect(reopened).toBeVisible({ timeout: 30_000 })
    await expect(reopened.getByLabel("Recibido por")).toHaveValue(RECIBE)
    // La línea restaurada, con su cantidad. No con `getByText(...).first()`: el primer nodo con ese texto es la <option> del
    // <select> nativo oculto que pinta Radix, y esa nunca es visible (la línea real viene después en el DOM).
    await expect(reopened.getByRole("spinbutton", { name: "Cantidad de Casco EPP E2E" })).toHaveValue("1")
    await expect(reopened.getByText(/La firma de quien recibe y el comprobante no se guardan/)).toBeVisible()
    // Con EPP en la línea la firma sigue siendo obligatoria: restaurar no la saltó.
    await expect(reopened.getByRole("button", { name: "Registrar entrega" })).toBeDisabled()

    await reopened.getByRole("button", { name: "Descartar borrador" }).click()
    await expect(reopened.getByLabel("Recibido por")).toHaveValue("")
    await expect.poll(async () => (await storedDrafts(page)).filter((candidate) => candidate.key.startsWith("entrega-nueva"))).toEqual([])
  })

  test("recepción: guía, cantidades y observaciones vuelven tras recargar; el certificado no se guarda", async ({ page }) => {
    const OC_ID = "oc-e2e"
    const GUIA = "GD-E2E-4471"
    await page.goto(`/recepcion/nueva?oc=${OC_ID}`)
    const guia = page.getByPlaceholder("Ej: GD-000123")
    await expect(guia).toBeVisible({ timeout: 15_000 })
    expect((await storedDrafts(page)).filter((draft) => draft.key === `recepcion-${OC_ID}`)).toEqual([])

    await guia.fill(GUIA)
    await page.getByPlaceholder(/Estado del embalaje/).fill("Caja mojada, E2E")
    await expect(page.getByText(SAVED_NOTICE)).toBeVisible()
    const draft = (await storedDrafts(page)).find((candidate) => candidate.key === `recepcion-${OC_ID}`)
    expect(draft?.raw).toContain(GUIA)
    expect(draft?.raw).not.toMatch(/certificate|certificado|firma|signature|data:/i)

    await page.reload()
    await expect(guia).toHaveValue(GUIA, { timeout: 15_000 })
    await expect(page.getByPlaceholder(/Estado del embalaje/)).toHaveValue("Caja mojada, E2E")
    await expect(page.getByText(SAVED_NOTICE)).toBeVisible()

    await page.getByRole("button", { name: "Descartar borrador" }).click()
    await expect(guia).toHaveValue("")
    await expect.poll(async () => (await storedDrafts(page)).filter((candidate) => candidate.key === `recepcion-${OC_ID}`)).toEqual([])
  })
})
