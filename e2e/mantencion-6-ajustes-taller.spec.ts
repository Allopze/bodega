import { devices, expect, test, webkit, chromium, type Browser, type BrowserContext, type Page } from "@playwright/test"
import { existsSync } from "node:fs"
import { cerrarSesion } from "./helpers"
import { withSql } from "./mantencion-3-helpers"
import { abrirDatosDeLaOrden, campoLectura, definirPin, entrar, jpeg, nuevoContexto, registrarDesdeLaOt } from "./mantencion-app-helpers"
import { abrirOtEnApp, crearOtsEnContextoPropio, registrarIngresoEnApp, type OtCreada } from "./mantencion-ot-helpers"
import { ADMIN_CONTRATO, APROBADOR, JEFE, MECANICO, PIN, entrarPlataforma, equipoDePrueba, esperarEstado, notaDeLaOt, vigilarConsola } from "./notas-pedido-helpers"

/**
 * Ajustes de la reunión con el jefe de taller (2026-12-11), con estado y en orden, por la interfaz real:
 *
 *   crear OT (jefatura) → ingreso a taller (app) → nota de pedido de la OT (destino faena, con la última lectura a la vista)
 *   → insumos para el taller sin OT (destino taller) → correctiva SIN conductor y con cambio de aceite de transmisión (40 L)
 *   → historial del equipo con el cambio de aceite → «Revisar trabajos realizados» → salida → la jefatura aprueba la de taller
 *   y anula la de faena → recepción y conformidad (cierre).
 *
 * Y aparte, la salida del historial sin gestos (P0-2), en WebKit con iPhone 13 y en Chromium con Pixel 7: con el detalle
 * desplazado hasta el fondo, «‹ Historial» y «Cerrar» siguen a la vista y un toque vuelve al inicio.
 */

test.describe.configure({ mode: "serial" })
test.setTimeout(300_000)

const CORRIDA = Date.now().toString(36).toUpperCase()
const FALLA = `QA_ Caja de cambios desarmada ${CORRIDA}`
const REPUESTO_OT = `QA_ Retén de caja ${CORRIDA}`
const INSUMO_TALLER = `QA_ Disco de corte 4,5 ${CORRIDA}`
const TRABAJO = `QA_ Se reparó la caja y se rellenó con aceite nuevo ${CORRIDA}`

let equipo = { code: "", plate: "" }
let ot: OtCreada = { folio: "", otId: "" }
let telefono: BrowserContext
let app: Page
let erroresApp: string[] = []
/** La lectura con que se registró el ingreso a taller (escenario 1). */
let lecturaIngreso = 0

async function notaDeTaller(): Promise<{ id: string; code: string; destination: string; workOrderId: string | null; urgent: boolean; status: string } | null> {
  return withSql(async (sql) => {
    const [row] = await sql`
      select n.id, n.code, n.destination, n.work_order_id as "workOrderId", n.urgent, n.status
      from mant_parts_notes n join mant_parts_note_items i on i.note_id = n.id
      where i.description = ${INSUMO_TALLER} limit 1`
    return (row as { id: string; code: string; destination: string; workOrderId: string | null; urgent: boolean; status: string } | undefined) ?? null
  })
}

async function cambiosDeAceite(workOrderId: string) {
  return withSql(async (sql) => sql`
    select c.component, c.liters::float as liters, (select count(*)::int from mant_record_drivers d where d.record_id = r.id) as drivers
    from mant_record_oil_changes c join mant_records r on r.id = c.record_id
    where r.work_order_id = ${workOrderId}`)
}

