import { expect, type Browser, type Page } from "@playwright/test"
import { cerrarSesion, selectRadixById } from "./helpers"
import { chileDay, withSql } from "./mantencion-3-helpers"
import { JEFE, entrarPlataforma, esc, esperarEstado } from "./notas-pedido-helpers"

/**
 * Ayudas para las specs que parten de una orden de trabajo (OT) ya creada: desde 2026-12-02 una nota de pedido nace de una OT
 * y la app del mecánico sólo registra desde una OT asignada, así que casi todo escenario de repuestos o de la app necesita una.
 * No es un `*.spec.ts`: Playwright no lo ejecuta.
 */

export interface OtCreada { folio: string; otId: string }

/**
 * La jefatura crea por la interfaz una OT de reparación para `equipo` (código) y la asigna a `mecanico` (nombre). Es el camino real:
 * el folio, el historial y la notificación nacen como en producción. Termina con la sesión cerrada, para que `page` siga con otra
 * persona. `pide` parte en «Reparación»; con «Mantención» o «Las dos» se agrega una línea al listado correspondiente.
 */
export async function crearOtComoJefatura(
  page: Page,
  opciones: { equipo: string; mecanico: string; falla: string; pide?: "Reparación" | "Mantención" | "Las dos"; mantencion?: string },
): Promise<OtCreada> {
  await entrarPlataforma(page, JEFE)
  await page.goto("/mantencion/ot")
  /* El disparador de la hoja es un botón controlado por React (`NewWorkOrderCta`):
   * si el clic llega antes de que la página hidrate, no pasa nada —el `goto` ya
   * volvió y el handler todavía no existe— y la hoja no se abre. Se reintenta la
   * apertura hasta verla (patrón `openLatestDraft` de `helpers.ts`); si ya está
   * abierta no se vuelve a pulsar, que el disparador es un interruptor. */
  const disparador = page.getByRole("button", { name: /^(Nueva orden|Crear la primera orden)$/ }).first()
  const hoja = page.getByRole("dialog", { name: "Nueva orden de trabajo" })
  await expect(async () => {
    if (!(await hoja.isVisible())) await disparador.click()
    await expect(hoja).toBeVisible({ timeout: 5_000 })
  }).toPass({ timeout: 60_000 })
  await hoja.locator("#ot-equipo").click()
  await hoja.locator("#ot-equipo").fill(opciones.equipo)
  await page.getByRole("option", { name: new RegExp(esc(opciones.equipo)) }).first().click()
  await selectRadixById(page, "ot-mecanico", opciones.mecanico)
  const pide = opciones.pide ?? "Reparación"
  if (pide !== "Reparación") await hoja.getByRole("group", { name: "Qué se pide" }).getByRole("button", { name: pide === "Las dos" ? "Las dos" : "Mantención", exact: true }).click()
  if (pide !== "Mantención") await hoja.locator("#ot-reparacion-desc").fill(opciones.falla)
  if (pide !== "Reparación") {
    await hoja.getByRole("button", { name: "Agregar línea" }).last().click()
    await hoja.getByRole("textbox", { name: /Mantenciones solicitadas o asignadas en taller, línea 1/ }).fill(opciones.mantencion ?? "QA_ Mantención programada")
  }
  // Con reparación (sola o con mantención) se pregunta si el equipo puede seguir trabajando.
  if (pide !== "Mantención") await hoja.getByRole("radio", { name: "Sí, sigue trabajando" }).click()
  await hoja.getByRole("button", { name: "Crear orden", exact: true }).click()
  await expect(page).toHaveURL(/\/mantencion\/ot\/[^/]+$/, { timeout: 30_000 })
  const otId = new URL(page.url()).pathname.split("/").pop() ?? ""
  // Recién cambiada la URL puede verse aún el esqueleto de carga, cuyo h1 («Orden de trabajo») no lleva folio.
  await expect(page.getByRole("heading", { level: 1 }).first()).toHaveText(/OT-[A-Z]+-\d{4}/, { timeout: 30_000 })
  const folio = /OT-[A-Z]+-\d{4}/.exec(await page.getByRole("heading", { level: 1 }).first().innerText())?.[0] ?? ""
  expect(folio, "el título de la OT lleva su folio").toMatch(/^OT-[A-Z]+-\d{4}$/)
  await cerrarSesion(page)
  return { folio, otId }
}

/**
 * El botón de una OT en el inicio de la app. Con más de cuatro abiertas el inicio pinta sólo las tres más urgentes y un «Ver todas (N)»
 * (`OT_HOME_LIMIT`), y la OT de la prueba puede quedar plegada si otras specs dejaron OT abiertas al mismo mecánico (la 3c deja tres abiertas)
 * o si una corrida abortada dejó la suya. Entonces se despliega la lista; lo que se espera es el estado de la pantalla, no un orden.
 */
export async function botonDeOtEnApp(app: Page, folio: string) {
  const region = app.getByRole("region", { name: "Órdenes de trabajo" })
  const boton = region.getByRole("button", { name: new RegExp(folio) })
  const verTodas = region.getByRole("button", { name: /^Ver todas \(\d+\)$/ })
  // Las OT «Por recibir» y «Por conformidad» esperan a otros y van plegadas bajo «Esperando a otros (n)» (SIM-APP-2).
  const esperando = region.getByRole("button", { name: /^Esperando a otros \(\d+\)$/ })
  await expect(boton.or(verTodas).or(esperando).first()).toBeVisible({ timeout: 30_000 })
  if (!(await boton.isVisible()) && (await verTodas.isVisible())) await verTodas.click()
  if (!(await boton.isVisible()) && (await esperando.isVisible()) && (await esperando.getAttribute("aria-expanded")) === "false") await esperando.click()
  await expect(boton).toBeVisible()
  return boton
}

