import { expect, test, type Page } from "@playwright/test"
import { login, selectRadixById, pickCurrentMonthDate, idFromUrl, receiptSubmitName, receiptStageCard, issueOrderFromDetail } from "./helpers"


test("flujo solicitud, aprobación, OC, recepción y trazabilidad", async ({ page }) => {
  await login(page)

  const requestCode = await createCatalogRequest(page, "Guante E2E", "5")

  await page.goto("/aprobaciones")
  // Acotado a SU solicitud: la bandeja puede tener pendientes de otros specs
  // (`epp-variant-request-flow` deja dos ítems sin aprobar), y un "Aprobar"
  // suelto caía en strict mode. El grupo es el div cuyo hijo directo es la
  // lista de ítems; se filtra por el código de esta solicitud.
  const ownGroup = page.locator("div:has(> ul)").filter({ hasText: requestCode })
  await expect(ownGroup).toHaveCount(1)
  await ownGroup.getByRole("button", { name: "Aprobar", exact: true }).click()
  await page.getByRole("button", { name: "Confirmar aprobación" }).click()
  // Su grupo desaparece de la cola; el resto de la bandeja puede seguir con
  // pendientes ajenos, así que no se puede afirmar "Sin ítems pendientes".
  await expect(ownGroup).toHaveCount(0, { timeout: 30_000 })

  await page.goto("/compras/nueva")
  await selectRadixById(page, "ocWorksiteId", "Faena E2E")
  await selectRadixById(page, "supplierId", "Proveedor E2E")
  // Acotado a SU solicitud: el seed también deja un ítem `approved` de "Guante
  // E2E" (el fixture de OC de `pdf-exports`, con cantidad 10), así que
  // seleccionar por nombre con `.first()` incluía el del seed y la OC quedaba
  // con la cantidad equivocada. La fila es el div cuyo hijo directo es la
  // casilla (el componente Checkbox envuelve el input en su <label>); se filtra
  // por el código de la solicitud que este test creó.
  const ownItemRow = page
    .locator('div:has(> label > input[type="checkbox"])')
    .filter({ hasText: `SOL ${requestCode}` })
  await expect(ownItemRow).toHaveCount(1)
  await ownItemRow.getByLabel(/Incluir Guante E2E/).check()
  await page.getByRole("button", { name: /Crear OC \(1 ítem\)/ }).click()
  await expect(page).toHaveURL(/\/compras\/(?!nueva$)[^/]+$/, { timeout: 15_000 })
  // `idFromUrl` y no la última porción de la URL cruda: el redirect trae
  // `?actualizada=creada` y quedaría pegado al identificador, dejando que
  // `/compras/<id>?...=.../print` dé 404. El helper documenta la carrera.
  const orderId = idFromUrl(page)
  expect(orderId).toBeTruthy()

  await page.goto(`/compras/${orderId}/print`)
  await expect(page.locator(".sheet")).toContainText("Guante E2E")
  await page.emulateMedia({ media: "print" })
  const pdf = await page.pdf({ format: "A4", printBackground: true })
  expect(pdf.byteLength).toBeGreaterThan(25_000)
  await page.emulateMedia({ media: "screen" })
  await page.goto(`/compras/${orderId}`)

  // Emitir es un solo acto desde 2026-08-07, y desde la ronda UI/UX del
  // 2026-10-05 pide confirmación en un diálogo.
  await issueOrderFromDetail(page)
  await expect(page).toHaveURL(new RegExp(`/compras/${orderId}\\?actualizada=enviada$`), { timeout: 30_000 })
  await expect(page.getByText(/Pendiente de recepción/).first()).toBeVisible({ timeout: 30_000 })

  // Stage 1 — arrival at Chome office from the receiving queue.
  // La bandeja se renderiza en el servidor, así que si se pide antes de que el
  // commit de "Emitir OC" sea visible, llega vacía y ninguna espera de
  // Playwright la rellena: hay que volver a pedirla. `expect.poll` recarga hasta
  // que la OC aparece, en vez de depender de que la revalidación haya ganado la
  // carrera (falla intermitente vista en las rondas 3 y 5).
  // Acotado a SU OC por el href de "Recibir", no a `.first()` de "Proveedor
  // E2E": el seed deja otras OC del mismo proveedor en la bandeja y el orden
  // de la lista no es estable entre corridas. Con `.first()` el test podía
  // abrir la recepción de otra OC y fallar más abajo con "no se encontró la
  // cantidad en oficina", que no dice nada de la causa.
  const receptionRow = page.locator("tbody tr").filter({ has: page.locator(`a[href*="oc=${orderId}"]`) })
  await expect.poll(async () => {
    await page.goto("/recepcion")
    return receptionRow.count()
  }, { timeout: 30_000 }).toBeGreaterThan(0)
  const pendingReceptionRow = receptionRow.first()
  await expect(pendingReceptionRow).toContainText("Faena E2E")
  await pendingReceptionRow.getByRole("link", { name: "Recibir" }).click()
  // Se acota a la tarjeta de etapa: "Recepción en oficina" también aparece como
  // `statusLabel` en la sección "Responsables de la recepción", así que un
  // `getByText` suelto cae en strict mode. Nunca se había notado porque el bug de
  // `pickCurrentMonthDate` cortaba este spec antes de llegar acá.
  await expect(receiptStageCard(page, "Oficina")).toBeVisible()
  await submitReceiptForm(page, "5")

  // Stage 2 — la llegada a faena se coteja contra la GDI preparada desde la
  // recepción anterior. El formulario genérico de recepción ya no se ofrece
  // para una OC vía oficina, porque permitiría saltarse el documento y duplicar
  // el movimiento de inventario.
  const guideLink = page.getByRole("link", { name: /^GDI-\d{6}$/ }).first()
  await expect(guideLink).toBeVisible()
  await guideLink.click()
  await page.getByRole("button", { name: /^Despachar$/ }).click()
  await page.getByRole("dialog").getByRole("button", { name: /^Despachar$/ }).click()
  await expect(page.getByText("Despachada").first()).toBeVisible({ timeout: 15_000 })
  await page.getByRole("button", { name: /Confirmar recepción/i }).click()
  await page.getByRole("dialog").getByRole("button", { name: /Confirmar recepción/i }).click()
  // «Recibida» es también el encabezado de la columna de cantidades: la señal
  // de que el servidor confirmó es que la acción ya no se ofrece.
  await expect(page.getByRole("button", { name: /Confirmar recepción/i })).toHaveCount(0, { timeout: 15_000 })
  // Acotado a la tabla: el nombre del producto también aparece en el panel de
  // seguimiento de la misma página, así que un `getByText` suelto era ambiguo.
  await expect(page.getByRole("table").getByText("Guante E2E").first()).toBeVisible()

  // Cada fila de la matriz es una SOLICITUD, no una línea: el ítem, sus
  // cantidades y su expediente viven en el detalle que se despliega. Y se acota
  // con `q` —que busca por correlativo— porque `estado=received` no es ninguno
  // de los `ComputedStatus` y el filtro se ignoraba por completo.
  await page.goto(`/seguimiento?q=${encodeURIComponent(requestCode)}`)
  const filaTrazabilidad = page.getByRole("row").filter({ hasText: requestCode })
  await expect(filaTrazabilidad).toHaveCount(1, { timeout: 15_000 })
  await filaTrazabilidad.getByRole("button", { name: "Expandir detalle" }).click()
  await page.getByRole("link", { name: "Ver expediente completo" }).first().click()
  await expect(page.getByRole("heading", { level: 1, name: "Guante E2E" })).toBeVisible({ timeout: 15_000 })

  await page.goto("/reportes")
  // La pasada 32 unificó los cuatro exportes bajo una sola entrada: el informe
  // ya no es un botón propio sino una opción del menú "Exportar Excel".
  await page.getByRole("button", { name: "Exportar Excel" }).click()
  await expect(page.getByRole("menuitem", { name: "Gasto por faena" })).toBeVisible()
  await page.keyboard.press("Escape")
  const response = await page.request.get("/api/reportes/export?tipo=gasto_faena&formato=xlsx")
  expect(response.status()).toBe(200)
  expect(response.headers()["content-disposition"]).toContain("gasto-por-faena.xlsx")
})

