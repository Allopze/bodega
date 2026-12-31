import { expect, type Locator, type Page } from "@playwright/test"
import { createHmac } from "node:crypto"
import postgres from "postgres"

/**
 * PPA-001 (auditoría 2026-09-14): el formulario público ya no acepta una faena
 * elegida a mano sin nada que la acredite —era el hallazgo: `?faena=<id>` es un
 * parámetro, no una credencial—. Estas pruebas usan identificación manual, así
 * que necesitan el enlace firmado que el panel interno reparte.
 *
 * El secreto es el literal con el que `e2e/start-server.sh` levanta el
 * servidor, y la derivación repite —a propósito y en una sola línea— la de
 * `lib/services/ppa-module/worksite-access-token.ts`: importarla acá obligaría
 * a resolver el alias `@/` dentro del runner de Playwright, que este archivo
 * no usa en ningún otro sitio.
 */
const E2E_AUTH_SECRET = "e2e-auth-secret-for-playwright"

/** Enlace público con la faena acreditada, como el QR que reparte Prevención. */
export function ppaAccreditedPath(worksiteId = "ws-e2e"): string {
  const token = createHmac("sha256", E2E_AUTH_SECRET)
    .update(`ppa:worksite-access:v1:${worksiteId}`)
    .digest("hex")
  return `/ppa?faena=${worksiteId}&t=${token}`
}

/**
 * PREV-M06: enlace público de acuse v2 con el vencimiento que se le pida.
 * Repite —igual que `ppaAccreditedPath`— la derivación de
 * `lib/services/prevention-ack-token.ts`.
 */
export function preventionAckPathWithExpiry(targetId: string, expUnixSeconds: number): string {
  const mac = createHmac("sha256", E2E_AUTH_SECRET)
    .update(`prevention:ack:v2:permiso:${targetId}:${expUnixSeconds}`)
    .digest("hex")
  return `/acuse/permiso/${encodeURIComponent(targetId)}/v2.${expUnixSeconds}.${mac}`
}

export async function clearRateLimits() {
  const databaseUrl = process.env.E2E_DATABASE_URL ?? process.env.DATABASE_URL
  if (!databaseUrl) return
  const client = postgres(databaseUrl, { max: 1 })
  try {
    await client`delete from rate_limits`
  } finally {
    await client.end()
  }
}

const paginasQueEsperanAReact = new WeakSet<Page>()

/**
 * Corre en el navegador: si React ya atiende la página entera, el marco y cada parte que llegó envuelta en un `Suspense`
 * (lo que está bajo un `loading.tsx`). Con el marco solo no basta: el contenido se atiende después, y el primer clic lo
 * sorprende a medio dibujar. React no lo avisa; se lee en su árbol, donde la parte pendiente lleva `dehydrated`.
 */
function reactAtiendeTodo(): boolean {
  type Fibra = { child: Fibra | null; sibling: Fibra | null; memoizedState: { isDehydrated?: boolean; dehydrated?: unknown } | null }
  // Un PDF o un JSON no tienen React que esperar.
  if (!document.querySelector('script[src*="/_next/"]')) return true
  const clave = Object.keys(document).find((key) => key.startsWith("__reactContainer$"))
  if (!clave) return false
  const raiz = (document as unknown as Record<string, { stateNode: { current: Fibra } }>)[clave]!.stateNode.current
  if (raiz.memoizedState?.isDehydrated) return false
  const porMirar: Fibra[] = [raiz]
  for (let fibra = porMirar.pop(); fibra; fibra = porMirar.pop()) {
    if (fibra.memoizedState?.dehydrated) return false
    if (fibra.sibling) porMirar.push(fibra.sibling)
    if (fibra.child) porMirar.push(fibra.child)
  }
  return true
}

async function esperarAReact(page: Page) {
  await expect.poll(
    // Si la página navegó mientras se la miraba, se vuelve a mirar.
    () => page.evaluate(reactAtiendeTodo).catch(() => false),
    { message: "React no terminó de tomar la página: los clics todavía se perderían", timeout: 15_000, intervals: [25, 50, 100] },
  ).toBe(true)
}

/**
 * Desde aquí, `goto` y `reload` de esta página terminan recién cuando React la atiende.
 *
 * El evento `load` no alcanza: el HTML del servidor ya trae los botones, Playwright los pulsa y ese clic se pierde. El fallo aparece
 * después, en un diálogo que nunca se abrió. De los 34 recorridos que en CI pasaron sólo al reintentar (09 al 28-12-2026), cerca de
 * la mitad tenía esa huella. Quien pide `commit` o `domcontentloaded` no quiere esperar la página completa, y no la espera.
 *
 * `login` y `entrarPlataforma` ya la llaman: a mano sólo hace falta en una página que entra por otra puerta.
 */
export function esperarAReactAlNavegar(page: Page) {
  if (paginasQueEsperanAReact.has(page)) return
  paginasQueEsperanAReact.add(page)
  const goto = page.goto.bind(page)
  const reload = page.reload.bind(page)
  const esperaCompleta = (options?: { waitUntil?: string }) => !options?.waitUntil || ["load", "networkidle"].includes(options.waitUntil)
  page.goto = async (url, options) => {
    const response = await goto(url, options)
    if (esperaCompleta(options)) await esperarAReact(page)
    return response
  }
  page.reload = async (options) => {
    const response = await reload(options)
    if (esperaCompleta(options)) await esperarAReact(page)
    return response
  }
}

