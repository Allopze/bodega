import { test, expect } from "@playwright/test"
import postgres from "postgres"
import { resolveE2eDatabaseUrl } from "./environment"
import { login } from "./helpers"

/**
 * E2E: izaje (Tanda 3, CTL-01).
 *
 * - El catálogo de accesorios (`/prevencion/permisos/izaje`) abre sin datos previos.
 * - Un permiso de izaje aprobado y sin plan muestra la brecha y no deja confirmar «Habilitar».
 *
 * El permiso se siembra aquí y se retira en `afterAll`, para no cambiar lo que ven los demás
 * specs de permisos. Que un plan completo sí habilite (y que pasar el 100 % de la tabla vuelva
 * a bloquear) lo prueba `lib/__tests__/prevention-lifting-pglite.test.ts` contra
 * `transitionWorkPermit` real: armar aquí un permiso listo para habilitar exigiría sembrar
 * cuadrilla, licencias, accesorios certificados y su evidencia.
 */

const TYPE_ID = "ty-e2e-izaje"
const PERMIT_ID = "pt-e2e-izaje-sin-plan"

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

test.describe("Prevención — izaje", () => {
  test.describe.configure({ mode: "serial" })

  test.beforeAll(async () => {
    await withSql(async (sql) => {
      await sql`
        INSERT INTO prevention_permit_types (id, code, name, legal_basis, category, requires_jsa, requires_crew_acknowledgement, created_by_user_id)
        VALUES (${TYPE_ID}, 'IZA-E2E', 'Izaje E2E', 'Art. 184 CT; arts. 9-10 DS 44', 'izaje', false, false, 'user-admin-e2e')
        ON CONFLICT (id) DO NOTHING`
      await sql`
        INSERT INTO prevention_work_permits
          (id, code, permit_type_id, worksite_id, task_description, location, supervisor_user_id, requested_by_user_id,
           planned_start_at, planned_end_at, status)
        VALUES
          (${PERMIT_ID}, 'PT-E2E-IZA-0001', ${TYPE_ID}, 'ws-e2e', 'Montaje de viga con grúa móvil', 'Patio de maniobras',
           'user-admin-e2e', 'user-admin-e2e', now() - interval '10 minutes', now() + interval '6 hours', 'approved')
        ON CONFLICT (id) DO NOTHING`
    })
  })

  test.afterAll(async () => {
    await withSql(async (sql) => {
      await sql`DELETE FROM prevention_work_permits WHERE id = ${PERMIT_ID}`
      await sql`DELETE FROM prevention_permit_types t WHERE t.id = ${TYPE_ID}
        AND NOT EXISTS (SELECT 1 FROM prevention_work_permits p WHERE p.permit_type_id = t.id)`
    })
  })

  test.beforeEach(async ({ page }) => {
    await login(page)
  })

  test("el catálogo de accesorios abre con su acción de registrar", async ({ page }) => {
    await page.goto("/prevencion/permisos/izaje")
    await expect(page.getByRole("heading", { level: 1, name: "Accesorios de izaje" })).toBeVisible()
    await expect(page.getByRole("button", { name: "Registrar accesorio" }).first()).toBeVisible()
  })

  test("un permiso de izaje sin plan muestra la brecha y no deja habilitar", async ({ page }) => {
    await page.goto(`/prevencion/permisos/${PERMIT_ID}`)
    await expect(page.getByText("Falta el plan de izaje").first()).toBeVisible()
    await page.getByRole("button", { name: "Habilitar" }).first().click()
    const dialog = page.getByRole("dialog")
    await expect(dialog).toContainText(/plan de izaje/i)
    await expect(dialog.getByRole("button", { name: "Habilitar" })).toBeDisabled()
  })
})
