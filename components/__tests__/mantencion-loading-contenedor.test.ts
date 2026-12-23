import { existsSync, readdirSync, readFileSync, statSync } from "node:fs"
import { join } from "node:path"
import { describe, expect, it } from "vitest"

/**
 * UI-TRV-13 (f) y UI-TRV-4. Guarda estática: cada `loading.tsx` de Mantención envuelve su esqueleto con el mismo
 * `PageContainer` (y el mismo `width`) que su `page.tsx`. Si no, el esqueleto sale sin margen ni ancho máximo y la
 * página salta al resolver (UI-TRV-3). Además, los límites de error de Mantención y de sus superficies existen y
 * avisan al servidor de la falla.
 */

const RAIZ = "app/(app)/mantencion"

function carpetas(dir: string): string[] {
  return [dir, ...readdirSync(dir).flatMap((nombre) => {
    const ruta = join(dir, nombre)
    return statSync(ruta).isDirectory() ? carpetas(ruta) : []
  })]
}

/** Ancho de la primera `PageContainer` del archivo (`wide` si no declara `width`), o null si no usa el contenedor. */
function anchoDe(fuente: string): string | null {
  const coincidencia = fuente.match(/<PageContainer(?:\s+width="(\w+)")?/)
  return coincidencia ? (coincidencia[1] ?? "wide") : null
}

const parejas = carpetas(RAIZ)
  .filter((dir) => existsSync(join(dir, "loading.tsx")) && existsSync(join(dir, "page.tsx")))
  .map((dir) => [dir.replaceAll("\\", "/")])

describe("loading.tsx de Mantención (UI-TRV-3, UI-TRV-13 f)", () => {
  it("hay pantallas de carga que revisar", () => {
    expect(parejas.length).toBeGreaterThan(0)
  })

  it.each(parejas)("%s envuelve su esqueleto con el mismo PageContainer que su página", (dir) => {
    const pagina = readFileSync(join(dir, "page.tsx"), "utf8")
    const carga = readFileSync(join(dir, "loading.tsx"), "utf8")
    const anchoPagina = anchoDe(pagina)
    // Una página que no usa el contenedor (delega en un componente) no tiene ancho que copiar.
    if (anchoPagina === null) return
    expect(carga, `${dir}/loading.tsx debe importar PageContainer`).toMatch(/import \{ PageContainer \} from "@\/components\/ui\/page-container"/)
    expect(anchoDe(carga), `${dir}/loading.tsx debe usar el mismo width que su página`).toBe(anchoPagina)
  })
})

describe("límites de error de Mantención (UI-TRV-4)", () => {
  const limites = [
    "app/(app)/mantencion/ot/error.tsx",
    "app/(app)/mantencion/notas-pedido/error.tsx",
    "app/(app)/mantencion/repuestos/error.tsx",
    "app/(mecanico)/error.tsx",
    "app/(print)/error.tsx",
  ]

  it.each(limites)("%s es un componente cliente que deja el error en la consola y ofrece reintentar", (ruta) => {
    expect(existsSync(ruta), ruta).toBe(true)
    const fuente = readFileSync(ruta, "utf8")
    expect(fuente.startsWith('"use client"'), ruta).toBe(true)
    expect(fuente, ruta).toContain("console.error(error)")
    // Todos llaman a `reset` directamente desde el botón de reintento (`onClick={reset}`).
    expect(fuente, ruta).toMatch(/onClick=\{reset\}/)
  })

  it("la app del mecánico dice que lo registrado sigue en el teléfono, y no borra nada", () => {
    const fuente = readFileSync("app/(mecanico)/error.tsx", "utf8")
    expect(fuente).toContain("Lo ya guardado sigue en este teléfono.")
    expect(fuente).not.toMatch(/indexedDB|localStorage|clear\(/)
  })

  it("la salida de la app usa `Link` de next/link, no un `<a>` (no-html-link-for-pages)", () => {
    const fuente = readFileSync("app/(mecanico)/error.tsx", "utf8")
    expect(fuente).toContain('import Link from "next/link"')
    expect(fuente).toMatch(/<Link className="btns wide" href="\/m\/mantencion">Salir al inicio de la app<\/Link>/)
    expect(fuente).not.toMatch(/<a[\s>]/)
  })
})
