import { expect, test, type Browser, type BrowserContext, type Page } from "@playwright/test"
import { E2E_TWIN_SCHEDULE } from "./fixtures/mantencion-twin-schedule"
import { listRecord, login } from "./helpers"
import { fichaValue, fillEquipmentForm, idFromPath, withSql } from "./mantencion-3-helpers"
import { campoLectura, definirPin, entrar, jpeg, nuevoContexto, registrarDesdeLaOt, teclearPin, ultimaLectura } from "./mantencion-app-helpers"
import { abrirOtEnApp, anularOtsEnContextoPropio, botonDeOtEnApp, crearOtsEnContextoPropio, equiposKmDeBiodiversa, registrarIngresoEnApp, type OtCreada } from "./mantencion-ot-helpers"
import { ADMIN_CONTRATO, entrarPlataforma, esperarEstado } from "./notas-pedido-helpers"

/**
 * §16 E2E 1–4 · App del mecánico (`/m/mantencion`, PWA sin conexión).
 *
 * Con estado y en orden. Los escenarios 1, 2 y 4 comparten UN teléfono (mismo
 * contexto: el service worker, IndexedDB y la sesión sobreviven entre pruebas,
 * que es justamente lo que se verifica); el 3 usa una tablet aparte.
 *
 * Usuarios (contraseña `chome2026`, fixtures de `e2e/fixtures/mantencion-setup.ts`):
 * `mecanico1@e2e.chome.cl` y `mecanico2@e2e.chome.cl` (Biodiversa) y
 * `jefe.mant@e2e.chome.cl`. Tres equipos de Biodiversa en km quedan «Próximos»
 * (39.900 km → toca la de 40.000): las pruebas toman el primero de «Le toca
 * mantención» y nunca un código fijo.
 *
 * Desde 2026-12-02 la app SÓLO registra desde una OT asignada («Para registrar un trabajo necesitas una OT asignada. Pídela a tu
 * jefatura.»): no hay «Mantención preventiva/correctiva» a secas en el inicio. Por eso cada escenario parte de una OT que crea la
 * jefatura por la interfaz y de su ingreso a taller (`registrarIngresoEnApp`); el registro se abre desde la hoja de la OT. Las OT
 * de la spec: A (preventiva del primero de «Le toca mantención»), B (correctiva, la reusan los escenarios 2, 4, 5 y 8), D (la
 * segunda preventiva, escenario 7) y F (del mecánico 2, escenario 3). Sólo A y D gastan «Próximos»: queda uno para `mantencion-3a`. Al terminar se anulan, para devolver los equipos a «Operativo».
 *
 * El escenario 10 («Pauta a usar») es autocontenido: da de alta por la interfaz dos camiones de prueba (uno con «Camiones y tractos» y otro
 * con la pauta gemela del fixture, para que la gemela sea del tipo del primero), su OT y todo el ciclo hasta cerrarla; no toca las OT A, B, D
 * ni F ni los equipos «Próximos», y deja los dos camiones de baja.
 *
 * Locators según «Locators in this repository» de AGENTS.md: `getByRole` (ignora lo
 * oculto) y `exact: true` donde un rótulo es prefijo de otro.
 */

test.describe.configure({ mode: "serial" })
test.setTimeout(240_000)

const MEC1 = "mecanico1@e2e.chome.cl"
const MEC2 = "mecanico2@e2e.chome.cl"
const JEFE = "jefe.mant@e2e.chome.cl"
const NOMBRE_MEC1 = "Mecánico Uno E2E"
const NOMBRE_MEC2 = "Mecánico Dos E2E"
const PIN_MEC1 = "1111"
const PIN_MEC2 = "2222"
/** Equipo de la correctiva del escenario 2 (mecánico 1): el escenario 6 lo consulta como mecánico 2. */
let equipoCorrectivaMec1 = ""
/** Las OT de la spec (ver el encabezado) y los equipos de B, D y F; las crea el escenario 1. */
let ots = {} as { a: OtCreada; b: OtCreada; d: OtCreada; f: OtCreada }
let codigoB = ""
let codigoD = ""
/** Lo que dice la app cuando no hay una OT asignada desde la que registrar (el texto que ve el mecánico, no una constante del código). */
const MANT_SIN_OT_MESSAGE = "Para registrar un trabajo necesitas una OT asignada. Pídela a tu jefatura."
/** «Marcar todo» de la pauta: por sistema («Todo realizado en X (N)»), lo que falta, o la lista plana de un solo sistema (SIM-APP-1). */
const TODO_REALIZADO = /^(Todo realizado en|Marcar los \d+ (que faltan|ítems)|Marcar el (que falta|ítem))/
/** Escenario 10: la pauta propia del camión de prueba (la sugerida), la gemela del fixture que elige el mecánico y lo que la OT le pide. */
const PAUTA_PROPIA = "Camiones y tractos"
const PAUTA_GEMELA = E2E_TWIN_SCHEDULE.name
const ITEM_OT_PAUTA = "QA_ Mantención con la pauta elegida"
const CAMBIOS_EXPECTED = /ERR_INTERNET_DISCONNECTED|Failed to load resource|net::ERR_/

/** Errores de consola y de página (§16: la consola de las E2E no debe traer errores). Sin señal el navegador avisa de las cargas que no pudo hacer: no son de la app. */
function vigilarConsola(page: Page): string[] {
  const errores: string[] = []
  page.on("console", (mensaje) => {
    if (mensaje.type() === "error" && !CAMBIOS_EXPECTED.test(mensaje.text()) && !/favicon/i.test(mensaje.text())) errores.push(mensaje.text())
  })
  page.on("pageerror", (error) => errores.push(error.message))
  return errores
}

/** El service worker tiene que haber guardado la app y sus archivos ANTES de cortar la señal. */
async function esperarSwListo(page: Page) {
  // Se pregunta por el registro y no por `controller`: si la app se abre por navegación del lado
  // del cliente desde fuera de su alcance, el documento no queda controlado hasta la próxima
  // carga. Lo que importa para abrir sin señal es que el worker esté activo y los cachés llenos.
  await expect.poll(() => page.evaluate(async () => {
    const registro = await navigator.serviceWorker.getRegistration("/m/mantencion")
    return Boolean(registro?.active?.state === "activated")
  }), { timeout: 30_000 }).toBe(true)
  const tamano = (nombre: string) => page.evaluate(async (cache) => (await (await caches.open(cache)).keys()).length, nombre)
  await expect.poll(() => tamano("mant-shell-v2"), { timeout: 30_000 }).toBeGreaterThan(0)
  await expect.poll(() => tamano("mant-static-v2"), { timeout: 30_000 }).toBeGreaterThan(0)
}

/**
 * Correctiva completa desde una OT abierta (en taller): abre su hoja, «Registrar correctiva», lectura, trabajo, fotos y firma. Con
 * `fotos` 1–3. El equipo es el de la OT (sin paso «Equipo») y la OT lleva el taller (un chip con su folio en vez de «¿sigue en
 * taller?»). Deja la pantalla en «Registro guardado».
 */
async function registrarCorrectivaDesdeOt(page: Page, opciones: { folio: string; descripcion: string; fotos?: number; sumarLectura?: number }): Promise<void> {
  await abrirOtEnApp(page, opciones.folio)
  await registrarDesdeLaOt(page, "correctiva")
  await expect(page.getByText("Paso 1 de 4")).toBeVisible()
  await expect(page.getByRole("button", { name: /^Cambiar equipo/ })).toHaveCount(0)

  // Un equipo sin lecturas previas (el ingreso a taller de la OT dejó la suya, 40.005 si no había otra) no dice «Última lectura».
  await expect(page.getByText(/Última lectura registrada: [\d.]+|No hay lecturas anteriores de este equipo\./)).toBeVisible()
  const ultima = await page.getByText(/Última lectura registrada: [\d.]+/).count() ? await ultimaLectura(page) : 40_000
  await campoLectura(page).fill(String(ultima + (opciones.sumarLectura ?? 50)))
  await page.getByRole("button", { name: "Continuar", exact: true }).click()

  // Un trabajo del primer tipo del catálogo: sus horas (por defecto 1 h) y «No se usaron repuestos» van dentro de su tarjeta.
  await page.getByRole("group", { name: "Agregar trabajo" }).getByRole("button").first().click()
  await expect(page.getByText(/^Total: /)).toBeVisible()
  await page.getByRole("button", { name: "No se cambió aceite", exact: true }).click()
  await page.getByLabel("Trabajo realizado").fill(opciones.descripcion)
  await page.getByRole("checkbox", { name: "No se usaron repuestos" }).check()
  // El conductor ya no se pide (2026-12-11).
  await expect(page.getByLabel(/Conductores de las últimas 24 h/)).toHaveCount(0)
  // Con una OT, ella lleva el taller: un chip con su folio reemplaza a «¿sigue en taller?».
  await expect(page.getByRole("group", { name: "Orden de trabajo" }).getByText(opciones.folio)).toBeVisible()
  await expect(page.getByText("¿El equipo sigue en taller?")).toHaveCount(0)
  await page.getByRole("button", { name: "Continuar a fotos", exact: true }).click()

  // Las fotos tienen su propio paso (3/4), a todo el ancho como las de la preventiva.
  await expect(page.getByText("Paso 3 de 4")).toBeVisible()
  const cantidad = opciones.fotos ?? 1
  for (let n = 1; n <= cantidad; n++) {
    await page.getByLabel("Agregar foto del trabajo").setInputFiles(await jpeg(page, `${opciones.folio} foto ${n}`))
    await expect(page.getByRole("img", { name: `Foto ${n} del trabajo` })).toBeVisible()
  }
  await page.getByRole("button", { name: "Revisar registro", exact: true }).click()
  await page.getByRole("button", { name: "Firmar y guardar", exact: true }).click()
  await expect(page.getByRole("heading", { name: "Registro guardado" })).toBeVisible()
}

