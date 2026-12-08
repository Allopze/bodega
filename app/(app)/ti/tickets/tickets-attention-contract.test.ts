/**
 * Guarda de UIUX-200: la cifra «Tickets abiertos» del Resumen y la lista a la que
 * enlaza tienen que contar lo mismo, y la Mesa de ayuda tiene que ofrecer el
 * primer filtro accionable («Requiere tu atención (N)», TB5).
 *
 * Se comprueba sobre el fuente porque las dos pantallas son Server Components
 * que leen la base al importarse: montarlas exigiría una base de datos para
 * verificar dos atributos de la URL.
 */
import { describe, expect, it } from "vitest"
import { readFileSync } from "node:fs"
import path from "node:path"

const ROOT = process.cwd()
const read = (rel: string) => readFileSync(path.join(ROOT, rel), "utf8")

const DASHBOARD = read("app/(app)/ti/page.tsx")
const TICKETS = read("app/(app)/ti/tickets/page.tsx")

describe("Resumen de TI: el tile de tickets abiertos lleva a su subconjunto (UIUX-200)", () => {
  it("el enlace del tile pide el grupo de estados abiertos, no la lista completa", () => {
    expect(DASHBOARD).toContain('href="/ti/tickets?estado=abiertos"')
    expect(DASHBOARD).not.toMatch(/label="Tickets abiertos"[\s\S]{0,200}href="\/ti\/tickets"/)
  })

  it("la lista entiende `estado=abiertos` como grupo y lo aplica a la consulta", () => {
    expect(TICKETS).toContain('statusParam === "abiertos"')
    expect(TICKETS).toContain("IT_TICKET_OPEN_STATUSES")
    expect(TICKETS).toContain("scope: listScope")
  })

  it("ofrece «Requiere tu atención (N)» como primer filtro, con la cifra del servidor", () => {
    expect(TICKETS).toContain("Requiere tu atención (${attentionCount})")
    expect(TICKETS).toContain("Filtrar por atención requerida")
  })

  it("«Requiere tu atención» es lo de quien mira, no todos los abiertos: su propio parámetro y su conteo en el servidor", () => {
    // El grupo `estado=abiertos` sigue siendo el destino del tile; la atención va en `atencion=1`.
    expect(TICKETS).toContain('single(sp.atencion) === "1"')
    expect(TICKETS).toContain("countTickets({ ...baseFilters, attention: attentionViewer })")
    // La suma de los estados abiertos del alcance era el contador de antes.
    expect(TICKETS).not.toContain("IT_TICKET_OPEN_STATUSES.reduce")
  })
})