/**
 * El formulario de `/login`, para las dos maneras de entrar que siguen.
 *
 * **`exact: true` no es decorativo: quitarlo tumba la suite entera.**
 * `getByLabel` y el `name` de `getByRole` buscan por **subcadena**, y casi
 * todos los specs de este repo entran por esta función. Cuando `/login` sumó
 * un botón para revelar la contraseña, su primer rótulo —"Mostrar
 * contraseña"— contenía "Contraseña": `getByLabel("Contraseña")` pasó a
 * resolver dos nodos y el `fill` moría por strict mode, no en un spec sino en
 * los ~99 que pasan por acá. El rótulo se renombró, pero el modo laxo dejaba
 * la trampa armada para el siguiente control que se acerque a esas palabras.
 * Con `exact` sólo calza el nombre accesible completo.
 *
 * Se mantiene `getByLabel` en vez de `#email`/`#password` a propósito: así la
 * prueba sigue verificando que el label está asociado al control. Un selector
 * por id pasa igual con el etiquetado roto.
 */
async function ingresar(page: Page, email: string, password: string, comprobarQueEntro: () => Promise<void>) {
  esperarAReactAlNavegar(page)
  // Todos los workers comparten la misma IP y la misma tabla `rate_limits`, así
  // que mientras `negative-flows.spec.ts` acumula fallos a propósito para
  // verificar el bloqueo, el login de otro worker en paralelo puede quedar
  // bloqueado por IP y terminar en /login. Limpiar antes no alcanza: es una
  // carrera, el otro spec vuelve a llenar la tabla. Se reintenta una vez.
  for (const attempt of [1, 2]) {
    await clearRateLimits()
    await page.goto("/login")
    await page.getByLabel("Correo electrónico", { exact: true }).fill(email)
    await page.getByLabel("Contraseña", { exact: true }).fill(password)
    await page.getByRole("button", { name: "Ingresar", exact: true }).click()
    try {
      await comprobarQueEntro()
      return
    } catch (error) {
      if (attempt === 2) throw error
    }
  }
}

/** Log in as an E2E user (admin by default) and verify we land on dashboard. */
export async function login(page: Page, email = "admin@e2e.chome.cl", password = "chome2026") {
  // El mecánico de campo (mant app:use + ot:execute sin jefatura) aterriza en su app, no en el tablero (M10), y
  // quien sólo tiene el rol `trabajador`, en `/mi`. La persona de un mandante, en su portal.
  await ingresar(page, email, password, () => expect(page).toHaveURL(/\/(dashboard|m\/mantencion|mi$|portal$)/, { timeout: 15_000 }))
}

/** Entra sin suponer adónde aterriza el rol: el administrador de contrato, por ejemplo, no tiene por qué ver el tablero. */
export async function entrarPlataforma(page: Page, email: string) {
  await ingresar(page, email, "chome2026", () => expect(page).not.toHaveURL(/\/login/, { timeout: 20_000 }))
}

/**
 * Cierra la sesión del navegador para volver a entrar como otra persona.
 *
 * `context.clearCookies()` por sí solo es una carrera: Auth.js reescribía
 * `authjs.session-token` en CADA respuesta autenticada (desde 2026-12-28, una vez
 * al día: `lib/auth/session-renewal.ts`), y las precargas RSC que
 * dispara la página anterior siguen en vuelo cuando el test borra las cookies —
 * la respuesta llega después y vuelve a sembrar la sesión, así que el `/login`
 * siguiente responde 307 a `/dashboard` y el formulario no aparece nunca.
 * Se observó en `pdtp-asignacion-nominal.spec.ts` y ya estaba documentado en
 * `matriz-estados.spec.ts`: primero se deja la pestaña en `about:blank` —sin
 * página autenticada no hay precarga que responder— y después se espera a que
 * la cookie realmente no esté.
 *
 * Eso no basta con el `fetch(..., { keepalive: true })` de `AppVisitTracker`
 * (`POST /api/apps/visita`, se dispara al montar la pantalla): sobrevive a
 * `about:blank` y su 204 también reescribe la cookie de sesión. Con el servidor
 * cargado la respuesta llega entre `clearCookies()` y la primera lectura, y la
 * espera de sólo-lectura veía 3 fragmentos de `authjs.session-token` para
 * siempre (`Expected: 0 Received: 3` en `flota.spec.ts`, "quien no tiene
 * flota:decommission…"; reproducido retrasando 90 ms esa respuesta). Si la
 * llegada fuera más tarde aún, el login siguiente quedaría con la identidad de
 * la sesión anterior. Por eso cada vuelta de la espera VUELVE a borrar y la
 * sesión se da por cerrada sólo cuando el almacén queda vacío durante una
 * ventana de calma: es el estado de las cookies lo que se espera, no un
 * número de milisegundos tras una acción.
 */
export async function cerrarSesion(page: Page) {
  await page.goto("about:blank")
  const context = page.context()
  const VENTANA_DE_CALMA_MS = 500
  let vaciaDesde = 0
  await expect
    .poll(
      async () => {
        await context.clearCookies()
        const conSesion = (await context.cookies()).filter((cookie) => cookie.name.includes("authjs.session-token")).length
        if (conSesion > 0) {
          vaciaDesde = 0
          return `sesión viva (${conSesion} cookies)`
        }
        vaciaDesde ||= Date.now()
        return Date.now() - vaciaDesde >= VENTANA_DE_CALMA_MS ? "cerrada" : "esperando la calma"
      },
      { timeout: 15_000, intervals: [100] },
    )
    .toBe("cerrada")
}

/**
 * El id del recurso en la URL actual, tomado del **pathname**.
 *
 * `page.url().split("/").pop()` parece equivalente y no lo es. Varias acciones
 * redirigen con un query param —`/compras/<id>?actualizada=creada` en
 * `create-order.ts`, `?actualizada=enviada` en `order-status.ts`— y la ficha
 * puede limpiarlo después de montar, así que la última porción de la URL cruda
 * sale a veces como `<id>?actualizada=creada`. El regex de `toHaveURL` que
 * precede a la lectura no lo detiene: `[^/]+$` acepta la query.
 *
 * Con ese id contaminado la petición siguiente da 404, y el test no se cae ahí:
 * se cae mucho más abajo, esperando un control de una página que nunca cargó.
 * Y como el limpiado del param es una carrera, falla de forma intermitente. Ya
 * costó una vez en `correlativos-secciones.spec.ts`, que pasó 150 s esperando un
 * botón de recepción con un "Recurso no encontrado" en pantalla.
 */