/**
 * El inicio de la app: con OT abiertas asignadas ese es el trabajo del día («Órdenes de trabajo») y no se ofrece «Nuevo registro»; sin
 * ellas, «Nuevo registro» dice cómo conseguir una OT. Se reconoce por cualquiera de las dos secciones.
 */
const inicio = (page: Page) => page.getByRole("region", { name: "Nuevo registro" }).or(page.getByRole("region", { name: "Órdenes de trabajo" }))

const resumen = (page: Page) => page.getByRole("region", { name: "Mis últimos registros" })

test.describe("App del mecánico", () => {
  let telefono: BrowserContext
  let pagina: Page
  let errores: string[]
  let codigoPreventiva = ""
  let folioPreventiva = ""
  const respuestasRegistro: Array<{ id: string; estado: number }> = []

  test.beforeAll(async ({ browser }) => {
    telefono = await nuevoContexto(browser, { width: 390, height: 844 })
    pagina = await telefono.newPage()
    errores = vigilarConsola(pagina)
    pagina.on("response", async (respuesta) => {
      if (!/\/api\/mantencion\/sync\/registros$/.test(respuesta.url()) || respuesta.request().method() !== "POST") return
      const id = (respuesta.request().postDataJSON() as { id?: string } | null)?.id ?? ""
      respuestasRegistro.push({ id, estado: respuesta.status() })
    })
  })
  test.afterAll(async () => { await telefono.close() })

  test("0 · la app es aparte: sin sesión abre su propio login, no el de la plataforma", async () => {
    await pagina.goto("/m/mantencion")
    await expect(pagina).toHaveURL(/\/m\/mantencion\/entrar/)
    await expect(pagina.getByRole("heading", { name: "Entrar", level: 1 })).toBeVisible()
    await expect(pagina.getByRole("heading", { name: /Iniciar sesión/ })).toHaveCount(0)
    // El manifest de la app (no el de la plataforma) es el que el teléfono instala.
    await expect(pagina.locator('link[rel="manifest"]')).toHaveAttribute("href", "/mant-manifest.json")

    // Si el navegador la ofrece como instalable (Chrome en Android), la app invita a instalarla y
    // el botón abre el diálogo nativo. El evento se simula: Playwright no lo emite solo.
    await pagina.evaluate(() => {
      const evento = Object.assign(new Event("beforeinstallprompt", { cancelable: true }), {
        prompt: async () => { (window as unknown as { __instalada?: boolean }).__instalada = true },
        userChoice: Promise.resolve({ outcome: "accepted" }),
      })
      window.dispatchEvent(evento)
    })
    const invitacion = pagina.getByRole("region", { name: "Instala la app en este teléfono" })
    await expect(invitacion).toBeVisible()
    await invitacion.getByRole("button", { name: "Instalar", exact: true }).click()
    await expect.poll(() => pagina.evaluate(() => (window as unknown as { __instalada?: boolean }).__instalada === true)).toBe(true)
    await expect(invitacion).toHaveCount(0)
  })

  test("0b · en iPhone, abierta en Safari, la app muestra cómo agregarla a inicio", async ({ browser }) => {
    const iphone = await browser.newContext({
      baseURL: test.info().project.use.baseURL ?? "http://localhost:3100",
      viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true,
      userAgent: "Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1",
    })
    try {
      const telefonoIos = await iphone.newPage()
      await telefonoIos.goto("/m/mantencion")
      const pasos = telefonoIos.getByRole("region", { name: "Instala la app en este teléfono" })
      await expect(pasos).toBeVisible()
      await pasos.getByRole("button", { name: "Cómo instalarla", exact: true }).click()
      await expect(pasos.getByText("Agregar a inicio")).toBeVisible()
      await pasos.getByRole("button", { name: "Ahora no", exact: true }).click()
      await expect(pasos).toHaveCount(0)
    } finally {
      await iphone.close()
    }
  })

  test("1 · sin OT no hay registro; con la OT de la jefatura y su ingreso, desde «Le toca mantención»: «Todo realizado» por sistema (o la lista plana), una excepción con motivo, «Cambiar», firmar y folio", async ({ browser }) => {
    await entrar(pagina, MEC1)
    await definirPin(pagina, PIN_MEC1)
    await esperarSwListo(pagina)

    const toca = pagina.getByRole("region", { name: "Le toca mantención" })
    const primero = toca.getByRole("button").first()
    await expect(primero).toBeVisible({ timeout: 30_000 })
    codigoPreventiva = ((await primero.innerText()).split("\n")[0] ?? "").split(" · ")[0] ?? ""
    expect(codigoPreventiva).not.toBe("")

    // Sin una OT abierta del equipo la app no abre un registro: ya no hay «Mantención preventiva/correctiva» a secas en el inicio y
    // tocar el equipo que toca dice qué hacer (Trinorma 2026-12).
    await expect(pagina.getByRole("button", { name: /^Mantención (preventiva|correctiva)/ })).toHaveCount(0)
    await expect(pagina.getByRole("region", { name: "Nuevo registro" })).toContainText(MANT_SIN_OT_MESSAGE)
    // MEC-OT-REQ (M19): el aviso ya no es un callejón: trae «Avisar a mi jefatura», que pide la OT desde el teléfono. Se abre la hoja y se
    // prueba que no deja enviar sin equipo (no se envía ningún pedido: la spec no deja OT «por asignar» que ensucien las demás).
    await pagina.getByRole("region", { name: "Nuevo registro" }).getByRole("button", { name: "Avisar a mi jefatura", exact: true }).click()
    const pedirOt = pagina.getByRole("dialog", { name: "Avisar a mi jefatura", exact: true })
    await expect(pedirOt).toBeVisible()
    await pedirOt.getByRole("button", { name: "Avisar a mi jefatura", exact: true }).click()
    await expect(pedirOt.getByText("Elige el equipo.")).toBeVisible()
    await pedirOt.getByRole("button", { name: "Cerrar", exact: true }).click()
    await expect(pedirOt).toHaveCount(0)
    await primero.click()
    await expect(pagina.getByRole("button", { name: MANT_SIN_OT_MESSAGE, exact: true })).toBeVisible()
    await expect(pagina.getByText(/^Paso \d+ de \d+/)).toHaveCount(0)

    // La jefatura crea las OT de la spec (por la interfaz): A es la preventiva del primero que toca y D la de otro «Próximo». El tercer
    // «Próximo» NO se toca: `mantencion-3a-equipos` filtra por «Próxima» y necesita al menos un equipo así. B (correctiva, con un salto
    // de lectura de 363.000 km que lo deja «Vencida») y F (del mecánico 2) usan los dos últimos equipos km de la faena, que ninguna spec
    // de la app ni de Mantención siembra aparte.
    const baseURL = test.info().project.use.baseURL ?? "http://localhost:3100"
    const codigos = await equiposKmDeBiodiversa()
    const otros = codigos.slice(0, 3).filter((codigo) => codigo !== codigoPreventiva)
    expect(otros, "los tres «Próximos» incluyen al primero que toca").toHaveLength(2)
    expect(codigos.length, "Biodiversa tiene ocho equipos km").toBeGreaterThanOrEqual(8)
    codigoD = otros[0]!
    codigoB = codigos[6]!
    const creadas = await crearOtsEnContextoPropio(browser, baseURL, [
      { equipo: codigoPreventiva, mecanico: NOMBRE_MEC1, falla: "", pide: "Mantención", mantencion: "QA_ Mantención programada A" },
      { equipo: codigoB, mecanico: NOMBRE_MEC1, falla: "QA_ Fuga de aceite en la manguera B" },
      { equipo: codigoD, mecanico: NOMBRE_MEC1, falla: "", pide: "Mantención", mantencion: "QA_ Mantención programada D" },
      { equipo: codigos[7]!, mecanico: NOMBRE_MEC2, falla: "QA_ Ruido en el eje F" },
    ])
    ots = { a: creadas[0]!, b: creadas[1]!, d: creadas[2]!, f: creadas[3]! }
    const { a } = ots

    // El teléfono la trae al actualizar, y «Le toca mantención» abre la OT del equipo (no un registro suelto).
    await pagina.getByRole("button", { name: "Actualizar", exact: true }).click()
    await botonDeOtEnApp(pagina, a.folio)
    await toca.getByRole("button", { name: new RegExp(`^${codigoPreventiva}`) }).first().click()
    const hojaDeLaOt = pagina.getByRole("dialog", { name: a.folio, exact: true })
    await expect(hojaDeLaOt).toBeVisible()
    await hojaDeLaOt.getByRole("button", { name: "Cerrar", exact: true }).click()
    await expect(hojaDeLaOt).toHaveCount(0)

    // Ingreso a taller y, desde la hoja, «Registrar preventiva»: entra directo a la lectura (paso 1) con el equipo de la OT.
    await registrarIngresoEnApp(pagina, a.folio)
    await registrarDesdeLaOt(pagina, "preventiva")
    await expect(pagina.getByText("Paso 1 de 4")).toBeVisible()
    await expect(pagina.getByRole("button", { name: /^Cambiar equipo/ })).toHaveCount(0)
    const ultima = await ultimaLectura(pagina)
    await campoLectura(pagina).fill(String(ultima + 105))
    // UI-PAN-6: la pendiente se hace siempre. El equipo tiene hecha la de 30.000 (declarada), así que toca la de 40.000, y a unos 40.010 va a tiempo.
    // Una línea con lo que toca y los ítems; «a tiempo» va tras «Ver detalle» (crítica 2026-12-01, R3).
    await expect(pagina.getByTestId("hito-titular")).toHaveText(/^Toca la de 40\.000 km · \d+ ítems$/)
    await pagina.getByRole("button", { name: "Ver detalle", exact: true }).click()
    await expect(pagina.getByText("Va a tiempo.", { exact: true })).toBeVisible()
    await expect(pagina.getByRole("button", { name: "Elegir otra", exact: true })).toHaveCount(0)
    await pagina.getByRole("button", { name: "Ver pauta", exact: true }).click()

    // Pauta: «Todo realizado» abre el siguiente sistema (SIM-APP-1: ya no hay «Listo · seguir»); con un solo sistema la lista va plana.
    // «Continuar» no se bloquea: con ítems sin marcar valida al tocarlo, dice cuántos faltan y se queda en la pauta.
    await pagina.getByRole("button", { name: "Continuar a fotos", exact: true }).click()
    await expect(pagina.getByRole("alert").filter({ hasText: /^Faltan \d+ ítems por marcar\.$/ })).toBeVisible()
    await expect(pagina.getByText("Paso 2 de 4")).toBeVisible()
    for (let vuelta = 0; vuelta < 12; vuelta++) {
      const todo = pagina.getByRole("button", { name: TODO_REALIZADO })
      if (!(await todo.count())) break
      await todo.first().click()
    }
    await expect(pagina.getByText("Pauta completa.")).toBeVisible()
    await expect(pagina.getByRole("button", { name: /^Listo · / })).toHaveCount(0)
    // Corregir una excepción con motivo: la pauta deja de estar completa hasta que se explica. Con varios sistemas el primero quedó
    // cerrado al abrirse el siguiente: se abre a mano desde su cabecera (con un solo sistema la lista va plana y no hay cabecera).
    const cabecera = pagina.locator(".grph").first()
    if (await cabecera.count() && (await cabecera.getAttribute("aria-expanded")) !== "true") await cabecera.click()
    await pagina.locator(".tri").first().getByRole("button", { name: "No realizado", exact: true }).click()
    await expect(pagina.getByText(/^Falta el motivo de 1 ítem no realizado\.$/)).toBeVisible()
    await pagina.getByRole("button", { name: "Falta repuesto", exact: true }).click()
    await expect(pagina.getByText("Pauta completa.")).toBeVisible()
    await pagina.getByRole("button", { name: "Continuar a fotos", exact: true }).click()

    await pagina.getByLabel("Tomar foto de Filtros usados").setInputFiles(await jpeg(pagina, "Filtros"))
    await expect(pagina.getByRole("img", { name: "Foto: Filtros usados" })).toBeVisible()
    await pagina.getByLabel("Tomar foto de Sticker de mantención realizada").setInputFiles(await jpeg(pagina, "Sticker"))
    await expect(pagina.getByRole("img", { name: "Foto: Sticker de mantención realizada" })).toBeVisible()
    // Las notas son obligatorias: «Revisar registro» valida al tocarlo y «Sin novedad» las llena de un toque.
    await pagina.getByRole("button", { name: "Revisar registro", exact: true }).click()
    await expect(pagina.getByText("Escribe tus notas, o toca «Sin novedad» si no hay nada que anotar.")).toBeVisible()
    await pagina.getByRole("button", { name: "Sin novedad", exact: true }).click()
    await expect(pagina.getByLabel(/^Notas/)).toHaveValue("Sin novedad")
    await pagina.getByRole("button", { name: "Revisar registro", exact: true }).click()

    // «Cambiar» lleva al paso y vuelve DIRECTO a Revisar.
    await expect(pagina.getByText(`Firmas como ${NOMBRE_MEC1}.`)).toBeVisible()
    await pagina.getByRole("button", { name: "Cambiar fotos y notas", exact: true }).click()
    await expect(pagina.getByText("Paso 3 de 4")).toBeVisible()
    await pagina.getByLabel(/^Notas/).fill("Sin novedad. Se cambió el sticker.")
    await pagina.getByRole("button", { name: "Volver a revisar", exact: true }).click()
    await expect(pagina.getByRole("button", { name: "Firmar y guardar", exact: true })).toBeVisible()
    await expect(pagina.getByText("Sin novedad. Se cambió el sticker.")).toBeVisible()

    await pagina.getByRole("button", { name: "Firmar y guardar", exact: true }).click()
    await expect(pagina.getByRole("heading", { name: "Registro guardado" })).toBeVisible()
    await expect(pagina.getByText("Ya llegó a la plataforma.")).toBeVisible({ timeout: 60_000 })
    await expect(pagina.getByText(`Quedó enlazado a ${a.folio}.`)).toBeVisible()
    const linea = await pagina.getByText(new RegExp(`^MP-BIO-\\d{4} · ${codigoPreventiva}$`)).innerText()
    folioPreventiva = linea.split(" · ")[0] ?? ""
    expect(folioPreventiva).toMatch(/^MP-BIO-\d{4}$/)

    await pagina.getByRole("button", { name: "Volver al inicio", exact: true }).click()
    await expect(resumen(pagina).getByText(folioPreventiva)).toBeVisible()
    expect(errores).toEqual([])
  })

  test("2 · sin conexión: correctiva de la OT con 3 fotos; recargar; al volver la señal se sincroniza sin duplicados", async () => {
    expect(ots.b, "depende del escenario 1").toBeTruthy()
    // El ingreso a taller se registra con señal; después se corta la señal para el registro.
    await registrarIngresoEnApp(pagina, ots.b.folio)
    await pagina.getByRole("dialog", { name: ots.b.folio, exact: true }).getByRole("button", { name: "Cerrar", exact: true }).click()
    await pagina.getByRole("button", { name: "Actualizar", exact: true }).click().catch(() => {})
    await esperarSwListo(pagina)
    await telefono.setOffline(true)

    await registrarCorrectivaDesdeOt(pagina, { folio: ots.b.folio, descripcion: "QA_ Cambio de manguera sin señal", fotos: 3 })
    equipoCorrectivaMec1 = codigoB
    await expect(pagina.getByText("Folio pendiente · " + codigoB)).toBeVisible()
    await expect(pagina.getByText(/Guardado en el teléfono\. Se envía solo cuando haya señal/)).toBeVisible()
    await pagina.getByRole("button", { name: "Volver al inicio", exact: true }).click()

    // La OT muestra el trabajo registrado aunque aún no llegó al servidor.
    const hojaOt = await abrirOtEnApp(pagina, ots.b.folio)
    await expect(hojaOt.getByText(/Correctiva · Folio pendiente/)).toBeVisible()
    await hojaOt.getByRole("button", { name: "Cerrar", exact: true }).click()

    // Recargar sin señal: la app abre desde el caché y no se perdió nada.
    await pagina.reload()
    await expect(pagina.getByRole("heading", { name: /^(Buenos días|Buenas tardes|Buenas noches), / })).toBeVisible({ timeout: 30_000 })
    await expect(resumen(pagina).getByText("Folio pendiente")).toBeVisible()
    // Pendiente de envío se dice «Por enviar» en toda la app (UI-APP-5; antes «En el teléfono»).
    await expect(resumen(pagina).getByText("Por enviar", { exact: true })).toBeVisible()
    await expect(pagina.getByText(/Sin señal · 1 registro guardado|Sin señal · 2 registros guardados/)).toBeVisible()

    // Vuelve la señal: se envía solo, una sola vez.
    await telefono.setOffline(false)
    await expect(resumen(pagina).getByText(/MC-BIO-\d{4}/)).toBeVisible({ timeout: 90_000 })
    await expect(resumen(pagina).getByText("Folio pendiente")).toHaveCount(0)
    await expect(pagina.getByText(/Sin señal/)).toHaveCount(0)
    await pagina.reload()
    await expect(resumen(pagina).getByText(/MC-BIO-\d{4}/)).toHaveCount(1)
    const enviados = respuestasRegistro.filter((respuesta) => respuesta.estado === 200)
    const ids = enviados.map((respuesta) => respuesta.id)
    expect(new Set(ids).size).toBe(ids.length)
    expect(errores).toEqual([])
  })

  test("4 · salto de lectura: pide confirmar con la pregunta, y la jefatura lo ve como alerta", async ({ browser }) => {
    expect(ots.b, "depende del escenario 1").toBeTruthy()
    // Otro registro de la misma OT (ya en taller): «Registrar correctiva» sigue en «Más acciones» de su hoja.
    await abrirOtEnApp(pagina, ots.b.folio)
    await registrarDesdeLaOt(pagina, "correctiva")
    await expect(pagina.getByText("Paso 1 de 4")).toBeVisible()
    const ultima = await ultimaLectura(pagina)
    await campoLectura(pagina).fill(String(ultima + 363_000))

    // La pregunta sale bajo el campo al teclear (crítica 2026-12-01, R4), sin tocar «Continuar».
    const pregunta = "Son 363.000 km más que la última vez. ¿Está bien?"
    await expect(pagina.getByRole("status").filter({ hasText: pregunta })).toBeVisible()
    // La guarda sigue: sin responder no avanza, y la pregunta pasa a alerta.
    await pagina.getByRole("button", { name: "Continuar", exact: true }).click()
    const aviso = pagina.getByRole("alert").filter({ hasText: pregunta })
    await expect(aviso).toBeVisible()
    await expect(pagina.getByText("Paso 1 de 4")).toBeVisible() // no avanzó sin confirmar
    await aviso.getByRole("button", { name: "Sí, está bien", exact: true }).click()
    await expect(pagina.getByText("Lectura confirmada.", { exact: true })).toBeVisible()
    // Respondida, un solo toque avanza.
    await pagina.getByRole("button", { name: "Continuar", exact: true }).click()
    await expect(pagina.getByText("Paso 2 de 4")).toBeVisible()

    // Mismo orden que `registrarCorrectivaDesdeOt`: trabajos con sus repuestos; la OT lleva el taller; después, las fotos en su paso.
    await pagina.getByRole("group", { name: "Agregar trabajo" }).getByRole("button").first().click()
    await pagina.getByRole("button", { name: "No se cambió aceite", exact: true }).click()
    await pagina.getByLabel("Trabajo realizado").fill("QA_ Lectura con salto confirmado")
    await pagina.getByRole("checkbox", { name: "No se usaron repuestos" }).check()
    await pagina.getByRole("button", { name: "Continuar a fotos", exact: true }).click()
    await pagina.getByLabel("Agregar foto del trabajo").setInputFiles(await jpeg(pagina, `${codigoB} salto`))
    await expect(pagina.getByRole("img", { name: "Foto 1 del trabajo" })).toBeVisible()
    await pagina.getByRole("button", { name: "Revisar registro", exact: true }).click()
    await pagina.getByRole("button", { name: "Firmar y guardar", exact: true }).click()
    await expect(pagina.getByText("Ya llegó a la plataforma.")).toBeVisible({ timeout: 60_000 })
    const folio = ((await pagina.getByText(/^MC-BIO-\d{4} · /).innerText()).split(" · ")[0]) ?? ""

    // Jefatura: el registro llega con la alerta de salto de lectura (el servidor la recalcula).
    const jefatura = await nuevoContexto(browser, { width: 1366, height: 900 })
    try {
      const paginaJefe = await jefatura.newPage()
      await entrar(paginaJefe, JEFE).catch(async () => {
        // El login de jefatura vuelve a la app (callbackUrl): basta con que haya sesión.
      })
      await paginaJefe.goto("/mantencion/registros")
      await expect(listRecord(paginaJefe, folio).first()).toBeVisible({ timeout: 30_000 })
      await listRecord(paginaJefe, folio).first().getByRole("link", { name: folio }).click()
      await expect(paginaJefe.getByText(/salto de lectura/i).first()).toBeVisible()
    } finally {
      await jefatura.close()
    }
    expect(errores).toEqual([])
  })

  test("7 · la pendiente se hace siempre: la app dice qué toca sin ofrecer otro intervalo, y una preventiva firmada sin señal llega al volver, una sola vez", async () => {
    expect(ots.d, "depende del escenario 1").toBeTruthy()
    await pagina.getByRole("button", { name: "Volver al inicio", exact: true }).click().catch(() => {})
    // La segunda preventiva es de la OT D (otro «Próximo»): ingreso con señal y registro desde su hoja.
    await registrarIngresoEnApp(pagina, ots.d.folio)
    await registrarDesdeLaOt(pagina, "preventiva")
    await expect(pagina.getByText("Paso 1 de 4")).toBeVisible()
    const ultima = await ultimaLectura(pagina)
    await campoLectura(pagina).fill(String(ultima + 600))

    // Lo que toca sale de lo que ya se hizo, no de la lectura: «Toca la de X km» y qué tan atrasada o adelantada va. El mecánico no elige otro intervalo
    // ni salta a la que sigue (eso es de jefatura): sin «Elegir otra», sin «Hacer la de … en su lugar» y sin los chips de mantenciones.
    await expect(pagina.getByTestId("hito-titular")).toHaveText(/^Toca la de [\d.]+ km/)
    await expect(pagina.getByRole("button", { name: "Elegir otra", exact: true })).toHaveCount(0)
    await expect(pagina.getByRole("button", { name: /^Hacer la de / })).toHaveCount(0)
    await expect(pagina.getByRole("group", { name: "Mantención a usar" })).toHaveCount(0)
    await pagina.getByRole("button", { name: "Ver pauta", exact: true }).click()

    for (let vuelta = 0; vuelta < 12; vuelta++) {
      const todo = pagina.getByRole("button", { name: TODO_REALIZADO })
      if (!(await todo.count())) break
      await todo.first().click()
    }
    await expect(pagina.getByText("Pauta completa.")).toBeVisible()
    await pagina.getByRole("button", { name: "Continuar a fotos", exact: true }).click()
    await pagina.getByLabel("Tomar foto de Filtros usados").setInputFiles(await jpeg(pagina, "Filtros"))
    await expect(pagina.getByRole("img", { name: "Foto: Filtros usados" })).toBeVisible()
    await pagina.getByLabel("Tomar foto de Sticker de mantención realizada").setInputFiles(await jpeg(pagina, "Sticker"))
    await expect(pagina.getByRole("img", { name: "Foto: Sticker de mantención realizada" })).toBeVisible()
    await pagina.getByRole("button", { name: "Sin novedad", exact: true }).click()
    await pagina.getByRole("button", { name: "Revisar registro", exact: true }).click()

    // Se firma SIN señal: queda en el teléfono con el hito que vio el mecánico y se envía solo al volver la señal.
    await telefono.setOffline(true)
    await pagina.getByRole("button", { name: "Firmar y guardar", exact: true }).click()
    await expect(pagina.getByText("Folio pendiente · " + codigoD)).toBeVisible()
    await telefono.setOffline(false)
    await expect(pagina.getByText("Ya llegó a la plataforma.")).toBeVisible({ timeout: 90_000 })
    const enviados = respuestasRegistro.filter((respuesta) => respuesta.estado === 200)
    const ids = enviados.map((respuesta) => respuesta.id)
    expect(new Set(ids).size).toBe(ids.length)
    expect(errores).toEqual([])
  })
})

