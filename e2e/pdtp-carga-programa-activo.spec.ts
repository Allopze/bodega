import { expect, test } from "@playwright/test"
import postgres from "postgres"
import { login } from "./helpers"

/**
 * E2E (FR-10): con el programa ACTIVO, quien gestiona el programa tiene «Importar
 * Excel» en «Más acciones» y el diálogo explica que la carga crea una revisión en
 * borrador que debe aprobarse antes de regir. Antes sólo existía en borradores y
 * cargar la planilla en el programa vigente fallaba con «ya entró a revisión y
 * su contenido está bloqueado».
 *
 * Es de sólo lectura a propósito: subir el Excel abriría una revisión v+1 en
 * `pdtp-prog-e2e` y descuadraría a los demás specs que cuentan con esa
 * versión. El recorrido con escritura (preparar, aplicar, programa activo
 * intacto) lo cubre `lib/__tests__/prevention-pdtp.test.ts`.
 */

const PROGRAM_ID = "pdtp-prog-e2e"
// Fila propia: las del fixture las aprueban o rechazan otros specs. Diciembre no lo usa ninguno.
const WAITING_EXECUTION_ID = "pdtp-exec-aviso-e2e"

async function withDb(run: (sql: postgres.Sql) => Promise<unknown>) {
  const databaseUrl = process.env.E2E_DATABASE_URL ?? process.env.DATABASE_URL
  if (!databaseUrl) throw new Error("E2E_DATABASE_URL es requerido")
  const sql = postgres(databaseUrl, { max: 1 })
  try { await run(sql) } finally { await sql.end() }
}

test("el programa activo ofrece importar Excel y explica que crea una revisión pendiente", async ({ page }) => {
  await login(page)
  await page.goto(`/prevencion/pdtp/${PROGRAM_ID}`)

  const menu = page.getByRole("button", { name: "Más acciones", exact: true })
  await menu.click()
  await page.getByRole("menuitem", { name: "Importar Excel" }).click()

  const dialog = page.getByRole("dialog", { name: "Importar programa desde Excel" })
  await expect(dialog).toBeVisible()
  await expect(dialog).toContainText("crea una revisión en borrador que debe aprobarse antes de regir")
  await expect(dialog.getByRole("button", { name: "Analizar Excel" })).toBeVisible()

  // El ítem ya no existe al cerrar: el foco vuelve al botón del menú, no al inicio de la página.
  await page.keyboard.press("Escape")
  await expect(dialog).toBeHidden()
  await expect(menu).toBeFocused()
})

test("la ficha del programa activo deja a la vista lo mensual y lo del fiscalizador, y el resto en «Más acciones»", async ({ page }) => {
  await login(page)
  await page.goto(`/prevencion/pdtp/${PROGRAM_ID}?faena=ws-e2e`)
  const barra = page.getByRole("banner")

  await expect(barra.getByRole("button", { name: "Cerrar mes" })).toBeVisible()
  await expect(barra.getByRole("link", { name: /^Descargar RE-36/ })).toBeVisible()
  await expect(barra.getByRole("link", { name: "Descargar para fiscalización (Excel)" })).toBeVisible()
  await expect(barra.getByRole("button", { name: "Importar Excel" })).toHaveCount(0)
  await expect(barra.getByRole("link", { name: "Aprobar ejecuciones" })).toHaveCount(0)

  await barra.getByRole("button", { name: "Más acciones", exact: true }).click()
  await page.getByRole("menuitem", { name: "Aprobar ejecuciones" }).click()
  await expect(page).toHaveURL(new RegExp(`/prevencion/pdtp/aprobaciones\\?programId=${PROGRAM_ID}`))
})

test("en un borrador «Importar Excel» sigue a la vista", async ({ page }) => {
  await login(page)
  await page.goto("/prevencion/pdtp/pdtp-draft-e2e")
  const barra = page.getByRole("banner")
  await expect(barra.getByRole("button", { name: "Importar Excel" })).toBeVisible()
  await barra.getByRole("button", { name: "Más acciones", exact: true }).click()
  await expect(page.getByRole("menuitem", { name: "Importar Excel" })).toHaveCount(0)
})

test.describe("ejecuciones que esperan aprobación", () => {
  test.beforeAll(() => withDb((sql) => {
    const now = new Date().toISOString()
    return sql`
      insert into pdtp_executions (id, activity_id, worksite_id, year, month, week, executed_quantity, status, created_at, updated_at)
      values (${WAITING_EXECUTION_ID}, 'pdtp-act-e2e', 'ws-e2e', 2026, 12, 4, 1, 'submitted', ${now}, ${now})
      on conflict (id) do nothing
    `
  }))
  test.afterAll(() => withDb((sql) => sql`delete from pdtp_executions where id = ${WAITING_EXECUTION_ID}`))

  test("la ficha avisa sin faena elegida y con ella, y enlaza a aprobarlas", async ({ page }) => {
    await login(page)
    // El número no se fija: otros specs aprueban o registran en el mismo programa.
    await page.goto(`/prevencion/pdtp/${PROGRAM_ID}?faena=ws-e2e`)
    const enFaena = page.getByRole("status").filter({ hasText: /esperan? aprobación en esta faena/ })
    await expect(enFaena).toBeVisible()
    await expect(enFaena).not.toContainText("Elige una faena")

    await page.goto(`/prevencion/pdtp/${PROGRAM_ID}`)
    const enTodas = page.getByRole("status").filter({ hasText: /esperan? aprobación, sumando todas las faenas/ })
    await expect(enTodas).toBeVisible()
    await expect(enTodas).toContainText("Elige una faena para ver quién puede aprobar en ella")
    await enTodas.getByRole("link", { name: "Aprobar ejecuciones" }).click()
    await expect(page).toHaveURL(new RegExp(`/prevencion/pdtp/aprobaciones\\?programId=${PROGRAM_ID}`))
  })
})