/** La OT en el inicio de la app (sección «Órdenes de trabajo»): la hoja que abre su botón. */
export async function abrirOtEnApp(app: Page, folio: string) {
  await (await botonDeOtEnApp(app, folio)).click()
  const hoja = app.getByRole("dialog", { name: folio, exact: true })
  await expect(hoja).toBeVisible()
  return hoja
}

/**
 * «Registrar ingreso a taller» de una OT asignada, con señal: abre la hoja desde el inicio, lo registra (taller propio; las faenas
 * del fixture no tienen uno, así que queda «Sin taller (en la faena)» preseleccionado; lectura un poco sobre la última del equipo)
 * y espera a que el servidor la tenga «En taller». Deja la hoja abierta y devuelve la lectura.
 */
export async function registrarIngresoEnApp(app: Page, folio: string): Promise<number> {
  const hoja = await abrirOtEnApp(app, folio)
  await hoja.getByRole("button", { name: "Registrar ingreso a taller", exact: true }).click()
  const ingreso = app.getByRole("dialog", { name: "Ingreso a taller", exact: true })
  await ingreso.getByRole("button", { name: "Propio", exact: true }).click()
  const sugerida = await ingreso.getByText(/Última lectura del [^:]+: [\d.]+/).innerText().catch(() => "")
  const lectura = Number(/: ([\d.]+)/.exec(sugerida)?.[1]?.replace(/\./g, "") ?? "40000") + 5
  await ingreso.getByLabel(/^Odómetro al ingresar|^Horómetro al ingresar/).fill(String(lectura))
  await ingreso.getByLabel("Entrega estimada").fill(chileDay(3))
  await ingreso.getByRole("button", { name: "Registrar ingreso", exact: true }).click()
  await esperarEstado(folio, "en_ejecucion")
  return lectura
}

/** Los códigos de los equipos de Biodiversa medidos en km y con ficha de mantención, por código: los tres primeros son los «Próximos». */
export async function equiposKmDeBiodiversa(): Promise<string[]> {
  return withSql(async (sql) => {
    const rows = await sql`
      select v.code as code
      from mant_equipment_profiles p
      join fuel_vehicles v on v.id = p.vehicle_id
      join worksites w on w.id = v.worksite_id
      where w.name = 'Biodiversa' and p.unit = 'km' and v.is_active = true and v.code is not null
      order by v.code`
    return rows.map((row) => row.code as string)
  })
}

/**
 * La jefatura crea varias OT (cada una con su equipo y su mecánico) desde un contexto propio, sin tocar la sesión de nadie más.
 * Devuelve las OT en el mismo orden.
 */
export async function crearOtsEnContextoPropio(
  browser: Browser,
  baseURL: string,
  pedidos: Array<Parameters<typeof crearOtComoJefatura>[1]>,
): Promise<OtCreada[]> {
  const contexto = await browser.newContext({ baseURL })
  try {
    const page = await contexto.newPage()
    const creadas: OtCreada[] = []
    for (const pedido of pedidos) creadas.push(await crearOtComoJefatura(page, pedido))
    return creadas
  } finally {
    await contexto.close()
  }
}

/**
 * La jefatura anula las OT (con motivo) desde un contexto propio. Es la limpieza de una spec que dejó equipos «en taller»: anular
 * devuelve el equipo a su estado anterior y otras specs necesitan equipos «Operativos» sin OT abierta.
 */
export async function anularOtsEnContextoPropio(browser: Browser, baseURL: string, ots: readonly OtCreada[], motivo: string): Promise<void> {
  const contexto = await browser.newContext({ baseURL })
  try {
    const page = await contexto.newPage()
    await entrarPlataforma(page, JEFE)
    for (const ot of ots) {
      await page.goto(`/mantencion/ot/${ot.otId}`)
      await expect(page.getByRole("heading", { level: 1 }).first()).toHaveText(new RegExp(ot.folio), { timeout: 30_000 })
      // «Por asignar»: «Anular» es el único ítem de «Más acciones» y sale como botón (SIM-OT-13); con más ítems, va en el menú.
      const masAcciones = page.getByRole("button", { name: /^Más acciones/ })
      const anular = page.getByRole("button", { name: "Anular", exact: true })
      // El título llega del servidor, pero las acciones de escritorio las monta `PageHeader` en la barra superior con un
      // efecto, después de hidratar: contar «Más acciones» antes de que estén elegía el botón suelto y lo esperaba en vano
      // (CI 2026-12-19). Se espera a que aparezca uno de los dos.
      await expect(masAcciones.or(anular)).toBeVisible({ timeout: 30_000 })
      if (await masAcciones.count()) {
        await masAcciones.click()
        await page.getByRole("menuitem", { name: "Anular", exact: true }).click()
      } else {
        await anular.click()
      }
      const dialogo = page.getByRole("alertdialog", { name: `Anular ${ot.folio}` }).or(page.getByRole("dialog", { name: `Anular ${ot.folio}` }))
      await dialogo.getByLabel("Motivo de la anulación").fill(motivo)
      await dialogo.getByRole("button", { name: "Anular orden", exact: true }).click()
      await expect(dialogo).toHaveCount(0, { timeout: 30_000 })
      await expect(page.getByTestId("ot-estado")).toHaveText("Anulada", { timeout: 30_000 })
    }
  } finally {
    await contexto.close()
  }
}