export function idFromUrl(page: Page): string {
  return new URL(page.url()).pathname.split("/").pop() ?? ""
}

/**
 * Asserts the page title, siempre acotado al `h1`.
 *
 * `getByRole("heading", { name })` a secas es ambiguo en cualquier pantalla del
 * shell, por dos motivos independientes:
 *
 * 1. El título se renderiza dos veces — la copia `lg:sr-only` de `PageHeader` y
 *    la del TopBar (que además es un `<p>`, no un heading).
 * 2. El nombre del módulo suele ser substring del `h2` de su estado vacío
 *    ("Recepción" ⊂ "Sin OCs pendientes de recepción"), así que la pantalla
 *    empieza a fallar por strict mode justo cuando se queda sin datos.
 *
 * El subtítulo NO se asserta: en el TopBar es `display:none` bajo 1536px y en la
 * página es `sr-only` en desktop, así que afirmar que "está visible" no dice
 * nada del usuario real.
 */
export async function expectPageTitle(page: Page, name: string | RegExp) {
  await expect(page.getByRole("heading", { level: 1, name })).toBeVisible()
}

/** Select an option inside a Radix Select identified by `id`. */
export async function selectRadixById(page: Page, id: string, option: string | RegExp) {
  await page.locator(`#${id}`).click()
  await page.getByRole("option", { name: option }).first().click()
}

/** Avanza el formulario público PPA al siguiente bloque sin acoplar el spec al layout. */
export async function continuePpaStep(page: Page) {
  await page.getByRole("button", { name: "Continuar", exact: true }).click()
}

/** Pick the current visible-month day in the shared DatePicker component. */
/**
 * Elige HOY en un `DatePicker`.
 *
 * Antes buscaba el primer botón cuyo texto fuera el día del mes, y eso rompe en
 * cuanto la grilla del mes arranca con días del mes anterior: en julio de 2026
 * (el 1 cae miércoles) la primera fila muestra 28, 29 y 30 de **junio**, así que
 * con `.first()` el 29 seleccionado era el 29-06 y el servidor lo rechazaba con
 * "La fecha requerida no puede estar en el pasado". Falla dependiente del
 * calendario, no del código de la aplicación (detectado el 2026-07-29).
 *
 * `react-day-picker` expone la fecha ISO de cada celda en `data-day`, así que se
 * selecciona por valor exacto en vez de por texto. La fecha se calcula en la
 * zona de operación, que es contra la que valida el servidor (`todayInChile`).
 */
export async function pickCurrentMonthDate(
  page: Page,
  triggerName: string | RegExp,
  isoDate?: string,
) {
  const day = isoDate ?? new Date().toLocaleDateString("en-CA", { timeZone: "America/Santiago" })
  // En la solicitud, «Fecha requerida» ya viene sugerida según la urgencia: el
  // botón muestra esa fecha y no «Seleccionar fecha». Su id es estable.
  const trigger = triggerName === "Seleccionar fecha"
    ? page.locator("#requiredDate").or(page.getByRole("button", { name: triggerName })).first()
    : page.getByRole("button", { name: triggerName })
  await trigger.click()
  // Todo se busca dentro del calendario: fuera de un diálogo, el primer `navigation` de la
  // página es el menú lateral. Con la fecha sugerida ya en enero, el 2026-12-22 el «mes
  // anterior» se pulsaba ahí, el calendario no se movía y cayeron 18 pruebas.
  const calendar = page.getByRole("dialog").filter({ has: page.getByRole("grid") }).last()
  await expect(calendar.getByRole("grid")).toBeVisible()
  const cell = calendar.locator(`[data-day="${day}"]:not([data-outside]) button`)
  // Una fecha del mes anterior no tiene celda propia en la grilla: `fixedWeeks`
  // asoma unos días fuera de mes, y esos quedan excluidos por `data-outside`.
  // Retroceder un mes la convierte en celda del mes visible.
  if (await cell.count() === 0) {
    await calendar.getByRole("navigation").getByRole("button").first().click()
  }
  await cell.click()
}

/**
 * Fin del mes **en curso** (hora de Chile) en el año pedido, como «dd-mm-aaaa».
 *
 * Una definición anual cuya fecha programada por defecto es hoy vence a fin de
 * este mes en cada año del período. Escribir «31-10-2026» en la prueba la ataba
 * al mes en que se escribió: el 2026-11-01 las ocurrencias pasaron a vencer el
 * 30-11 y las specs de MIPER dejaron de encontrarlas.
 */
export function finDeMesEnChile(year: number): string {
  const [, month] = new Date().toLocaleDateString("en-CA", { timeZone: "America/Santiago" }).split("-").map(Number)
  const last = new Date(Date.UTC(year, month!, 0)).getUTCDate()
  return `${String(last).padStart(2, "0")}-${String(month).padStart(2, "0")}-${year}`
}

/** Año en curso en hora de Chile. */
export function anioEnChile(): number {
  return Number(new Date().toLocaleDateString("en-CA", { timeZone: "America/Santiago" }).slice(0, 4))
}

/**
 * Contesta «¿Quién responde?» del creador de actividades del PDTP
 * (`pdtp-activity-creator.tsx`). Es un campo de texto mientras
 * `pdtpResponsibleCatalog` está vacío y un Select en cuanto tiene una fila, que
 * otros specs del PDTP escriben como efecto secundario: cuál aparece depende del
 * orden de la suite. En el Select se elige por nombre, y quien llama siembra el
 * suyo: la primera opción puede ser el responsable temporal de otro spec, que lo
 * borra al terminar y hace que el servidor rechace el guardado.
 *
 * Se ubica por id: por rótulo, «¿Quién responde?» nombra también al grupo de la
 * pregunta.
 */