test.describe("Ajustes de taller (reunión 2026-12-11)", () => {
  test.beforeAll(async ({ browser, baseURL }: { browser: Browser; baseURL?: string }) => {
    equipo = await equipoDePrueba()
    const [creada] = await crearOtsEnContextoPropio(browser, baseURL ?? "http://localhost:3100", [{ equipo: equipo.code, mecanico: "Mecánico Uno E2E", falla: FALLA }])
    if (!creada) throw new Error("No se creó la OT de la prueba")
    ot = creada
    telefono = await nuevoContexto(browser, { width: 390, height: 844 })
    app = await telefono.newPage()
    erroresApp = vigilarConsola(app)
  })
  test.afterAll(async () => { await telefono?.close() })

  test("1 · ingreso a taller y nota de pedido de la OT (destino faena) con la última lectura a la vista", async () => {
    await entrar(app, MECANICO)
    await definirPin(app, PIN)
    const lectura = await registrarIngresoEnApp(app, ot.folio)
    lecturaIngreso = lectura
    const hoja = app.getByRole("dialog", { name: ot.folio, exact: true })
    await hoja.getByRole("button", { name: "Pedir repuestos", exact: true }).click()
    const pedido = app.getByRole("dialog", { name: "Pedir repuestos", exact: true })
    // La última lectura del equipo, como en el ingreso a taller (la del ingreso es la más reciente que conoce el teléfono o una anterior).
    await expect(pedido.getByText(new RegExp(`^Lectura al ingresar a taller: ${lectura.toLocaleString("es-CL")} km`))).toBeVisible()
    await pedido.getByLabel("¿Qué repuesto necesitas?").fill(REPUESTO_OT)
    await pedido.getByRole("button", { name: "Enviar pedido", exact: true }).click()
    await expect.poll(async () => (await notaDeLaOt(ot.otId))?.code ?? "", { timeout: 60_000 }).toMatch(/^NP-\d{4}-\d{4}$/)
    expect(lectura).toBeGreaterThan(0)
    await hoja.getByRole("button", { name: "Cerrar", exact: true }).first().click()
  })

  test("2 · insumos para el taller sin OT (destino taller): folio propio y urgencia", async () => {
    await app.getByRole("button", { name: "Insumos para el taller", exact: true }).click()
    const hoja = app.getByRole("dialog", { name: "Insumos para el taller", exact: true })
    // Sin OT no hay equipo ni odómetro.
    await expect(hoja.getByText(/Última lectura/)).toHaveCount(0)
    await expect(hoja.getByText(/sin orden de trabajo/)).toBeVisible()
    await hoja.getByLabel("¿Qué repuesto necesitas?").fill(INSUMO_TALLER)
    await hoja.getByRole("switch", { name: "Es urgente" }).check()
    await hoja.getByRole("button", { name: "Enviar pedido", exact: true }).click()
    await expect.poll(async () => (await notaDeTaller())?.destination ?? "", { timeout: 60_000 }).toBe("taller")
    const nota = await notaDeTaller()
    expect(nota).toMatchObject({ destination: "taller", workOrderId: null, urgent: true })
    expect(nota?.code).toMatch(/^NP-\d{4}-\d{4}$/)
    // «Mis notas» la muestra con su folio, como pedido de taller.
    await app.getByRole("button", { name: /^Mis notas/ }).click()
    const mias = app.getByRole("dialog", { name: "Mis notas", exact: true })
    await expect(mias.getByText(nota!.code)).toBeVisible({ timeout: 60_000 })
    await expect(mias.getByText(/^Taller · /).first()).toBeVisible()
    // MEC-COR-4: mientras siga «Enviada» el pedido se anula desde aquí, con su motivo. Sólo se comprueba que lo pide y que «Conservar» lo
    // deja como estaba: los pasos que siguen usan esta nota.
    const tarjeta = mias.getByRole("region", { name: nota!.code, exact: true })
    await tarjeta.getByRole("button", { name: "Anular el pedido", exact: true }).click()
    const anular = app.getByRole("alertdialog", { name: `Anular el pedido ${nota!.code}`, exact: true })
    await anular.getByRole("button", { name: "Anular el pedido", exact: true }).click()
    await expect(anular.getByText("Cuenta por qué lo anulas (al menos 10 letras).")).toBeVisible()
    await anular.getByRole("button", { name: "Conservar el pedido", exact: true }).click()
    await expect(anular).toHaveCount(0)
    expect((await notaDeTaller())?.status).toBe("enviada")
    await mias.getByRole("button", { name: "Cerrar", exact: true }).first().click()
  })

  test("3 · correctiva sin conductor con cambio de aceite de transmisión de 40 L; queda en el historial del equipo", async () => {
    await abrirOtEnApp(app, ot.folio)
    await registrarDesdeLaOt(app, "correctiva")
    await expect(app.getByText("Paso 2 de 5")).toBeVisible()
    await expect(app.getByText(/Última lectura registrada: [\d.]+|No hay lecturas anteriores de este equipo\./)).toBeVisible()
    const registrada = app.getByText(/Última lectura registrada: [\d.]+/)
    const anterior = await registrada.count()
      ? Number(/registrada: ([\d.]+)/.exec(await registrada.innerText())?.[1]?.replace(/\./g, "") ?? "0")
      : 0
    const lecturaNueva = Math.max(anterior, lecturaIngreso) + 1
    await campoLectura(app).fill(String(lecturaNueva))
    await app.getByRole("button", { name: "Continuar", exact: true }).click()

    await app.getByRole("group", { name: "Agregar trabajo" }).getByRole("button").first().click()
    await app.getByRole("checkbox", { name: "No se usaron repuestos" }).check()
    await app.getByRole("button", { name: "Sí, se cambió", exact: true }).click()
    await app.getByRole("group", { name: "Aceites cambiados" }).getByRole("button", { name: "Transmisión" }).click()
    // Sin litros no avanza: el aviso lo dice.
    await app.getByLabel("Trabajo realizado").fill(TRABAJO)
    await app.getByRole("button", { name: "Continuar a fotos", exact: true }).click()
    await expect(app.getByText("Indica los litros de Transmisión (mayor que cero).")).toBeVisible()
    await app.getByLabel("Litros de transmisión").fill("40")
    // El conductor ya no se pide.
    await expect(app.getByLabel(/Conductores/)).toHaveCount(0)
    await app.getByRole("button", { name: "Continuar a fotos", exact: true }).click()
    await expect(app.getByText("Paso 4 de 5")).toBeVisible()
    await app.getByLabel("Agregar foto del trabajo").setInputFiles(await jpeg(app, `${equipo.code} aceite`))
    await expect(app.getByRole("img", { name: "Foto 1 del trabajo" })).toBeVisible()
    await app.getByRole("button", { name: "Revisar registro", exact: true }).click()
    await app.getByRole("button", { name: "Firmar y guardar", exact: true }).click()
    await expect(app.getByText("Ya llegó a la plataforma.")).toBeVisible({ timeout: 60_000 })
    await app.getByRole("button", { name: "Volver al inicio", exact: true }).click()

    expect(await cambiosDeAceite(ot.otId)).toEqual([{ component: "Transmisión", liters: 40, drivers: 0 }])

    // Historial del equipo: el cambio de aceite con sus litros, en la fila y como «último cambio» del componente.
    await app.getByRole("button", { name: "Historial de mantenciones", exact: true }).click()
    const buscador = app.getByRole("dialog", { name: "Historial de mantenciones", exact: true })
    await buscador.getByRole("searchbox").fill(equipo.code)
    await buscador.getByRole("group", { name: "Equipos" }).getByRole("button", { name: new RegExp(equipo.code) }).first().click()
    const historial = app.getByRole("dialog", { name: "Historial de mantenciones", exact: true })
    await expect(historial.getByText("Cambio de aceite: Transmisión 40 L").first()).toBeVisible({ timeout: 60_000 })
    await expect(historial.getByText(/Último cambio de aceite: Transmisión 40 L/)).toBeVisible()
    await historial.getByRole("button", { name: "Cerrar", exact: true }).first().click()
  })

  test("4 · «Revisar trabajos realizados» y salida de taller", async () => {
    const hoja = await abrirOtEnApp(app, ot.folio)
    await abrirDatosDeLaOrden(hoja).catch(() => undefined)
    // La ayuda en lenguaje de taller acompaña a la acción (P1-1).
    await expect(app.getByText("Marca cada trabajo como hecho o no hecho antes de registrar la salida.").first()).toBeVisible()
    await hoja.getByRole("button", { name: /^Revisar trabajos realizados/ }).click()
    // La hoja pasa a llamarse como la acción: se busca por su nuevo título.
    const revisar = app.getByRole("dialog", { name: "Revisar trabajos realizados", exact: true })
    await expect(revisar.getByText(/Marca cada trabajo como hecho \(Sí\) o no hecho \(No\)/)).toBeVisible()
    // Un trabajo agregado en el taller se marca después de guardarlo (así la plataforma ya lo conoce).
    await revisar.getByRole("textbox", { name: "Agregar ítem a «Trabajos anexos (reparación)»" }).fill("QA_ Rellenar caja con aceite nuevo")
    await revisar.getByRole("button", { name: "Agregar a «Trabajos anexos (reparación)»" }).click()
    await revisar.getByRole("button", { name: "Guardar marcas", exact: true }).click()
    const ficha = app.getByRole("dialog", { name: ot.folio, exact: true })
    await ficha.getByRole("button", { name: /^Revisar trabajos realizados \(1\)/ }).first().click({ timeout: 30_000 })
    for (const si of await revisar.getByRole("button", { name: "Sí", exact: true }).all()) await si.click()
    await revisar.getByRole("button", { name: "Guardar marcas", exact: true }).click()
    await expect(ficha.getByText("todos revisados")).toBeVisible({ timeout: 30_000 })
    await ficha.getByRole("button", { name: /^Registrar salida de taller/ }).click()
    const salida = app.getByRole("dialog")
    await salida.getByLabel(/^Diagnóstico/).fill("QA_ Caja de cambios con piñón dañado")
    await salida.getByLabel(/^Trabajo realizado/).fill("QA_ Se cambió el piñón y se rellenó la caja con 40 L de aceite")
    await salida.getByRole("button", { name: "Registrar salida y avisar", exact: true }).click()
    await esperarEstado(ot.folio, "trabajo_terminado")
    expect(erroresApp).toEqual([])
  })

  test("5 · la bandeja distingue el destino; se aprueba la de taller sin OT y se anula la de faena", async ({ page }) => {
    const errores = vigilarConsola(page)
    const taller = (await notaDeTaller())!
    await entrarPlataforma(page, APROBADOR)
    await page.goto("/mantencion/notas-pedido?destino=taller")
    await expect(page.getByRole("link", { name: new RegExp(taller.code) }).first()).toBeVisible({ timeout: 30_000 })
    await page.goto(`/mantencion/notas-pedido/${taller.id}`)
    await expect(page.getByText("Taller (insumos o stock del taller)")).toBeVisible()
    await page.getByRole("button", { name: "Aceptar y enviar a compra", exact: true }).click()
    await expect.poll(async () => withSql(async (sql) => (await sql`select status from mant_parts_notes where id = ${taller.id}`)[0]?.status), { timeout: 30_000 }).not.toBe("enviada")

    const faena = (await notaDeLaOt(ot.otId))!
    // `clearCookies()` a secas es una carrera (ver `cerrarSesion`): las precargas RSC y el `POST /api/apps/visita` de la pantalla
    // anterior siguen en vuelo y su respuesta vuelve a sembrar la sesión, así que `/login` responde 307 a `/dashboard` y el
    // formulario no aparece nunca (así falló en el CI: «waiting for getByLabel('Correo electrónico')» 15 s).
    await cerrarSesion(page)
    await entrarPlataforma(page, JEFE)
    await page.goto(`/mantencion/notas-pedido/${faena.id}`)
    await expect(page.getByText("Faena (equipo o reparación)")).toBeVisible()
    await page.getByRole("button", { name: /^Anular/ }).first().click()
    const dialogo = page.getByRole("alertdialog").or(page.getByRole("dialog"))
    await dialogo.getByLabel("Motivo de la anulación").fill("QA_ Se resolvió con stock del taller")
    await dialogo.getByRole("button", { name: /^Anular/ }).last().click()
    await expect.poll(async () => withSql(async (sql) => (await sql`select status from mant_parts_notes where id = ${faena.id}`)[0]?.status), { timeout: 30_000 }).toBe("anulada")
    expect(errores).toEqual([])
  })

  test("6 · recepción y conformidad: la OT se cierra", async ({ page }) => {
    await entrarPlataforma(page, ADMIN_CONTRATO)
    await page.goto(`/mantencion/ot/${ot.otId}`)
    await page.getByRole("button", { name: "Recibir equipo", exact: true }).click()
    await page.getByRole("dialog").getByRole("button", { name: "Recibir equipo", exact: true }).click()
    await esperarEstado(ot.folio, "recepcionada")
    await page.getByRole("button", { name: "Dar conformidad", exact: true }).click()
    await page.getByRole("dialog").getByRole("button", { name: "Dar conformidad", exact: true }).click()
    await esperarEstado(ot.folio, "cerrada")
  })
})

