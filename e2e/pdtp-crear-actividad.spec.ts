import { test, expect, type Locator, type Page } from "@playwright/test"
import postgres from "postgres"
import { login } from "./helpers"

/**
 * E2E: la jefa de prevención crea actividades del programa anual sin ayuda
 * (hallazgos F114–F123), sobre el borrador del fixture (`pdtp-draft-e2e`, 2027).
 *
 * Cada corrida usa nombres propios (`RUN`) para no chocar con datos anteriores.
 * El programa queda con las actividades creadas: ningún otro spec cuenta sus filas.
 */

// Con sufijo aleatorio: dos workers pueden arrancar en el mismo milisegundo.
const RUN = `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 5)}`.toUpperCase()
const PROGRAM_ID = "pdtp-draft-e2e"
const PROGRAM = `/prevencion/pdtp/${PROGRAM_ID}`
const EDITOR = `${PROGRAM}/editar`
const RESPONSIBLE = { slug: "pdtp-resp-creador-e2e", name: "Jefatura de Prevención E2E" }

async function elegirEnSelect(page: Page, nombre: string | RegExp, opcion: string) {
  await page.getByRole("combobox", { name: nombre }).click()
  await page.getByRole("option", { name: opcion, exact: true }).click()
}

async function abrirCreador(page: Page) {
  await page.goto(EDITOR)
  // Sin hidratar, el clic no abre nada.
  await page.waitForLoadState("networkidle").catch(() => undefined)
  await page.getByRole("button", { name: "Agregar actividad", exact: true }).first().click()
  const creador = page.getByRole("dialog", { name: "Agregar actividad" })
  await expect(creador).toBeVisible()
  return creador
}

async function escribirNueva(creador: Locator, titulo: string) {
  await creador.getByRole("button", { name: "Escribir una nueva" }).click()
  await creador.locator("#pdtp-creator-title").fill(titulo)
}

async function elegirResponsable(page: Page) {
  await elegirEnSelect(page, /¿Quién responde\?/, RESPONSIBLE.name)
}

async function comprobarConCapacitacion(page: Page) {
  await elegirEnSelect(page, /¿Cómo sabremos que se cumplió\?/, "Con una capacitación")
}

/** La fila de «Actividades» que tiene ese título. */
function fila(page: Page, titulo: string) {
  return page.getByRole("row").filter({ hasText: titulo })
}

/** Lo mínimo para guardar: nueva, responsable, una fecha límite y una capacitación. */
async function crearActividad(page: Page, titulo: string) {
  const creador = await abrirCreador(page)
  await escribirNueva(creador, titulo)
  await elegirResponsable(page)
  await creador.getByRole("radio", { name: /Una fecha límite/ }).click()
  await comprobarConCapacitacion(page)
  await creador.getByRole("button", { name: "Guardar actividad" }).click()
  await expect(creador).toBeHidden({ timeout: 20_000 })
  await expect(fila(page, titulo)).toBeVisible({ timeout: 20_000 })
}

