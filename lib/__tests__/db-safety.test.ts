import postgres from "postgres"
import { describe, expect, it } from "vitest"

/**
 * Guard: la suite NUNCA debe apuntar a la base de datos de dev/producción.
 * La BD real se llama `bodega`; los tests deben usar una desechable
 * (p.ej. `bodega_test`) o pglite. Si alguien revierte vitest.config.ts,
 * este test falla antes de que cualquier test mute datos reales.
 */
describe("test database safety", () => {
  it("does not point DATABASE_URL at the dev/prod database", () => {
    const url = process.env.DATABASE_URL ?? ""
    expect(url, "DATABASE_URL apunta a la BD de dev/prod 'bodega'").not.toMatch(/\/bodega(\?|$)/)
  })

  /**
   * Con la espera normal de postgres.js, siete conexiones fallidas seguidas tardan 5,5 s o más. Si esto falla tras
   * actualizarlo, dejó de leer `PGBACKOFF` (vitest.config.ts) y vuelven las pruebas que agotan su límite esperando.
   */
  it("sin base disponible, cada consulta falla al instante en vez de esperar entre reintentos", async () => {
    const sql = postgres("postgres://127.0.0.1:1/bodega_test", { max: 1 })
    const startedAt = performance.now()
    for (let attempt = 0; attempt < 7; attempt++) await expect(sql`select 1`).rejects.toThrow(/ECONNREFUSED/)
    expect(performance.now() - startedAt).toBeLessThan(2_000)
    await sql.end()
  })
})
