/**
 * Guarda de regresión — las barras CSS del Panel de Mantención
 * (`components/mantencion/panel/looker/`) se leen como gráficos (UI-PAN-17).
 *
 * Es la parte de `chart-guard.test.ts` para barras que no son recharts: no entran en
 * el inventario por importación, así que se miran por directorio. Comparte los
 * primitivos del árbol sintáctico con esa guarda (`chart-guard-helpers.ts`).
 *
 * Se les aplica lo que tiene sentido para una barra, y lo que no, se dice:
 *   - Regla 1 (color): todo el directorio, igual que en `chart-guard.test.ts`.
 *   - Regla 2 (nombre): todo `role="group"` del directorio lleva `aria-label` o
 *     `aria-labelledby`. El grupo de barras es lo que el lector anuncia.
 *   - Movimiento (en vez de la regla 3): en `CSS_BAR_FILES` no hay `animate-` ni
 *     `transition-all`, y ningún `duration-[Nms]` pasa de 200 ms. La regla 3 pide
 *     `useChartMotion` en cada serie, y una barra CSS no es una serie.
 *   - Regla 4: no aplica. Son filas que se reparten el ancho; no hay `ScatterChart`.
 */
import { describe, it, expect } from "vitest"
import { existsSync } from "node:fs"
import path from "node:path"
import ts from "typescript"
import {
  attributeNames, colorLiterals, lineOf, listFiles, opening, parse, read, ROOT, walk, where,
  type Hit,
} from "./chart-guard-helpers"

const LOOKER_DIR = "components/mantencion/panel/looker"

/** Las que dibujan el trazo (`style` con `width`, o `BulletBar`). El movimiento se mira sólo aquí. */
const CSS_BAR_FILES = [
  "components/mantencion/panel/looker/cross-filter-bars.tsx",
  "components/mantencion/panel/looker/compliance-bar.tsx",
  "components/mantencion/panel/looker/remaining-bars.tsx",
]
/** Tope de duración de una transición (DESIGN.md § Motion: la entrada va en ≤ 200 ms). */
const MAX_BAR_MS = 200

const lookerFiles = listFiles([LOOKER_DIR])

/** `role="group"` sin `aria-label` ni `aria-labelledby` (regla 2 para las barras CSS). */
function unnamedBarGroups(relPath: string, source: string): Hit[] {
  const sf = parse(relPath, source)
  const hits: Hit[] = []
  walk(sf, (node) => {
    const el = opening(node)
    if (!el) return
    const role = el.attributes.properties.find(
      (prop): prop is ts.JsxAttribute => ts.isJsxAttribute(prop) && prop.name.getText(sf) === "role",
    )
    if (!role?.initializer || !ts.isStringLiteral(role.initializer) || role.initializer.text !== "group") return
    const attrs = attributeNames(el)
    if (!attrs.has("aria-label") && !attrs.has("aria-labelledby")) hits.push({ line: lineOf(sf, node), text: '<… role="group"> sin nombre' })
  })
  return hits
}

/** Movimiento de una barra CSS: sin `animate-`, sin `transition-all` y sin `duration-[Nms]` por encima de `MAX_BAR_MS`. */
function barMotionHits(relPath: string, source: string): Hit[] {
  const sf = parse(relPath, source)
  const hits: Hit[] = []
  walk(sf, (node) => {
    if (!ts.isStringLiteral(node) && !ts.isNoSubstitutionTemplateLiteral(node)) return
    const text = node.text
    const tooSlow = [...text.matchAll(/duration-\[(\d+)ms\]/g)].some((match) => Number(match[1]) > MAX_BAR_MS)
    if (/\banimate-/.test(text) || /\btransition-all\b/.test(text) || tooSlow) hits.push({ line: lineOf(sf, node), text: text.slice(0, 60) })
  })
  return hits
}

// ─── Pruebas del propio detector ──────────────────────────────────────────

describe("chart-guard (Panel de Mantención) — el detector de barras CSS", () => {
  it("barras CSS: un grupo sin nombre y una animación cuentan; un grupo con nombre y una transición de 140 ms no", () => {
    expect(unnamedBarGroups("a.tsx", `export const X = () => <div role="group"><span /></div>`)).toHaveLength(1)
    expect(unnamedBarGroups("a.tsx", `export const X = () => <div role="group" aria-labelledby="t" />`)).toHaveLength(0)
    expect(barMotionHits("a.tsx", `const c = "animate-pulse h-2"`)).toHaveLength(1)
    expect(barMotionHits("a.tsx", `const c = "duration-[500ms] transition-all"`)).toHaveLength(1)
    expect(barMotionHits("a.tsx", `const c = "duration-[360ms]"`)).toHaveLength(1)
    expect(barMotionHits("a.tsx", `const c = "transition-[width] duration-[140ms]"`)).toHaveLength(0)
    expect(barMotionHits("a.tsx", `const c = "transition-[width] duration-[var(--duration-fast)]"`)).toHaveLength(0)
  })
})

// ─── Regla 1 en el Panel ──────────────────────────────────────────────────

describe("chart-guard (Panel de Mantención) — regla 1: sin literales de color", () => {
  it.each(lookerFiles)("%s no usa colores literales — usar tokens --color-*", (relPath) => {
    const hits = colorLiterals(relPath, read(relPath))
    expect(
      hits,
      `\n${where(relPath, hits)}\nUsa \`CHART_COLORS\` / \`CHART_SERIES\` (lib/chart-palette.ts) o \`var(--color-*)\`. Ver DESIGN.md § Gráficos.`,
    ).toEqual([])
  })
})

// ─── Barras CSS ───────────────────────────────────────────────────────────

describe("chart-guard (Panel de Mantención) — barras CSS sin recharts", () => {
  it("las barras listadas existen y dibujan su trazo", () => {
    for (const relPath of CSS_BAR_FILES) {
      expect(existsSync(path.join(ROOT, relPath)), `${relPath} ya no existe: actualiza CSS_BAR_FILES`).toBe(true)
      expect(/width|BulletBar/.test(read(relPath)), `${relPath} ya no dibuja barras: sácalo de CSS_BAR_FILES`).toBe(true)
    }
  })

  it.each(CSS_BAR_FILES)("%s no se anima: sin animate-, sin transition-all y transiciones ≤ 200 ms", (relPath) => {
    const hits = barMotionHits(relPath, read(relPath))
    expect(
      hits,
      `\n${where(relPath, hits)}\nUna barra CSS no lleva animación; si transiciona, ≤ 200 ms (\`duration-[…]\` o el token --duration-fast). Ver DESIGN.md § Motion.`,
    ).toEqual([])
  })

  it.each(lookerFiles)("%s: cada role=\"group\" lleva nombre", (relPath) => {
    const hits = unnamedBarGroups(relPath, read(relPath))
    expect(
      hits,
      `\n${where(relPath, hits)}\nPon \`aria-label\` (o \`aria-labelledby\`) al grupo de barras: es lo que anuncia el lector de pantalla.`,
    ).toEqual([])
  })
})
