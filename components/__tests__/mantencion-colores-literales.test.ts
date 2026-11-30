/**
 * Guarda de regresión — la paleta de Mantención no se pinta con literales sueltos
 * (UI-TRV-13c, auditoría 2026-11-28).
 *
 * Dos condiciones, decididas sobre el árbol sintáctico como `chart-guard`:
 *
 * 1. **Jefatura sin hex ni `oklch(`.** En `components/mantencion/jefatura/**` ningún
 *    texto de código (cadena, plantilla o clase Tailwind con corchetes) lleva un hex
 *    de 3 o 6 dígitos (`#rgb`, `#rrggbb`) ni `oklch(`. El color sale de un token
 *    (`var(--color-*)`) o de una clase del componente. Un `style={{ background: "#fff3c4" }}`
 *    en jefatura pasaba lint y tests (`ot-lists.tsx` y `my-notes-sheet.tsx` lo mostraban).
 *    Quedan fuera los CSS y los tests: la paleta `.mant` documentada en DESIGN.md vive en
 *    CSS y no se toca.
 *
 * 2. **`style=` sin hex en `app/**` y en `components/mantencion/app/**`.** Ningún
 *    atributo `style` de esas raíces fija un hex dentro de su valor. Los impresos de
 *    otros módulos que ya lo hacen están en `STYLE_CONGELADO`: pueden conservarlo, no
 *    sumar, y migrarlo a tokens es trabajo de cada módulo.
 *
 * Sólo se miran cadenas, nunca comentarios: la prosa que describe un color no dispara.
 * Límite conocido: un texto como «Pedido #123» tiene un «hex» de 3 dígitos y cuenta.
 * Hoy no hay ninguno en jefatura; si aparece, se reescribe el texto, no se relaja la regla.
 */
import { describe, it, expect } from "vitest"
import { readdirSync, readFileSync } from "node:fs"
import path from "node:path"
import ts from "typescript"

const ROOT = process.cwd()
const JEFATURA = "components/mantencion/jefatura"
const STYLE_ROOTS = ["app", "components/mantencion/app"]

