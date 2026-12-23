import { expect, test } from "@playwright/test"
import postgres from "postgres"
import { login } from "./helpers"

/**
 * E2E: PREV-C07 sobre ocurrencias programadas (migración 0334).
 *
 * El "no aplica" y la cancelación de una ocurrencia ya no la sacan del
 * denominador en el acto: quedan como solicitud en revisión y aparecen en la
 * sección "No aplica por revisar" de Aprobaciones, junto a los de celda.
 *
 * Fixture propio (actividad N°81 del programa E2E, con tres ocurrencias en
 * meses que ninguna otra prueba cierra):
 *  - un "no aplica" y una cancelación pedidos por el jefe de terreno (el
 *    admin, que es quien corre la prueba, puede revisarlos);
 *  - un "no aplica" pedido por el propio admin: no lo revisa, lo retira.
 *
 * El segundo bloque parte de más atrás: la solicitud se hace desde la fila de la
 * planilla (F131). Usa su propia hoja y la N°82, planificada con fechas propias.
 */

const PROGRAM_ID = "pdtp-prog-e2e"
const WORKSITE_ID = "ws-e2e"
const ACTIVITY_ID = "pdtp-act-ocurrencia-na-e2e"
const ACTIVITY_N = 81
const DECLARANT_ID = "user-jefe-terreno-e2e"
const ADMIN_ID = "user-admin-e2e"
const INSTANCES = [
  { id: "pdtp-inst-na-e2e-feb", date: "2026-02-09", isoWeek: 7 },
  { id: "pdtp-inst-na-e2e-jun", date: "2026-06-08", isoWeek: 24 },
  { id: "pdtp-inst-na-e2e-jul", date: "2026-07-06", isoWeek: 28 },
] as const
const REQ_APPROVE = "pdtp-sor-e2e-aprobar"
const REQ_REJECT = "pdtp-sor-e2e-rechazar"
const REQ_OWN = "pdtp-sor-e2e-propia"
const REASON_APPROVE = "Faena detenida toda la semana por mantención mayor (E2E)."
const REASON_REJECT = "Ocurrencia duplicada con la del mes siguiente (E2E)."
const REASON_OWN = "La faena no operó esa semana por paro programado (E2E)."

function openDb() {
  const databaseUrl = process.env.E2E_DATABASE_URL ?? process.env.DATABASE_URL
  if (!databaseUrl) throw new Error("E2E_DATABASE_URL es requerido")
  return postgres(databaseUrl, { max: 1 })
}

