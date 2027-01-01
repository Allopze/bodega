import AxeBuilder from "@axe-core/playwright"
import { devices, expect, test, type Browser, type BrowserContextOptions, type Page } from "@playwright/test"
import postgres from "postgres"
import { AXE_DISABLED_RULES, AXE_TAGS } from "./accessibility-targets"
import { esperarAReactAlNavegar, expectPageTitle, login, textoVisible } from "./helpers"

/**
 * Mandantes de punta a punta: Chome elige en Administración qué información ve el mandante, invita a una persona y le sube
 * un informe; ella crea su cuenta, ve lo elegido y nada más, y no puede salir del portal; Chome ve que lo abrió, cambia lo
 * elegido y le quita el acceso.
 *
 * Siembra propia (dos mandantes, para probar que uno no ve lo del otro). `RUN` permite repetirla sobre la misma base.
 */
const RUN = Date.now().toString(36).slice(-6).toUpperCase()
const MINE = { clientId: `cli-pm-${RUN}`, name: `Mandante Pinar ${RUN}`, contractId: `ctr-pm-${RUN}`, vehicleId: `veh-pm-${RUN}`, code: `PM-${RUN}` }
const OTHER = { clientId: `cli-ot-${RUN}`, name: `Mandante Ajeno ${RUN}`, contractId: `ctr-ot-${RUN}`, vehicleId: `veh-ot-${RUN}`, code: `OT-${RUN}` }
const PERSON = { name: `Laura Mandante ${RUN}`, email: `laura.${RUN.toLowerCase()}@mandante.test`, password: "clave-de-prueba-2026" }
const REPORT = `Informe semanal ${RUN}`
const invitation = { url: "" }

test.describe.configure({ mode: "serial" })
test.setTimeout(120_000)

async function withSql<T>(run: (sql: postgres.Sql) => Promise<T>): Promise<T> {
  const sql = postgres(process.env.E2E_DATABASE_URL ?? process.env.DATABASE_URL!, { max: 1 })
  try { return await run(sql) } finally { await sql.end() }
}

test.beforeAll(() => withSql((sql) => sql.begin(async (tx) => {
  const [model] = await tx`select equipment_type_id, type, worksite_id from fuel_vehicles where id = 'fuel-veh-e2e'`
  for (const [index, client] of [MINE, OTHER].entries()) {
    await tx`insert into clients (id, rut, name) values (${client.clientId}, ${`${RUN}-${index}`}, ${client.name})`
    await tx`
      insert into contracts (id, code, client_id, name, worksite_id, billing_cycle)
      values (${client.contractId}, ${`CTR-${RUN}-${index}`}, ${client.clientId}, ${`Transporte ${RUN}`}, ${model!.worksite_id}, 'none')`
    await tx`
      insert into fuel_vehicles (id, plate, code, type, equipment_type_id, worksite_id, soap_expires_at)
      values (${client.vehicleId}, ${`P${index}-${RUN}`}, ${client.code}, ${model!.type}, ${model!.equipment_type_id}, ${model!.worksite_id}, '2020-01-31')`
    await tx`insert into contract_vehicle_assignments (id, contract_id, vehicle_id, valid_from) values (${`asg-${client.contractId}`}, ${client.contractId}, ${client.vehicleId}, '2026-01-01')`
  }
})))

test.afterAll(() => withSql((sql) => sql.begin(async (tx) => {
  // Nada de esto debe quedar en los conteos de otras specs.
  await tx`update contract_vehicle_assignments set valid_to = '2026-01-01' where contract_id in (${MINE.contractId}, ${OTHER.contractId})`
  await tx`update contracts set status = 'closed' where id in (${MINE.contractId}, ${OTHER.contractId})`
  await tx`update fuel_vehicles set is_active = false where id in (${MINE.vehicleId}, ${OTHER.vehicleId})`
  await tx`update users set is_active = false where email = ${PERSON.email}`
})))

