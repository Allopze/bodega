/**
 * Guarda de UIUX-183: las migas de pan de `/admin` no seguían un patrón único.
 * Había pantallas sin miga (`/admin/suplencias`), una sin «Administración»
 * (`/admin/contenedores/[id]`) y un catálogo con dos nombres («Flota y
 * catálogos» vs «Catálogos de flota»). Lo que fija esta prueba es el contrato,
 * no el formato: toda miga de administración empieza en Inicio, pasa por
 * Administración y llama al catálogo de flota por su nombre canónico.
 */
import { describe, expect, it } from "vitest"
import { readdirSync, readFileSync } from "node:fs"
import path from "node:path"

const ROOT = process.cwd()
const ADMIN_ROOT = "app/(app)/admin"

const FILES = readdirSync(path.join(ROOT, ADMIN_ROOT), { recursive: true, encoding: "utf8" })
  .map((entry) => `${ADMIN_ROOT}/${entry.split(path.sep).join("/")}`)
  .filter((rel) => rel.endsWith(".tsx") && !rel.endsWith(".test.tsx"))
  .sort()

function source(relPath: string): string {
  return readFileSync(path.join(ROOT, relPath), "utf8")
}

/**
 * Bloques `breadcrumb={…}` con su etiqueta cruda, para no confundirlos con otro `label:`.
 * Hay pantallas que no pasan el arreglo en línea sino una constante del módulo
 * (`breadcrumb={BACKUPS_BREADCRUMBS}`): esas se resuelven leyendo su definición,
 * que es donde estaban dos de los casos inconsistentes.
 */
function breadcrumbLabels(relPath: string): string[] {
  const text = source(relPath)
  const start = /breadcrumb=\{/.exec(text)
  if (!start) return []
  const body = text.slice(start.index, start.index + 1200)

  const constant = /breadcrumb=\{([A-Z][A-Z0-9_]*)\}/.exec(body)
  const scope = constant
    ? (new RegExp(`const ${constant[1]}\\b[\\s\\S]{0,1200}`).exec(text)?.[0] ?? "")
    : body

  const labels: string[] = []
  for (const match of scope.matchAll(/label:\s*"([^"]*)"/g)) labels.push(match[1]!)
  return labels
}

const WITH_BREADCRUMB = FILES.filter((rel) => breadcrumbLabels(rel).length > 0)

describe("migas de pan de Administración (UIUX-183)", () => {
  it("encuentra las pantallas con miga (el glob no quedó vacío)", () => {
    expect(WITH_BREADCRUMB.length).toBeGreaterThan(50)
  })

  // El defecto era que unas migas empezaban en «Inicio» y otras en
  // «Administración»: quien entraba por /admin/productos/nuevo no tenía el
  // mismo camino de vuelta que quien entraba por /admin/roles.
  it.each(WITH_BREADCRUMB)("%s empieza la miga en Inicio › Administración", (relPath) => {
    const labels = breadcrumbLabels(relPath)
    expect(labels.slice(0, 2)).toEqual(["Inicio", "Administración"])
  })

  // «Flota y catálogos» y «Catálogos de flota» eran dos nombres para el mismo
  // catálogo; la sección se llama «Catálogos de flota» en el índice de /admin.
  it("el catálogo de flota se llama siempre «Catálogos de flota»", () => {
    const offenders = FILES.filter((rel) => source(rel).includes("Flota y catálogos"))
    expect(offenders).toEqual([])
  })

  it("ninguna miga usa el alias corto «Admin»", () => {
    const offenders = FILES.filter((rel) => breadcrumbLabels(rel).includes("Admin"))
    expect(offenders).toEqual([])
  })

  // Las dos pantallas citadas por el hallazgo: la que no tenía miga y la que
  // perdía el camino de vuelta a /admin.
  it("suplencias y el detalle de contenedor incluyen Administración", () => {
    expect(breadcrumbLabels("app/(app)/admin/suplencias/suplencias-client.tsx")).toEqual([
      "Inicio", "Administración", "Suplencias",
    ])
    expect(breadcrumbLabels("app/(app)/admin/contenedores/[id]/page.tsx")).toEqual([
      "Inicio", "Administración", "Contenedores",
    ])
  })
})
