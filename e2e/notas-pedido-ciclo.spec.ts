import { expect, test, type Page } from "@playwright/test"
import { listRecord, receiptSubmitName, selectRadixById, textoVisible, issueOrderFromDetail } from "./helpers"
import { crearOtComoJefatura, type OtCreada } from "./mantencion-ot-helpers"
import { APROBADOR, JEFE, MECANICO, NOMBRE_MECANICO, entrarPlataforma, equipoDePrueba, vigilarConsola } from "./notas-pedido-helpers"
import {
  ACEPTAR_Y_ENVIAR, ADMIN, CANTIDAD, CICLO, LIBRE_CICLO, LIBRE_PARTE, REPUESTO_CICLO, cambiarDeSesion, comprasDeNota, contarNotasConLinea,
  decisionesDeSolicitud, equipoDeCargo, escapar, esperarEstadoDeNota, eventosDeNota, movimientosDe, notaPorDescripcion, notaPorId, productoPorNumeroDeParte,
  sembrarRepuestoCiclo, stockEnFaena, type EquipoDeCargo, type NotaEnBase,
} from "./notas-pedido-ciclo-helpers"

/**
 * Ciclo de la nota de pedido de punta a punta (ADR mantención 0001, decisiones 2026-11-27 y 2026-12-02), con la interfaz real. Una
 * nota nace siempre de una OT (D35): el paso 0 crea la OT y las notas cuelgan de ella.
 *
 *   0  jefatura crea la OT de un equipo de Biodiversa y la asigna al mecánico;
 *   1  el mecánico crea la nota en `/mantencion/notas-pedido/nueva` (la OT es obligatoria; una línea del catálogo con cargo a un
 *      equipo y otra en texto libre) y un fallo de red que pierde la respuesta —el servidor ya la creó— no duplica: el reenvío
 *      con el mismo borrador devuelve la misma nota;
 *   2  jefatura la pone en espera con motivo (resolver es suyo) y quien APRUEBA (rol «aprobador_np», `mant:np:approve`) usa
 *      «Aceptar y enviar a compra» (aceptar es aprobar su compra, ADR 0001 D30/D31/D35): nace UNA solicitud de repuestos ya
 *      aprobada, de la OT y en la faena de la nota, con sus dos líneas, y esas líneas aparecen en la cola de /compras; la nota
 *      queda «En compra». La jefatura no ve ese botón;
 *   3  Compras toma la solicitud aprobada desde su cola, arma y emite la OC (catalogando la línea libre): la nota sigue «En compra»
 *      con la OC a la vista en cada línea. «Armar solicitud…» a mano (`?np=`) lo cubre `notas-pedido.spec.ts`;
 *   4  la recepción en faena de una parte → «Llegó una parte» y el stock de la faena sube; recibir más de lo comprado se rechaza;
 *   5  la recepción del resto cierra la nota sola, y el historial cuenta todas las transiciones.
 *
 * Con estado y en orden, pero autocontenida: siembra su propio repuesto (sufijo por corrida) y crea su propia OT. Usuarios de
 * `e2e/fixtures/mantencion-setup.ts` (contraseña `chome2026`). Los casos negativos y el consumo viven en
 * `notas-pedido-ciclo-negativos.spec.ts` y `notas-pedido.spec.ts`.
 *
 * Locators según «Locators in this repository» de qa/AGENTS.md: `getByRole` (ignora lo oculto) y `exact: true`.
 */

test.describe.configure({ mode: "serial" })
test.setTimeout(300_000)

