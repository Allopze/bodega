import { expect, test } from "@playwright/test"
import postgres from "postgres"
import { login } from "./helpers"

/**
 * E2E: aprobar varias semanas del PDTP de una vez (decisión del 2026-12-22).
 *
 *  - sólo llevan casilla las que muestran evidencia; una cantidad 0 no;
 *  - se eligen de una faena a la vez: las de otra quedan bloqueadas;
 *  - se aprueban con un clic, sin confirmación, y lo demás sigue en la bandeja.
 *
 * Fixture propio: dos actividades (N° 873 y 874, exclusivas de este archivo)
 * con ejecuciones enviadas por el jefe de terreno, que declaran con observación
 * para no depender de un archivo en disco. Se borran al final.
 */

const PROGRAM_ID = "pdtp-prog-e2e"
const NORTH = "ws-e2e"
const SOUTH = "ws-oficina-e2e"
const ACT_A = { id: "pdtp-act-lote-a-e2e", n: 873, name: "Charla para aprobar en lote E2E" }
const ACT_B = { id: "pdtp-act-lote-b-e2e", n: 874, name: "Inspección para aprobar en lote E2E" }
const EXECUTIONS = [
  { id: "pdtp-exec-lote-1", activity: ACT_A, worksite: NORTH, week: 1, quantity: 1 },
  { id: "pdtp-exec-lote-2", activity: ACT_A, worksite: NORTH, week: 2, quantity: 1 },
  { id: "pdtp-exec-lote-3", activity: ACT_A, worksite: NORTH, week: 3, quantity: 0 },
  { id: "pdtp-exec-lote-4", activity: ACT_B, worksite: NORTH, week: 1, quantity: 2 },
  { id: "pdtp-exec-lote-5", activity: ACT_B, worksite: SOUTH, week: 1, quantity: 1 },
] as const

function openDb() {
  const databaseUrl = process.env.E2E_DATABASE_URL ?? process.env.DATABASE_URL
  if (!databaseUrl) throw new Error("E2E_DATABASE_URL es requerido")
  return postgres(databaseUrl, { max: 1 })
}

async function cleanup(sql: postgres.Sql) {
  const activityIds = [ACT_A.id, ACT_B.id]
  const executionIds = EXECUTIONS.map((execution) => execution.id)
  await sql`delete from audit_log where entity_type = 'pdtp:execution' and entity_id in ${sql(executionIds)}`
  await sql`delete from pdtp_change_log where section in ${sql(executionIds.map((id) => `execution:${id}`))}`
  await sql`delete from pdtp_executions where activity_id in ${sql(activityIds)}`
  await sql`delete from pdtp_activities where id in ${sql(activityIds)}`
}

async function statuses() {
  const sql = openDb()
  try {
    const rows = await sql<Array<{ id: string; status: string }>>`select id, status from pdtp_executions where id in ${sql(EXECUTIONS.map((execution) => execution.id))}`
    return Object.fromEntries(rows.map((row) => [row.id, row.status]))
  } finally { await sql.end() }
}

test.describe.serial("PDTP — aprobar varias semanas a la vez", () => {
  test.beforeAll(async () => {
    const sql = openDb()
    try {
      await cleanup(sql)
      const now = new Date().toISOString()
      const [author] = await sql<Array<{ id: string }>>`select id from users where email = 'jt@e2e.chome.cl'`
      for (const activity of [ACT_A, ACT_B]) {
        await sql`
          insert into pdtp_activities (
            id, program_id, n, display_order, status, activity, program, responsible_slugs, responsible_display,
            schedule_mode, manual_evidence_policy, source_sheet_row, created_at, updated_at
          ) values (
            ${activity.id}, ${PROGRAM_ID}, ${activity.n}, 1, 'active', ${activity.name}, 'Programa E2E', '[]'::jsonb, 'Jefe de terreno',
            'scheduled', 'declaration_allowed', ${activity.n}, ${now}, ${now}
          )
        `
      }
      for (const { id, activity, worksite, week, quantity } of EXECUTIONS) {
        await sql`
          insert into pdtp_executions (
            id, activity_id, worksite_id, year, month, week, executed_quantity, status, evidence_text, evidence_status,
            executed_by_user_id, executed_at, created_at, updated_at
          ) values (
            ${id}, ${activity.id}, ${worksite}, 2026, 7, ${week}, ${quantity}, 'submitted', ${`Acta firmada de la semana ${week}`}, ${quantity === 0 ? "not_required" : "provided"},
            ${author!.id}, ${now}, ${now}, ${now}
          )
        `
      }
    } finally { await sql.end() }
  })

  test.afterAll(async () => {
    const sql = openDb()
    try { await cleanup(sql) } finally { await sql.end() }
  })

  for (const viewport of [{ width: 390, height: 844 }, { width: 1366, height: 768 }]) {
    test(`a ${viewport.width} px: elige de una faena y la barra queda a la vista`, async ({ page }) => {
      await page.setViewportSize(viewport)
      await login(page)
      await page.goto("/prevencion/pdtp/aprobaciones")
      await page.waitForLoadState("networkidle").catch(() => undefined)

      const box = (name: RegExp) => page.getByRole("checkbox", { name })
      await expect(box(/^Marcar Jul 2026 semana 3, actividad N°873/)).toHaveCount(0)
      await box(/^Marcar Jul 2026 semana 1, actividad N°873/).check()
      const bar = page.getByRole("region", { name: "Aprobar las semanas elegidas" })
      await expect(bar).toContainText("1 semana elegida")
      await expect(bar).toContainText("Para elegir de otra faena")
      await expect(bar).toBeInViewport({ ratio: 1 })
      await expect(box(/^Marcar Jul 2026 semana 1, actividad N°874, .*Oficina/)).toBeDisabled()
      expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(0)

      await bar.getByRole("button", { name: "Quitar selección" }).click()
      await expect(bar).toHaveCount(0)
      await expect(box(/^Marcar Jul 2026 semana 1, actividad N°874, .*Oficina/)).toBeEnabled()
    })
  }

  test("aprueba las elegidas con un clic y deja el resto en la bandeja", async ({ page }) => {
    await login(page)
    await page.goto("/prevencion/pdtp/aprobaciones")
    await page.waitForLoadState("networkidle").catch(() => undefined)

    const block = page.getByRole("listitem").filter({ has: page.getByRole("heading", { name: new RegExp(ACT_A.name) }) })
    await block.getByRole("checkbox", { name: "Marcar las 2 semanas con evidencia" }).check()
    await page.getByRole("checkbox", { name: /^Marcar Jul 2026 semana 1, actividad N°874/ }).first().check()
    await page.getByRole("button", { name: "Aprobar 3", exact: true }).click()

    await expect(page.locator("[data-sonner-toast]").getByText("Se aprobaron 3 semanas.")).toBeVisible()
    await expect.poll(statuses).toEqual({
      "pdtp-exec-lote-1": "approved", "pdtp-exec-lote-2": "approved", "pdtp-exec-lote-3": "submitted",
      "pdtp-exec-lote-4": "approved", "pdtp-exec-lote-5": "submitted",
    })
    await expect(page.getByRole("region", { name: "Aprobar las semanas elegidas" })).toHaveCount(0)
    await expect(block.getByText("Cantidad: 0 (no suma cumplimiento)")).toBeVisible()
  })
})
