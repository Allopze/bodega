/**
 * La barra de los listados (`ListingToolbar`) en la pantalla que le dio forma, Personas: vistas que tocan dos parámetros, criterios en la
 * hoja, chips, foco, historial y una sola fila en escritorio. El contrato de la pieza se prueba en `components/ui/listing-*.test.tsx`.
 */
import { randomUUID } from "node:crypto"
import { expect, test, type Page } from "@playwright/test"
import { login } from "./helpers"
import { retireRrhh, RRHH, seedRrhh, todayInChile, withSql } from "./rrhh-helpers"

const RUN = RRHH.worksiteId.split("-").pop()!
/** Diez personas además de Rosa y Jorge: tres a plazo fijo, una de ellas por terminar. Con más de ocho filas hay densidad. */
const EXTRA = Array.from({ length: 10 }, (_, index) => ({ id: `w-barra-${index}-${RUN}`, fixedTerm: index < 3, ending: index === 0 }))

const views = (page: Page) => page.getByRole("navigation", { name: "Ver personas" })
const view = (page: Page, name: string) => views(page).getByRole("link", { name: new RegExp(`^${name}`) })
const total = async (page: Page, name: string) => Number(/(\d+)\s*$/.exec((await view(page, name).textContent())!)![1])
const parametros = (page: Page) => Object.fromEntries(new URL(page.url()).searchParams)
const filas = (page: Page) => page.getByRole("table", { name: "Personas" }).getByRole("row")

async function elegirEnHoja(page: Page, field: string, option: string) {
  await page.getByRole("button", { name: /^Filtros/ }).click()
  const sheet = page.getByRole("dialog", { name: "Filtros de personas" })
  await sheet.getByRole("combobox", { name: field }).click()
  await page.getByRole("option", { name: option, exact: true }).click()
  await sheet.getByRole("button", { name: "Listo" }).click()
  await expect(sheet).toBeHidden()
}

test.beforeAll(async () => {
  await seedRrhh()
  await withSql(async (sql) => {
    const day = (offset: number) => {
      const date = new Date(`${todayInChile()}T12:00:00Z`)
      date.setUTCDate(date.getUTCDate() + offset)
      return date.toISOString().slice(0, 10)
    }
    for (const [index, person] of EXTRA.entries()) {
      await sql`insert into workers (id, first_name, last_name, position, worksite_id, is_active) values (${person.id}, ${`Barra${index}`}, ${`Prueba ${RUN}`}, 'Operaria', ${RRHH.worksiteId}, true)`
      await sql`insert into hr_people (worker_id, personal_email, manager_worker_id, seniority_on, absences_source) values (${person.id}, ${`barra${index}.${RUN.toLowerCase()}@correo.test`}, ${RRHH.jorge.workerId}, '2022-03-01', 'talana')`
      await sql`insert into hr_contracts (id, worker_id, status, source, hired_on, contract_type, starts_on, ends_on) values (${randomUUID()}, ${person.id}, 'vigente', 'chome', ${day(-60)}, ${person.fixedTerm ? "plazo_fijo" : "indefinido"}, ${day(-60)}, ${person.fixedTerm ? day(person.ending ? 10 : 90) : null})`
    }
  })
})
test.afterAll(retireRrhh)
test.beforeEach(async ({ page }) => {
  await login(page, RRHH.paula.email, RRHH.password)
  await page.goto(`/rrhh?faena=${RRHH.worksiteId}`)
})

test("los totales siguen a la faena y al contrato, y la vista acota las filas", async ({ page }) => {
  expect(await total(page, "Todas")).toBe(12)
  await elegirEnHoja(page, "Tipo de contrato", "Plazo fijo")
  await expect.poll(() => total(page, "Todas")).toBe(3)
  expect(await total(page, "Contrato por terminar")).toBe(1)

  await view(page, "Contrato por terminar").click()
  await expect(filas(page)).toHaveCount(2)
  await expect(filas(page).nth(1)).toContainText("Barra0")
  expect(await total(page, "Todas"), "los totales no dependen de la vista").toBe(3)

  // Buscar por nombre es local: acota las filas y no toca los totales.
  await page.getByRole("searchbox", { name: /Filtrar/ }).fill("nadie-se-llama-así")
  await expect(page.getByText("Sin resultados").first()).toBeVisible()
  expect(await total(page, "Todas")).toBe(3)
})

test("las vistas se excluyen aunque usen parámetros distintos, y limpiar conserva la vista", async ({ page }) => {
  await view(page, "Contrato por terminar").click()
  await expect.poll(() => parametros(page)).toEqual({ faena: RRHH.worksiteId, ver: "por-terminar" })
  await view(page, "Vacaciones acumuladas").click()
  await expect.poll(() => parametros(page)).toEqual({ faena: RRHH.worksiteId, vacaciones: "acumuladas" })
  await view(page, "Por completar").click()
  await expect.poll(() => parametros(page)).toEqual({ faena: RRHH.worksiteId, ver: "por-completar" })
  await expect(page.getByRole("columnheader", { name: "Qué falta" })).toBeVisible()

  await page.getByRole("button", { name: "Limpiar filtros", exact: true }).click()
  await expect.poll(() => parametros(page)).toEqual({ ver: "por-completar" })
  await expect(view(page, "Por completar")).toHaveAttribute("aria-current", "page")
})

test("quitar una condición deja el foco en la barra y recargar conserva lo demás", async ({ page }) => {
  await elegirEnHoja(page, "Tipo de contrato", "Plazo fijo")
  await page.getByRole("button", { name: "Eliminar filtro Faena" }).click()
  await expect.poll(() => parametros(page)).toEqual({ contrato: "plazo_fijo" })
  await expect(page.getByRole("button", { name: "Eliminar filtro Contrato" })).toBeFocused()
  await page.reload()
  await expect(page.getByRole("button", { name: "Filtros (1 activo)" })).toBeVisible()
  await page.getByRole("button", { name: "Eliminar filtro Contrato" }).click()
  await expect.poll(() => parametros(page)).toEqual({})
  await expect(page.getByRole("button", { name: "Filtros", exact: true })).toBeFocused()
})

test("la dirección anterior con las dos claves abre «Vacaciones acumuladas»", async ({ page }) => {
  await page.goto(`/rrhh?faena=${RRHH.worksiteId}&ver=por-completar&vacaciones=acumuladas`)
  await expect(view(page, "Vacaciones acumuladas")).toHaveAttribute("aria-current", "page")
})

test("en 1366 px las vistas, los filtros y la densidad van en una fila", async ({ page }) => {
  await page.setViewportSize({ width: 1366, height: 768 })
  await page.goto("/rrhh")
  const center = async (locator: ReturnType<Page["getByRole"]>) => {
    const box = (await locator.boundingBox())!
    return box.y + box.height / 2
  }
  const base = await center(view(page, "Todas"))
  expect(Math.abs(await center(page.getByRole("button", { name: "Filtros", exact: true })) - base)).toBeLessThan(8)
  expect(Math.abs(await center(page.getByRole("group", { name: "Densidad de la tabla" })) - base)).toBeLessThan(8)
})

test("en 320 px la vista activa queda a la vista y la página no se desplaza de lado", async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 700 })
  await page.goto("/rrhh?vacaciones=acumuladas")
  await expect(view(page, "Vacaciones acumuladas")).toBeInViewport()
  expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBe(0)
  await expect(page.getByRole("group", { name: "Densidad de la tabla" })).toBeHidden()
})