/** ¿Está el binario del motor en esta máquina? `executablePath()` no lo verifica. */
function motorInstalado(motor: { executablePath: () => string }): boolean {
  try { return existsSync(motor.executablePath()) } catch { return false }
}

/**
 * P0-2: en un teléfono la hoja del historial (y el detalle de un trabajo, con fotos) se desplaza; sin botón ni gesto de atrás
 * (iPhone con la app en inicio) la salida tiene que quedar a la vista. Se prueba en los motores que estén instalados.
 *
 * `playwright.config.ts` lo dice explícitamente: **el CI instala sólo chromium** (`npx playwright install-deps chromium`;
 * los proyectos móviles de allí se activan con `E2E_MOBILE_BROWSERS=1` justamente por eso). Lanzar webkit a mano sin su
 * binario no prueba nada: muere en `browserType.launch` con «Executable doesn't exist», un fallo del arnés y no de la app.
 * Por eso el escenario se genera por motor presente en la máquina —en local con webkit instalado vuelve a cubrir Safari—
 * en vez de fallar en el CI por un navegador que nadie descargó.
 */
const MOTORES_MOVILES = ([
  ["iPhone 13 · WebKit", webkit, devices["iPhone 13"]],
  ["Pixel 7 · Chromium", chromium, devices["Pixel 7"]],
] as const).filter(([, motor]) => motorInstalado(motor))