test("ítem rechazado no aparece como pendiente de compra", async ({ page }) => {
  await login(page)
  const code = await createCatalogRequest(page, "Rechazo E2E", "2", { freeText: true })

  await page.goto("/aprobaciones")
  // Scoped to this test's own item: other tests in the full suite leave
  // pending approvals in the shared E2E DB, so an unscoped "Rechazar" click
  // can race against unrelated items (intermittent strict-mode violations /
  // dialog-not-found timeouts under the full run).
  const ownItem = page.getByRole("listitem").filter({ hasText: "Rechazo E2E" })
  // El diálogo de rechazo es Radix, o sea cliente puro: si el clic llega antes
  // de que hidrate no abre nada y el fallo aparece más abajo como un `fill` que
  // agota su timeout contra un campo que nunca existió. Reproducido en local
  // sólo con la máquina cargada, que es la condición permanente del runner.
  await page.waitForLoadState("networkidle").catch(() => undefined)
  await ownItem.getByRole("button", { name: "Rechazar" }).click()
  await page.getByPlaceholder("Explica por qué este ítem no puede ser aprobado...").fill("No corresponde comprar este implemento")
  await page.getByRole("button", { name: "Confirmar rechazo" }).click()
  await expect(ownItem).not.toBeVisible({ timeout: 30_000 })

  // `rechazado`, el valor que declara `COMPUTED_STATUS_METAS`: un `?estado=`
  // inventado se ignora en vez de filtrar, así que "rejected" traía la tabla
  // entera. Y la fila es la SOLICITUD, no la línea —el detalle por ítem vive
  // dentro, al expandirla—, de modo que se ancla por su correlativo.
  await page.goto("/seguimiento?estado=rechazado")
  const fila = page.getByRole("row").filter({ hasText: code })
  await expect(fila).toHaveCount(1, { timeout: 15_000 })
  await expect(fila.getByRole("cell", { name: "Rechazado" })).toBeVisible()

  // El detalle desplegado trae cantidades y cronología, no el nombre del
  // producto: ese vive en el expediente del ítem, que es adonde lleva.
  await fila.getByRole("button", { name: "Expandir detalle" }).click()
  await page.getByRole("link", { name: "Ver expediente completo" }).first().click()
  await expect(page.getByRole("heading", { level: 1, name: "Rechazo E2E" })).toBeVisible({ timeout: 15_000 })

  await page.goto("/compras/nueva")
  await expect(page.getByText("Rechazo E2E")).toHaveCount(0)
})