export async function setPdtpResponsable(page: Page, name: string) {
  const field = page.locator("#guided-responsible")
  const tagName = await field.evaluate((el) => el.tagName)
  if (tagName === "INPUT") {
    await field.fill(name)
  } else {
    await field.click()
    await page.getByRole("option", { name, exact: true }).click()
  }
}

/**
 * Fill the PPA form using manual identification (no RUT verification).
 * This is the only reliable path for offline tests since the server
 * worker lookup requires network. Shared by e2e/ppa-offline.spec.ts and
 * e2e/tae-ppa-coexistence.spec.ts.
 */
export async function fillManualPpaForm(page: Page, faena = "Faena E2E") {
  await page.getByRole("button", { name: "No estoy en la lista" }).click()

  // PPA-001: cuando se entró por el enlace acreditado la faena ya viene fijada
  // y su selector queda deshabilitado — no hay nada que elegir.
  const worksiteSelect = page.locator("#worksite")
  if (await worksiteSelect.isEnabled()) {
    await worksiteSelect.click()
    await page.getByRole("option", { name: faena }).first().click()
  }

  await page.locator("#wname").fill("Trabajador Offline E2E")

  await selectRadixById(page, "tipo", "Conductor Batea")
  await continuePpaStep(page)

  await page.getByTestId("cambio-no").click()
  await page.getByTestId("peligro-no").click()

  await page.getByRole("checkbox", { name: "Elementos de protección personal" }).check()
  await page.getByRole("checkbox", { name: "Herramientas adecuadas y en buen estado" }).check()
  await continuePpaStep(page)

  await page.getByTestId("seguro-si").click()
}

/**
 * ¿Puede este navegador respaldar un `Blob`?
 *
 * Existe por un diagnóstico que casi se publica como defecto de la aplicación.
 * En la primera corrida en WebKit, el escenario offline del TAE fallaba: la
 * carga no llegaba a la cola. La conclusión fácil —"el TAE offline no funciona
 * en Safari"— era **falsa**, y habría mandado a alguien a buscar un fallo que
 * no existe en un flujo de terreno.
 *
 * La causa real es del entorno: en el WebKit que Playwright instala aquí,
 * `await new Blob(["hola"]).text()` lanza `NotReadableError: The I/O read
 * operation failed`. No es IndexedDB ni el Service Worker: un `Blob` en memoria
 * **no se puede releer**, así que nada que adjunte fotos puede funcionar. No
 * dice nada sobre Safari real en un iPhone.
 *
 * Se comprueba en tiempo de ejecución en vez de anotarse en una lista: el día
 * que el binario se arregle, los escenarios vuelven solos.
 */
export async function blobStorageWorks(page: Page): Promise<boolean> {
  return page.evaluate(async () => {
    try {
      return (await new Blob(["probe"]).text()) === "probe"
    } catch {
      return false
    }
  })
}

/**
 * Un registro de lista, sea fila o tarjeta.
 *
 * `DataTable` renderiza **las dos representaciones** y oculta una por CSS según
 * el ancho (contrato de TASK-UI-004). Las pruebas escritas con
 * `getByRole("row")` sólo veían la de escritorio, así que bajo un proyecto móvil
 * fallaban por construcción — y ese fallo se leyó, la primera vez, como si la
 * pantalla estuviera rota en el teléfono.
 *
 * Los roles de Playwright respetan `display:none`, de modo que en cada ancho
 * sólo una de las dos ramas resuelve: la unión localiza el registro en ambos sin
 * que la prueba tenga que saber en qué viewport corre.
 */
export function listRecord(page: Page, text: RegExp | string) {
  const filter = typeof text === "string" ? { hasText: text } : { hasText: text }
  return page.getByRole("row").filter(filter).or(page.getByRole("article").filter(filter))
}

/**
 * Rótulo del envío en `/recepcion/nueva`, que sigue a la etapa elegida.
 *
 * En oficina nada "se recibe" —esa etapa no suma stock ni cierra ítems—, así
 * que el botón dice qué hace de verdad. Cada spec debe pedir el rótulo de *su*
 * etapa: un texto único para las dos volvería a dejar pasar un clic en la etapa
 * equivocada.
 */
export function receiptSubmitName(stage: "Oficina" | "Faena"): string {
  return stage === "Oficina" ? "Registrar llegada a oficina" : "Registrar recepción en faena"
}

/**
 * La tarjeta que elige la etapa en `/recepcion/nueva`.
 *
 * El regex va anclado al inicio del nombre accesible por dos razones: la tarjeta
 * ahora incluye su avance en el nombre ("Recepción en faena 6 unidad"), y sin
 * ancla "Recepción en faena" es subcadena del rótulo del envío ("Registrar
 * recepción en faena"), que resolvía a dos elementos en modo estricto.
 */
export function receiptStageCard(page: Page, stage: "Oficina" | "Faena") {
  return page.getByRole("button", { name: new RegExp(`^Recepción en ${stage}`, "i") })
}

/**
 * Los toast de Sonner tapan botones; que no quede ninguno evita clics perdidos.
 *
 * Los cierra por su botón «Cerrar notificación» en vez de esperar a que se vayan solos. Sonner no cierra un aviso mientras cree que
 * el puntero está sobre la pila, y esa pausa puede quedar pegada: tras tocar el «Deshacer» de un aviso (un botón del propio toast) el
 * puntero queda sobre la pila y, aun moviendo el mouse a otra parte, dos avisos seguían ahí 15 s después y tapaban «Ver cambios» de
 * la barra de borrador de las pautas (`mantencion-3b-pautas`, 2026-12-02; intermitente: otras corridas lo soltaban a los 4 s).
 * Esperar con `toHaveCount(0)` depende de ese reloj; el botón de cierre no depende ni del reloj ni del puntero.
 */
