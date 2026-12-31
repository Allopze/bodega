import { devices, expect, test, type Browser, type BrowserContextOptions, type Page } from "@playwright/test"
import { esperarAReactAlNavegar, expectPageTitle, login } from "./helpers"
import { pickDay, retireRrhh, RRHH, seedRrhh, vacationWeek, withSql } from "./rrhh-helpers"

/**
 * Recursos Humanos de punta a punta: la persona invitada crea su cuenta en el teléfono, pide vacaciones, su jefatura
 * las aprueba desde el suyo, el saldo baja y Recursos Humanos las ve en el calendario.
 */
function device(name: "Pixel 7" | "iPhone 13" | "Desktop Chrome"): BrowserContextOptions {
  const { defaultBrowserType: _browser, ...options } = devices[name]
  return options
}
const WEEK = vacationWeek()
const MONTH = WEEK.from.slice(0, 7)
const requested = { id: "", days: 0 }

test.describe.configure({ mode: "serial" })
test.setTimeout(120_000)

async function onScreen(browser: Browser, options: BrowserContextOptions, run: (page: Page) => Promise<void>) {
  const context = await browser.newContext({ ...options, locale: "es-CL", timezoneId: "America/Santiago" })
  try {
    const page = await context.newPage()
    // La persona invitada entra por el registro, no por `login`.
    esperarAReactAlNavegar(page)
    await run(page)
  } finally {
    await context.close()
  }
}

const onPhone = (browser: Browser, run: (page: Page) => Promise<void>) => {
  const phone = device(browser.browserType().name() === "webkit" ? "iPhone 13" : "Pixel 7")
  return onScreen(browser, { ...phone, viewport: { width: 360, height: 780 } }, run)
}

/** Se pide el escritorio: en los proyectos móviles la página de Playwright viene con ancho de teléfono. */
const onDesktop = (browser: Browser, run: (page: Page) => Promise<void>) => onScreen(browser, device("Desktop Chrome"), run)

const horizontalOverflow = (page: Page) => page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)

test.beforeAll(seedRrhh)
test.afterAll(retireRrhh)

test("la persona invitada crea su cuenta en el teléfono y entra directo a lo suyo, aunque estuviera abierta otra", async ({ browser }) => {
  await onPhone(browser, async (page) => {
    // Le ayudan en la oficina, con el teléfono de Recursos Humanos.
    await login(page, RRHH.paula.email, RRHH.password)
    await page.goto(`/registro?token=${RRHH.rosa.token}`)
    await expect(page.getByText(`En este equipo está abierta la cuenta de ${RRHH.paula.name}.`)).toBeVisible()
    await expect(page.getByLabel("Correo electrónico", { exact: true })).toHaveValue(RRHH.rosa.email)
    await page.getByLabel("Contraseña", { exact: true }).fill(RRHH.password)
    await page.getByLabel("Confirmar contraseña", { exact: true }).fill(RRHH.password)
    await page.getByRole("button", { name: "Crear cuenta", exact: true }).click()

    await expect(page).toHaveURL(/\/mi$/, { timeout: 30_000 })
    await expectPageTitle(page, RRHH.rosa.name)
    await expect(page.getByText(`${RRHH.openingDays}días de vacaciones`)).toBeVisible()
    expect(await horizontalOverflow(page)).toBe(0)

    // El enlace del correo le sigue sirviendo para entrar.
    await page.goto(`/registro?token=${RRHH.rosa.token}`)
    await expect(page).toHaveURL(/\/mi$/)
  })
})

test("pide vacaciones y antes de enviar ve cuántos días son, qué le queda y quién resuelve", async ({ browser }) => {
  await onPhone(browser, async (page) => {
    await login(page, RRHH.rosa.email, RRHH.password)
    await page.getByRole("link", { name: "Pedir vacaciones o permiso", exact: true }).click()
    await expectPageTitle(page, "Pedir vacaciones o permiso")
    await page.getByRole("radio", { name: "Vacaciones", exact: true }).click()
    await pickDay(page, page.locator("#startsOn"), WEEK.from)
    await pickDay(page, page.locator("#endsOn"), WEEK.to)

    const summary = page.getByRole("status").filter({ hasText: "Vuelves el" })
    await expect(summary).toContainText(RRHH.jorge.name)
    await expect(summary).toContainText("Saldo después")
    expect(await horizontalOverflow(page)).toBe(0)
    await page.getByRole("button", { name: "Enviar solicitud", exact: true }).click()

    await expect(page).toHaveURL(/\/mi\/solicitudes\/[^/]+$/)
    await expect(page.getByText(`La tiene ${RRHH.jorge.name}.`)).toBeVisible()
    requested.id = new URL(page.url()).pathname.split("/").pop()!
  })

  const [row] = await withSql((sql) => sql`select status, business_days, approver_level from hr_absences where id = ${requested.id}`)
  expect(row).toMatchObject({ status: "solicitada", approver_level: "jefatura" })
  requested.days = Number(row!.business_days)
  expect(requested.days).toBeGreaterThan(0)
})

test("su jefatura la aprueba desde el teléfono", async ({ browser }) => {
  await onPhone(browser, async (page) => {
    await login(page, RRHH.jorge.email, RRHH.password)
    await page.getByRole("link", { name: /^Mi equipo/ }).click()
    await expectPageTitle(page, "Mi equipo")
    await expect(page.getByRole("link", { name: new RegExp(RRHH.rosa.name) })).toBeVisible()
    await page.getByRole("button", { name: "Aprobar", exact: true }).click()
    await expect(page.getByText("No tienes solicitudes por resolver.")).toBeVisible()
    expect(await horizontalOverflow(page)).toBe(0)
  })
})