/** `accessibility.spec.ts` entra con una cuenta de Chome y no llega al portal ni a la ficha de un mandante. */
async function expectAccessible(page: Page) {
  // A mitad de una animación de entrada axe mide un contraste que no es el final.
  await page.evaluate(() => Promise.all(document.getAnimations()
    .filter((animation) => animation.effect?.getTiming().iterations !== Infinity)
    .map((animation) => animation.finished.catch(() => undefined))))
  const results = await new AxeBuilder({ page }).withTags([...AXE_TAGS]).disableRules([...AXE_DISABLED_RULES]).analyze()
  expect(results.violations, page.url()).toEqual([])
}

async function onScreen(browser: Browser, options: BrowserContextOptions, run: (page: Page) => Promise<void>) {
  const context = await browser.newContext({ ...options, locale: "es-CL", timezoneId: "America/Santiago" })
  try {
    const page = await context.newPage()
    esperarAReactAlNavegar(page)
    await run(page)
  } finally {
    await context.close()
  }
}

/** La fila del mandante en la portada, también con una ventana abierta encima (el resto de la página sale del árbol accesible). */
const overviewRow = (page: Page) => page.getByRole("table", { name: "Mandantes", includeHidden: true }).locator("tbody tr", { hasText: MINE.name })

/** Deja marcados sólo esos bloques en la hoja abierta. */
async function chooseBlocks(page: Page, labels: string[]) {
  const sheet = page.getByRole("dialog", { name: `Qué ve ${MINE.name}` })
  await expect(sheet).toBeVisible()
  for (const box of await sheet.getByRole("checkbox").all()) if (await box.isChecked()) await box.uncheck()
  for (const label of labels) await sheet.getByRole("checkbox", { name: label, exact: true }).check()
  await sheet.getByRole("button", { name: "Guardar", exact: true }).click()
  await expect(sheet).toBeHidden()
}

test("Chome elige en Administración qué ve el mandante, sin subir nada", async ({ page }) => {
  await login(page)
  await page.goto("/mandantes")
  await page.getByRole("banner").getByRole("link", { name: "Elegir qué ve cada uno", exact: true }).click()
  await expectPageTitle(page, "Portal de mandantes")
  const row = page.getByRole("table", { name: "Qué ve cada mandante" }).getByRole("row", { name: new RegExp(MINE.name) })
  await expect(row).toContainText("Lo que viene por omisión")
  await expectAccessible(page)

  await row.getByRole("button", { name: `Elegir qué ve: ${MINE.name}`, exact: true }).click()
  const sheet = page.getByRole("dialog", { name: `Qué ve ${MINE.name}` })
  // Al apagar «Equipos» se van los que dependen de él.
  await sheet.getByRole("checkbox", { name: "Equipos", exact: true }).uncheck()
  await expect(sheet.getByRole("checkbox", { name: "Documentos de los equipos", exact: true })).toBeDisabled()
  // Los dos mandantes de esta prueba comparten la faena: hay que saberlo antes de encender cifras de la faena.
  await sheet.getByRole("checkbox", { name: "Dotación", exact: true }).check()
  await expect(sheet.getByText("Ahí también hay contratos con otro mandante", { exact: false })).toBeVisible()
  await expectAccessible(page)
  await chooseBlocks(page, ["Equipos", "Documentos de los equipos", "Disponibilidad", "Uso de los equipos", "Dotación", "Informes"])
  await expect(row).toContainText("Disponibilidad, Uso de los equipos")
  await expect(row).not.toContainText("Mantención preventiva")
})

