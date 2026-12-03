import { randomUUID } from "node:crypto"
import { expect, test, type Page } from "@playwright/test"
import postgres from "postgres"
import { resolveE2eDatabaseUrl } from "./environment"
import { expectPageTitle, login } from "./helpers"

/**
 * UI-PAN-6 · Hito por confirmar: la bandeja, el detalle del registro y «Confirmar hito».
 *
 * Con estado y en orden. Siembra SU PROPIA preventiva «por confirmar» directo en la base (folio `MP-BIO-9201`, que el
 * correlativo real nunca alcanza), en un equipo de Biodiversa fuera de los que usan las demás specs (los tres «Próximos» de la
 * app y los dos de la spec de jefatura), y la borra al terminar. El registro es el que dejaría un teléfono con la versión
 * anterior de la app: el servicio hecho (40.000 km) no es el pendiente ni el siguiente, y nadie decidió saltarse nada.
 *
 * Sin OT y recibido ahora: desde el corte del 2026-12-02 00:00 (Chile) —`SIN_OT_ALERT_SINCE_ISO`— eso es también «Registro sin OT»
 * (la cola guardada de un teléfono con la app anterior es justo el caso que la regla marca). Por eso, al confirmar el hito el aviso
 * del hito se va pero la lista de alertas NO queda vacía: queda la de «Registro sin OT» (en el detalle, «Registro sin orden de
 * trabajo»). Es así a cualquier hora del día desde el corte: la regla compara instantes, no días.
 *
 * Qué prueba: que jefatura (con `mant:schedules:manage`) ve el aviso y la bandeja, confirma el hito eligiendo entre los que
 * corresponden al servicio hecho, con su motivo, y que queda con su nombre; y que el supervisor (que no tiene ese permiso) ve el
 * aviso pero no el botón. Los locators siguen «Locators in this repository» de AGENTS.md.
 */

test.describe.configure({ mode: "serial" })
test.setTimeout(120_000)

const JEFE = "jefe.mant@e2e.chome.cl"
const SUPERVISOR = "supervisor@e2e.chome.cl"
const USER = { mec1: "user-mant-mec1-e2e", jefe: "user-mant-jefe-e2e" } as const
const MOTIVO = "QA_ Lo revisé con el mecánico y la factura del taller"

const record = { id: randomUUID(), folio: "MP-BIO-9201", code: "", plate: "" }
const chileDay = (offset = 0) => new Intl.DateTimeFormat("en-CA", { timeZone: "America/Santiago" }).format(new Date(Date.now() + offset * 86_400_000))

function trackConsole(page: Page): string[] {
  const errors: string[] = []
  page.on("console", (message) => { if (message.type() === "error" && !/favicon/i.test(message.text())) errors.push(message.text()) })
  page.on("pageerror", (error) => errors.push(error.message))
  return errors
}

async function withSql<T>(action: (sql: postgres.Sql) => Promise<T>): Promise<T> {
  const url = resolveE2eDatabaseUrl()
  expect(url, "E2E_DATABASE_URL").toBeTruthy()
  const sql = postgres(url!, { max: 1 })
  try {
    return await action(sql)
  } finally {
    await sql.end()
  }
}

test.beforeAll(async () => {
  await withSql(async (sql) => {
    await sql`delete from mant_records where folio = ${record.folio}`
    const bio = await sql<Array<{ id: string; code: string; plate: string; worksite_id: string; schedule_id: string | null; version: number | null }>>`
      select v.id, v.code, v.plate, v.worksite_id, p.schedule_id, s.version
      from fuel_vehicles v
      join mant_equipment_profiles p on p.vehicle_id = v.id
      join fuel_equipment_types t on t.id = v.equipment_type_id
      join worksites w on w.id = v.worksite_id
      left join mant_schedules s on s.id = p.schedule_id
      where t.default_meter_type = 'odometer' and v.is_active and w.name = 'Biodiversa' and p.schedule_id is not null
      order by v.code`
    // Los tres primeros son los «Próximos» de la app y los dos siguientes son de la spec de jefatura: no se tocan.
    const vehicle = bio[5]
    if (!vehicle) throw new Error("La carga inicial no trae equipos km suficientes con pauta en Biodiversa para sembrar")
    record.code = vehicle.code
    record.plate = vehicle.plate
    const snapshot = sql.json({ code: vehicle.code, plate: vehicle.plate, noPlate: false, type: "Camión", brand: "Scania", model: "R450", year: 2021, worksite: "Biodiversa", unit: "km" })
    const now = new Date().toISOString()
    await sql`insert into mant_records ${sql({
      id: record.id, folio: record.folio, kind: "P", vehicle_id: vehicle.id, equipment_snapshot: snapshot, worksite_id: vehicle.worksite_id, out_of_worksite: false,
      reading: 38_000, unit: "km", work_date: chileDay(-1), registered_by: USER.mec1, executor_kind: "yo", executor_user_id: USER.mec1, executor_name: "Mecánico Uno E2E",
      signed_at: now, received_at: now, schedule_id: vehicle.schedule_id, schedule_version: vehicle.version ?? 1, schedule_name_snapshot: "Camiones y tractos",
      interval_value: 40_000, suggested_interval_value: 40_000, notes: "Sin novedad en la revisión",
    })}`
    await sql`insert into mant_record_items ${sql({ id: randomUUID(), record_id: record.id, item_key: "e2e-h1", group_name: "Motor", item_name: "Revisión aceite motor", sort_order: 0, value: "R", reason: null, manufacturer_warning: false })}`
    // El hito quedó por confirmar: el servicio hecho es el del hito siguiente al pendiente y nadie decidió el salto.
    await sql`insert into mant_record_milestones ${sql({ record_id: record.id, covered: null, due: 30_000, basis: "por_confirmar", review_code: "salto_sin_decision" })}`
  })
})