for (const [nombre, motor, dispositivo] of MOTORES_MOVILES) {
  test(`7 · ${nombre}: desde el historial se vuelve al inicio con un toque, aun con el detalle desplazado`, async ({ baseURL }) => {
    test.skip(!equipo.code, "Depende de la correctiva del escenario 3")
    const navegador = await motor.launch()
    try {
      const contexto = await navegador.newContext({ ...dispositivo, baseURL, serviceWorkers: "allow" })
      const pagina = await contexto.newPage()
      await entrar(pagina, MECANICO)
      await definirPin(pagina, PIN)
      await pagina.getByRole("button", { name: "Historial de mantenciones", exact: true }).click()
      const buscador = pagina.getByRole("dialog", { name: "Historial de mantenciones", exact: true })
      await buscador.getByRole("searchbox").fill(equipo.code)
      await buscador.getByRole("group", { name: "Equipos" }).getByRole("button", { name: new RegExp(equipo.code) }).first().click()
      const hoja = pagina.getByRole("dialog")
      await hoja.getByRole("button", { name: new RegExp(TRABAJO.slice(0, 30)) }).first().click({ timeout: 60_000 })

      // Detalle abierto y desplazado hasta el fondo: «‹ Historial» y «Cerrar» siguen dentro de la pantalla.
      await hoja.evaluate((node) => { node.scrollTop = node.scrollHeight })
      const alto = dispositivo.viewport.height
      for (const boton of [hoja.getByRole("button", { name: "Historial", exact: true }), hoja.getByRole("button", { name: "Cerrar", exact: true }).first()]) {
        await expect(boton).toBeInViewport()
        const caja = await boton.boundingBox()
        expect(caja && caja.y >= 0 && caja.y + caja.height <= alto && caja.height >= 40).toBe(true)
      }
      await hoja.getByRole("button", { name: "Historial", exact: true }).tap()
      await expect(hoja.getByRole("button", { name: "Historial", exact: true })).toHaveCount(0)
      // Lista desplazada: «Cerrar» sigue a la vista y lleva al inicio.
      await hoja.evaluate((node) => { node.scrollTop = node.scrollHeight })
      await hoja.getByRole("button", { name: "Cerrar", exact: true }).first().tap()
      await expect(pagina.getByRole("dialog")).toHaveCount(0)
      await expect(pagina.getByRole("button", { name: "Historial de mantenciones", exact: true })).toBeVisible()
      await contexto.close()
    } finally {
      await navegador.close()
    }
  })
}