test.describe("Historial de mantenciones del equipo", () => {
  test("6 · otro mecánico ve el historial del equipo y el detalle con fotos; sin señal sigue viéndolo", async ({ browser }) => {
    test.skip(!equipoCorrectivaMec1, "Depende de la correctiva del escenario 2")
    const telefono = await nuevoContexto(browser, { width: 390, height: 844 })
    const pagina = await telefono.newPage()
    const errores = vigilarConsola(pagina)
    try {
      await entrar(pagina, MEC2)
      await definirPin(pagina, PIN_MEC2)
      await esperarSwListo(pagina)

      const abrirHistorial = async () => {
        await pagina.getByRole("button", { name: "Historial de mantenciones", exact: true }).click()
        const buscador = pagina.getByRole("dialog", { name: "Historial de mantenciones", exact: true })
        await buscador.getByRole("searchbox").fill(equipoCorrectivaMec1)
        await buscador.getByRole("group", { name: "Equipos" }).getByRole("button", { name: new RegExp(equipoCorrectivaMec1) }).first().click()
        return pagina.getByRole("dialog", { name: "Historial de mantenciones", exact: true })
      }

      // Con señal: el trabajo de OTRO mecánico aparece, con su autor.
      const hoja = await abrirHistorial()
      const fila = hoja.getByRole("button", { name: /QA_ Cambio de manguera sin señal/ })
      await expect(fila).toBeVisible({ timeout: 30_000 })
      await expect(fila).toContainText(NOMBRE_MEC1)
      await fila.click()
      const detalle = pagina.getByRole("dialog", { name: /^MC-BIO-\d{4}$/ })
      await expect(detalle.getByText(NOMBRE_MEC1)).toBeVisible()
      await expect(detalle.getByRole("region", { name: "Fotos del registro" }).getByRole("img")).toHaveCount(3, { timeout: 30_000 })
      // La hoja de sólo lectura tiene un solo «Cerrar»: el de la cabecera (SIM-APP-9).
      await detalle.getByRole("button", { name: "Cerrar", exact: true }).click()

      // Sin señal y tras recargar: el historial y las fotos ya vistas siguen en el teléfono.
      await telefono.setOffline(true)
      await pagina.reload()
      await expect(pagina.getByRole("heading", { name: /^(Buenos días|Buenas tardes|Buenas noches), / })).toBeVisible({ timeout: 30_000 })
      const hojaSinSenal = await abrirHistorial()
      await hojaSinSenal.getByRole("button", { name: /QA_ Cambio de manguera sin señal/ }).click()
      await expect(pagina.getByRole("dialog", { name: /^MC-BIO-\d{4}$/ }).getByRole("region", { name: "Fotos del registro" }).getByRole("img")).toHaveCount(3)
      await telefono.setOffline(false)
      expect(errores).toEqual([])
    } finally {
      await telefono.close()
    }
  })
})