test.describe.serial("PDTP — revisión del 'no aplica' y la cancelación de ocurrencias (PREV-C07, 0334)", () => {
  test.beforeAll(async () => {
    const sql = openDb()
    try {
      const stamp = new Date().toISOString()
      await sql`
        insert into pdtp_activities (
          id, program_id, n, display_order, status, activity, program,
          responsible_slugs, responsible_display, schedule_mode, source_sheet_row, created_at, updated_at
        ) values (
          ${ACTIVITY_ID}, ${PROGRAM_ID}, ${ACTIVITY_N}, ${ACTIVITY_N}, 'active', 'Inspección programada E2E (ocurrencias)', 'Programa E2E',
          '[]'::jsonb, 'Prevencionista', 'scheduled', ${ACTIVITY_N}, ${stamp}, ${stamp}
        ) on conflict (id) do nothing
      `
      for (const instance of INSTANCES) {
        await sql`
          insert into pdtp_scheduled_instances (
            id, program_id, activity_id, worksite_id, scheduled_for, iso_week_year, iso_week,
            planned_quantity, status, idempotency_key, source_metadata_json, created_at, updated_at
          ) values (
            ${instance.id}, ${PROGRAM_ID}, ${ACTIVITY_ID}, ${WORKSITE_ID}, ${instance.date}, 2026, ${instance.isoWeek},
            1, 'pending', ${`e2e:${instance.id}`}, '{}'::jsonb, ${stamp}, ${stamp}
          ) on conflict (id) do nothing
        `
      }
      await sql`
        insert into pdtp_scheduled_instance_outcome_requests (id, instance_id, outcome, reason, status, requested_by_user_id, requested_at)
        values
          (${REQ_APPROVE}, ${INSTANCES[0].id}, 'not_applicable', ${REASON_APPROVE}, 'pending_review', ${DECLARANT_ID}, ${stamp}),
          (${REQ_REJECT}, ${INSTANCES[1].id}, 'cancelled', ${REASON_REJECT}, 'pending_review', ${DECLARANT_ID}, ${stamp}),
          (${REQ_OWN}, ${INSTANCES[2].id}, 'not_applicable', ${REASON_OWN}, 'pending_review', ${ADMIN_ID}, ${stamp})
        on conflict (id) do nothing
      `
    } finally { await sql.end() }
  })

  test.afterAll(async () => {
    const sql = openDb()
    try {
      // Las solicitudes se van por cascada con sus ocurrencias.
      await sql`delete from pdtp_scheduled_instances where activity_id = ${ACTIVITY_ID}`
      await sql`delete from pdtp_change_log where program_id = ${PROGRAM_ID} and section = ${`scheduled_instance:${ACTIVITY_N}`}`
      await sql`delete from pdtp_activities where id = ${ACTIVITY_ID}`
    } finally { await sql.end() }
  })

  test("otra persona aprueba el 'no aplica' de una ocurrencia y recién ahí cambia su estado", async ({ page }) => {
    await login(page)
    await page.goto("/prevencion/pdtp/aprobaciones")
    const item = page.getByRole("listitem").filter({ hasText: REASON_APPROVE })
    await expect(item.getByText(/Ocurrencia del 09-02-2026/)).toBeVisible()
    await item.getByRole("button", { name: new RegExp(`Aprobar "no aplica" de N°${ACTIVITY_N}`) }).click()
    await expect(page.getByRole("listitem").filter({ hasText: REASON_APPROVE })).toHaveCount(0)

    const sql = openDb()
    try {
      const [request] = await sql`select status, reviewed_by_user_id from pdtp_scheduled_instance_outcome_requests where id = ${REQ_APPROVE}`
      expect(request).toMatchObject({ status: "approved", reviewed_by_user_id: ADMIN_ID })
      const [instance] = await sql`select status, not_applicable_reason from pdtp_scheduled_instances where id = ${INSTANCES[0].id}`
      expect(instance).toMatchObject({ status: "not_applicable", not_applicable_reason: REASON_APPROVE })
    } finally { await sql.end() }
  })

  test("rechazar una cancelación exige motivo y la ocurrencia sigue exigible", async ({ page }) => {
    await login(page)
    await page.goto("/prevencion/pdtp/aprobaciones")
    const item = page.getByRole("listitem").filter({ hasText: REASON_REJECT })
    await item.getByRole("button", { name: new RegExp(`Rechazar cancelación de N°${ACTIVITY_N}`) }).click()
    const dialog = page.getByRole("dialog", { name: /Rechazar cancelación/ })
    const confirm = dialog.getByRole("button", { name: "Rechazar", exact: true })
    await expect(confirm).toBeDisabled()
    await dialog.getByLabel("Motivo del rechazo").fill("No está duplicada: son dos inspecciones distintas.")
    await confirm.click()
    await expect(dialog).not.toBeVisible()
    await expect(page.getByRole("listitem").filter({ hasText: REASON_REJECT })).toHaveCount(0)

    const sql = openDb()
    try {
      const [request] = await sql`select status, review_reason from pdtp_scheduled_instance_outcome_requests where id = ${REQ_REJECT}`
      expect(request).toMatchObject({ status: "rejected", review_reason: "No está duplicada: son dos inspecciones distintas." })
      const [instance] = await sql`select status from pdtp_scheduled_instances where id = ${INSTANCES[1].id}`
      expect(instance!.status).toBe("pending")
    } finally { await sql.end() }
  })

  test("quien pidió no puede aprobar lo propio, pero puede retirarlo con confirmación", async ({ page }) => {
    await login(page)
    await page.goto("/prevencion/pdtp/aprobaciones")
    const own = page.getByRole("listitem").filter({ hasText: REASON_OWN })
    await expect(own.getByText("La pediste tú: la revisa otra persona.")).toBeVisible()
    await expect(own.getByRole("button", { name: /Aprobar/ })).toHaveCount(0)
    await own.getByRole("button", { name: new RegExp(`Retirar "no aplica" de N°${ACTIVITY_N}`) }).click()
    await page.getByRole("dialog").getByRole("button", { name: "Retirar solicitud" }).click()
    // La fila deja de coincidir en cuanto abre la confirmación: esperar sólo a
    // que desaparezca dejaba leer la base antes de que la acción terminara. El
    // aviso sale cuando la acción ya respondió.
    await expect(page.locator("[data-sonner-toast]").getByText(/retirada/i)).toBeVisible()
    await expect(page.getByRole("listitem").filter({ hasText: REASON_OWN })).toHaveCount(0)

    const sql = openDb()
    try {
      await expect.poll(async () => {
        const [row] = await sql`select status, withdrawn_by_user_id from pdtp_scheduled_instance_outcome_requests where id = ${REQ_OWN}`
        return row
      }).toMatchObject({ status: "withdrawn", withdrawn_by_user_id: ADMIN_ID })
      const [instance] = await sql`select status from pdtp_scheduled_instances where id = ${INSTANCES[2].id}`
      expect(instance!.status).toBe("pending")
    } finally { await sql.end() }
  })
})