export async function waitForToastsToClear(page: Page) {
  const toasts = page.locator("[data-sonner-toast]")
  await expect(async () => {
    for (const close of await page.getByRole("button", { name: "Cerrar notificación", exact: true }).all()) {
      // Un aviso puede irse solo mientras tanto: el clic perdido no es un fallo, el conteo de abajo es la condición.
      await close.click({ timeout: 2_000 }).catch(() => undefined)
    }
    await expect(toasts).toHaveCount(0, { timeout: 1_000 })
  }).toPass({ timeout: 15_000 })
}

/**
 * Cierra la etapa de faena de una OC `via_oficina` por su guía de despacho.
 *
 * Desde que existe la GDI, esa etapa **ya no se registra desde
 * `/recepcion/nueva`**: la recepción en oficina prepara la guía y el servidor
 * rechaza el atajo con "La recepción final debe cotejarse con la guía X". Son
 * dos eventos físicos distintos —el despacho saca stock de oficina, el cotejo
 * lo ingresa en faena— y esta función recorre ambos.
 *
 * Se entra desde la página que muestre el enlace `GDI-…`: el comprobante de la
 * recepción en oficina, o la fila de `/recepcion` con su botón "Completar
 * guía"/"Cotejar" (hoy "Completar despacho"/"Confirmar llegada a faena").
 */
export async function dispatchAndReceiveGuide(page: Page) {
  const guideLink = page.getByRole("link", { name: /^GDI-\d{6}$/ }).first()
  await expect(guideLink).toBeVisible({ timeout: 30_000 })
  await guideLink.click()
  await expect(page).toHaveURL(/\/bodega\/guias\/[^/?]+$/, { timeout: 15_000 })
  await dispatchGuideAndConfirm(page)
}

/** Los dos eventos, ya estando en `/bodega/guias/<id>`. */
export async function dispatchGuideAndConfirm(page: Page) {
  await waitForToastsToClear(page)
  await page.getByRole("button", { name: /^Despachar$/ }).click()
  await page.getByRole("dialog").getByRole("button", { name: /^Despachar$/ }).click()
  await expect(page.getByText("Despachada").first()).toBeVisible({ timeout: 15_000 })

  await waitForToastsToClear(page)
  await page.getByRole("button", { name: /Confirmar recepción/i }).click()
  await page.getByRole("dialog").getByRole("button", { name: /Confirmar recepción/i }).click()
  // La señal es que la acción ya no se ofrece, no el texto «Recibida»: desde el
  // 2026-10-05 ese texto también es el encabezado de la columna de cantidades
  // recibidas, así que aparecía antes de que el servidor confirmara y el test
  // navegaba con la guía todavía despachada.
  await expect(page.getByRole("dialog")).toHaveCount(0, { timeout: 15_000 })
  await expect(page.getByRole("button", { name: /Confirmar recepción/i })).toHaveCount(0, { timeout: 15_000 })
}

/**
 * Coteja **todas** las guías activas de una OC entrando desde `/recepcion`.
 *
 * Cada recepción en oficina prepara su propia GDI, así que una entrega parcial
 * más su saldo dejan dos, y la OC no abandona la cola hasta cerrarlas ambas.
 * Mientras haya guía activa la fila ofrece "Completar despacho" (borrador) o
 * "Confirmar llegada a faena" (despachada) en lugar de "Recibir".
 */
export async function clearGuidesFromReceptionQueue(page: Page, orderCode: string, guias: number) {
  for (let vuelta = 1; vuelta <= guias; vuelta++) {
    await page.goto(`/recepcion?q=${orderCode}`)
    const accion = page.getByRole("link", { name: /Completar despacho|Confirmar llegada/ }).first()
    // `toBeVisible` y no `count()`: la tabla la pinta un componente de cliente,
    // así que `page.goto` resuelve antes de que existan las filas. Un `count()`
    // ahí devuelve 0 y el bucle se saltaba las guías **en silencio**, dejándolas
    // en borrador; el test moría mucho después, en una aserción de historial.
    await expect(accion, `sin guía activa de ${orderCode} en la vuelta ${vuelta} de ${guias}`)
      .toBeVisible({ timeout: 30_000 })
    await accion.click()
    await expect(page).toHaveURL(/\/bodega\/guias\/[^/?]+$/, { timeout: 15_000 })
    await dispatchGuideAndConfirm(page)
  }
}

/** Emite la OC desde su detalle: «Emitir OC» es un clic, sin confirmación. */
export async function issueOrderFromDetail(page: Page) {
  const trigger = page.getByRole("button", { name: "Emitir OC", exact: true })
  await expect(trigger).toBeVisible({ timeout: 30_000 })
  await trigger.click()
}

/** PDF mínimo válido: `validateFileBuffer` valida por magic bytes, no por extensión. */
export const QUOTATION_PDF = Buffer.from("%PDF-1.4\n1 0 obj\n<<>>\nendobj\ntrailer\n<<>>\n%%EOF\n", "latin1")

/**
 * Adjunta una cotización al primer ítem del formulario de solicitud.
 *
 * Enviar repuestos/servicios exige **al menos una** cotización: sin ninguna, la
 * solicitud quedaba sin salida (aprobar exige elegir una ganadora y adjuntarlas
 * exige estado borrador, al que ya no se vuelve). La justificación en notas sólo
 * releva del mínimo de 3.
 *
 * `persistDraft` descarta en silencio los archivos sin proveedor o sin monto, así
 * que ambos campos se llenan aquí.
 */
export async function attachQuotation(page: Page, amount: string, supplier = "Proveedor E2E") {
  await page.locator('input[type="file"][id^="cot-"]').first().setInputFiles({
    name: "cotizacion-e2e.pdf",
    mimeType: "application/pdf",
    buffer: QUOTATION_PDF,
  })
  // La fila recién agregada es la última. Con proveedores sembrados el campo es
  // un Select de Radix (un <button>, no un input), así que se elige del listado.
  const supplierField = page.locator('[id^="cot-sup-"]').last()
  await expect(supplierField).toBeVisible()
  await supplierField.click()
  await page.getByRole("option", { name: supplier, exact: true }).click()
  await expect(supplierField).toContainText(supplier)
  await page.locator('[id^="cot-amt-"]').last().fill(amount)
}

