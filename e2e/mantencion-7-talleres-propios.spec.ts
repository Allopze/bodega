import { expect, test, type Browser, type Locator, type Page } from "@playwright/test"
import { cerrarSesion, expectPageTitle, pickCurrentMonthDate } from "./helpers"
import { withSql } from "./mantencion-3-helpers"
import { anularOtsEnContextoPropio, crearOtComoJefatura, type OtCreada } from "./mantencion-ot-helpers"
import { CORRIDA, JEFE, NOMBRE_MECANICO, entrarPlataforma, equipoDePrueba, esc, vigilarConsola } from "./notas-pedido-helpers"

/**
 * Talleres propios de Chome en Mantención (2026-12-17), con la interfaz real.
 *
 *   a  la jefatura crea desde Catálogos un taller PROPIO SUELTO (sin faena): la fila dice Tipo «Propio» y Faena «Sin faena»
 *   b  una OT de un equipo de Biodiversa llega a «asignada» y la jefatura registra su ingreso desde el PC eligiendo ese
 *      taller; la ficha dice «Propio · <taller>» en la etapa de ingreso y la base guarda el taller de la OT
 *   c  el Historial ofrece «Propio · <taller>» en «Hecho por»; al elegirlo, la lista trae la fila de esa OT y «Externo» no
 *   d  la jefatura desactiva el taller desde el catálogo (la fila pasa a «Inactiva»)
 *
 * El taller es SUELTO a propósito: la preselección del ingreso («Sin taller (en la faena)») de las demás specs depende de que la
 * faena del equipo no tenga un taller propio, y un taller sin faena no la cambia. Los nombres llevan `QA_` y un sufijo por corrida;
 * la limpieza (`afterAll`) anula la OT y deja el taller desactivado aunque una prueba falle a medias.
 *
 * Autocontenida: no depende de lo que dejaron las demás specs. Usuario de `e2e/fixtures/mantencion-setup.ts` (contraseña
 * `chome2026`): `jefe.mant@` (jefe_mantencion, alcance global: administra los catálogos y registra el ingreso de cualquier OT).
 *
 * Locators según «Locators in this repository» de qa/AGENTS.md: `getByRole` (ignora lo oculto) y `exact: true` donde un rótulo es
 * prefijo de otro («Taller» / «Taller propio»).
 */

test.setTimeout(240_000)

const TALLER = `QA_ Taller propio ${CORRIDA}`
const FALLA = "QA_ Ruido en la caja de cambios (talleres propios)"
const MOTIVO_LIMPIEZA = "QA_ Fin de la prueba de talleres propios"
const BASE_URL_POR_DEFECTO = "http://localhost:3100"
const TABLA = "Trabajos de mantención"

/** El taller de la prueba tal como lo guarda el catálogo; `null` si aún no existe. */
async function tallerDeLaPrueba(): Promise<{ id: string; kind: string; worksiteId: string | null; isActive: boolean } | null> {
  return withSql(async (sql) => {
    const [row] = await sql`select id, kind, worksite_id, is_active from mant_workshops where name = ${TALLER}`
    return row ? { id: row.id as string, kind: row.kind as string, worksiteId: row.worksite_id as string | null, isActive: row.is_active as boolean } : null
  })
}

/** Lo que la OT guardó de su ingreso a taller. */
async function ingresoDeLaOt(otId: string) {
  return withSql(async (sql) => {
    const [row] = await sql`select status, workshop_kind, workshop_id, workshop_name from mant_work_orders where id = ${otId}`
    return row
      ? { status: row.status as string, kind: row.workshop_kind as string | null, workshopId: row.workshop_id as string | null, name: row.workshop_name as string | null }
      : null
  })
}

/**
 * Abre un `OptionSelect` (Radix) por su nombre accesible y elige la opción exacta. La lista sólo se vuelve a abrir si no quedó abierta:
 * un clic antes de hidratar mueve el foco pero no corre el manejador, y otro sobre una lista abierta la cierra.
 */