test.describe("Nota de pedido · ciclo completo", () => {
  let equipo: EquipoDeCargo
  let ot: OtCreada
  /** El equipo de la OT: la línea en texto libre sin cargo propio queda cargada a él. */
  let equipoDeLaOt: Awaited<ReturnType<typeof equipoDePrueba>>
  let nota: NotaEnBase
  let requestId = ""
  let orderId = ""
  let libreProductId = ""

  const detalle = (id: string) => `/mantencion/notas-pedido/${id}`
  const lineaDe = (page: Page, texto: string) => page.getByRole("list", { name: "Líneas de la nota", exact: true }).getByRole("listitem").filter({ hasText: texto })
  const historial = (page: Page) => page.getByRole("list", { name: "Historial de la nota", exact: true }).getByRole("listitem")

  test.beforeAll(async () => {
    equipo = await equipoDeCargo()
    await sembrarRepuestoCiclo()
  })

  // ── 0 · La OT de la que cuelgan las notas ───────────────────────────────────────────────────────

  test("0 · jefatura crea la OT de un equipo de Biodiversa y la asigna al mecánico", async ({ page }) => {
    equipoDeLaOt = await equipoDePrueba()
    ot = await crearOtComoJefatura(page, { equipo: equipoDeLaOt.code, mecanico: NOMBRE_MECANICO, falla: `QA_CICLO Fuga en el circuito de aire ${CICLO}` })
  })

  // ── 1 · Alta por el mecánico, con un reenvío tras perder la respuesta ───────────────────────────

  test("1 · el mecánico crea la nota desde su OT y reenviarla tras perder la respuesta no la duplica", async ({ page }) => {
    expect(ot?.otId, "depende del paso 0").toBeTruthy()
    // Sin señal el navegador avisa de cargas que no pudo hacer (la respuesta cortada a propósito): no son de la app.
    const errores = vigilarConsola(page, { sinSenal: true })
    await entrarPlataforma(page, MECANICO)
    await page.goto("/mantencion/notas-pedido/nueva")
    await expect(page.getByRole("heading", { level: 1, name: "Nueva nota de pedido" })).toBeVisible()
    // Una sola faena en su alcance: viene elegida. La OT es obligatoria (2026-12-02): se elige entre sus órdenes abiertas.
    await expect(page.getByRole("textbox", { name: /^Faena/ })).toHaveValue(equipo.worksiteName)
    const orden = page.getByRole("combobox", { name: /^Orden de trabajo/ })
    await expect(orden).toHaveValue("")
    await orden.click()
    await orden.fill(ot.folio)
    await page.getByRole("option", { name: new RegExp(escapar(ot.folio)) }).first().click()
    await expect(orden).toHaveValue(new RegExp(escapar(ot.folio)))

    const linea = (numero: number) => page.getByRole("listitem").filter({ has: page.getByRole("heading", { name: `Repuesto ${numero}`, exact: true }) })

    // Línea 1: del catálogo, 3 unidades, con cargo al equipo.
    const uno = linea(1)
    await uno.getByRole("combobox", { name: /^Repuesto/ }).fill(REPUESTO_CICLO.name)
    await page.getByRole("option", { name: new RegExp(escapar(REPUESTO_CICLO.name)) }).first().click()
    await expect(uno.getByRole("group", { name: "Repuesto elegido" })).toContainText(REPUESTO_CICLO.name)
    await uno.getByLabel(/^Cantidad/).fill(String(CANTIDAD.catalogo))
    const cargo = uno.getByRole("combobox", { name: /^Cargo a/ })
    await cargo.click()
    await cargo.fill(equipo.code)
    await page.getByRole("option", { name: new RegExp(escapar(equipo.code)) }).first().click()
    await expect(cargo).toHaveValue(new RegExp(escapar(equipo.code)))

    // Línea 2: texto libre, 2 unidades, sin cargo.
    await page.getByRole("button", { name: "Agregar repuesto", exact: true }).click()
    const dos = linea(2)
    await dos.getByRole("combobox", { name: /^Repuesto/ }).fill(LIBRE_CICLO)
    await dos.getByLabel(/^Cantidad/).fill(String(CANTIDAD.libre))
    await dos.getByLabel(/^N° de parte/).fill(LIBRE_PARTE)
    await page.getByLabel("El equipo está detenido esperando esto").check()
    await page.getByLabel(/^Observación/).fill("QA_CICLO Pedido de reposición del taller")

    // El primer envío llega al servidor y su respuesta se pierde: la nota SE CREA pero la pantalla no se entera.
    let envios = 0
    await page.route((url) => url.pathname === "/mantencion/notas-pedido/nueva", async (route) => {
      const peticion = route.request()
      // La búsqueda del catálogo también es una Server Action de esta página: sólo el alta lleva el id de operación.
      if (peticion.method() !== "POST" || !peticion.headers()["next-action"] || !(peticion.postData() ?? "").includes("clientOpId")) return route.continue()
      envios += 1
      if (envios === 1) {
        await route.fetch()
        return route.abort("connectionreset")
      }
      return route.continue()
    })
    await page.getByRole("button", { name: "Enviar nota", exact: true }).click()
    await expect(page.getByRole("alert").filter({ hasText: "Sin conexión: no se pudo enviar" })).toBeVisible({ timeout: 30_000 })
    await expect(page.getByRole("alert").filter({ hasText: "la nota no se duplica" })).toBeVisible()
    await expect(page).toHaveURL(/\/mantencion\/notas-pedido\/nueva$/)
    // Lo escrito sigue ahí y la nota ya existe en el servidor (una sola).
    await expect(uno.getByRole("group", { name: "Repuesto elegido" })).toContainText(REPUESTO_CICLO.name)
    await expect(dos.getByRole("combobox", { name: /^Repuesto/ })).toHaveValue(LIBRE_CICLO)
    expect(await contarNotasConLinea(LIBRE_CICLO)).toBe(1)

    // El reintento usa el mismo id de operación: el servidor devuelve la misma nota y la pantalla abre su detalle.
    await page.getByRole("button", { name: "Enviar nota", exact: true }).click()
    await expect(page).toHaveURL(/\/mantencion\/notas-pedido\/(?!nueva)[^/?]+$/, { timeout: 30_000 })
    expect(envios).toBe(2)
    expect(await contarNotasConLinea(LIBRE_CICLO), "reenviar el mismo borrador no duplica la nota").toBe(1)

    const guardada = await notaPorDescripcion(LIBRE_CICLO)
    expect(guardada).not.toBeNull()
    nota = guardada!
    expect(nota).toMatchObject({ status: "enviada", workOrderId: ot.otId, worksiteId: equipo.worksiteId })
    expect(nota.code).toMatch(/^NP-\d{4}-\d{4}$/)
    expect(nota.lines.map((linea) => [linea.description, linea.quantity, linea.productId, linea.chargeVehicleId, linea.resolution])).toEqual([
      [REPUESTO_CICLO.name, CANTIDAD.catalogo, REPUESTO_CICLO.id, equipo.id, "pendiente"],
      // Sin cargo propio, la línea de una nota con OT queda cargada al equipo de la OT.
      [LIBRE_CICLO, CANTIDAD.libre, null, equipoDeLaOt.id, "pendiente"],
    ])
    expect(await eventosDeNota(nota.id)).toMatchObject([{ kind: "creada", from: null, to: "enviada" }])

    // El detalle que ve quien la pidió (sólo `view_own`): sin acciones de resolución.
    await expect(page.getByRole("heading", { level: 1, name: new RegExp(`^${nota.code}`) })).toBeVisible()
    await expect(page.getByRole("link", { name: ot.folio, exact: true }).first()).toBeVisible()
    await expect(lineaDe(page, REPUESTO_CICLO.name)).toContainText(`Cargo: ${equipo.code}`)
    await expect(lineaDe(page, LIBRE_CICLO)).toContainText("× 2")
    for (const nombre of [ACEPTAR_Y_ENVIAR, "Poner en espera", "Rechazar nota", "Anular nota", "Armar solicitud…", "Enviar esta línea a compra", "Reservar de bodega"]) {
      await expect(page.getByRole("button", { name: nombre, exact: true }), `«${nombre}» no se ofrece a quien sólo pide`).toHaveCount(0)
      await expect(page.getByRole("link", { name: nombre, exact: true })).toHaveCount(0)
    }
    expect(errores).toEqual([])
  })

  // ── 2 · Jefatura: en espera con motivo y «Aceptar y enviar a compra» ───────────────────────────

  test("2 · jefatura la pone en espera con motivo y quien aprueba la acepta: «Aceptar y enviar a compra» manda sus líneas a Compras con la solicitud ya aprobada", async ({ page }) => {
    expect(nota?.id, "depende del paso 1").toBeTruthy()
    const errores = vigilarConsola(page)
    await entrarPlataforma(page, JEFE)
    await page.goto("/mantencion/notas-pedido?estado=por_revisar")
    const fila = listRecord(page, nota.code)
    await expect(fila).toBeVisible({ timeout: 30_000 })
    await expect(fila.getByRole("link", { name: `Ver la OT ${ot.folio}`, exact: true })).toBeVisible()
    await expect(fila).toContainText("Equipo detenido")
    await fila.getByRole("link", { name: nota.code, exact: true }).click()
    await expect(page).toHaveURL(new RegExp(`${detalle(nota.id)}$`))
    // La jefatura resuelve la línea (armar la solicitud a mano, rechazarla) pero NO la aprueba: ni «Enviar esta línea a compra» ni
    // «Aceptar y enviar a compra» (2026-12-02, `mant:np:approve`). Aceptar es aprobar la compra: el botón lo dice (no hay un «Aceptar» a secas).
    await expect(lineaDe(page, REPUESTO_CICLO.name).getByRole("link", { name: "Armar solicitud…", exact: true })).toBeVisible()
    await expect(lineaDe(page, REPUESTO_CICLO.name).getByRole("button", { name: "Enviar esta línea a compra", exact: true })).toHaveCount(0)
    await expect(page.getByRole("button", { name: ACEPTAR_Y_ENVIAR, exact: true })).toHaveCount(0)
    await expect(page.getByRole("button", { name: "Aceptar", exact: true })).toHaveCount(0)
    expect(await comprasDeNota(nota.id), "antes de aceptar no hay solicitud").toEqual([])

    // En espera (desde «enviada»): el motivo es obligatorio (al menos 10 caracteres) y se muestra en la nota.
    await page.getByRole("button", { name: "Poner en espera", exact: true }).click()
    const dialogo = page.getByRole("dialog", { name: `Poner ${nota.code} en espera` })
    const confirmar = dialogo.getByRole("button", { name: "Poner en espera", exact: true })
    await expect(confirmar).toBeDisabled()
    await dialogo.getByLabel("Motivo de la espera").fill("abc")
    await expect(confirmar).toBeDisabled()
    await dialogo.getByLabel("Motivo de la espera").fill("Esperando el visto bueno del jefe de taller")
    await expect(confirmar).toBeEnabled()
    await confirmar.click()
    await expect(dialogo).toHaveCount(0, { timeout: 30_000 })
    await esperarEstadoDeNota(nota.id, "en_espera")
    await expect(page.getByText("Esta nota está en espera")).toBeVisible()
    await expect(page.getByText("Motivo: Esperando el visto bueno del jefe de taller").first()).toBeVisible()
    // En espera las líneas no se resuelven ni se envían a compra: sólo queda aceptar la nota (o rechazarla o anularla).
    await expect(page.getByRole("link", { name: "Armar solicitud…", exact: true })).toHaveCount(0)
    await expect(page.getByRole("button", { name: "Enviar esta línea a compra", exact: true })).toHaveCount(0)
    await expect(lineaDe(page, LIBRE_CICLO).getByRole("button", { name: "Rechazar esta línea", exact: true })).toHaveCount(0)
    await expect(page.getByRole("button", { name: "Poner en espera", exact: true })).toHaveCount(0)
    expect(await comprasDeNota(nota.id), "en espera no sale ninguna solicitud").toEqual([])

    // Quien aprueba (rol «aprobador_np») acepta desde la espera: sin motivo ni confirmación. Aprueba la compra en el acto.
    await cambiarDeSesion(page, APROBADOR)
    await page.goto(detalle(nota.id))
    await expect(page.getByText("Esta nota está en espera")).toBeVisible({ timeout: 30_000 })
    await page.getByRole("button", { name: ACEPTAR_Y_ENVIAR, exact: true }).click()
    // El aviso dice cuántas líneas salieron y con qué solicitud (el código lo asigna el servidor: REP-aaaa-nnnn).
    await expect(textoVisible(page, /^Aceptada\. 2 líneas a Compras \([A-Z]+-[\w-]+\)\.$/).first()).toBeVisible({ timeout: 30_000 })
    await esperarEstadoDeNota(nota.id, "en_compra")

    // Una sola solicitud de repuestos, ya APROBADA, con las dos líneas, de la OT de la nota, en la faena de la nota y con el cargo de la primera.
    const compras = await comprasDeNota(nota.id)
    expect(compras).toHaveLength(2)
    requestId = compras[0]!.requestId
    expect(new Set(compras.map((compra) => compra.requestId)).size).toBe(1)
    expect(compras.map((compra) => compra.noteItemId)).toEqual(nota.lines.map((linea) => linea.id))
    expect(compras.map((compra) => compra.status)).toEqual(["approved", "approved"])
    expect(compras[0]).toMatchObject({ requestStatus: "approved", requestType: "repuestos", urgency: "critical", worksiteId: equipo.worksiteId })
    expect(compras.every((compra) => compra.workOrderId === ot.otId), "la solicitud lleva la OT de la nota").toBe(true)
    // Con OT, el ítem de la solicitud va al equipo de la OT (el cargo propio de cada línea queda en la nota).
    expect(compras[0]).toMatchObject({ productId: REPUESTO_CICLO.id, vehicleId: equipoDeLaOt.id })
    // La decisión de jefatura reemplaza a Aprobaciones: queda a nombre de quien aceptó, con el contexto de la nota de pedido.
    expect(await decisionesDeSolicitud(requestId)).toEqual(expect.arrayContaining([
      expect.objectContaining({ type: "approve", roleContext: "mantencion_np", decidedBy: APROBADOR }),
    ]))
    // Las líneas pasaron a «en compra» y la nota ya espera lo que llegue.
    expect((await notaPorId(nota.id))!.lines.map((linea) => linea.resolution)).toEqual(["en_compra", "en_compra"])
    // La nota ya no ofrece aceptar ni comprar, y cada línea dice a qué solicitud salió. Quien aprueba no abre las solicitudes (no tiene
    // `solicitudes:view`): ve su código como texto; el enlace lo ve quien las gestiona (más abajo, la jefatura).
    await page.reload()
    await expect(page.getByText("En compra", { exact: true }).first()).toBeVisible({ timeout: 30_000 })
    await expect(page.getByRole("button", { name: ACEPTAR_Y_ENVIAR, exact: true })).toHaveCount(0)
    await expect(page.getByRole("button", { name: "Enviar esta línea a compra", exact: true })).toHaveCount(0)
    await expect(page.getByRole("link", { name: "Armar solicitud…", exact: true })).toHaveCount(0)
    await expect(lineaDe(page, LIBRE_CICLO).getByRole("list", { name: `Compras de ${LIBRE_CICLO}` })).toContainText(compras[0]!.requestCode)
    await expect(lineaDe(page, REPUESTO_CICLO.name).getByRole("list", { name: `Compras de ${REPUESTO_CICLO.name}` })).toContainText(compras[0]!.requestCode)

    // Las dos líneas caen solas en la cola «Pendientes de orden de compra» de /compras, a nombre de la solicitud aprobada.
    await cambiarDeSesion(page, ADMIN)
    await page.goto("/compras")
    await expect(page.getByRole("heading", { level: 2, name: "Pendientes de orden de compra" })).toBeVisible({ timeout: 30_000 })
    const enCola = page.getByRole("row").filter({ has: page.getByRole("link", { name: `Ver solicitud ${compras[0]!.requestCode}`, exact: true }) })
    await expect(enCola).toBeVisible({ timeout: 30_000 })
    await expect(enCola).toContainText(equipo.worksiteName)
    await expect(enCola).toContainText("Aprobada")
    await enCola.getByRole("button", { name: `Ver ítems de ${compras[0]!.requestCode}`, exact: true }).click()
    const desglose = page.locator(`#items-${requestId}`)
    await expect(desglose).toContainText(REPUESTO_CICLO.name)
    await expect(desglose).toContainText(LIBRE_CICLO)
    await expect(desglose.getByText("Aprobado · sin OC")).toHaveCount(2)
    await expect(enCola.getByRole("link", { name: "Generar OC", exact: true })).toHaveAttribute("href", `/compras/nueva?faena=${equipo.worksiteId}&solicitud=${requestId}`)

    expect((await eventosDeNota(nota.id)).map((evento) => `${evento.from ?? "·"}>${evento.to}`)).toEqual([
      "·>enviada", "enviada>en_espera", "en_espera>aceptada", "aceptada>en_compra",
    ])
    expect(errores).toEqual([])
  })

  // ── 3 · Compras: «Generar OC» desde su cola → OC emitida ────────────────────────────────────────

  test("3 · Compras genera la OC desde su cola con la solicitud ya aprobada: no hay que aprobar nada y la nota sigue «En compra»", async ({ page }) => {
    expect(requestId, "depende del paso 2").toBeTruthy()
    const errores = vigilarConsola(page)
    await entrarPlataforma(page, ADMIN)
    await page.goto("/compras")
    const compras = await comprasDeNota(nota.id)
    const enCola = page.getByRole("row").filter({ has: page.getByRole("link", { name: `Ver solicitud ${compras[0]!.requestCode}`, exact: true }) })
    await expect(enCola).toBeVisible({ timeout: 30_000 })
    await enCola.getByRole("link", { name: "Generar OC", exact: true }).click()
    await expect(page).toHaveURL(new RegExp(`/compras/nueva\\?faena=${equipo.worksiteId}&solicitud=${requestId}$`))
    await page.waitForLoadState("networkidle").catch(() => undefined)

    // Compras arma la OC —cataloga la línea libre— y la emite.
    await selectRadixById(page, "supplierId", "Proveedor E2E")
    /* El selector de ítems de la OC lista TODO lo pendiente de la faena, no sólo
     * lo de esta solicitud (`/compras/nueva`), así que «Catalogar» se repite una
     * vez por cada línea en texto libre de cualquier otra solicitud —otras specs
     * dejan las suyas—. Se ancla a la casilla de la línea de esta nota, cuyo
     * nombre lleva el texto único de la corrida, y se sube al contenedor de la
     * fila: `<input>` → `<label>` → línea. */
    const catalogar = page
      .getByRole("checkbox", { name: `Incluir ${LIBRE_CICLO}` })
      .locator("xpath=../..")
      .getByRole("button", { name: "Catalogar", exact: true })
    await expect(catalogar).toHaveCount(1)
    await catalogar.click()
    const hoja = page.getByRole("dialog", { name: "Catalogar repuesto" })
    await expect(hoja).toBeVisible()
    await hoja.getByRole("button", { name: "Crear uno nuevo", exact: true }).click()
    await expect(hoja.getByLabel("Nombre del repuesto")).toHaveValue(LIBRE_CICLO)
    if (!(await hoja.getByLabel("N° de parte").inputValue())) await hoja.getByLabel("N° de parte").fill(LIBRE_PARTE)
    await hoja.getByRole("button", { name: "Crear y vincular", exact: true }).click()
    await expect(hoja).toBeHidden({ timeout: 15_000 })
    libreProductId = await productoPorNumeroDeParte(LIBRE_PARTE)
    for (const compra of compras) {
      const precio = page.locator(`#price-${compra.id}`)
      if (!(await precio.inputValue())) await precio.fill("15000")
    }
    await page.getByRole("button", { name: /Crear OC \(2 ítems\)/ }).click()
    await expect(page.getByRole("heading", { level: 1, name: /^OC-/ })).toBeVisible({ timeout: 30_000 })
    orderId = new URL(page.url()).pathname.split("/").pop() ?? ""
    expect(orderId).not.toBe("nueva")
    await issueOrderFromDetail(page)
    await expect(page.getByText(/Pendiente de recepción/).first()).toBeVisible({ timeout: 30_000 })

    // La línea ya está en una OC: sale de la cola de Compras.
    await page.goto("/compras")
    await expect(page.getByRole("heading", { level: 2, name: "Pendientes de orden de compra" })).toBeVisible({ timeout: 30_000 })
    await expect(page.getByRole("link", { name: `Ver solicitud ${compras[0]!.requestCode}`, exact: true })).toHaveCount(0)

    // La nota sigue «En compra» (lo que se espera es la llegada), con la solicitud y la OC a la vista en cada línea.
    await esperarEstadoDeNota(nota.id, "en_compra")
    await cambiarDeSesion(page, JEFE)
    await page.goto(detalle(nota.id))
    await expect(page.getByText("En compra", { exact: true }).first()).toBeVisible()
    await expect(lineaDe(page, REPUESTO_CICLO.name).getByRole("list", { name: `Compras de ${REPUESTO_CICLO.name}` }).getByRole("link", { name: /^OC-/ })).toBeVisible()
    await expect(lineaDe(page, LIBRE_CICLO).getByRole("list", { name: `Compras de ${LIBRE_CICLO}` }).getByRole("link", { name: /^(SOL|REP)-/ })).toBeVisible()
    expect(errores).toEqual([])
  })

  // ── 4 · Recepción parcial en faena ──────────────────────────────────────────────────────────────

  test("4 · recibir más de lo comprado se rechaza; la recepción parcial en faena deja la nota «Llegó una parte» y sube el stock", async ({ page }) => {
    expect(orderId, "depende del paso 3").toBeTruthy()
    const errores = vigilarConsola(page)
    await entrarPlataforma(page, ADMIN)
    await page.goto(`/recepcion/nueva?oc=${orderId}`)
    const cantidadCatalogo = page.getByRole("spinbutton", { name: new RegExp(`^Cantidad a recibir de ${escapar(REPUESTO_CICLO.name)}( ·|$)`) })
    const cantidadLibre = page.getByRole("spinbutton", { name: new RegExp(`^Cantidad a recibir de ${escapar(LIBRE_CICLO)}( ·|$)`) })
    await expect(cantidadCatalogo).toHaveValue(String(CANTIDAD.catalogo))

    // Más de lo comprado: rechazado (la cantidad no pasa del saldo) y nada cambia.
    await cantidadCatalogo.fill(String(CANTIDAD.catalogo + 1))
    await expect(page.getByText(new RegExp(`Recibido \\+ rechazado \\+ dañado supera lo pendiente \\(${CANTIDAD.catalogo}`)).filter({ visible: true })).toBeVisible()
    await expect(page.getByRole("button", { name: receiptSubmitName("Faena") })).toBeDisabled()
    await expect(page).toHaveURL(/\/recepcion\/nueva\?oc=/)
    expect(await stockEnFaena(equipo.worksiteId, REPUESTO_CICLO.id)).toBe(0)
    expect(await movimientosDe(equipo.worksiteId, REPUESTO_CICLO.id)).toEqual([])

    // Parcial: 1 del catálogo y nada del libre.
    await cantidadCatalogo.fill("1")
    await cantidadLibre.fill("0")
    await page.getByRole("button", { name: receiptSubmitName("Faena") }).click()
    await expect(page.getByRole("heading", { name: /^REC-/ })).toBeVisible({ timeout: 30_000 })

    await esperarEstadoDeNota(nota.id, "recibida_parcial")
    expect(await stockEnFaena(equipo.worksiteId, REPUESTO_CICLO.id), "lo recibido entra al stock LIBRE de la faena").toBe(1)
    expect(await movimientosDe(equipo.worksiteId, REPUESTO_CICLO.id)).toEqual([{ type: "ingreso_oc", quantity: 1, antes: 0, despues: 1 }])
    expect(await stockEnFaena(equipo.worksiteId, libreProductId)).toBe(0)

    // Bodega lo muestra en el kárdex de la faena.
    await page.goto(`/bodega?vista=kardex&faena=${equipo.worksiteId}&q=${encodeURIComponent(REPUESTO_CICLO.name)}`)
    const ingreso = page.getByRole("row").filter({ hasText: "Ingreso OC" })
    await expect(ingreso).toHaveCount(1, { timeout: 30_000 })
    await expect(ingreso).toContainText(REPUESTO_CICLO.name)
    await expect(ingreso).toContainText("+1")

    // La nota: «Llegó una parte», con lo que llegó de la línea del catálogo.
    await page.goto(detalle(nota.id))
    await expect(page.getByText("Llegó una parte", { exact: true }).first()).toBeVisible()
    await expect(lineaDe(page, REPUESTO_CICLO.name).getByRole("list", { name: "Avance de la línea" })).toContainText(`Llegó 1/${CANTIDAD.catalogo}`)
    await expect(historial(page).filter({ hasText: "Llegó una parte" })).toHaveCount(1)
    expect(errores).toEqual([])
  })

  // ── 5 · El resto llega: cierre automático ───────────────────────────────────────────────────────

  test("5 · la recepción del resto cierra la nota sola y el historial cuenta todas las transiciones", async ({ page }) => {
    expect(orderId, "depende del paso 3").toBeTruthy()
    const errores = vigilarConsola(page)
    await entrarPlataforma(page, ADMIN)
    await page.goto(`/recepcion/nueva?oc=${orderId}`)
    const cantidadCatalogo = page.getByRole("spinbutton", { name: new RegExp(`^Cantidad a recibir de ${escapar(REPUESTO_CICLO.name)}( ·|$)`) })
    const cantidadLibre = page.getByRole("spinbutton", { name: new RegExp(`^Cantidad a recibir de ${escapar(LIBRE_CICLO)}( ·|$)`) })
    // El saldo ya viene propuesto: 2 del catálogo (3 - 1) y las 2 del libre.
    await expect(cantidadCatalogo).toHaveValue(String(CANTIDAD.catalogo - 1))
    await expect(cantidadLibre).toHaveValue(String(CANTIDAD.libre))
    await page.getByRole("button", { name: receiptSubmitName("Faena") }).click()
    await expect(page.getByRole("heading", { name: /^REC-/ })).toBeVisible({ timeout: 30_000 })

    await esperarEstadoDeNota(nota.id, "cerrada")
    expect(await stockEnFaena(equipo.worksiteId, REPUESTO_CICLO.id)).toBe(CANTIDAD.catalogo)
    expect(await stockEnFaena(equipo.worksiteId, libreProductId)).toBe(CANTIDAD.libre)
    expect((await movimientosDe(equipo.worksiteId, REPUESTO_CICLO.id)).map((movimiento) => [movimiento.type, movimiento.quantity, movimiento.despues])).toEqual([
      ["ingreso_oc", 1, 1], ["ingreso_oc", 2, 3],
    ])

    // Todas las transiciones, la última automática (sin persona).
    const eventos = await eventosDeNota(nota.id)
    expect(eventos.map((evento) => `${evento.from ?? "·"}>${evento.to}`)).toEqual([
      "·>enviada", "enviada>en_espera", "en_espera>aceptada", "aceptada>en_compra", "en_compra>recibida_parcial", "recibida_parcial>cerrada",
    ])
    expect(eventos.slice(-3).map((evento) => evento.actor !== null)).toEqual([true, true, true])
    await cambiarDeSesion(page, JEFE)
    await page.goto(detalle(nota.id))
    await expect(historial(page)).toHaveCount(6, { timeout: 30_000 })
    await expect(historial(page).first()).toContainText("Nota creada")
    await expect(historial(page).last()).toContainText("Llegó una parte")
    await expect(historial(page).last()).toContainText("Cerrada")
    await expect(historial(page).filter({ hasText: "Motivo: Esperando el visto bueno del jefe de taller" })).toHaveCount(1)
    await expect(page.getByText("Cerrada", { exact: true }).first()).toBeVisible()
    // Cerrada: ya no ofrece acciones de cabecera ni de línea.
    for (const nombre of [ACEPTAR_Y_ENVIAR, "Poner en espera", "Rechazar nota", "Anular nota"]) {
      await expect(page.getByRole("button", { name: nombre, exact: true })).toHaveCount(0)
    }
    await expect(page.getByRole("link", { name: "Armar solicitud…", exact: true })).toHaveCount(0)

    // La bandeja la pasa a «Cerradas».
    await page.goto("/mantencion/notas-pedido?estado=cerradas")
    await expect(listRecord(page, nota.code)).toBeVisible({ timeout: 30_000 })
    await page.goto("/mantencion/notas-pedido?estado=por_revisar")
    await expect(listRecord(page, nota.code)).toHaveCount(0)
    expect(errores).toEqual([])
  })
})
