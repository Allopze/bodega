import { randomUUID } from "node:crypto"
import { expect, test, type Page } from "@playwright/test"
import postgres from "postgres"
import { resolveE2eDatabaseUrl } from "./environment"
import { expectPageTitle, login } from "./helpers"

/**
 * E2E: los gráficos del Panel de mantención (`/mantencion/panel`). Eran la página «Indicadores»
 * hasta el 2026-11-14; ahora son el Panel, con la franja «Hoy» arriba (`mantencion-2-jefatura`
 * prueba la franja). `/mantencion/indicadores` redirige al Panel.
 *
 * Siembra SUS PROPIAS órdenes de trabajo (folios `OT-QA-IND-…`, solicitante `QA_Indicadores`)
 * directo en la base —una abierta y una cerrada de reparación con su paso por taller— para que
 * la tira de cifras y los gráficos de OT tengan algo que dibujar, y las borra al terminar. Todo lo demás
 * (pautas, registros, intervalos) es lo que traiga la carga inicial: las comprobaciones de
 * estructura valen con datos o sin ellos.
 *
 * Locators: `getByRole` ignora los nodos ocultos por CSS. Las comprobaciones sobre celdas del
 * panel miden el DOM pintado con `evaluate`; el gráfico diferido (`lazyChart`) deja un
 * `[data-chart-loading]` hasta que llega su chunk, y un gráfico sin datos devuelve `null` y su
 * celda se oculta (`empty:hidden`).
 */

test.describe.configure({ mode: "serial" })
test.setTimeout(120_000)

const RUTA = "/mantencion/panel"
const FOLIO = "OT-QA-IND-"

const chileDay = (offset = 0) => new Intl.DateTimeFormat("en-CA", { timeZone: "America/Santiago" }).format(new Date(Date.now() + offset * 86_400_000))
const hace = (days: number) => new Date(Date.now() - days * 86_400_000).toISOString()

/** Espera a que ningún gráfico siga cargando: un esqueleto todavía no sabe si tendrá datos. */
async function esperarGraficos(page: Page) {
  await expect(page.locator("[data-chart-loading]")).toHaveCount(0, { timeout: 30_000 })
}

test.beforeAll(async () => {
  const url = resolveE2eDatabaseUrl()
  expect(url, "E2E_DATABASE_URL").toBeTruthy()
  const sql = postgres(url!, { max: 1 })
  try {
    await sql`delete from mant_work_orders where folio like ${`${FOLIO}%`}`
    const [admin] = await sql`select id from users where email = 'admin@e2e.chome.cl'`
    const [vehicle] = await sql`
      select v.id, v.code, v.plate, v.worksite_id, w.name as worksite
      from fuel_vehicles v
      join mant_equipment_profiles p on p.vehicle_id = v.id
      join worksites w on w.id = v.worksite_id
      where v.is_active
      order by v.code limit 1`
    if (!admin || !vehicle) throw new Error("La carga inicial no trae un administrador y un equipo con ficha de mantención")
    const snapshot = sql.json({ code: vehicle.code, plate: vehicle.plate, noPlate: false, type: "Camión", brand: "Scania", model: "R450", year: 2021, worksite: vehicle.worksite, unit: "km" })

    // Abierta: pedida hace 3 días, sin mecánico.
    await sql`
      insert into mant_work_orders (id, folio, vehicle_id, worksite_id, equipment_snapshot, repair, maintenance, request_date, requested_by_user_id, requester_name, repair_description, status)
      values (${randomUUID()}, ${`${FOLIO}0001`}, ${vehicle.id}, ${vehicle.worksite_id}, ${snapshot}, true, false, ${chileDay(-3)}, ${admin.id}, 'QA_Indicadores', 'QA_ Reparación abierta de prueba', 'solicitada')`

    // Cerrada: pedida hace 12 días, 30 h en taller, cerrada hace 5.
    const entry = hace(10)
    const exit = new Date(Date.parse(entry) + 30 * 3_600_000).toISOString()
    await sql`
      insert into mant_work_orders (
        id, folio, vehicle_id, worksite_id, equipment_snapshot, repair, maintenance, request_date, requested_by_user_id, requester_name, repair_description,
        status, assigned_to_user_id, assigned_by_user_id, assigned_at,
        workshop_kind, workshop_entry_at, estimated_delivery_date, started_at, started_by_user_id,
        workshop_exit_at, finished_at, finished_by_user_id,
        received_at, receiver_name, received_by_user_id, received_recorded_at,
        faena_received_at, faena_receiver_name, faena_received_by_user_id, closed_at
      ) values (
        ${randomUUID()}, ${`${FOLIO}0002`}, ${vehicle.id}, ${vehicle.worksite_id}, ${snapshot}, true, false, ${chileDay(-12)}, ${admin.id}, 'QA_Indicadores', 'QA_ Reparación cerrada de prueba',
        'cerrada', ${admin.id}, ${admin.id}, ${entry},
        'interno', ${entry}, ${chileDay(-8)}, ${entry}, ${admin.id},
        ${exit}, ${exit}, ${admin.id},
        ${exit}, 'QA_ Recibe Taller', ${admin.id}, ${exit},
        ${hace(5)}, 'QA_ Recibe Faena', ${admin.id}, ${hace(5)}
      )`
  } finally {
    await sql.end()
  }
})