const SHEET_ID = "pdtp-sheet-fechas-e2e"
const SHEET_CODE = "s-fechas-e2e"
const DATED_ID = "pdtp-act-fechas-propias-e2e"
const DATED_N = 82
const DATED_NAME = "Revisión de grúas horquilla E2E (fechas propias)"
const DATED_INSTANCES = [
  { id: "pdtp-inst-fechas-e2e-jul", date: "2026-07-13", isoWeek: 29 },
  { id: "pdtp-inst-fechas-e2e-dic", date: "2026-12-28", isoWeek: 53 },
] as const
const SHEET_URL = `/prevencion/pdtp/${PROGRAM_ID}?hoja=${SHEET_CODE}&faena=${WORKSITE_ID}`

test.describe.serial("PDTP — pedir 'no aplica' o cancelar una fecha desde la planilla (F131)", () => {
  test.beforeAll(async () => {
    const sql = openDb()
    try {
      const stamp = new Date().toISOString()
      const definition = { version: 1, kind: "recurring", startDate: "2026-07-13", endDate: "2026-12-31", every: 24, unit: "week", weekdays: [1] }
      await sql`
        insert into pdtp_sheets (id, code, program_id, label, area, default_scope_roles, is_active)
        values (${SHEET_ID}, ${SHEET_CODE}, ${PROGRAM_ID}, 'Fechas propias E2E', 'SG-SST', '[]'::jsonb, true)
        on conflict (id) do nothing
      `
      await sql`
        insert into pdtp_activities (
          id, program_id, n, display_order, status, activity, program, responsible_slugs, responsible_display,
          schedule_mode, schedule_classification_status, schedule_definition, source_sheet_row, created_at, updated_at
        ) values (
          ${DATED_ID}, ${PROGRAM_ID}, ${DATED_N}, ${DATED_N}, 'active', ${DATED_NAME}, 'Programa E2E', '[]'::jsonb, 'Prevencionista',
          'scheduled', 'confirmed', ${sql.json(definition)}, ${DATED_N}, ${stamp}, ${stamp}
        ) on conflict (id) do nothing
      `
      await sql`
        insert into pdtp_sheet_activities (id, sheet_id, sheet_code, activity_id, sheet_row, display_order)
        values (${`${DATED_ID}-sheet`}, ${SHEET_ID}, ${SHEET_CODE}, ${DATED_ID}, 1, 1)
        on conflict (id) do nothing
      `
      for (const instance of DATED_INSTANCES) {
        await sql`
          insert into pdtp_scheduled_instances (
            id, program_id, activity_id, worksite_id, scheduled_for, iso_week_year, iso_week,
            planned_quantity, status, idempotency_key, source_metadata_json, created_at, updated_at
          ) values (
            ${instance.id}, ${PROGRAM_ID}, ${DATED_ID}, ${WORKSITE_ID}, ${instance.date}, 2026, ${instance.isoWeek},
            1, 'pending', ${`e2e:${instance.id}`}, '{}'::jsonb, ${stamp}, ${stamp}
          ) on conflict (id) do nothing
        `
      }
    } finally { await sql.end() }
  })

  test.afterAll(async () => {
    const sql = openDb()
    try {
      await sql`delete from pdtp_scheduled_instances where activity_id = ${DATED_ID}`
      await sql`delete from pdtp_change_log where program_id = ${PROGRAM_ID} and section = ${`scheduled_instance:${DATED_N}`}`
      await sql`delete from pdtp_sheet_activities where activity_id = ${DATED_ID}`
      await sql`delete from pdtp_activities where id = ${DATED_ID}`
      await sql`delete from pdtp_sheets where id = ${SHEET_ID}`
    } finally { await sql.end() }
  })

  const requests = [
    { option: "No aplica", chip: "No aplica", outcome: "not_applicable", instance: DATED_INSTANCES[0], shown: "13-07-2026", reason: "La grúa estuvo en mantención externa todo ese mes (E2E)." },
    { option: "Cancelar la fecha", chip: "Cancelación", outcome: "cancelled", instance: DATED_INSTANCES[1], shown: "28-12-2026", reason: "La faena termina antes de esa fecha (E2E)." },
  ] as const

  for (const request of requests) {
    test(`«${request.option}» se pide desde la fila, queda en revisión y se puede retirar`, async ({ page }) => {
      await login(page)
      await page.goto(SHEET_URL)
      const row = page.getByRole("row").filter({ hasText: DATED_NAME })
      await row.getByRole("button", { name: new RegExp(`Declarar desvío en la actividad N°${DATED_N}`) }).click()
      const dialog = page.getByRole("dialog", { name: /Declarar desvío/ })
      await dialog.getByLabel(request.option, { exact: true }).check()
      // La fecha se ofrece por su día, no por la semana de la grilla.
      await expect(dialog.getByLabel("Semana", { exact: true })).toHaveCount(0)
      await dialog.getByRole("combobox", { name: "Fecha" }).click()
      await page.getByRole("option", { name: request.shown }).click()
      await dialog.getByLabel("Motivo", { exact: true }).fill(request.reason)
      await dialog.getByRole("button", { name: "Enviar a revisión" }).click()
      await expect(dialog).not.toBeVisible()

      const pending = row.getByRole("listitem").filter({ hasText: request.reason })
      await expect(pending.getByText(request.chip, { exact: true })).toBeVisible()
      await expect(pending.getByText("En revisión")).toBeVisible()

      const sql = openDb()
      try {
        const [saved] = await sql`select outcome, status, requested_by_user_id from pdtp_scheduled_instance_outcome_requests where instance_id = ${request.instance.id}`
        expect(saved).toMatchObject({ outcome: request.outcome, status: "pending_review", requested_by_user_id: ADMIN_ID })
        // Pedirlo no cambia lo exigido: la fecha sigue pendiente hasta que otra persona apruebe.
        const [instance] = await sql`select status from pdtp_scheduled_instances where id = ${request.instance.id}`
        expect(instance!.status).toBe("pending")

        await pending.getByRole("button", { name: `Retirar la solicitud del ${request.shown}` }).click()
        await page.getByRole("dialog").getByRole("button", { name: "Retirar solicitud" }).click()
        await expect(page.locator("[data-sonner-toast]").getByText("Solicitud retirada.")).toBeVisible()
        await expect(row.getByRole("listitem").filter({ hasText: request.reason })).toHaveCount(0)
        const [withdrawn] = await sql`select status from pdtp_scheduled_instance_outcome_requests where instance_id = ${request.instance.id}`
        expect(withdrawn!.status).toBe("withdrawn")
      } finally { await sql.end() }
    })
  }
})