test.describe("Salir de un registro", () => {
  test.describe.configure({ mode: "serial" })

  test("5 · salir guarda el avance (sobrevive a recargar) y descartar es una acción aparte", async ({ browser }) => {
    expect(ots.b, "depende del escenario 1").toBeTruthy()
    const telefono = await nuevoContexto(browser, { width: 390, height: 844 })
    const pagina = await telefono.newPage()
    const errores = vigilarConsola(pagina)
    try {
      // Teléfono propio (contexto nuevo): entra una vez con señal y define su PIN, como al instalarla.
      await entrar(pagina, MEC1)
      await definirPin(pagina, PIN_MEC1)

      // El registro parte de la OT B (ya en taller): «Registrar correctiva» de su hoja.
      await abrirOtEnApp(pagina, ots.b.folio)
      await registrarDesdeLaOt(pagina, "correctiva")
      const codigo = codigoB
      await expect(pagina.getByText("Paso 1 de 4")).toBeVisible()

      // «Salir» está en la barra de arriba en cada paso; el diálogo conserva por defecto.
      await pagina.getByRole("button", { name: "Salir del registro", exact: true }).click()
      const dialogo = pagina.getByRole("alertdialog", { name: "¿Salir del registro?" })
      await expect(dialogo.getByText(/Tu avance queda guardado en este teléfono/)).toBeVisible()
      await expect(dialogo.getByRole("button", { name: "Guardar y salir", exact: true })).toBeFocused()
      await dialogo.getByRole("button", { name: "Seguir registrando", exact: true }).click()
      await expect(dialogo).toHaveCount(0)
      await expect(pagina.getByText("Paso 1 de 4")).toBeVisible()

      await pagina.getByRole("button", { name: "Salir del registro", exact: true }).click()
      await dialogo.getByRole("button", { name: "Guardar y salir", exact: true }).click()
      const borradores = pagina.getByRole("region", { name: "Registros sin terminar" })
      await expect(borradores.getByText(new RegExp(`^Correctiva sin terminar · ${codigo}`))).toBeVisible()

      // El borrador sobrevive a recargar y «Seguir» lo abre en el mismo paso.
      await pagina.reload()
      await expect(borradores.getByText(new RegExp(`^Correctiva sin terminar · ${codigo}`))).toBeVisible({ timeout: 30_000 })
      await borradores.getByRole("button", { name: /^Seguir Correctiva sin terminar/ }).click()
      await expect(pagina.getByText("Paso 1 de 4")).toBeVisible()

      // Descartar es la única forma de perderlo.
      await pagina.getByRole("button", { name: "Salir del registro", exact: true }).click()
      await dialogo.getByRole("button", { name: "Descartar registro", exact: true }).click()
      await expect(inicio(pagina)).toBeVisible()
      await expect(borradores).toHaveCount(0)
      expect(errores).toEqual([])
    } finally {
      await telefono.close()
    }
  })
})