async function elegirOpcion(page: Page, ambito: Locator, campo: string | RegExp, opcion: string) {
  const control = ambito.getByRole("combobox", { name: campo, ...(typeof campo === "string" ? { exact: true } : {}) })
  const item = page.getByRole("option", { name: opcion, exact: true })
  await expect(async () => {
    if (!(await item.isVisible())) await control.click()
    await item.click({ timeout: 3_000 })
  }).toPass({ timeout: 30_000 })
}

/** Abre un diálogo o una hoja cuyo disparador es un botón de React: se reintenta el clic hasta verlo (si el clic llega antes de hidratar, no pasa nada). */
async function abrir(disparador: Locator, destino: Locator) {
  await expect(async () => {
    if (!(await destino.isVisible())) await disparador.click()
    await expect(destino).toBeVisible({ timeout: 5_000 })
  }).toPass({ timeout: 60_000 })
}

test.describe.serial("Talleres propios", () => {
  let equipo = { id: "", code: "", plate: "", worksiteId: "" }
  let ot: OtCreada | null = null

  test.beforeAll(async () => {
    equipo = await equipoDePrueba()
  })

  // La limpieza es parte de la prueba: aunque una falle a medias, la OT no queda abierta (el equipo vuelve a «Operativo» para las demás
  // specs) ni el taller activo (no aparece en los selectores de la base compartida).
  test.afterAll(async ({ browser, baseURL }: { browser: Browser; baseURL?: string }) => {
    try {
      if (ot) {
        const actual = await ingresoDeLaOt(ot.otId)
        if (actual && actual.status !== "anulada") await anularOtsEnContextoPropio(browser, baseURL ?? BASE_URL_POR_DEFECTO, [ot], MOTIVO_LIMPIEZA)
      }
    } finally {
      await withSql((sql) => sql`update mant_workshops set is_active = false, updated_at = now() where name = ${TALLER} and is_active`)
    }
  })

  test("a · la jefatura crea un taller propio suelto desde Catálogos", async ({ page }) => {
    const errores = vigilarConsola(page)
    await entrarPlataforma(page, JEFE)
    await page.goto("/mantencion/catalogos?catalogo=talleres")
    await expectPageTitle(page, "Catálogos: marcas, talleres, conductores, tipos y aceites")

    // Con el catálogo vacío el botón es el llamado del estado vacío y con filas va en la cabecera: nunca están los dos.
    const dialogo = page.getByRole("dialog", { name: "Nuevo taller" })
    await abrir(page.getByRole("button", { name: "Nuevo taller", exact: true }), dialogo)

    // «Tipo» y «Faena» no traen valor por defecto: hay que elegirlos. «Faena» sólo aparece con el tipo Propio.
    await expect(dialogo.getByRole("combobox", { name: "Faena", exact: true })).toHaveCount(0)
    await elegirOpcion(page, dialogo, "Tipo", "Propio")
    await elegirOpcion(page, dialogo, "Faena", "Sin faena (taller suelto)")
    await dialogo.getByRole("textbox", { name: "Nombre del taller" }).fill(TALLER)
    await dialogo.getByRole("button", { name: "Agregar", exact: true }).click()
    await expect(dialogo).toHaveCount(0, { timeout: 30_000 })

    // La tabla agrega las columnas «Tipo» y «Faena»; la fila del taller suelto dice «Propio» y «Sin faena». Las columnas
    // ordenables se nombran por su botón («Ordenar por Tipo»).
    await expect(page.getByRole("columnheader", { name: "Ordenar por Tipo", exact: true })).toBeVisible()
    await expect(page.getByRole("columnheader", { name: "Ordenar por Faena", exact: true })).toBeVisible()
    const fila = page.getByRole("row").filter({ hasText: TALLER })
    await expect(fila).toHaveCount(1, { timeout: 30_000 })
    await expect(fila.getByRole("cell", { name: "Propio", exact: true })).toBeVisible()
    await expect(fila.getByRole("cell", { name: "Sin faena", exact: true })).toBeVisible()

    // Lo que quedó en el catálogo: propio, sin faena y activo.
    expect(await tallerDeLaPrueba()).toMatchObject({ kind: "interno", worksiteId: null, isActive: true })
    expect(errores).toEqual([])
    await cerrarSesion(page)
  })

  test("b · la jefatura registra el ingreso de una OT desde el PC eligiendo el taller propio", async ({ page }) => {
    const taller = await tallerDeLaPrueba()
    expect(taller, "depende del paso a").not.toBeNull()
    expect(equipo.code, "Biodiversa necesita un equipo operativo sin OT abierta").not.toBe("")

    // La OT parte «asignada» al mecánico de Biodiversa, por la interfaz (como en producción); la helper deja la sesión cerrada.
    ot = await crearOtComoJefatura(page, { equipo: equipo.code, mecanico: NOMBRE_MECANICO, falla: FALLA })
    const errores = vigilarConsola(page)
    await entrarPlataforma(page, JEFE)
    await page.goto(`/mantencion/ot/${ot.otId}`)
    await expect(page.getByRole("heading", { level: 1 }).first()).toHaveText(new RegExp(esc(ot.folio)), { timeout: 30_000 })
    await expect(page.getByTestId("ot-estado")).toHaveText("Asignada", { timeout: 30_000 })

    // «Registrar ingreso» es de quien gobierna la OT (jefatura) o del mecánico asignado.
    const dialogo = page.getByRole("dialog", { name: new RegExp(`^Registrar ingreso de ${esc(ot.folio)}`) })
    await abrir(page.getByRole("button", { name: "Registrar ingreso", exact: true }), dialogo)

    // «Taller» = «Propio». La faena del equipo (Biodiversa) no tiene taller propio: «Taller propio» queda en «Sin taller (en la faena)».
    await elegirOpcion(page, dialogo, "Taller", "Propio")
    const tallerPropio = dialogo.getByRole("combobox", { name: "Taller propio", exact: true })
    await expect(tallerPropio).toContainText("Sin taller (en la faena)")
    await elegirOpcion(page, dialogo, "Taller propio", TALLER)
    await expect(tallerPropio).toContainText(TALLER)
    // Un taller suelto (sin faena) no avisa de otra faena.
    await expect(dialogo.getByText(/y esta orden se ejecuta en/)).toHaveCount(0)

    // Lectura un poco sobre la última del equipo (la regla del ingreso no deja bajarla) y entrega estimada hoy.
    const ultima = dialogo.getByText(/Última lectura registrada: [\d.]+/)
    const sugerida = (await ultima.count()) ? await ultima.innerText() : ""
    const lectura = Number(/: ([\d.]+)/.exec(sugerida)?.[1]?.replace(/\./g, "") ?? "40000") + 5
    await dialogo.getByLabel(/^(Odómetro|Horómetro) al ingresar/).fill(String(lectura))
    await pickCurrentMonthDate(page, /^Entrega estimada/)
    await dialogo.getByRole("button", { name: "Registrar ingreso", exact: true }).click()
    await expect(dialogo).toHaveCount(0, { timeout: 30_000 })

    // La OT pasa a «En taller» y la etapa de ingreso nombra el tipo y el taller.
    await expect(page.getByTestId("ot-estado")).toHaveText("En taller", { timeout: 30_000 })
    await expect(page.getByRole("list", { name: "Etapas de la orden" }).getByText(`Propio · ${TALLER}`)).toBeVisible()
    // Lo que guardó: tipo propio con el taller del catálogo (el servidor guarda su nombre, no el texto de relleno «Taller interno»).
    expect(await ingresoDeLaOt(ot.otId)).toEqual({ status: "en_ejecucion", kind: "interno", workshopId: taller!.id, name: TALLER })
    expect(errores).toEqual([])
    await cerrarSesion(page)
  })

  test("c · el Historial filtra «Hecho por» el taller propio y muestra la OT", async ({ page }) => {
    const taller = await tallerDeLaPrueba()
    expect(taller, "depende del paso a").not.toBeNull()
    expect(ot, "depende del paso b").not.toBeNull()
    const { otId, folio } = ot!
    const errores = vigilarConsola(page)
    await entrarPlataforma(page, JEFE)
    // Una OT cuenta como trabajo desde su ingreso a taller: el de hoy cae en el período por defecto (12 meses).
    await page.goto("/mantencion/registros/historicos")
    await expectPageTitle(page, "Historial de mantenciones")

    // «Más filtros» → «Hecho por»: «Propio», «Externo» y una opción «Propio · <taller>» por cada taller propio.
    const hoja = page.getByRole("dialog", { name: "Más filtros del historial" })
    await abrir(page.getByRole("button", { name: /^Más filtros/ }), hoja)
    await elegirOpcion(page, hoja, /hecho por|taller/i, `Propio · ${TALLER}`)
    await expect(page).toHaveURL(new RegExp(`[?&]taller=${esc(taller!.id)}(&|$)`))
    // Cada filtro se aplica al cambiarlo y la hoja sigue abierta: «Listo» la cierra para ver la lista (sólo se pulsa si aún está).
    await expect(async () => {
      if (await hoja.isVisible()) await hoja.getByRole("button", { name: "Listo", exact: true }).click()
      await expect(hoja).toHaveCount(0, { timeout: 2_000 })
    }).toPass({ timeout: 15_000 })

    // La fila de la OT (la tabla no pinta el folio: se la reconoce por el enlace a su ficha) dice quién la hizo.
    const filas = page.getByRole("region", { name: TABLA }).locator("tbody tr")
    await expect(filas).toHaveCount(1, { timeout: 30_000 })
    await expect(filas.first().getByRole("link", { name: /^Ver el trabajo/ })).toHaveAttribute("href", new RegExp(`/mantencion/ot/${esc(otId)}(\\?|$)`))
    await expect(filas.first()).toContainText(equipo.code)
    await expect(filas.first()).toContainText(`Propio · ${TALLER}`)

    // «Propio» (el tipo) la trae y «Externo» no: el filtro distingue el tipo y no sólo el taller. La búsqueda por folio acota la lista a
    // esa OT, para que el resultado no dependa de cuántos trabajos más haya en la base compartida ni de la paginación.
    const enlaceDeLaOt = page.getByRole("region", { name: TABLA }).locator(`a[href*="/mantencion/ot/${otId}"]`)
    await page.goto(`/mantencion/registros/historicos?${new URLSearchParams({ taller: "interno", q: folio })}`)
    await expectPageTitle(page, "Historial de mantenciones")
    await expect(enlaceDeLaOt.first()).toBeVisible({ timeout: 30_000 })
    await page.goto(`/mantencion/registros/historicos?${new URLSearchParams({ taller: "externo", q: folio })}`)
    await expectPageTitle(page, "Historial de mantenciones")
    await expect(enlaceDeLaOt).toHaveCount(0)
    expect(errores).toEqual([])
    await cerrarSesion(page)
  })

  test("d · la jefatura desactiva el taller desde el catálogo", async ({ page }) => {
    expect(await tallerDeLaPrueba(), "depende del paso a").not.toBeNull()
    const errores = vigilarConsola(page)
    await entrarPlataforma(page, JEFE)
    await page.goto("/mantencion/catalogos?catalogo=talleres")
    await expectPageTitle(page, "Catálogos: marcas, talleres, conductores, tipos y aceites")

    // Tiene uso (la OT del paso b): desactivarlo no lo borra; deja de ofrecerse y lo registrado lo conserva.
    const fila = page.getByRole("row").filter({ hasText: TALLER })
    const confirmar = page.getByRole("alertdialog", { name: /^Desactivar/ }).or(page.getByRole("dialog", { name: /^Desactivar/ }))
    await abrir(fila.getByRole("button", { name: /^Desactivar/ }), confirmar)
    await confirmar.getByRole("button", { name: "Desactivar", exact: true }).click()
    await expect(confirmar).toHaveCount(0, { timeout: 30_000 })
    await expect(fila.getByText("Inactiva", { exact: true })).toBeVisible({ timeout: 30_000 })
    expect(await tallerDeLaPrueba()).toMatchObject({ isActive: false })
    expect(errores).toEqual([])
    await cerrarSesion(page)
  })
})