/** Un hex de 3 o 6 dígitos, sin entidades (`&#8212;`) ni anclas o clases (`#fade-in`). */
const HEX = /(?<![\w&#])#(?:[0-9a-f]{6}|[0-9a-f]{3})(?![\w-])/i
const OKLCH = /\boklch\(/i

/**
 * Impresos fuera de Mantención que ya fijan un hex en `style=` (archivo → cuántas y por qué).
 * Deuda congelada: pueden conservarla, no sumar, y ningún archivo nuevo entra aquí.
 */
const STYLE_CONGELADO: Record<string, { count: number; why: string }> = {
  "app/(print)/compras/[id]/print/oc-pdfcn-document.tsx": {
    count: 5,
    why: "PDF de la orden de compra (motor pdfcn): sus `style` son valores para el renderizador del PDF. Migrarlos exige confirmar que resuelve tokens.",
  },
  "app/(print)/entregas/[id]/print/page.tsx": {
    count: 4,
    why: "Impreso HTML de Entregas con colores de texto propios de la hoja de impresión.",
  },
  "app/(print)/prevencion/inspecciones/[runId]/print/document.tsx": {
    count: 1,
    why: "Impreso de inspecciones de Prevención: color literal del borde de un recuadro.",
  },
  "app/(print)/sst/[id]/print/document.tsx": {
    count: 6,
    why: "Acta de SST con colores de texto y de borde literales en el propio documento.",
  },
  "app/(print)/ti/actas/[assignmentId]/print/page.tsx": {
    count: 2,
    why: "Acta de entrega de equipos de TI con el gris de sus etiquetas escrito a mano.",
  },
}

type Hit = { line: number; text: string }
type LiteralNode = ts.LiteralLikeNode

const read = (relPath: string) => readFileSync(path.join(ROOT, relPath), "utf8")

function listFiles(root: string): string[] {
  return readdirSync(path.join(ROOT, root), { recursive: true, encoding: "utf8" })
    .map((entry) => `${root}/${entry.split(path.sep).join("/")}`)
    .filter((rel) => /\.(ts|tsx)$/.test(rel) && !/\.test\.(ts|tsx)$/.test(rel))
    .sort()
}

function parse(relPath: string, source: string): ts.SourceFile {
  return ts.createSourceFile(relPath, source, ts.ScriptTarget.Latest, true, relPath.endsWith(".tsx") ? ts.ScriptKind.TSX : ts.ScriptKind.TS)
}

const lineOf = (sf: ts.SourceFile, node: ts.Node) => sf.getLineAndCharacterOfPosition(node.getStart(sf)).line + 1

/** Visita cada cadena, plantilla (con o sin sustituciones) y nodo literal bajo `root`, `root` incluido. */
function eachText(root: ts.Node, visit: (node: LiteralNode) => void): void {
  const walk = (node: ts.Node): void => {
    if (
      ts.isStringLiteral(node) || ts.isNoSubstitutionTemplateLiteral(node) ||
      ts.isTemplateHead(node) || ts.isTemplateMiddle(node) || ts.isTemplateTail(node)
    ) visit(node)
    ts.forEachChild(node, walk)
  }
  walk(root)
}

/** Hex u `oklch(` en cualquier cadena del archivo. */
function colorHits(relPath: string, source: string): Hit[] {
  const sf = parse(relPath, source)
  const hits: Hit[] = []
  eachText(sf, (node) => {
    if (HEX.test(node.text) || OKLCH.test(node.text)) hits.push({ line: lineOf(sf, node), text: node.text.slice(0, 60) })
  })
  return hits
}

/** Hex dentro del valor de un atributo `style`, sea objeto (`{{ … }}`) o cadena. */
function styleHexHits(relPath: string, source: string): Hit[] {
  const sf = parse(relPath, source)
  const hits: Hit[] = []
  const walk = (node: ts.Node): void => {
    if (ts.isJsxAttribute(node) && node.name.getText(sf) === "style" && node.initializer) {
      eachText(node.initializer, (text) => {
        if (HEX.test(text.text)) hits.push({ line: lineOf(sf, text), text: text.text.slice(0, 60) })
      })
    }
    ts.forEachChild(node, walk)
  }
  walk(sf)
  return hits
}

const where = (relPath: string, hits: Hit[]) => hits.map((hit) => `${relPath}:${hit.line}  ${hit.text}`)

// ─── Pruebas del propio detector ──────────────────────────────────────────

describe("mantencion-colores-literales — el detector", () => {
  it("un hex o un oklch en una cadena cuentan; un comentario, una entidad o un ancla no", () => {
    expect(colorHits("a.tsx", `const a = <p style={{ background: "#fff3c4" }} />`)).toHaveLength(1)
    expect(colorHits("a.tsx", "const a = `bg-[#1f6feb]`")).toHaveLength(1)
    expect(colorHits("a.tsx", `const a = "oklch(0.4 0.1 166)"`)).toHaveLength(1)
    expect(colorHits("a.tsx", `// fondo "#fff3c4" en prosa\nconst a = 1`)).toHaveLength(0)
    expect(colorHits("a.tsx", `const a = "&#8212; #fade-in var(--color-text)"`)).toHaveLength(0)
  })

  it("sólo cuenta el hex del atributo style, no el de otros atributos", () => {
    expect(styleHexHits("a.tsx", `const a = <p style={{ color: "#252a26" }} />`)).toHaveLength(1)
    expect(styleHexHits("a.tsx", `const a = <p data-color="#252a26" className="bg-[#252a26]" />`)).toHaveLength(0)
    expect(styleHexHits("a.tsx", `const a = <p style={{ color: "var(--color-text)" }} />`)).toHaveLength(0)
  })
})

// ─── 1. Jefatura ──────────────────────────────────────────────────────────

describe("mantencion — jefatura sin hex ni oklch", () => {
  const archivos = listFiles(JEFATURA)

  it("encuentra los archivos de jefatura (el glob no quedó vacío)", () => {
    expect(archivos.length).toBeGreaterThan(50)
  })

  it("ningún archivo de jefatura lleva hex ni oklch: usa un token o una clase del componente", () => {
    const hits = archivos.flatMap((relPath) => where(relPath, colorHits(relPath, read(relPath))))
    expect(
      hits,
      "\nUsa un token (`var(--color-*)`) o una clase del componente. La paleta `.mant` vive en CSS y se documenta en DESIGN.md.",
    ).toEqual([])
  })
})

// ─── 2. style= en app/ y en la app del mecánico ───────────────────────────

describe("mantencion — style= sin hex en app/ ni en la app del mecánico", () => {
  const porArchivo = new Map(
    STYLE_ROOTS.flatMap(listFiles).map((relPath) => [relPath, styleHexHits(relPath, read(relPath))] as const),
  )

  it("encuentra los archivos que escanea (el glob no quedó vacío)", () => {
    expect(porArchivo.size).toBeGreaterThan(300)
  })

  it("ningún archivo nuevo fija un hex en style=", () => {
    const nuevos = [...porArchivo]
      .filter(([relPath, hits]) => hits.length > 0 && !(relPath in STYLE_CONGELADO))
      .flatMap(([relPath, hits]) => where(relPath, hits))
    expect(
      nuevos,
      "\nUsa `style={{ color: \"var(--color-text)\" }}` o una clase con token. Un hex en style= no pasa el contraste de los temas.",
    ).toEqual([])
  })

  it.each(Object.entries(STYLE_CONGELADO))("%s (deuda congelada) no suma hex", (relPath, { count }) => {
    expect(porArchivo.get(relPath)?.length ?? 0).toBeLessThanOrEqual(count)
  })

  it("la deuda congelada no tiene entradas muertas", () => {
    const dead = Object.keys(STYLE_CONGELADO).filter((relPath) => (porArchivo.get(relPath)?.length ?? 0) === 0)
    expect(dead, "ya no fijan hex: sácalos de STYLE_CONGELADO").toEqual([])
  })
})