test.describe("Actualización automática tras un deploy", () => {
  /**
   * Un deploy con la app abierta se simula en el contexto del teléfono (`context.route`, que también ve las peticiones del service
   * worker; `page.route` no): `/api/mantencion/sync/version` «publica» otra versión y el HTML de `/m/mantencion` que baja el worker
   * lleva esa versión al final. Lo demás es la app, el worker y el servidor reales.
   *
   * La página recargada sigue corriendo el build REAL, así que sigue viendo «otra versión»: eso prueba además que el freno de
   * 10 minutos corta el bucle (una sola recarga por versión publicada). Cada versión nueva usa otro nombre para no heredar el freno.
   */
  test("8 · deploy con la app abierta: recarga una vez desde el inicio; con un registro o una hoja abiertos espera; con la sesión vencida no recarga", async ({ browser }) => {
    expect(ots.b, "depende del escenario 1").toBeTruthy()
    const telefono = await nuevoContexto(browser, { width: 390, height: 844 })
    const pagina = await telefono.newPage()
    const errores = vigilarConsola(pagina)
    let cargas = 0
    pagina.on("load", () => { cargas++ })
    const intento = () => pagina.evaluate(() => sessionStorage.getItem("mant-update-attempt"))
    const textoShell = () => pagina.evaluate(async () => (await (await caches.open("mant-shell-v2")).match("/m/mantencion"))?.text() ?? "")
    // Lo que hace la app al volver a primer plano; evita esperar los 10 minutos del sondeo.
    const volverAlPrimerPlano = () => pagina.evaluate(() => { document.dispatchEvent(new Event("visibilitychange")) })
    // Una comprobación negativa («no recarga») necesita una ventana: la descarga del HTML y la recarga tardan segundos, no milisegundos.
    const dejarPasarTiempo = () => pagina.waitForTimeout(2_500)
    try {
      await entrar(pagina, MEC1)
      await definirPin(pagina, PIN_MEC1)
      await esperarSwListo(pagina)
      cargas = 0

      // 0 · Servidor real: misma versión que la página → no hay nada que actualizar. Y la versión que publica el servidor ES la que
      // lleva el HTML de la app (de ahí la saca el worker): si algún día deja de estar en el HTML, ninguna actualización se aplicaría.
      const respuestaVersion = pagina.waitForResponse((respuesta) => respuesta.url().endsWith("/api/mantencion/sync/version"))
      await volverAlPrimerPlano()
      const real = await respuestaVersion
      expect(real.status()).toBe(200)
      expect(real.headers()["cache-control"]).toContain("no-store")
      const { version: versionReal } = await real.json() as { version: string }
      expect(versionReal).toMatch(/^[\w.:+-]{1,40}$/)
      expect(await (await telefono.request.get("/m/mantencion")).text()).toContain(versionReal)
      await dejarPasarTiempo()
      expect(cargas).toBe(0)

      // A partir de aquí el «servidor» publica otra versión.
      let publicada = "e2e-despliegue-1"
      let htmlConLogin = false
      let consultasVersion = 0
      let descargasHtml = 0
      const marca = (version: string) => `<!-- ${version} -->`
      await telefono.route("**/api/mantencion/sync/version", (ruta) => {
        consultasVersion++
        return ruta.fulfill({ status: 200, contentType: "application/json", headers: { "cache-control": "no-store" }, body: JSON.stringify({ version: publicada }) })
      })
      await telefono.route("**/m/mantencion", async (ruta) => {
        if (ruta.request().method() !== "GET") return ruta.fallback()
        descargasHtml++
        // Sesión vencida: la app manda al login (el worker ve una redirección).
        if (htmlConLogin) return ruta.fulfill({ status: 302, headers: { location: "/m/mantencion/entrar" } })
        // La versión del momento en que se pidió: el worker vuelve a bajar la app después de cada carga, y esa descarga puede terminar
        // cuando la prueba ya publicó la siguiente.
        const version = publicada
        const original = await ruta.fetch()
        // El cuerpo cambia de largo y llega ya descomprimido: esas dos cabeceras dejarían de ser ciertas.
        const cabeceras = Object.fromEntries(Object.entries(original.headers()).filter(([nombre]) => !["content-length", "content-encoding"].includes(nombre)))
        return ruta.fulfill({ status: original.status(), headers: cabeceras, body: `${await original.text()}${marca(version)}` })
      })

      // 1 · Desde el inicio: recarga UNA vez y no entra en bucle aunque la página nueva siga viendo «otra versión».
      await volverAlPrimerPlano()
      await expect.poll(() => cargas, { timeout: 60_000 }).toBe(1)
      await expect(inicio(pagina)).toBeVisible({ timeout: 30_000 })
      // Tres descargas: la que pidió la app, la de la recarga y la que el worker guarda al terminar de cargar, que puede llegar después de
      // que se ve el inicio.
      const descargasTrasRecargar = 3
      await expect.poll(() => descargasHtml).toBe(descargasTrasRecargar)
      const consultasTrasRecargar = consultasVersion
      const intentoTrasRecargar = await intento()
      expect(intentoTrasRecargar).toContain("e2e-despliegue-1")
      await volverAlPrimerPlano()
      await expect.poll(() => consultasVersion).toBeGreaterThan(consultasTrasRecargar)
      await dejarPasarTiempo()
      expect(cargas).toBe(1)
      expect(descargasHtml).toBe(descargasTrasRecargar)
      expect(await intento()).toBe(intentoTrasRecargar)

      // 2 · Con un registro abierto no recarga ni descarga nada; al salir al inicio (guardando el avance) sí, y el borrador sigue ahí.
      publicada = "e2e-despliegue-2"
      cargas = 0
      await abrirOtEnApp(pagina, ots.b.folio)
      await registrarDesdeLaOt(pagina, "correctiva")
      const codigo = codigoB
      await expect(pagina.getByText("Paso 1 de 4")).toBeVisible()
      const consultasConRegistro = consultasVersion
      const descargasConRegistro = descargasHtml
      await volverAlPrimerPlano()
      await expect.poll(() => consultasVersion).toBeGreaterThan(consultasConRegistro)
      await dejarPasarTiempo()
      expect(cargas).toBe(0)
      expect(descargasHtml).toBe(descargasConRegistro)
      await expect(pagina.getByText("Paso 1 de 4")).toBeVisible()
      // El diálogo de salida tampoco deja recargar.
      await pagina.getByRole("button", { name: "Salir del registro", exact: true }).click()
      const dialogo = pagina.getByRole("alertdialog", { name: "¿Salir del registro?" })
      await expect(dialogo).toBeVisible()
      await volverAlPrimerPlano()
      await dejarPasarTiempo()
      expect(cargas).toBe(0)
      await dialogo.getByRole("button", { name: "Guardar y salir", exact: true }).click()
      await expect.poll(() => cargas, { timeout: 60_000 }).toBe(1)
      const borradores = pagina.getByRole("region", { name: "Registros sin terminar" })
      await expect(borradores.getByText(new RegExp(`^Correctiva sin terminar · ${codigo}`))).toBeVisible({ timeout: 30_000 })

      // 3 · Con una hoja del inicio abierta tampoco; al cerrarla, sí.
      publicada = "e2e-despliegue-3"
      cargas = 0
      await pagina.getByRole("button", { name: /^Cuenta de .*Cambiar de cuenta/ }).click()
      const hoja = pagina.getByRole("dialog")
      await expect(hoja).toBeVisible()
      const consultasConHoja = consultasVersion
      await volverAlPrimerPlano()
      await expect.poll(() => consultasVersion).toBeGreaterThan(consultasConHoja)
      await dejarPasarTiempo()
      expect(cargas).toBe(0)
      await expect(hoja).toBeVisible()
      await hoja.getByRole("button", { name: "Cerrar", exact: true }).first().click()
      await expect.poll(() => cargas, { timeout: 60_000 }).toBe(1)
      await expect(inicio(pagina)).toBeVisible({ timeout: 30_000 })

      // 4 · Sesión vencida: el HTML nuevo es una redirección al login. El worker no lo guarda como «la app» y la app no recarga hacia el login.
      publicada = "e2e-despliegue-4"
      htmlConLogin = true
      cargas = 0
      const descargasAntes = descargasHtml
      await volverAlPrimerPlano()
      await expect.poll(() => descargasHtml).toBeGreaterThan(descargasAntes)
      await dejarPasarTiempo()
      expect(cargas).toBe(0)
      // Sigue guardada la app del despliegue anterior: ni el login ni la versión nueva, que no llegó a bajar.
      expect(await textoShell()).toContain(marca("e2e-despliegue-3"))
      await expect(inicio(pagina)).toBeVisible()
      expect(await intento()).toContain("e2e-despliegue-4")

      expect(errores).toEqual([])
    } finally {
      await telefono.close()
    }
  })
})

