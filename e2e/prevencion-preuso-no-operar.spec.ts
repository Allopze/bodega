import { createHash } from "node:crypto"
import { test, expect } from "@playwright/test"
import postgres from "postgres"
import { CHEQUEO_RAPIDO_PREUSO } from "../lib/sst/definitions/chequeo-rapido-preuso"
import { resolveE2eDatabaseUrl } from "./environment"
import { login, expectPageTitle } from "./helpers"

/**
 * E2E Spec: Chequeo rápido preuso y «No operar» (plan normativo, Tanda 3, línea 3-C).
 *
 * Cubre, a nivel de pantalla:
 *   • el acceso «Chequeo rápido preuso», que exige faena y equipo;
 *   • la franja «Equipos en No operar» sobre la lista de inspecciones;
 *   • el aviso «No operar este equipo» en la ficha del equipo en Flota;
 *   • «Cancelar inspección» fuera del encabezado (CTL-25): nunca un botón suelto.
 *
 * La plantilla aprobada y el paro abierto se siembran aquí, no en `setup-db.ts`: una segunda
 * plantilla aprobada cambiaría lo que ven los specs de inspecciones, y un equipo detenido
 * pintaría la franja en todos. Se retiran en `afterAll`. La lógica del paro (apertura al
 * declarar ejecutada, aviso único, liberación con firma) la cubre
 * `lib/__tests__/prevention-preuso-no-operar-pglite.test.ts`.
 */

const TEMPLATE_ID = "insptpl-preuso-e2e"
const HOLD_ID = "hold-preuso-e2e"
const VEHICLE_ID = "fuel-veh-insp-e2e"
const HOLD_REASON = "Frenos: No cumple (paro E2E)"

async function withSql<T>(run: (sql: postgres.Sql) => Promise<T>): Promise<T> {
  const url = resolveE2eDatabaseUrl()
  if (!url) throw new Error("E2E_DATABASE_URL es requerido")
  const sql = postgres(url, { max: 1 })
  try {
    return await run(sql)
  } finally {
    await sql.end()
  }
}

test.describe("Prevención — Chequeo rápido preuso y «No operar»", () => {
  test.describe.configure({ mode: "serial" })

  test.beforeAll(async () => {
    const snapshot = JSON.parse(JSON.stringify(CHEQUEO_RAPIDO_PREUSO)) as postgres.JSONValue
    const contentHash = createHash("sha256").update(JSON.stringify(CHEQUEO_RAPIDO_PREUSO)).digest("hex")
    await withSql(async (sql) => {
      await sql`
        INSERT INTO prevention_inspection_templates
          (id, code, version_label, name, kind, source_definition_code, definition_snapshot, content_hash,
           status, author_user_id, approved_by_user_id, approved_at)
        VALUES
          (${TEMPLATE_ID}, ${CHEQUEO_RAPIDO_PREUSO.code}, 'E2E', ${CHEQUEO_RAPIDO_PREUSO.title}, 'inspection',
           ${CHEQUEO_RAPIDO_PREUSO.code}, ${sql.json(snapshot)}, ${contentHash},
           'approved', 'user-admin-e2e', 'user-admin-e2e', now())
        ON CONFLICT (id) DO NOTHING`
      await sql`
        INSERT INTO prevention_equipment_holds (id, vehicle_id, worksite_id, source, reason, held_at, held_by_user_id)
        VALUES (${HOLD_ID}, ${VEHICLE_ID}, 'ws-e2e', 'manual', ${HOLD_REASON}, now(), 'user-admin-e2e')
        ON CONFLICT (id) DO NOTHING`
    })
  })

  test.afterAll(async () => {
    await withSql(async (sql) => {
      await sql`DELETE FROM prevention_equipment_holds WHERE id = ${HOLD_ID}`
      // Sólo si nadie creó una inspección con ella: la FK lo impediría y el spec no debe fallar al limpiar.
      await sql`DELETE FROM prevention_inspection_templates t WHERE t.id = ${TEMPLATE_ID}
        AND NOT EXISTS (SELECT 1 FROM prevention_inspection_runs r WHERE r.template_id = t.id)`
    })
  })

  test.beforeEach(async ({ page }) => {
    await login(page)
  })

  test("la lista de inspecciones muestra los equipos detenidos", async ({ page }) => {
    await page.goto("/prevencion/inspecciones")
    await expectPageTitle(page, /Inspecciones/i)
    const strip = page.getByRole("alert").filter({ hasText: /Equipos en No operar/i })
    await expect(strip).toBeVisible()
    await expect(strip).toContainText(HOLD_REASON)
    await expect(strip.getByRole("link", { name: "Ver equipo" })).toHaveAttribute("href", `/flota/${VEHICLE_ID}`)
  })

  test("la ficha del equipo avisa «No operar este equipo»", async ({ page }) => {
    await page.goto(`/flota/${VEHICLE_ID}`)
    const notice = page.getByRole("alert").filter({ hasText: "No operar este equipo" })
    await expect(notice).toBeVisible()
    await expect(notice).toContainText(HOLD_REASON)
  })

  test("el chequeo rápido pide faena y equipo antes de crear", async ({ page }) => {
    await page.goto("/prevencion/inspecciones")
    await page.getByRole("button", { name: "Chequeo rápido preuso" }).click()
    const dialog = page.getByRole("dialog", { name: /Chequeo rápido preuso/i })
    await expect(dialog.getByText(/Equipo inspeccionado/i)).toBeVisible()
    await expect(dialog.getByRole("button", { name: "Crear inspección" })).toBeDisabled()
  })

  test("en una inspección «Cancelar inspección» no es un botón suelto", async ({ page }) => {
    await page.goto("/prevencion/inspecciones")
    // Por rol: la lista pinta tarjetas y tabla a la vez y `locator()` devuelve primero el nodo oculto en escritorio.
    const first = page.getByRole("link", { name: /^INSP-/ }).first()
    await expect(first).toBeVisible({ timeout: 30_000 })
    // Un clic dado antes de que hidrate la lista puede no navegar: se repite hasta llegar a la inspección.
    const enInspeccion = /\/prevencion\/inspecciones\/(?!nueva)[^/?]+$/
    await expect(async () => {
      if (!enInspeccion.test(page.url())) await first.click()
      await expect(page).toHaveURL(enInspeccion, { timeout: 4_000 })
    }).toPass({ timeout: 30_000 })
    // Un toque accidental descartaría el trabajo: vive en el menú de acciones, nunca como botón suelto.
    await expect(page.getByRole("button", { name: "Cancelar inspección", exact: true })).toHaveCount(0)
  })
})