/**
 * Espera a que el borrador termine de guardar. Los archivos se suben en ese
 * paso, así que continuar antes dejaría la solicitud sin cotizaciones.
 *
 * La señal es la desaparición de la cotización pendiente del formulario: al
 * guardar con éxito el servidor se queda con el archivo y el cliente lo saca de
 * la lista.
 * El indicador "Guardado HH:MM" no sirve: es efímero y depende del reloj.
 */
export async function waitForDraftSaved(page: Page) {
  await expect(page.getByText("cotizacion-e2e.pdf")).toBeHidden({ timeout: 30_000 })
}

/**
 * Abre el borrador más reciente del tipo indicado desde el listado.
 *
 * Con reintento porque el clic puede caer antes de que la lista hidrate y
 * entonces no navega (la causa recurrente de fallas sólo-en-CI de este repo), y
 * porque el server action que crea el borrador puede no haber commiteado cuando
 * llegamos al listado.
 */
export async function openLatestDraft(page: Page, prefix: "REP" | "SER") {
  const link = page.getByRole("link", { name: new RegExp(`^Ver solicitud ${prefix}-`) })
  await expect(async () => {
    await page.goto("/solicitudes?estado=draft")
    await expect(link.first()).toBeVisible({ timeout: 5_000 })
    await link.first().click()
    await expect(page).toHaveURL(/\/solicitudes\/(?!nueva$)[^/]+$/, { timeout: 5_000 })
  }).toPass({ timeout: 60_000 })
}

/**
 * PNG mínimo válido (1×1, cabecera real).
 *
 * `validateFileBuffer` valida por magic bytes, no por extensión, así que un
 * archivo de mentira se rechaza en el servidor; y en el cliente, sin bytes de
 * imagen de verdad el navegador no le da dimensiones al `<img>`.
 */
export const MINIMAL_PNG = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=",
  "base64",
)

/** La plantilla aprobada del fixture: Anexo 2 de extintores, cinco ítems puntuables. */
export const PLANTILLA_INSPECCION = "Inspección de Estado de Extintores"

/** Un token por proceso para que dos corridas no colisionen en la misma base sembrada. */
const RUN_INSPECCION = Date.now().toString(36).toUpperCase().slice(-5)
let contadorInspeccion = 0

/**
 * Da de alta una inspección desde el diálogo "Nueva inspección" y la deja abierta.
 *
 * Estaba copiado literalmente en cinco specs, y por eso un cambio de una línea en la UI
 * rompió los cinco: `inspection-run-list.tsx` empezó a anteponer el tipo a cada opción de
 * plantilla —"Inspección · Inspección de Estado de Extintores · E2E"— y las cinco copias
 * la buscaban con una regex anclada que ya no calzaba. Vive acá para que el próximo
 * cambio de ese estilo sea una línea y no cinco.
 *
 * El match es por **sufijo** (`nombre · versión`) a propósito: identifica la plantilla sin
 * depender de cómo la UI decore el prefijo.
 */
export async function crearInspeccion(page: Page, opciones: {
  /** Prefijo del identificador, para distinguir el origen en la bandeja. */
  prefijo?: string
  /** Identificación completa, cuando el test necesita fijarla. */
  identificacion?: string
  origen?: string
  sujetoInventario?: string
} = {}): Promise<{ identificacion: string; url: string }> {
  const identificacion = opciones.identificacion
    ?? `${opciones.prefijo ?? "E2E"}-${RUN_INSPECCION}-${++contadorInspeccion}`

  await page.goto("/prevencion/inspecciones")
  await expectPageTitle(page, "Inspecciones")

  await page.getByRole("button", { name: "Nueva inspección" }).click()
  const dialog = page.getByRole("dialog", { name: "Nueva inspección" })
  await dialog.getByLabel("Plantilla").click()
  await page.getByRole("option", { name: `${PLANTILLA_INSPECCION} · E2E` }).click()
  await dialog.getByLabel("Faena de la inspección").click()
  await page.getByRole("option", { name: "Faena E2E", exact: true }).click()

  if (opciones.origen) {
    // «Origen» vive en «Más opciones», plegado por defecto: es un dato avanzado con valor por defecto.
    const masOpciones = dialog.getByText(/^Más opciones/)
    if (await masOpciones.isVisible()) await masOpciones.click()
    await dialog.getByLabel("Origen").click()
    await page.getByRole("option", { name: opciones.origen, exact: true }).click()
  }
  if (opciones.sujetoInventario) {
    await dialog.getByLabel("Sujeto inspeccionado").click()
    await page.getByRole("option", { name: opciones.sujetoInventario }).click()
  } else {
    await dialog.locator('input[name="subjectType"]').fill("extintor")
    await dialog.locator('input[name="subjectLabel"]').fill(identificacion)
  }

  await dialog.getByRole("button", { name: "Crear" }).click()
  await expect(page.locator('[role="dialog"]')).not.toBeVisible({ timeout: 30_000 })

  // Crear ahora abre la inspección: `inspection-run-list.tsx:506` hace `router.push` al
  // detalle. Las copias de este helper seguían buscando la fila en la bandeja y esperaban
  // 30 s por algo que ya no se renderiza, porque la navegación ya había ocurrido. Se
  // tolera cualquiera de los dos flujos en vez de fijar el actual: la bandeja sigue siendo
  // el camino cuando la creación no redirige.
  //
  // El diálogo se cierra antes de que termine el `router.push`: mirar la URL una sola vez
  // en ese instante mandaba a buscar una fila que la navegación ya en curso iba a quitar
  // (bajo carga, 30 s de espera en vano). Se espera a lo primero que ocurra.
  const detalle = /\/prevencion\/inspecciones\/[^/?]+$/
  const fila = page.getByRole("row").filter({ hasText: identificacion }).first()
  const enDetalle = () => detalle.test(new URL(page.url()).pathname)
  await expect.poll(async () => enDetalle() || await fila.isVisible(), { timeout: 30_000 }).toBe(true)
  if (!enDetalle()) {
    // La fila puede asomar mientras la navegación sigue en curso: abrirla lleva al mismo
    // detalle, y si la navegación gana y la fila desaparece, ya se está donde se quería.
    await fila.getByRole("link").first().click({ timeout: 10_000 }).catch((error: unknown) => {
      if (!enDetalle()) throw error
    })
  }
  await expect(page).toHaveURL(detalle, { timeout: 30_000 })

  return { identificacion, url: page.url() }
}