test("le baja el saldo, y Recursos Humanos la ve en el calendario", async ({ browser }) => {
  await onPhone(browser, async (mine) => {
    await login(mine, RRHH.rosa.email, RRHH.password)
    await expect(mine.getByText(`${RRHH.openingDays - requested.days}días de vacaciones`)).toBeVisible()
    await mine.goto(`/mi/solicitudes/${requested.id}`)
    await expect(mine.getByText(`Aprobada por ${RRHH.jorge.name}`)).toBeVisible()
  })

  await onDesktop(browser, async (page) => {
    await login(page, RRHH.paula.email, RRHH.password)
    await page.goto(`/rrhh/ausencias?vista=calendario&mes=${MONTH}&faena=${RRHH.worksiteId}`)
    await expectPageTitle(page, "Ausencias")
    const calendar = page.getByRole("table", { name: /Ausencias por persona y día/ })
    await expect(calendar.getByRole("row", { name: new RegExp(RRHH.rosa.name) })).toBeVisible()

    await page.goto(`/rrhh?faena=${RRHH.worksiteId}`)
    await expectPageTitle(page, "Personas")
    await page.getByRole("link", { name: RRHH.rosa.name, exact: true }).click()
    await expectPageTitle(page, RRHH.rosa.name)
    await expect(page.getByText(`Disponibles hoy: ${RRHH.openingDays - requested.days} días`)).toBeVisible()
  })
})

test("la app instalada no se sale de su alcance: sigue el aviso que tocó, entra y sale por su propio ingreso", async ({ browser }) => {
  await onPhone(browser, async (page) => {
    await page.goto(`/mi/solicitudes/${requested.id}`)
    await expect(page).toHaveURL(/\/mi\/entrar\?/)
    await expect(page.locator('link[rel="manifest"]')).toHaveAttribute("href", "/mi-manifest.json")
    await expect(page.getByRole("heading", { name: "Instala la app en tu teléfono" })).toBeVisible()
    expect(await horizontalOverflow(page)).toBe(0)
    await page.getByLabel("Correo electrónico", { exact: true }).fill(RRHH.rosa.email)
    await page.getByLabel("Contraseña", { exact: true }).fill(RRHH.password)
    await page.getByRole("button", { name: "Ingresar", exact: true }).click()
    await expect(page).toHaveURL(new RegExp(`/mi/solicitudes/${requested.id}$`), { timeout: 30_000 })

    await page.goto("/mi")
    await page.getByRole("button", { name: "Cerrar sesión", exact: true }).click()
    await expect(page).toHaveURL(/\/mi\/entrar$/, { timeout: 30_000 })
  })
})

test("nadie abre lo que no es suyo", async ({ browser }) => {
  await onPhone(browser, async (page) => {
    await login(page, RRHH.rosa.email, RRHH.password)
    for (const path of ["/rrhh", "/rrhh/ausencias", "/rrhh/traslado", `/rrhh/personas/${RRHH.jorge.workerId}`]) {
      await page.goto(path)
      await expect(page).toHaveURL(/\/forbidden/)
    }
    // La jefatura es de Jorge: a Rosa no se le ofrece un equipo.
    await page.goto("/mi/equipo")
    await expect(page).toHaveURL(/\/mi$/)
    expect((await page.request.get("/api/rrhh/documentos/no-existe")).status()).toBe(404)
  })
})

test("si Recursos Humanos le corrige el correo, se cierra lo que tenía abierto y entra con el nuevo", async ({ browser }) => {
  const corrected = `nueva.${RRHH.rosa.email}`
  await onPhone(browser, async (mine) => {
    await login(mine, RRHH.rosa.email, RRHH.password)

    await onDesktop(browser, async (page) => {
      await login(page, RRHH.paula.email, RRHH.password)
      await page.goto(`/rrhh/personas/${RRHH.rosa.workerId}`)
      await page.getByRole("button", { name: "Editar ficha", exact: true }).click()
      const email = page.getByLabel("Correo personal", { exact: true })
      await expect(email).toHaveAccessibleDescription("Si lo cambias, también cambia el correo con que entra a la plataforma.")
      await email.fill(corrected)
      await page.getByRole("button", { name: "Guardar cambios", exact: true }).click()
      await expect(page.getByText(`Avísale que vuelva a entrar con ${corrected} y su misma contraseña.`)).toBeVisible()
    })

    await mine.goto("/mi")
    await expect(mine).toHaveURL(/\/mi\/entrar/)
    await mine.getByLabel("Correo electrónico", { exact: true }).fill(RRHH.rosa.email)
    await mine.getByLabel("Contraseña", { exact: true }).fill(RRHH.password)
    await mine.getByRole("button", { name: "Ingresar", exact: true }).click()
    await expect(mine.getByText("Correo o contraseña incorrectos.")).toBeVisible()

    await login(mine, corrected, RRHH.password)
    await mine.goto("/mi/datos")
    await expect(mine.getByText(corrected)).toBeVisible()
    await expect(mine.getByText("También lo usas para entrar.")).toBeVisible()
  })
})