test.describe("Tablet compartida", () => {
  test("3 · dos mecánicos sin señal con cambio de cuenta por PIN: cada registro llega con su autor", async ({ browser }) => {
    expect(ots.f, "depende del escenario 1").toBeTruthy()
    const tablet = await nuevoContexto(browser, { width: 820, height: 1180 })
    const pagina = await tablet.newPage()
    const errores = vigilarConsola(pagina)
    try {
      // Cada uno entra UNA vez con señal y define su PIN.
      await entrar(pagina, MEC1)
      await definirPin(pagina, PIN_MEC1)
      await pagina.getByRole("button", { name: /^Cuenta de .*Cambiar de cuenta/ }).click()
      await pagina.getByRole("button", { name: "Entrar con otra cuenta", exact: true }).click()
      await expect(pagina).toHaveURL(/\/m\/mantencion\/entrar/, { timeout: 30_000 })
      await entrar(pagina, MEC2)
      await definirPin(pagina, PIN_MEC2)
      await esperarSwListo(pagina)
      // El ingreso a taller de su OT (F) se registra con señal; el registro, sin ella.
      await registrarIngresoEnApp(pagina, ots.f.folio)
      await pagina.getByRole("dialog", { name: ots.f.folio, exact: true }).getByRole("button", { name: "Cerrar", exact: true }).click()

      // Sin señal: mecánico 2 registra, cambia a mecánico 1 con su PIN y registra el suyo.
      await tablet.setOffline(true)
      await registrarCorrectivaDesdeOt(pagina, { folio: ots.f.folio, descripcion: "QA_ Tablet mecánico dos", fotos: 1 })
      await pagina.getByRole("button", { name: "Volver al inicio", exact: true }).click()

      await pagina.getByRole("button", { name: /^Cuenta de .*Cambiar de cuenta/ }).click()
      await pagina.getByRole("button", { name: new RegExp(NOMBRE_MEC1) }).click()
      await teclearPin(pagina, "9999") // PIN equivocado: no entra
      await expect(pagina.getByText(/PIN incorrecto\. Te quedan 4 intentos\./)).toBeVisible()
      await teclearPin(pagina, PIN_MEC1)
      await expect(pagina.getByText(`Ahora registras como ${NOMBRE_MEC1}.`)).toBeVisible()
      // La OT B del mecánico 1 ya está en taller: su correctiva sale de «Registrar correctiva» de la hoja.
      await registrarCorrectivaDesdeOt(pagina, { folio: ots.b.folio, descripcion: "QA_ Tablet mecánico uno", fotos: 1 })
      await pagina.getByRole("button", { name: "Volver al inicio", exact: true }).click()
      await expect(resumen(pagina).getByText("Folio pendiente")).toHaveCount(1)

      // Vuelve la señal: la cola se envía sola, cada elemento con la credencial de SU autor.
      await tablet.setOffline(false)
      // El mecánico 1 ya traía la correctiva del escenario 2: su registro nuevo es el folio más alto.
      await expect(resumen(pagina).getByText("Folio pendiente")).toHaveCount(0, { timeout: 90_000 })
      const foliosUno = (await resumen(pagina).getByText(/MC-BIO-\d{4}/).allInnerTexts()).map((texto) => texto.match(/MC-BIO-\d{4}/)?.[0] ?? "")
      expect(foliosUno.length).toBeGreaterThanOrEqual(2)
      const folioUno = foliosUno.sort().at(-1) ?? ""

      await pagina.getByRole("button", { name: /^Cuenta de .*Cambiar de cuenta/ }).click()
      await pagina.getByRole("button", { name: new RegExp(NOMBRE_MEC2) }).click()
      await teclearPin(pagina, PIN_MEC2)
      await expect(pagina.getByText(`Ahora registras como ${NOMBRE_MEC2}.`)).toBeVisible()
      await expect(resumen(pagina).getByText(/MC-BIO-\d{4}/)).toBeVisible({ timeout: 60_000 })
      await expect(resumen(pagina).getByText(/MC-BIO-\d{4}/)).toHaveCount(1)
      const folioDos = (await resumen(pagina).getByText(/MC-BIO-\d{4}/).first().innerText()).trim()
      // Lo que el servidor atribuye a cada cuenta es SU registro (el catálogo trae sólo los del autor).
      expect(folioUno.match(/MC-BIO-\d{4}/)?.[0]).not.toBe(folioDos.match(/MC-BIO-\d{4}/)?.[0])
      expect(errores).toEqual([])
    } finally {
      await tablet.close()
    }
  })
})