test("desde la portada, Chome invita a su gente, y en la ficha le sube un informe", async ({ page }) => {
  await login(page)
  await page.goto("/mandantes")
  await expect(overviewRow(page)).toContainText("1 equipo")
  await expect(overviewRow(page)).toContainText("Nadie todavía")
  await expectAccessible(page)

  await page.getByRole("button", { name: `Invitar al portal: ${MINE.name}`, exact: true }).click()
  const invite = page.getByRole("dialog", { name: `Invitar a alguien de ${MINE.name}` })
  await invite.getByLabel("Nombre").fill(PERSON.name)
  await invite.getByLabel("Correo").fill(PERSON.email)
  await invite.getByRole("button", { name: "Enviar invitación", exact: true }).click()
  // El ambiente de pruebas no manda correos: la pantalla entrega el enlace. La fila se actualiza detrás y no se lo lleva.
  await expect(overviewRow(page)).toContainText(`${PERSON.name} todavía no crea su contraseña`)
  await expect(invite.getByText("El correo no salió")).toBeVisible()
  invitation.url = (await invite.locator("code").innerText()).trim()
  await invite.getByRole("button", { name: "Listo", exact: true }).click()
  await expect(invite).toBeHidden()

  // Su ficha: lo mismo que verá el mandante.
  await page.getByRole("table", { name: "Mandantes" }).getByRole("link", { name: MINE.name, exact: true }).click()
  await expectPageTitle(page, MINE.name)
  await expect(page.getByRole("table", { name: "Equipos" }).getByRole("link", { name: new RegExp(MINE.code) })).toBeVisible()
  await expect(textoVisible(page, OTHER.code)).toHaveCount(0)
  await expect(page.getByRole("columnheader", { name: "Mantención preventiva" })).toHaveCount(0)
  await expectAccessible(page)
  await page.getByRole("link", { name: "Disponibilidad y uso", exact: true }).click()
  await expect(page.getByRole("table", { name: "Uso de cada equipo" }).getByRole("row", { name: new RegExp(MINE.code) })).toContainText("Sin medición")
  await expectAccessible(page)

  await page.getByRole("link", { name: /^Informes/ }).click()
  await page.getByRole("banner").getByRole("button", { name: "Subir informe", exact: true }).click()
  const publish = page.getByRole("dialog", { name: `Subir un informe a ${MINE.name}` })
  await publish.getByRole("button", { name: "Subir informe", exact: true }).click()
  await expect(publish.getByText("El título necesita al menos 3 caracteres")).toBeVisible()
  await expect(publish.getByText("Elige el archivo del informe")).toBeVisible()
  await publish.getByLabel("Título").fill(REPORT)
  // Un guion largo en el nombre rompía la cabecera de la descarga.
  await publish.locator("input[type=file]").setInputFiles({ name: "Informe – semana 1.pdf", mimeType: "application/pdf", buffer: Buffer.from("%PDF-1.4\n%%EOF\n") })
  await publish.getByRole("button", { name: "Subir informe", exact: true }).click()
  await expect(publish).toBeHidden()
  await expect(page.getByRole("table", { name: "Informes" })).toContainText(REPORT)
})

