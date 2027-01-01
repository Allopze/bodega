/**
 * Los listados tienen una sola barra. Las vistas y la búsqueda de una lista viven en `ListingToolbar` (o en
 * `ServerListFilters`, que la usa): sueltas, cada pantalla vuelve a armar su propia fila. Contrato: `docs/ui/listing-toolbar.md`.
 */
import { execFileSync } from "node:child_process"
import { existsSync, readFileSync } from "node:fs"
import ts from "typescript"
import { describe, expect, it } from "vitest"

const PIECES = /<(StageTabs|ListingViews|FilterSearchInput)\b/
/** La barra misma, o una pieza que se le entrega al componente de filtros del módulo por su prop. */
const BAR = /<(ListingToolbar|ServerListFilters)\b|\bviews=\{[\s\S]{0,250}?<(StageTabs|ListingViews)\b/

/** Piezas que se renderizan en un archivo y se entregan a la barra en otro, o que no son un listado. */
const ELSEWHERE = new Map<string, string>([
  ["components/ui/stage-tabs.tsx", "es la pieza"],
  ["app/(app)/combustibles/cuadratura/sellos/page.tsx", "va como hijo de ControlFilters"],
  ["app/(app)/prevencion/pdtp/pdtp-sheet-table-ui.tsx", "va en `views` de la tabla de la planilla"],
  ["app/(app)/ti/tickets/status-pills.tsx", "va en `views` de TicketFilters"],
  ["app/(app)/mandantes/[clientId]/page.tsx", "secciones de la ficha, no vistas de una lista"],
])

const WORKSITE_SELECTOR = /aria-label="(Faena|Filtrar (programaciones )?por faena)[^"]*"|<Field label="Faena"[^>]* htmlFor="[^"]*faena"/

/** Barras cuya faena no es el alcance de la página. */
const NOT_PAGE_SCOPE = new Map<string, string>([
  ["components/prevention/pdtp-scheduled-activity-panel.tsx", "panel secundario al pie de otros listados"],
  ["components/prevention/pdtp-links/activity-picker.tsx", "selector dentro de un diálogo"],
  ["components/mantencion/jefatura/pautas/assign-equipment-dialog.tsx", "selector dentro de un diálogo"],
  ["app/(app)/prevencion/pdtp/[programId]/editar/tabs/revision-tab.tsx", "vista previa dentro del editor del programa"],
])

const files = execFileSync("git", ["ls-files", "--cached", "--others", "--exclude-standard", "app", "components"], { encoding: "utf8" })
  .split("\n")
  .filter((file) => file.endsWith(".tsx") && !file.includes(".test.") && existsSync(file))

describe("ListingToolbar", () => {
  it("las vistas y la búsqueda de un listado van dentro de la barra", () => {
    const loose = files.filter((file) => {
      const source = readFileSync(file, "utf8")
      return PIECES.test(source) && !BAR.test(source) && !ELSEWHERE.has(file)
    })
    expect(loose).toEqual([])
  })

  it("las excepciones siguen existiendo", () => {
    expect([...ELSEWHERE.keys(), ...NOT_PAGE_SCOPE.keys()].filter((file) => !files.includes(file))).toEqual([])
  })

  // Sin el aviso, «Tu faena: Oficina Central» queda al lado de un filtro puesto en otra faena y parece que la
  // pantalla no cambió.
  it("la barra con selector de faena oculta «Tu faena» del TopBar", () => {
    const silent = files.filter((file) => {
      const source = readFileSync(file, "utf8")
      return source.includes("<ListingToolbar") && WORKSITE_SELECTOR.test(source)
        && !source.includes("useWorksiteFilterPresence(") && !NOT_PAGE_SCOPE.has(file)
    })
    expect(silent).toEqual([])
  })

  // `space-y-*` separa con margen, y una clase `mb-0` se lo gana: la barra quedaba pegada a lo que sigue. Sin `mb-0`
  // rige el margen propio de la barra; con `gap-*` sí va, porque ahí se sumaría.
  it("dentro de un contenedor `space-y-*` no lleva `mb-0`", () => {
    const glued: string[] = []
    for (const file of files) {
      const source = readFileSync(file, "utf8")
      if (!source.includes("<ListingToolbar")) continue
      const tree = ts.createSourceFile(file, source, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX)
      const classOf = (tag: ts.JsxOpeningLikeElement) =>
        tag.attributes.properties.find((prop) => ts.isJsxAttribute(prop) && prop.name.getText() === "className")?.getText() ?? ""
      const visit = (node: ts.Node) => {
        if ((ts.isJsxOpeningElement(node) || ts.isJsxSelfClosingElement(node)) && node.tagName.getText() === "ListingToolbar" && /\bmb-0\b/.test(classOf(node))) {
          let parent: ts.Node = ts.isJsxOpeningElement(node) ? node.parent.parent : node.parent
          while (!ts.isJsxElement(parent) && !ts.isJsxAttribute(parent) && !ts.isSourceFile(parent)) parent = parent.parent
          if (ts.isJsxElement(parent) && classOf(parent.openingElement).includes("space-y-")) {
            glued.push(`${file}:${tree.getLineAndCharacterOfPosition(node.getStart()).line + 1}`)
          }
        }
        ts.forEachChild(node, visit)
      }
      visit(tree)
    }
    expect(glued).toEqual([])
  })
})
