/**
 * Primitivos compartidos de las guardas de gráficos: `chart-guard.test.ts` (recharts)
 * y `chart-guard-mantencion.test.ts` (barras CSS del Panel). No es un test: vitest sólo
 * corre `*.test.ts`.
 *
 * Todo se decide sobre el árbol sintáctico (TypeScript), no sobre texto.
 */
import { readdirSync, readFileSync } from "node:fs"
import path from "node:path"
import ts from "typescript"

export const ROOT = process.cwd()

export type Hit = { line: number; text: string }

export function parse(relPath: string, source: string): ts.SourceFile {
  return ts.createSourceFile(relPath, source, ts.ScriptTarget.Latest, true, relPath.endsWith(".tsx") ? ts.ScriptKind.TSX : ts.ScriptKind.TS)
}

export function lineOf(sf: ts.SourceFile, node: ts.Node): number {
  return sf.getLineAndCharacterOfPosition(node.getStart(sf)).line + 1
}

export type Opening = ts.JsxOpeningElement | ts.JsxSelfClosingElement

export function opening(node: ts.Node): Opening | null {
  if (ts.isJsxElement(node)) return node.openingElement
  if (ts.isJsxSelfClosingElement(node)) return node
  return null
}

export function attributeNames(el: Opening): Set<string> {
  const names = new Set<string>()
  for (const prop of el.attributes.properties) {
    if (ts.isJsxAttribute(prop)) names.add(prop.name.getText())
  }
  return names
}

export function walk(node: ts.Node, visit: (node: ts.Node) => void) {
  visit(node)
  ts.forEachChild(node, (child) => walk(child, visit))
}

const COLOR_PATTERNS: RegExp[] = [
  // Hex de 3, 4, 6 u 8 dígitos: ni `&#8212;` (entidad) ni `#fade-in` (ancla o clase) lo son.
  /(?<![\w&])#(?:[0-9a-f]{8}|[0-9a-f]{6}|[0-9a-f]{3,4})(?![\w-])/i,
  // Notación funcional de color. `color-mix(in oklab, …)` no coincide: aquí no hay paréntesis tras `oklab`.
  /\b(?:rgba?|hsla?|hwb|lab|lch|oklab|oklch)\(/i,
]

/** Literales de color en cadenas del archivo (comillas y plantillas; nunca comentarios). */
export function colorLiterals(relPath: string, source: string): Hit[] {
  const sf = parse(relPath, source)
  const hits: Hit[] = []
  walk(sf, (node) => {
    if (
      ts.isStringLiteral(node) || ts.isNoSubstitutionTemplateLiteral(node) ||
      ts.isTemplateHead(node) || ts.isTemplateMiddle(node) || ts.isTemplateTail(node)
    ) {
      const text = node.text
      if (COLOR_PATTERNS.some((pattern) => pattern.test(text))) hits.push({ line: lineOf(sf, node), text: text.slice(0, 60) })
    }
  })
  return hits
}

/** Archivos `.tsx` (sin tests) bajo las raíces dadas, con ruta relativa a la raíz del repo. */
export function listFiles(roots: readonly string[]): string[] {
  return roots.flatMap((root) =>
    readdirSync(path.join(ROOT, root), { recursive: true, encoding: "utf8" })
      .map((entry) => `${root}/${entry.split(path.sep).join("/")}`)
      .filter((rel) => rel.endsWith(".tsx") && !rel.endsWith(".test.tsx") && !rel.includes("/node_modules/")),
  ).sort()
}

export const read = (relPath: string) => readFileSync(path.join(ROOT, relPath), "utf8")
export const where = (relPath: string, hits: Hit[]) => hits.map((hit) => `  ${relPath}:${hit.line}  ${hit.text}`).join("\n")