/**
 * Responde un ítem de la inspección abierta.
 *
 * El ítem de la captura es UN solo árbol y su resultado es un grupo de radios
 * (`ChoiceCardGroup variant="compact"`): `radiogroup` «Resultado de {ítem}» y, dentro, el
 * `radio` con el nombre del resultado («Cumple», «No cumple», «Bueno»…). En una prenda de la
 * matriz de EPP hay dos grupos, «Resultado de Casco: usa» y «Resultado de Casco: estado».
 *
 * El grupo se busca por `grupoDeResultado`: el nombre accesible lleva la etiqueta completa del ítem
 * y los specs nombran sólo su comienzo.
 *
 * Antes la pantalla pintaba DOS veces cada ítem —tarjetas para móvil (`item-mobile-*`) y tabla
 * para escritorio (`item-desktop-*`)— con idéntico `aria-label`, una oculta por CSS según el
 * breakpoint, y `getByLabel` resolvía a dos elementos. Ya no es así en la captura, pero la
 * lectura todavía lo hace, así que `campoInspeccion` sigue filtrando por visibilidad en vez de
 * tomar `.first()` (el primero del DOM es la tarjeta móvil, oculta en escritorio).
 *
 * El comentario vive plegado en un `details` («Agregar comentario o foto»), que se abre solo
 * cuando el resultado exige motivo: `abrirComentarioInspeccion` lo abre si hace falta.
 */
export async function responderItemInspeccion(
  page: Page,
  item: string,
  resultado: string,
  comentario?: string,
) {
  const grupo = await grupoDeResultado(page, item)
  await grupo.getByRole("radio", { name: resultado, exact: true }).click()
  if (comentario !== undefined) {
    await (await abrirComentarioInspeccion(page, item)).fill(comentario)
  }
}

/**
 * El `radiogroup` «Resultado de {ítem}» de la captura.
 *
 * El nombre accesible lleva la etiqueta COMPLETA del ítem («Resultado de Manómetro: aguja en zona
 * verde.») y los specs nombran sólo su comienzo, así que el nombre se busca por subcadena. Con una
 * sola excepción: en la matriz de EPP «Resultado de Casco» es prefijo de «Resultado de Casco: usa» y
 * de «Resultado de Casco: estado»; si uno de los grupos se llama EXACTAMENTE como se pidió, manda ése.
 */
export async function grupoDeResultado(page: Page, item: string) {
  const nombre = `Resultado de ${item}`
  const exacto = page.getByRole("radiogroup", { name: nombre, exact: true })
  const parcial = page.getByRole("radiogroup", { name: nombre })
  // Se espera a que haya alguno de los dos antes de decidir: contar sin esperar elegiría el parcial
  // sólo porque la pantalla todavía no hidrató.
  await exacto.or(parcial).first().waitFor({ state: "visible" }).catch(() => undefined)
  return (await exacto.count()) > 0 ? exacto.first() : parcial.first()
}

/**
 * Afirma qué resultado tiene un ítem de la captura: el radio marcado de su grupo, o ninguno
 * (`null`, «Sin responder»: el grupo no marca nada).
 */
export async function expectResultadoItem(page: Page, item: string, resultado: string | null, opciones: { timeout?: number } = {}) {
  const grupo = await grupoDeResultado(page, item)
  if (resultado === null) {
    await expect(grupo.getByRole("radio", { checked: true })).toHaveCount(0, opciones)
  } else {
    await expect(grupo.getByRole("radio", { name: resultado, exact: true, checked: true })).toBeVisible(opciones)
  }
}

/**
 * Deja visible el campo «Comentario de {ítem}» y lo devuelve.
 *
 * El comentario vive dentro de un `details` plegado («Agregar comentario o foto»), y
 * Playwright considera no visible lo que está en un `details` cerrado, así que `fill`
 * esperaría hasta agotar el tiempo. En una prenda de la matriz el `details` es uno solo y
 * contiene el comentario de las dos dimensiones. Tres detalles:
 *   - si el campo ya está pintado (el `details` se abrió solo porque el resultado exige
 *     motivo) no se toca nada;
 *   - se abre con un clic en el `summary`, igual que una persona;
 *   - un clic sobre un `details` que justo se abrió solo lo cerraría, así que tras cada clic se
 *     comprueba y se reintenta en vez de asumir.
 */
export async function abrirComentarioInspeccion(page: Page, item: string) {
  const campo = campoInspeccion(page, `Comentario de ${item}`)
  // El más interno de los `details` cerrados que contienen al campo.
  const resumen = page
    .locator("details:not([open])")
    .filter({ has: page.getByLabel(`Comentario de ${item}`, { exact: false }) })
    .last()
    .locator(":scope > summary")
  for (let intento = 0; intento < 3; intento++) {
    if ((await campo.count()) > 0) return campo
    if ((await resumen.count()) > 0) await resumen.click()
    try {
      await campo.waitFor({ state: "visible", timeout: 1_500 })
      return campo
    } catch {
      // Se abrió y el clic lo cerró, o todavía no hidrata: se vuelve a mirar.
    }
  }
  return campo
}