test("descarga real de Excel desde el navegador", async ({ page }) => {
  await login(page)
  await page.goto("/reportes")

  // La pasada 32 dejó una sola entrada de exportación: el informe se elige
  // dentro del menú, no desde un botón propio por informe.
  await page.getByRole("button", { name: "Exportar Excel" }).click()
  await page.getByRole("menuitem", { name: "Ítems sin OC" }).click()
  await expect(page.getByRole("dialog")).toBeVisible({ timeout: 5_000 })

  const downloadPromise = page.waitForEvent("download", { timeout: 15_000 })
  await page.getByRole("link", { name: "Descargar" }).click()
  const download = await downloadPromise

  expect(download.suggestedFilename()).toContain(".xlsx")

  const filePath = await download.path()
  expect(filePath).toBeTruthy()

  const fs = await import("fs")
  const stat = fs.statSync(filePath!)
  expect(stat.size).toBeGreaterThan(0)
})

test("cierra sesión y bloquea el acceso al dashboard", async ({ page }) => {
  await login(page)
  // La sesión se renueva una vez al día, no en cada respuesta: la que llegaba después del cierre la revivía.
  const tablero = await page.goto("/dashboard")
  expect((await tablero!.headerValues("set-cookie")).filter((cookie) => cookie.includes("session-token"))).toEqual([])

  await page.getByRole("button", { name: "Abrir menú de usuario" }).click()
  await page.getByRole("menuitem", { name: "Cerrar sesión" }).click()
  await expect(page).toHaveURL(/\/login$/)

  await page.goto("/dashboard")
  await expect(page).toHaveURL(/\/login/)
})

/** Crea una solicitud y devuelve su código, para poder identificar luego SU ítem. */
async function createCatalogRequest(
  page: Page,
  productName: string,
  quantity: string,
  options: { freeText?: boolean } = {},
): Promise<string> {
  await page.goto("/solicitudes/nueva")
  await selectRadixById(page, "worksiteId", "Faena E2E")
  await pickCurrentMonthDate(page, "Seleccionar fecha")
  await page.getByPlaceholder("Buscar en catálogo o escribir producto...").fill(productName)
  if (options.freeText) {
    await page.getByRole("option", { name: new RegExp(`Usar “${productName}”`) }).click()
  } else {
    await page.getByRole("option", { name: new RegExp(`E2E-001\\s*${productName}`) }).click()
    await expect(page.getByRole("button", { name: "Cambiar" })).toBeVisible()
  }
  await page.getByLabel("Cantidad").fill(quantity)
  await page.getByRole("button", { name: "Crear y enviar a aprobación" }).click()
  await expect(page).toHaveURL(/\/solicitudes\/(?!nueva$)[^/]+$/, { timeout: 15_000 })
  await expect(page.getByText(productName).first()).toBeVisible()
  // El código es el título de la página de detalle. Se lee con `textContent`
  // y no `innerText` porque el h1 del PageHeader es `lg:sr-only` en desktop.
  const code = await page.getByRole("heading", { level: 1 }).first().textContent()
  expect(code?.trim()).toMatch(/^SOL-/)
  return code!.trim()
}

async function submitReceiptForm(page: Page, expectedQuantity: string) {
  await expect(page.getByRole("spinbutton", { name: /Cantidad a recibir de/i }).first()).toHaveValue(expectedQuantity)
  await page.getByRole("button", { name: receiptSubmitName("Oficina") }).click()
  await expect(page).toHaveURL(/\/recepcion\/(?!nueva(?:\?|$))[^/?]+$/)
}