test.describe("PDTP — crear actividades sin ayuda", () => {
  // El fixture no trae catálogo de responsables y el servidor exige uno real.
  test.beforeAll(async () => {
    const databaseUrl = process.env.E2E_DATABASE_URL ?? process.env.DATABASE_URL
    if (!databaseUrl) throw new Error("E2E_DATABASE_URL es requerido")
    const sql = postgres(databaseUrl, { max: 1 })
    try {
      await sql`
        insert into pdtp_responsible_catalog (slug, display_name, role_name, kind, is_active)
        values (${RESPONSIBLE.slug}, ${RESPONSIBLE.name}, 'administrador', 'rbac_role', true)
        on conflict (slug) do nothing
      `
    } finally {
      await sql.end()
    }
  })

  test.beforeEach(async ({ page }) => {
    await login(page)
  })

  test("capacitar al 90 % de quienes conducen, sin código ni curso, al primer intento", async ({ page }) => {
    const titulo = `Capacitar al 90 % de quienes conducen ${RUN}`
    const creador = await abrirCreador(page)
    await escribirNueva(creador, titulo)
    await elegirResponsable(page)
    await comprobarConCapacitacion(page)

    // Pide la meta sin haber contestado «¿Para cuándo?».
    const plazo = creador.getByRole("radio", { name: /Una fecha límite/ })
    await expect(plazo).toHaveAttribute("aria-checked", "false")
    const exige = creador.getByRole("region", { name: "¿Qué se exige?" })
    await exige.getByRole("radio", { name: /Llegar a un % de personas/ }).click()
    await expect(plazo).toHaveAttribute("aria-checked", "true")
    await expect(creador.getByText("Pusimos una fecha límite: 31-12-2027.")).toBeVisible()
    await expect(creador.getByRole("button", { name: /Fecha límite: 31-12-2027/ })).toBeVisible()

    await elegirEnSelect(page, /¿Qué personas\?/, "Personas con capacidades")
    await exige.getByRole("button", { name: "Conduce vehículos" }).click()
    await exige.locator("#creator-target").fill("90")

    const meta = "Meta 90 % de las personas con «Conduce vehículos»"
    await expect(creador.getByText(`Responde ${RESPONSIBLE.name} · Hasta el 31-12-2027 · ${meta}`)).toBeVisible()
    await expect(creador.getByText("Falta elegir el curso; puedes hacerlo después.")).toBeVisible()

    await creador.getByRole("button", { name: "Guardar actividad" }).click()
    await expect(creador).toBeHidden({ timeout: 20_000 })
    await expect(page.getByText(`“${titulo}” quedó en el programa 2027.`)).toBeVisible()

    const nueva = fila(page, titulo)
    // El destacado dura segundo y medio: se comprueba primero.
    await expect(page.locator("tr[data-highlight]")).toContainText(titulo, { timeout: 20_000 })
    await expect(nueva.getByRole("button", { name: /^Editar la actividad/ })).toBeFocused()
    await expect(nueva).toContainText(`Responde ${RESPONSIBLE.name}`)
    await expect(nueva).toContainText("Hasta el 31-12-2027")
    await expect(nueva).toContainText(meta)
    const numero = (await nueva.getByRole("cell").nth(1).innerText()).trim()
    expect(numero).toMatch(/^\d+$/)

    // En el programa, el aviso de actividades sin fechas sigue por las del fixture y no nombra a la nueva.
    await page.goto(PROGRAM)
    const aviso = page.getByRole("listitem").filter({ hasText: "ninguna semana planificada" })
    await expect(aviso).toBeVisible({ timeout: 20_000 })
    await expect(aviso).toContainText("N°91")
    // Con más de diez la lista se corta y la ausencia no probaría nada.
    await expect(aviso).not.toContainText("…")
    await expect(aviso).not.toContainText(new RegExp(`N°${numero}(?!\\d)`))

    // F126: el sistema sólo reconoce los N° del programa base. Ella indica la que acaba de crear, y
    // sigue indicada después de volver al editor.
    const conduccion = page.getByRole("region", { name: "Contenido mínimo del programa" })
      .getByRole("listitem").filter({ hasText: "conducción de vehículos motorizados" })
    await expect(conduccion).toContainText("Falta")
    await expect(conduccion).toContainText("ninguna de las actividades N°56, N°88 y N°89 del programa base")
    await page.waitForLoadState("networkidle").catch(() => undefined)
    await conduccion.getByRole("button", { name: "Ya está en el programa" }).click()
    await conduccion.getByLabel("¿Qué actividad lo cubre?").fill(RUN)
    await conduccion.getByRole("option", { name: `N°${numero} · ${titulo}` }).click()
    await expect(conduccion).toContainText(`Lo cubre la N°${numero} «${titulo}»`)
    await page.goto(EDITOR)
    await expect(fila(page, titulo)).toBeVisible({ timeout: 20_000 })
    await page.goto(PROGRAM)
    await expect(conduccion.getByText("Incluido", { exact: true })).toBeVisible({ timeout: 20_000 })
  })

  test("en un computador de 1366 px los títulos del panel, del programa y de «Actividades» se leen completos", async ({ page }) => {
    await page.setViewportSize({ width: 1366, height: 768 })
    for (const [url, titulo] of [
      ["/prevencion/pdtp", "Panel de cumplimiento SG-SST"],
      [PROGRAM, "Programa anual PDTP 2027 E2E"],
      ["/prevencion/pdtp/pdtp-prog-e2e?faena=ws-e2e", "Programa PDTP E2E"],
      ["/prevencion/pdtp/actividades?programa=pdtp-prog-e2e&anio=2026&faena=ws-e2e&vista=anual", "Actividades del programa preventivo"],
    ] as const) {
      await page.goto(url)
      const visible = page.getByRole("banner").locator("p[title]").first()
      await expect(visible).toHaveText(titulo, { timeout: 20_000 })
      await expect.poll(() => visible.evaluate((p) => p.scrollWidth - p.clientWidth), titulo).toBeLessThanOrEqual(0)
      if (/\/pdtp-\w+-e2e/.test(url)) await expect(page.getByRole("link", { name: /^Descargar RE-36/ })).toBeVisible()
    }
  })

  test("a 1024 px el título del panel se lee completo con sus tres botones a la vista", async ({ page }) => {
    await page.setViewportSize({ width: 1024, height: 768 })
    await page.goto("/prevencion/pdtp")
    const barra = page.getByRole("banner")
    const visible = barra.locator("p[title]").first()
    await expect(visible).toHaveText("Panel de cumplimiento SG-SST", { timeout: 20_000 })
    for (const boton of ["Ver actividades", "Listado de programas", "Nuevo programa"]) {
      await expect(barra.getByRole("link", { name: boton, exact: true })).toBeVisible()
    }
    await expect.poll(() => visible.evaluate((p) => p.scrollWidth - p.clientWidth)).toBeLessThanOrEqual(0)
  })

  /**
   * La meta con fecha límite se exige una vez. Editar sin tocar nada llegó a
   * reponer la grilla mensual antigua y a exigirla los doce meses: no se ve en
   * la fila, así que se comprueba en lo planificado.
   */
  test("abrir «Editar» y guardar sin tocar nada no cambia lo planificado", async ({ page }) => {
    const titulo = `Meta que no se repite ${RUN}`
    const creador = await abrirCreador(page)
    await escribirNueva(creador, titulo)
    await elegirResponsable(page)
    await comprobarConCapacitacion(page)
    // Pasa por «Se repite» antes de quedar en una fecha: es el camino que dejaba una regla distinta.
    await creador.getByRole("radio", { name: /Se repite/ }).click()
    await elegirEnSelect(page, "¿Cada cuánto?", "Cada semana")
    await creador.getByRole("region", { name: "¿Qué se exige?" }).getByRole("radio", { name: /Llegar a un % de personas/ }).click()
    await creador.getByRole("button", { name: "Usar una sola fecha límite" }).click()
    await elegirEnSelect(page, /¿Qué personas\?/, "Dotación de la faena")
    await creador.locator("#creator-target").fill("100")
    await creador.getByRole("button", { name: "Guardar actividad" }).click()
    await expect(creador).toBeHidden({ timeout: 20_000 })
    const resumen = `Responde ${RESPONSIBLE.name} · Hasta el 31-12-2027 · Meta 100 % de la dotación`
    await expect(fila(page, titulo)).toContainText(resumen, { timeout: 20_000 })

    await fila(page, titulo).getByRole("button", { name: /^Editar la actividad/ }).click()
    const edicion = page.getByRole("dialog", { name: /^Editar actividad/ })
    await edicion.getByRole("button", { name: "Guardar actividad" }).click()
    await expect(edicion).toBeHidden({ timeout: 20_000 })
    await expect(fila(page, titulo)).toContainText(resumen)

    const sql = postgres((process.env.E2E_DATABASE_URL ?? process.env.DATABASE_URL)!, { max: 1 })
    try {
      const [guardada] = await sql`
        select a.schedule_definition ->> 'kind' as calendario,
               (select count(*)::int from pdtp_activity_schedule c where c.activity_id = a.id) as semanas
        from pdtp_activities a
        join pdtp_catalog_activity_revisions r on r.catalog_activity_id = a.catalog_activity_id and r.revision = a.catalog_revision
        where a.program_id = ${PROGRAM_ID} and r.title = ${titulo}
      `
      expect(guardada).toMatchObject({ calendario: "one_time", semanas: 0 })
    } finally {
      await sql.end()
    }
  })

  test("guardar en blanco marca cada pregunta junto a su campo y lleva a la primera", async ({ page }) => {
    const creador = await abrirCreador(page)
    const guardar = creador.getByRole("button", { name: "Guardar actividad" })
    const pregunta = (nombre: RegExp) => creador.getByRole("group", { name: nombre })

    await guardar.click()
    await expect(pregunta(/¿Qué hay que hacer\?/).getByText("Elige una actividad.")).toBeVisible()
    await expect(pregunta(/¿Quién responde\?/).getByText("Elige quién responde.")).toBeVisible()
    await expect(pregunta(/¿Para cuándo\?/).getByText("Elige para cuándo.")).toBeVisible()
    await expect(pregunta(/¿Cómo sabremos/).getByText("Elige cómo sabremos que se cumplió.")).toBeVisible()
    await expect(pregunta(/¿Qué hay que hacer\?/).locator('[aria-haspopup="listbox"]')).toBeFocused()

    // Escribiendo una nueva, lo primero que falta es el título.
    await creador.getByRole("button", { name: "Escribir una nueva" }).click()
    await guardar.click()
    await expect(pregunta(/¿Qué hay que hacer\?/).getByText("Escribe qué hay que hacer.")).toBeVisible()
    await expect(creador.locator("#pdtp-creator-title")).toBeFocused()

    // Contestada la primera, el foco pasa a la siguiente sin contestar.
    await creador.locator("#pdtp-creator-title").fill(`Actividad en blanco ${RUN}`)
    await guardar.click()
    await expect(creador.getByRole("combobox", { name: /¿Quién responde\?/ })).toBeFocused()
    await expect(creador).toBeVisible()
  })

  test("si ya se repite, pedir un % de personas avisa y no cambia el calendario solo", async ({ page }) => {
    const creador = await abrirCreador(page)
    await comprobarConCapacitacion(page)
    const repite = creador.getByRole("radio", { name: /Se repite/ })
    const plazo = creador.getByRole("radio", { name: /Una fecha límite/ })
    await repite.click()

    const exige = creador.getByRole("region", { name: "¿Qué se exige?" })
    await exige.getByRole("radio", { name: /Llegar a un % de personas/ }).click()
    await exige.locator("#creator-target").fill("90")
    await expect(repite).toHaveAttribute("aria-checked", "true")
    const aviso = exige.getByText("Cada fecha exigirá el 90 % completo")
    await expect(aviso).toBeVisible()
    await expect(creador.getByText("Pusimos una fecha límite")).toHaveCount(0)

    await exige.getByRole("button", { name: "Usar una sola fecha límite" }).click()
    await expect(plazo).toHaveAttribute("aria-checked", "true")
    await expect(creador.getByRole("button", { name: /Fecha límite: 31-12-2027/ })).toBeVisible()
    await expect(aviso).toHaveCount(0)
  })

  test("en «Actividades» se llama igual y dice cuándo se hace", async ({ page }) => {
    const titulo = `Revisar botiquines ${RUN}`
    const creador = await abrirCreador(page)
    await escribirNueva(creador, titulo)
    await creador.locator("#pdtp-creator-description").fill(`Verificar los insumos de cada botiquín ${RUN}`)
    await elegirResponsable(page)
    await creador.getByRole("radio", { name: /Se repite/ }).click()
    await comprobarConCapacitacion(page)
    await creador.getByRole("button", { name: "Guardar actividad" }).click()
    await expect(creador).toBeHidden({ timeout: 20_000 })

    await page.goto(`/prevencion/pdtp/actividades?programa=${PROGRAM_ID}&anio=2027&vista=anual`)
    await expect(fila(page, titulo)).toContainText(`Verificar los insumos de cada botiquín ${RUN}`, { timeout: 20_000 })
    await expect(fila(page, titulo)).toContainText("Cada mes")
    await expect(fila(page, titulo)).not.toContainText("No programada este mes")
  })

  test("un dato inválido en «Ajustar detalles» queda a la vista, no bajo el pie", async ({ page }) => {
    const creador = await abrirCreador(page)
    await escribirNueva(creador, `Actividad con día inválido ${RUN}`)
    await elegirResponsable(page)
    await creador.getByRole("radio", { name: /Se repite/ }).click()
    await comprobarConCapacitacion(page)
    const detalles = creador.locator("summary", { hasText: "Ajustar detalles" })
    await detalles.click()
    const dia = creador.getByLabel("Día del mes")
    await dia.fill("45")
    await detalles.click()
    // Plegado del todo: a media animación el campo todavía admite foco y la prueba no probaba nada.
    await expect(dia).toBeHidden()
    await creador.getByRole("button", { name: "Guardar actividad" }).click()

    await expect(dia).toBeFocused()
    await expect(creador.getByText("Escribe un día del 1 al 31.")).toBeVisible()
    const pie = creador.getByRole("button", { name: "Guardar actividad" })
    await expect.poll(async () => {
      const [campo, boton] = await Promise.all([dia.boundingBox(), pie.boundingBox()])
      return campo !== null && boton !== null && campo.y + campo.height < boton.y
    }).toBe(true)
  })

  test("corrige un título mal escrito desde «Editar»", async ({ page }) => {
    const malo = `Revisar extintroes ${RUN}`
    const bueno = `Revisar extintores ${RUN}`
    await crearActividad(page, malo)

    await fila(page, malo).getByRole("button", { name: /^Editar la actividad/ }).click()
    const editor = page.getByRole("dialog", { name: /^Editar actividad N°/ })
    await editor.locator("#pdtp-creator-title").fill(bueno)
    await editor.getByRole("button", { name: "Guardar actividad" }).click()
    await expect(editor).toBeHidden({ timeout: 20_000 })
    await expect(fila(page, bueno)).toBeVisible({ timeout: 20_000 })

    await page.reload()
    await expect(fila(page, bueno)).toBeVisible({ timeout: 20_000 })
    await expect(fila(page, bueno)).toContainText("Hasta el 31-12-2027")
    await expect(fila(page, malo)).toHaveCount(0)
  })

  test("en un teléfono el formulario no desborda hacia los lados", async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 })
    const creador = await abrirCreador(page)
    await escribirNueva(creador, `Capacitar en manejo defensivo a conductores de faena ${RUN}`.slice(0, 80))
    await elegirResponsable(page)
    await comprobarConCapacitacion(page)
    // Lo más ancho que puede quedar a la vista: la repetición, la meta de personas y los detalles.
    await creador.getByRole("radio", { name: /Se repite/ }).click()
    const exige = creador.getByRole("region", { name: "¿Qué se exige?" })
    await exige.getByRole("radio", { name: /Llegar a un % de personas/ }).click()
    await elegirEnSelect(page, /¿Qué personas\?/, "Personas con capacidades")
    await creador.getByText("Ajustar detalles").click()
    await expect(creador.locator("#pdtp-creator-guidance")).toBeVisible()

    const desborde = () => creador.evaluate((dialogo) => ({
      documento: document.documentElement.scrollWidth - document.documentElement.clientWidth,
      dialogo: dialogo.scrollWidth - dialogo.clientWidth,
      fuera: [Math.min(0, dialogo.getBoundingClientRect().left), Math.max(0, dialogo.getBoundingClientRect().right - window.innerWidth)],
    }))
    await expect.poll(desborde).toEqual({ documento: 0, dialogo: 0, fuera: [0, 0] })
  })

  test("desde Programas anuales, «Agregar actividades» abre el formulario y no se reabre", async ({ page }) => {
    await page.goto("/prevencion/pdtp/programas?anio=2027")
    // Por destino y no por título: `matriz-estados.spec.ts` renombra este programa.
    await page.getByRole("link", { name: /^Agregar actividades a / }).and(page.locator(`[href*="${PROGRAM_ID}"]`)).click()
    const creador = page.getByRole("dialog", { name: "Agregar actividad" })
    await expect(creador).toBeVisible({ timeout: 20_000 })
    await page.waitForLoadState("networkidle").catch(() => undefined)

    await creador.getByRole("button", { name: "Cancelar" }).click()
    await expect(creador).toBeHidden()
    await expect(page).not.toHaveURL(/agregar=/)

    await page.reload()
    await page.waitForLoadState("networkidle").catch(() => undefined)
    await expect(page.getByRole("button", { name: "Agregar actividad", exact: true }).first()).toBeVisible()
    await expect(creador).toHaveCount(0)
  })
})