test("la persona crea su cuenta en el teléfono, ve sólo lo suyo y no puede salir del portal", async ({ browser }) => {
  const { defaultBrowserType: _browser, ...phone } = devices["Pixel 7"]
  await onScreen(browser, { ...phone, viewport: { width: 360, height: 780 } }, async (page) => {
    await page.goto(`/registro${new URL(invitation.url).search}`)
    await page.getByLabel("Contraseña", { exact: true }).fill(PERSON.password)
    await page.getByLabel("Confirmar contraseña", { exact: true }).fill(PERSON.password)
    await page.getByRole("button", { name: "Crear cuenta", exact: true }).click()
    await expect(page).toHaveURL(/\/portal$/, { timeout: 30_000 })

    await expect(page.getByRole("heading", { level: 1, name: "Equipos en tus contratos" })).toBeVisible()
    await expect(page.getByRole("link", { name: MINE.code, exact: true })).toBeVisible()
    await expect(page.getByText(OTHER.code)).toHaveCount(0)
    expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBe(0)
    await expectAccessible(page)

    await page.getByRole("link", { name: MINE.code, exact: true }).click()
    await expect(page.getByRole("heading", { level: 1, name: MINE.code })).toBeVisible()
    await expect(page.getByText("31-01-2020")).toBeVisible()
    await expect(page.getByText("Mantención preventiva")).toHaveCount(0)
    await expectAccessible(page)

    await page.goto("/portal/operacion")
    await expect(page.getByRole("heading", { level: 2, name: "Uso de cada equipo" })).toBeVisible()
    await expect(textoVisible(page, OTHER.code)).toHaveCount(0)
    expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBe(0)
    await expectAccessible(page)
    // La faena es compartida: al mandante se le dice que falta, no con quién la comparte.
    await page.goto("/portal/personal")
    await expect(page.getByText(/^Sin cifras de/)).toBeVisible()
    await expect(page.getByText("otro mandante", { exact: false })).toHaveCount(0)
    await expectAccessible(page)
    // Lo que nadie encendió no existe, tampoco escribiendo la dirección.
    await expect(page.getByRole("link", { name: "Seguridad", exact: true })).toHaveCount(0)
    await page.goto("/portal/seguridad")
    await expect(page.getByRole("heading", { name: "No encontramos eso" })).toBeVisible()

    await page.goto(`/portal/equipos/${OTHER.vehicleId}`)
    await expect(page.getByRole("heading", { name: "No encontramos eso" })).toBeVisible()

    const internal = ["/dashboard", "/mandantes", `/mandantes/${MINE.clientId}`, "/perfil", "/soporte", "/admin/usuarios", "/flota"]
    // No existen: bajo `/portal` el proxy las deja pasar, y las que llevan un punto ni las ve. Mostraban el marco interno.
    const missing = ["/portal/no-existe", "/api/portal/no-existe", "/no.existe", "/admin/faenas/no.existe"]
    for (const path of [...internal, ...missing]) {
      await page.goto(path)
      await expect(page, path).toHaveURL(/\/portal$/)
    }
    expect((await page.request.get("/api/notifications")).status()).toBe(403)

    await page.goto("/portal/informes")
    const href = await page.getByRole("link", { name: new RegExp(REPORT) }).getAttribute("href")
    await expectAccessible(page)
    const file = await page.request.get(href!)
    expect(file.status()).toBe(200)
    expect(file.headers()["content-type"]).toBe("application/pdf")
    // El mismo archivo por la puerta de Chome no se abre.
    expect((await page.request.get(href!.replace("/api/portal/", "/api/mandantes/"))).status()).toBe(403)
  })
})

test("Chome ve quién lo abrió, y al quitarle el acceso la persona queda fuera", async ({ page, browser }) => {
  await onScreen(browser, {}, async (portal) => {
    await login(portal, PERSON.email, PERSON.password)
    await expect(portal).toHaveURL(/\/portal$/)

    await login(page)
    await page.goto("/mandantes")
    await expect(overviewRow(page)).toContainText(`lo abrió ${PERSON.name}`)
    await page.goto(`/mandantes/${MINE.clientId}?vista=informes`)
    await expect(page.getByRole("row", { name: new RegExp(REPORT) })).toContainText(PERSON.name)

    // Lo que Chome cambia, el mandante lo deja de ver al tiro; también el archivo cuya dirección ya conocía.
    await portal.goto("/portal/informes")
    const href = await portal.getByRole("link", { name: new RegExp(REPORT) }).getAttribute("href")
    await page.getByRole("link", { name: "Elegir qué ve", exact: true }).click()
    await chooseBlocks(page, ["Accidentes y tasas"])
    await portal.goto("/portal")
    await expect(portal).toHaveURL(/\/portal\/seguridad$/)
    await expect(portal.getByRole("heading", { level: 1, name: "Seguridad" })).toBeVisible()
    await expectAccessible(portal)
    expect((await portal.request.get(href!)).status()).toBe(404)

    // En Administración se ve quién entra, pero no se le pueden dar roles.
    await page.goto("/admin/usuarios")
    await page.getByRole("searchbox", { name: /Filtrar/ }).fill(PERSON.email)
    const account = page.getByRole("row", { name: new RegExp(PERSON.name) })
    await expect(account).toContainText(`Mandante: ${MINE.name}`)
    await account.getByRole("link", { name: "Ver en Mandantes", exact: true }).click()

    await page.getByRole("button", { name: `Acciones de ${PERSON.name}`, exact: true }).click()
    await page.getByRole("menuitem", { name: "Quitar acceso", exact: true }).click()
    await page.getByRole("dialog").getByRole("button", { name: "Quitar acceso", exact: true }).click()
    await expect(page.getByRole("row", { name: new RegExp(PERSON.name) })).toContainText("Sin acceso")

    await portal.goto("/portal")
    await expect(portal).toHaveURL(/\/login/)
  })
})