test.afterAll(async () => {
  const url = resolveE2eDatabaseUrl()
  if (!url) return
  const sql = postgres(url, { max: 1 })
  try {
    await sql`delete from mant_work_orders where folio like ${`${FOLIO}%`}`
  } finally {
    await sql.end()
  }
})

test.describe("Panel de mantención: gráficos", () => {
  test.beforeEach(async ({ page }) => {
    await login(page)
  })

  test("carga con su título, las dos secciones y sin gráficos colgados", async ({ page }) => {
    const errores: string[] = []
    page.on("pageerror", (error) => errores.push(error.message))
    page.on("console", (message) => { if (message.type() === "error" && !/favicon/i.test(message.text())) errores.push(message.text()) })

    await page.goto(RUTA)
    await expectPageTitle(page, "Panel de mantención")
    await expect(page.getByRole("region", { name: "Órdenes de trabajo", exact: true })).toBeVisible()
    await expect(page.getByRole("region", { name: "Pautas y disponibilidad", exact: true })).toBeVisible()
    await esperarGraficos(page)
    expect(errores, "errores de consola y de JavaScript en la página").toEqual([])
  })

  test("las OT sembradas se ven en la tira de cifras y en los gráficos de estados y de creadas, cerradas y en cola", async ({ page }) => {
    await page.goto(RUTA)
    await expectPageTitle(page, "Panel de mantención")
    await esperarGraficos(page)

    const ordenes = page.getByRole("region", { name: "Órdenes de trabajo", exact: true })
    // La sembrada «Por asignar» es la primera cifra de la franja «Hoy» (R2, tercera tanda): el gráfico por estado ya no repite esa barra.
    await expect(page.getByRole("region", { name: "Pendientes de hoy" }).getByRole("link", { name: /^Órdenes por asignar/ })).toBeVisible()
    // Las OT abiertas por estado son un gráfico de barras. Con enlaces por estado el ranking es un grupo con nombre, no una imagen
    // (paso 6: nada interactivo dentro de role=img). Si la sembrada es la única abierta, el gráfico no se dibuja y la tira dice «OT abiertas».
    const nombre = /^OT abiertas hoy por estado/
    const porEstado = ordenes.getByRole("group", { name: nombre }).or(ordenes.getByRole("img", { name: nombre }))
    if (await porEstado.count() > 0) {
      await expect(porEstado).toBeVisible()
      await expect(porEstado.getByText("Por asignar", { exact: true })).toHaveCount(0)
      await expect(ordenes.locator('[data-chart-kind="bars"]').first()).toBeVisible()
      // Las OT abiertas son el total del gráfico por estado: su cifra va en el titular del gráfico, no en la tira (A5, paso 5). Sin la
      // barra «Por asignar» el titular habla de las OT con mecánico, y el total de abiertas queda en el enlace de la sección.
      await expect(ordenes.getByRole("link", { name: /^OT abiertas/ })).toHaveCount(0)
      await expect(ordenes.getByText(/OT (abiertas?|con mecánico)(,| están)/).first()).toBeVisible()
    } else {
      await expect(ordenes.getByRole("link", { name: /^OT abiertas/ })).toBeVisible()
    }
    await expect(ordenes.getByRole("link", { name: /OT cerradas en el período/ })).toBeVisible()
    await expect(ordenes.getByRole("link", { name: /Tiempo medio de reparación/ })).toBeVisible()
    // La OT no lleva costo (decisión 2026-11-17): la tira no publica mano de obra.
    await expect(ordenes.getByRole("link", { name: /Mano de obra/ })).toHaveCount(0)
    // El titular del gráfico dice la cifra, y «Ver datos» trae la misma tabla en texto.
    await expect(ordenes.getByRole("heading", { name: "Órdenes de trabajo: creadas, cerradas y en cola", exact: true })).toBeVisible()
    await expect(ordenes.getByText("Ver datos", { exact: true }).first()).toBeVisible()
  })

  test("ninguna celda visible de un panel queda vacía", async ({ page }) => {
    await page.goto(RUTA)
    await expectPageTitle(page, "Panel de mantención")
    await esperarGraficos(page)

    const vacias = await page.locator("[data-dashboard-panel] > div > *").evaluateAll((celdas) =>
      celdas
        .filter((celda) => celda.getClientRects().length > 0)
        .filter((celda) => celda.innerHTML.trim() === "")
        .map((celda) => celda.className),
    )
    expect(vacias, "celdas visibles sin contenido").toEqual([])
  })

  test("la tira de cifras sustituye a los tiles: a lo más cuatro por sección y cada una lleva a su subconjunto", async ({ page }) => {
    await page.goto(RUTA)
    await expectPageTitle(page, "Panel de mantención")
    await esperarGraficos(page)

    // Los gráficos no llevan tarjetas de KPI, sólo la tira compacta de cada sección (la franja «Hoy» es aparte).
    await expect(page.locator("[data-kpi-card]")).toHaveCount(0)
    // Con el gráfico «OT abiertas hoy, por estado» a la vista, su total va en su titular y sale de la tira (A5,
    // crítica 2026-11-15, paso 5): la sección de órdenes tiene entonces dos cifras y no tres. Desde el
    // 2026-11-17 la OT no lleva costo, así que «Mano de obra y taller» ya no es una de ellas.
    const nombre = /^OT abiertas hoy por estado/
    const porEstado = await page.getByRole("img", { name: nombre }).or(page.getByRole("group", { name: nombre })).count()
    // «Pautas y disponibilidad» muestra dos cifras: «Equipos con la pauta al día» salió el 2026-12-18 (SIM-PAN, el
    // gráfico «Estado de las pautas hoy» ya la dice) y «Días detenidos, por equipo» no lleva enlace (crítica
    // 2026-12-01, R5): abría Equipos «en taller hoy», otra magnitud, y ninguna lista muestra los días-equipo del período.
    const cifras = { "Órdenes de trabajo": porEstado > 0 ? 2 : 3, "Pautas y disponibilidad": 1 } as const
    const pautas = page.getByRole("region", { name: "Pautas y disponibilidad", exact: true })
    await expect(pautas.getByText("Días detenidos, por equipo", { exact: true })).toBeVisible()
    await expect(pautas.locator("a[data-pressable]", { hasText: "Días detenidos" })).toHaveCount(0)
    for (const [region, esperadas] of Object.entries(cifras)) {
      const seccion = page.getByRole("region", { name: region, exact: true })
      const destinos = await seccion.locator("a[data-pressable]").evaluateAll((links) => links.map((link) => link.getAttribute("href")))
      expect(destinos, `cifras de «${region}»`).toHaveLength(esperadas)
      for (const href of destinos) expect(href, "cifra sin destino").toMatch(/^\/mantencion\//)
    }
  })

  test("cambiar el período escribe desde y hasta en la URL", async ({ page }) => {
    await page.goto(RUTA)
    await expectPageTitle(page, "Panel de mantención")
    await expect(page).not.toHaveURL(/[?&]desde=/)

    await page.getByRole("group", { name: "Período", exact: true }).getByRole("button", { name: "Período anterior", exact: true }).click()
    await expect(page).toHaveURL(/[?&]desde=\d{4}-\d{2}-\d{2}/)
    await expect(page).toHaveURL(/[?&]hasta=\d{4}-\d{2}-\d{2}/)
    // Se aplica con `router.replace`: la pantalla sigue en su título y no se acumulan entradas de historial.
    await expectPageTitle(page, "Panel de mantención")
    await esperarGraficos(page)
  })

  test("un rango inválido en la URL avisa y cae al período por defecto", async ({ page }) => {
    await page.goto(`${RUTA}?desde=2026-13-45&hasta=2026-01-01`)
    await expectPageTitle(page, "Panel de mantención")
    await expect(page.getByText("El rango de fechas de la dirección no es válido", { exact: false })).toBeVisible()
  })

  test("la dirección vieja de Indicadores lleva al Panel con su período y faena", async ({ page }) => {
    await page.goto("/mantencion/indicadores?desde=2026-01-01&hasta=2026-06-30")
    await expect(page).toHaveURL(/\/mantencion\/panel\?desde=2026-01-01&hasta=2026-06-30$/)
    await expectPageTitle(page, "Panel de mantención")
    // Ya no hay ítem «Indicadores» en el menú: el Panel queda activo.
    const nav = page.getByRole("navigation", { name: "Navegación", exact: true })
    await expect(nav.locator('a[href="/mantencion/indicadores"]')).toHaveCount(0)
    await expect(nav.locator('a[href="/mantencion/panel"]').first()).toHaveAttribute("aria-current", "page")
  })
})