test.afterAll(async () => {
  await withSql(async (sql) => {
    await sql`delete from mant_records where folio = ${record.folio}`
  })
})

test("jefatura ve el hito por confirmar en la bandeja y en el detalle, y lo confirma con su motivo", async ({ page }) => {
  const consoleErrors = trackConsole(page)
  await login(page, JEFE)

  // La bandeja: el filtro «Hito por confirmar» de los registros trae esta preventiva y la marca en su línea de alertas.
  await page.goto("/mantencion/registros?alerta=hito")
  await expectPageTitle(page, "Registros firmados")
  // El enlace de la fila lleva el nombre accesible «Ver el registro {folio}» (el folio es su texto, no su nombre).
  await expect(page.getByRole("link", { name: `Ver el registro ${record.folio}`, exact: true })).toBeVisible()

  await page.goto(`/mantencion/registros/${record.id}`)
  const alerts = page.getByRole("list", { name: "Alertas del registro" })
  await expect(alerts).toContainText("Hito por confirmar")
  await expect(alerts).toContainText("Registro sin orden de trabajo")
  await expect(page.getByText(/Hito por confirmar: El servicio hecho no es el que tocaba ni el siguiente|Hito por confirmar: Se hizo el servicio siguiente al que tocaba, sin decisión de jefatura/).first()).toBeVisible()

  // «Confirmar hito»: los candidatos son los hitos del servicio hecho (40.000 km), los más cercanos a la lectura primero, escritos
  // como «Hito de los 40.000 km» (la cifra pelada se confundiría con el tipo de pauta) y con su distancia a la lectura.
  await page.getByRole("button", { name: "Confirmar hito", exact: true }).click()
  const dialog = page.getByRole("dialog", { name: new RegExp(`^Confirmar el hito de ${record.folio}`) })
  await expect(dialog).toBeVisible()
  await expect(dialog).toContainText("no se puede cambiar después")
  const submit = dialog.getByRole("button", { name: "Confirmar hito", exact: true })
  await expect(submit).toBeDisabled()
  const hito = dialog.getByRole("radiogroup", { name: /^Hito que cubrió/ }).getByRole("radio", { name: "Hito de los 40.000 km", exact: true })
  // La más cercana a la lectura (38.000 km) ya viene elegida y lo dice; elegirla de nuevo no cambia nada.
  await expect(hito).toBeChecked()
  await expect(hito).toContainText("la más cercana")
  await hito.click()
  await expect(hito).toBeChecked()
  // Sin motivo (o con uno corto) no se confirma.
  await dialog.getByLabel(/^Motivo/).fill("corto")
  await expect(submit).toBeDisabled()
  await dialog.getByLabel(/^Motivo/).fill(MOTIVO)
  await expect(submit).toBeEnabled()
  await submit.click()
  await expect(dialog).toHaveCount(0)

  // Queda con su nombre y su motivo, y el aviso del hito desaparece: sólo sobrevive el de «Registro sin orden de trabajo» (ver arriba).
  await expect(page.getByText(new RegExp(`Hito de 40\\.000 km confirmado por Jefatura Mantención E2E.*Motivo: ${MOTIVO}`))).toBeVisible({ timeout: 30_000 })
  const remaining = page.getByRole("list", { name: "Alertas del registro" })
  await expect(remaining).not.toContainText("Hito por confirmar")
  await expect(remaining).toContainText("Registro sin orden de trabajo")
  await expect(remaining.getByRole("listitem")).toHaveCount(1)
  await expect(page.getByRole("button", { name: "Confirmar hito", exact: true })).toHaveCount(0)

  await withSql(async (sql) => {
    const [row] = await sql`select basis, covered, due, review_code, reason, decided_by from mant_record_milestones where record_id = ${record.id}`
    expect(row).toMatchObject({ basis: "confirmada", covered: 40_000, due: 30_000, review_code: null, reason: MOTIVO, decided_by: USER.jefe })
    const audits = await sql`select action, reason from audit_log where entity_type = 'mant_record_milestone' and entity_id = ${record.id}`
    expect(audits).toHaveLength(1)
    expect(audits[0]).toMatchObject({ action: "update", reason: MOTIVO })
  })

  // Ya no está en la bandeja de los que faltan confirmar.
  await page.goto("/mantencion/registros?alerta=hito")
  await expect(page.getByRole("link", { name: `Ver el registro ${record.folio}`, exact: true })).toHaveCount(0)
  expect(consoleErrors, `errores de consola: ${consoleErrors.join(" | ")}`).toEqual([])
})

test("el supervisor ve el hito por confirmar pero no puede confirmarlo (no tiene mant:schedules:manage)", async ({ page }) => {
  await withSql(async (sql) => {
    // Vuelve a dejarlo por confirmar para esta prueba.
    await sql`update mant_record_milestones set basis = 'por_confirmar', covered = null, review_code = 'salto_sin_decision', reason = null, decided_by = null, decided_at = null where record_id = ${record.id}`
  })
  const consoleErrors = trackConsole(page)
  await login(page, SUPERVISOR)
  await page.goto(`/mantencion/registros/${record.id}`)
  await expect(page.getByRole("list", { name: "Alertas del registro" })).toContainText("Hito por confirmar")
  await expect(page.getByRole("button", { name: "Confirmar hito", exact: true })).toHaveCount(0)
  expect(consoleErrors, `errores de consola: ${consoleErrors.join(" | ")}`).toEqual([])
})