/**
 * Equipo km de Biodiversa dado de alta por la interfaz, como lo hace la jefatura (el alta real: historial, perfil y pauta). Devuelve su id.
 * Parte con la lectura de los «Próximos» (39.900 km) y un camión Scania, el tipo cuyas pautas comparten los equipos del escenario 10.
 */
async function crearEquipoKm(browser: Browser, baseURL: string, equipo: { codigo: string; pauta: string }): Promise<string> {
  const contexto = await browser.newContext({ baseURL })
  try {
    const page = await contexto.newPage()
    await login(page, JEFE)
    await page.goto("/mantencion/equipos/nuevo")
    await fillEquipmentForm(page, {
      code: equipo.codigo, noPlate: true, type: /^Camión$/, brand: "Scania", model: "R450", year: "2021", worksite: "Biodiversa",
      schedule: equipo.pauta, reading: "39.900",
    })
    await page.getByRole("button", { name: "Crear equipo", exact: true }).click()
    await expect(page).toHaveURL(/\/flota\/[^/?]+\/mantencion/, { timeout: 30_000 })
    return idFromPath(page)
  } finally {
    await contexto.close()
  }
}

test.describe("Pauta a usar", () => {
  /**
   * La pauta la elige el mecánico entre las de su tipo de equipo, sin motivo (Trinorma 2026-12). El fixture trae una segunda pauta
   * km, «Camiones gemelos E2E» (2 ítems propios), que sólo asigna este escenario: dos camiones de prueba —uno con la pauta de
   * siempre, que es la sugerida, y otro con la gemela— hacen que la gemela sea «del tipo» del primero (`allowedScheduleIds`). Los
   * dos se dan de baja al terminar, como los QA- de las specs de equipos.
   */
  test("10 · «Pauta a usar»: la propia va como «Sugerida», elige la otra sin motivo, el checklist cambia y la OT termina con la pauta elegida", async ({ browser }) => {
    const baseURL = test.info().project.use.baseURL ?? "http://localhost:3100"
    const corrida = Date.now().toString(36).slice(-4).toUpperCase()
    const codigoA = `QA-PA-${corrida}A`
    const codigoB = `QA-PA-${corrida}B`
    const equipos: string[] = []
    const telefono = await nuevoContexto(browser, { width: 390, height: 844 })
    const app = await telefono.newPage()
    const errores = vigilarConsola(app)
    try {
      // La jefatura da de alta los dos camiones y pide la mantención del primero a mecánico 1.
      equipos.push(await crearEquipoKm(browser, baseURL, { codigo: codigoA, pauta: PAUTA_PROPIA }))
      equipos.push(await crearEquipoKm(browser, baseURL, { codigo: codigoB, pauta: PAUTA_GEMELA }))
      const [ot] = await crearOtsEnContextoPropio(browser, baseURL, [{ equipo: codigoA, mecanico: NOMBRE_MEC1, falla: "", pide: "Mantención", mantencion: ITEM_OT_PAUTA }])
      expect(ot, "la jefatura crea la OT del camión de prueba").toBeTruthy()

      await entrar(app, MEC1)
      await definirPin(app, PIN_MEC1)
      await botonDeOtEnApp(app, ot!.folio)
      await registrarIngresoEnApp(app, ot!.folio)
      await registrarDesdeLaOt(app, "preventiva")
      await expect(app.getByText("Paso 1 de 4")).toBeVisible()
      await campoLectura(app).fill(String((await ultimaLectura(app)) + 105))

      // «Pauta a usar» ofrece las dos del tipo: la propia del equipo va preseleccionada y marcada «Sugerida»; la otra, no.
      const grupo = app.getByRole("group", { name: "Pauta a usar", exact: true })
      const propia = grupo.getByRole("button", { name: new RegExp(`^${PAUTA_PROPIA}`) })
      const otra = grupo.getByRole("button", { name: new RegExp(`^${PAUTA_GEMELA}`) })
      await expect(propia).toHaveAttribute("aria-pressed", "true")
      await expect(propia.getByText("Sugerida", { exact: true })).toBeVisible()
      await expect(otra).toHaveAttribute("aria-pressed", "false")
      await expect(otra.getByText("Sugerida", { exact: true })).toHaveCount(0)
      const titular = app.getByTestId("hito-titular")
      await expect(titular).toHaveText(/^Toca la de [\d.]+ km · \d+ ítems$/)
      await expect(titular).not.toHaveText(/ · 2 ítems$/)

      // Elegir la otra no pide motivo ni cambia de pantalla: el servicio se recalcula con SUS ítems.
      await otra.click()
      await expect(otra).toHaveAttribute("aria-pressed", "true")
      await expect(propia).toHaveAttribute("aria-pressed", "false")
      await expect(titular).toHaveText(/^Toca la de [\d.]+ km · 2 ítems$/)
      await expect(app.getByLabel(/¿Por qué/)).toHaveCount(0)
      await expect(app.getByText("Paso 1 de 4")).toBeVisible()
      await app.getByRole("button", { name: "Ver detalle", exact: true }).click()
      await expect(app.getByText(`Pauta: ${PAUTA_GEMELA}.`, { exact: true })).toBeVisible()
      await app.getByRole("button", { name: "Ver pauta", exact: true }).click()

      // El checklist es el de la pauta elegida: su sistema y sus dos ítems, y nada de la propia.
      await expect(app.getByText("Paso 2 de 4")).toBeVisible()
      // Un solo sistema: la lista va plana, sin la cabecera del sistema (SIM-APP-1).
      await expect(app.getByRole("button", { name: /^Gemelos E2E/ })).toHaveCount(0)
      for (const item of E2E_TWIN_SCHEDULE.items) await expect(app.getByText(item, { exact: true })).toBeVisible()
      await expect(app.getByRole("button", { name: /^Motor/ })).toHaveCount(0)
      await expect(app.getByText("Inspección visual general", { exact: true })).toHaveCount(0)
      for (let vuelta = 0; vuelta < 12; vuelta++) {
        const todo = app.getByRole("button", { name: TODO_REALIZADO })
        if (!(await todo.count())) break
        await todo.first().click()
      }
      await expect(app.getByText("Pauta completa.")).toBeVisible()
      await app.getByRole("button", { name: "Continuar a fotos", exact: true }).click()
      await app.getByLabel("Tomar foto de Filtros usados").setInputFiles(await jpeg(app, "Filtros"))
      await expect(app.getByRole("img", { name: "Foto: Filtros usados" })).toBeVisible()
      await app.getByLabel("Tomar foto de Sticker de mantención realizada").setInputFiles(await jpeg(app, "Sticker"))
      await expect(app.getByRole("img", { name: "Foto: Sticker de mantención realizada" })).toBeVisible()
      await app.getByRole("button", { name: "Sin novedad", exact: true }).click()
      await app.getByRole("button", { name: "Revisar registro", exact: true }).click()
      await expect(app.getByText("Resultado de la pauta · 2 ítems")).toBeVisible()
      await app.getByRole("button", { name: "Firmar y guardar", exact: true }).click()
      await expect(app.getByRole("heading", { name: "Registro guardado" })).toBeVisible()
      await expect(app.getByText("Ya llegó a la plataforma.")).toBeVisible({ timeout: 60_000 })
      await expect(app.getByText(`Quedó enlazado a ${ot!.folio}.`)).toBeVisible()
      const folioRegistro = ((await app.getByText(new RegExp(`^MP-BIO-\\d{4} · ${codigoA}$`)).innerText()).split(" · ")[0]) ?? ""

      // El servidor lo aceptó sin motivo: el registro quedó con la pauta elegida, distinta de la que tiene el equipo.
      const [registro] = await withSql(async (sql) => sql`
        select r.schedule_name_snapshot as pauta, r.schedule_id, r.manual_schedule_reason as motivo, p.schedule_id as propia
        from mant_records r join mant_equipment_profiles p on p.vehicle_id = r.vehicle_id where r.folio = ${folioRegistro}`)
      expect(registro).toMatchObject({ pauta: PAUTA_GEMELA, motivo: null })
      expect(registro?.schedule_id).not.toBe(registro?.propia)

      // Termina la OT desde el teléfono: ítems Sí/No y la salida de taller. Ahí la OT toma la pauta de su registro.
      await app.getByRole("button", { name: "Volver al inicio", exact: true }).click()
      await abrirOtEnApp(app, ot!.folio)
      const hoja = app.getByRole("dialog")
      await hoja.getByRole("button", { name: /^Revisar trabajos realizados/ }).click()
      await hoja.getByRole("group", { name: ITEM_OT_PAUTA }).getByRole("button", { name: "Sí", exact: true }).click()
      await hoja.getByRole("button", { name: "Guardar marcas", exact: true }).click()
      await expect(hoja.getByText("todos revisados")).toBeVisible({ timeout: 30_000 })
      await hoja.getByRole("button", { name: /^Registrar salida de taller/ }).click()
      await expect(hoja.getByText("Todo listo: ítems marcados y trabajo registrado.")).toBeVisible()
      await hoja.getByRole("button", { name: "Registrar salida y avisar", exact: true }).click()
      await esperarEstado(ot!.folio, "trabajo_terminado")
      const [terminada] = await withSql(async (sql) => sql`
        select s.name as pauta, o.schedule_id, o.suggested_schedule_id as sugerida, o.deviation_reason as motivo, p.schedule_id as propia
        from mant_work_orders o join mant_schedules s on s.id = o.schedule_id join mant_equipment_profiles p on p.vehicle_id = o.vehicle_id
        where o.folio = ${ot!.folio}`)
      expect(terminada).toMatchObject({ pauta: PAUTA_GEMELA, motivo: null })
      expect(terminada?.schedule_id).not.toBe(terminada?.sugerida)
      expect(terminada?.sugerida).toBe(terminada?.propia)
      expect(errores).toEqual([])

      // La ficha de la OT en la plataforma dice la pauta que se hizo; después el administrador de contrato la recibe y la cierra.
      const jefatura = await browser.newContext({ baseURL })
      try {
        const page = await jefatura.newPage()
        await entrarPlataforma(page, ADMIN_CONTRATO)
        await page.goto(`/mantencion/ot/${ot!.otId}`)
        await expect(page.getByTestId("ot-estado")).toHaveText("Por recibir", { timeout: 30_000 })
        // La ficha dice la pauta que se hizo y, aunque no haya motivo, que es distinta de la sugerida (la propia del equipo, 2026-12-02).
        await expect(fichaValue(page, "Pauta y servicio")).toHaveText(
          new RegExp(`^${PAUTA_GEMELA} · [\\d.]+ km\\. Distinta de la sugerida \\(${PAUTA_PROPIA} · [\\d.]+ km\\)$`),
        )
        await page.getByRole("button", { name: "Recibir equipo", exact: true }).click()
        await page.getByRole("dialog").getByRole("button", { name: "Recibir equipo", exact: true }).click()
        await expect(page.getByTestId("ot-estado")).toHaveText("Por conformidad", { timeout: 30_000 })
        await page.getByRole("button", { name: "Dar conformidad", exact: true }).click()
        await page.getByRole("dialog").getByRole("button", { name: "Dar conformidad", exact: true }).click()
        await expect(page.getByTestId("ot-estado")).toHaveText("Cerrada", { timeout: 30_000 })
      } finally {
        await jefatura.close()
      }
    } finally {
      await telefono.close()
      // Los dos camiones de prueba quedan de baja, como los QA- de las specs de equipos: las demás specs eligen equipos activos.
      if (equipos.length) {
        await withSql(async (sql) => {
          await sql`update fuel_vehicles set is_active = false where id in ${sql(equipos)}`
          await sql`update mant_equipment_profiles set retired_reason = 'Equipo de prueba E2E' where vehicle_id in ${sql(equipos)}`
        })
      }
    }
  })
})