/**
 * El control de un ítem, sólo el que está realmente pintado.
 *
 * La vista de lectura todavía pinta tarjeta (`md:hidden`) y tabla (`hidden md:block`) a la vez
 * —I-06—, así que `getByLabel` resuelve a dos elementos y Playwright aborta por strict mode.
 * Se filtra por visibilidad en vez de tomar `.first()` porque el primero del DOM es la tarjeta
 * móvil, que en escritorio está oculta. En la captura, que es un solo árbol, el filtro es
 * inocuo.
 *
 * Con el grupo de radios, `Resultado de {ítem}` nombra al `radiogroup`, no a un campo: para
 * elegir un resultado usa `responderItemInspeccion`. Para el comentario plegado en su
 * `details`, `abrirComentarioInspeccion` lo deja visible antes de escribir.
 */
export function campoInspeccion(page: Page, label: string) {
  return page.getByLabel(label, { exact: false }).filter({ visible: true })
}

/**
 * Texto del árbol que está realmente pintado.
 *
 * Al menos quince pantallas de este repo renderizan el mismo contenido dos veces —tarjetas
 * `md:hidden` y tabla `hidden md:block`— y ambas quedan en el DOM. El matiz que decide cada
 * caso: `getByRole()` ignora los nodos ocultos por defecto y sobrevive; `getByText()`,
 * `getByLabel()` y `locator()` **no** filtran, así que o revientan por strict mode o se
 * cuelgan esperando a que aparezca un nodo que nunca será visible.
 *
 * Ese segundo caso es el más engañoso: `getByText("En ejecución").first()` devolvía el badge
 * móvil oculto y esperaba treinta segundos por él, lo que se leía como si el guardado no
 * hubiera ocurrido cuando en realidad sí había ocurrido.
 */
/**
 * Elige un equipo de flota en el combobox «Equipo de flota» del ítem de
 * repuestos/servicios (2026-11-07). Busca por patente o código y confirma que
 * el campo muestre la etiqueta elegida.
 */
export async function pickVehicle(page: Page, plateOrCode: string) {
  const combo = page.getByRole("combobox", { name: "Equipo de flota" }).first()
  await combo.click()
  await combo.fill(plateOrCode)
  await page.getByRole("option", { name: new RegExp(plateOrCode) }).first().click()
  await expect(combo).toHaveValue(new RegExp(plateOrCode))
}

export function textoVisible(page: Page, text: string | RegExp) {
  return page.getByText(text).filter({ visible: true })
}

/**
 * Completa el asistente de "Nuevo producto" desde el paso 1 y lo envía.
 *
 * Los specs que sólo necesitan **un** producto en el catálogo lo creaban con
 * `form.requestSubmit()` desde el paso 1, para no recorrer pasos que no estaban
 * probando. Ese atajo dejó de guardar: desde que el pie del asistente cambia el
 * `type` del botón según el paso, el envío del paso 1 avanza al 2 en vez de
 * crear, y el panel se quedaba abierto en "Atributos" hasta agotar el timeout.
 *
 * Recibe el panel ya abierto y con el paso 1 lleno (nombre y categoría): el
 * camino de variantes tiene su propia cobertura en `admin-flow.spec.ts`.
 */
export async function enviarAsistenteDeProducto(page: Page, panel: Locator) {
  await panel.getByRole("button", { name: /Siguiente/ }).click()
  // Paso 2 (atributos): desde 76368e40 el asistente sugiere una escala de tallas
  // por el nombre y la deja marcada («Guante …» marca las de guantes y el pie pasa
  // a «Crear 4 productos»). Este helper crea un solo producto sin variantes, así
  // que elige «Sin tallas» cuando hubo sugerencia.
  const sinTallas = panel.getByRole("radiogroup", { name: "Escala de tallas" }).getByRole("radio", { name: "Sin tallas", exact: true })
  await expect(sinTallas).toBeVisible()
  if (await sinTallas.getAttribute("aria-checked") !== "true") await sinTallas.click()
  await expect(sinTallas).toHaveAttribute("aria-checked", "true")
  await panel.getByRole("button", { name: /Siguiente/ }).click()
  // `nextStep` regenera las variantes en un `setTimeout(0)`, así que el pie se
  // vuelve a montar justo después de cambiar de paso: se espera al botón final
  // antes de clickearlo o el clic cae sobre un nodo que se está desmontando.
  const crear = panel.getByRole("button", { name: "Crear producto" })
  await expect(crear).toBeVisible({ timeout: 15_000 })
  await crear.click()
  await expect(page.locator('[role="dialog"]')).not.toBeVisible({ timeout: 30_000 })
}

/**
 * Confirma el cierre de una inspección esperando a que el pie del diálogo se
 * asiente.
 *
 * El botón de confirmar lleva `disabled={… || saving}`, y `saving` sigue al
 * autoguardado: llenar el acta sube la revisión y el debounce dispara ~1200 ms
 * después, justo cuando el test hace clic. Hasta 2026-09-24 ese guardado, que
 * revalida la ruta, además volvía a montar la plataforma entera (`AppShell`
 * exportado como objeto `memo`): de ahí el "element was detached from the DOM"
 * y el acta vaciada de la prueba inestable. Esperar a que el botón esté
 * habilitado deja pasar ese guardado antes de tocarlo.
 */
export async function confirmarDeclararEjecutada(page: Page) {
  const dialogo = page.getByRole("dialog").filter({ visible: true })
  const confirmar = dialogo.getByRole("button", { name: "Declarar ejecutada" })
  await expect(confirmar).toBeEnabled({ timeout: 30_000 })
  /*
   * Esperar a que esté habilitado no alcanza: el autoguardado puede dispararse
   * ENTRE esa espera y el clic y deshabilitar el botón mientras Playwright
   * intenta pulsar. Reintentar el par clic + cierre absorbe esa carrera sin
   * tapar un fallo real: si el diálogo no se cierra nunca, el `toPass` igual
   * termina en rojo.
   */
  await expect(async () => {
    await confirmar.click({ timeout: 5_000 })
    await expect(page.locator('[role="dialog"]')).not.toBeVisible({ timeout: 10_000 })
  }).toPass({ timeout: 60_000 })
}