test.describe("Aterrizaje y recuperación de la clave (M10, M11)", () => {
  test("el mecánico que entra por el login de la plataforma cae en su app, y «Ir a la plataforma» abre el tablero sin rebotar", async ({ browser }) => {
    const contexto = await nuevoContexto(browser, { width: 390, height: 844 })
    try {
      const pagina = await contexto.newPage()
      // Login de escritorio sin `callbackUrl`: pasa por «/», que lo manda a su app (no al tablero de PC).
      await login(pagina, MEC1)
      await expect(pagina).toHaveURL(/\/m\/mantencion$/, { timeout: 30_000 })
      // «/» con la sesión viva también.
      await pagina.goto("/")
      await expect(pagina).toHaveURL(/\/m\/mantencion$/, { timeout: 30_000 })
      // El tablero sigue siendo accesible: la redirección no vive en /dashboard.
      await pagina.goto("/dashboard")
      await expect(pagina).toHaveURL(/\/dashboard$/)
      await expect(pagina.getByRole("heading", { level: 1 })).toBeVisible()
    } finally {
      await contexto.close()
    }
  })

  test("«¿Olvidaste tu contraseña?» de la app recupera la clave sin salir de ella: cada salida vuelve al ingreso de la app", async ({ browser }) => {
    const contexto = await nuevoContexto(browser, { width: 390, height: 844 })
    try {
      const pagina = await contexto.newPage()
      await pagina.goto("/m/mantencion/entrar")
      await pagina.getByRole("link", { name: "¿Olvidaste tu contraseña?", exact: true }).click()
      await expect(pagina).toHaveURL(/\/recuperar\?origen=mantencion$/)
      await expect(pagina.getByRole("link", { name: /Volver al inicio de sesión/ })).toHaveAttribute("href", "/m/mantencion/entrar")
      // Un enlace de recuperación inválido (con el origen) ofrece pedir otro y volver, dentro de la app.
      await pagina.goto(`/recuperar/${"0".repeat(64)}?origen=mantencion`)
      await expect(pagina.getByRole("link", { name: "Pedir otro enlace", exact: true })).toHaveAttribute("href", "/recuperar?origen=mantencion")
      await expect(pagina.getByRole("link", { name: "Volver a iniciar sesión", exact: true })).toHaveAttribute("href", "/m/mantencion/entrar")
      // Un origen que no está en la lista blanca cae al login de la plataforma.
      await pagina.goto("/recuperar?origen=https://ejemplo.cl")
      await expect(pagina.getByRole("link", { name: /Volver al inicio de sesión/ })).toHaveAttribute("href", "/login")
    } finally {
      await contexto.close()
    }
  })
})

test.describe("Limpieza", () => {
  test("9 · la jefatura anula las OT de la spec: los equipos vuelven a «Operativo» para las demás", async ({ browser }) => {
    test.skip(!ots.a, "Depende del escenario 1")
    await anularOtsEnContextoPropio(browser, test.info().project.use.baseURL ?? "http://localhost:3100", [ots.a, ots.b, ots.d, ots.f], "QA_ Fin de la prueba de la app del mecánico")
  })
})
