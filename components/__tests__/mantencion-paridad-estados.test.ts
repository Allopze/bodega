/**
 * Guarda de regresión — la app del mecánico y la jefatura pintan cada estado con el
 * mismo tono y el mismo texto (UI-APP-9, UI-NP-13, auditoría 2026-11-28).
 *
 * 1. **Tono con clase.** Cada tono de `OT_STATUS_TONES` y de `NOTE_STATUS_TONE` tiene su
 *    clase `.dtag.t-<tono>` en `app/(mecanico)/mant-app.css`. Sin esa clase la insignia
 *    de la app sale sin color, y nada en la jefatura lo advierte.
 *
 * 2. **Claves completas.** Los mapas compartidos tienen exactamente los estados del
 *    contrato (`OT_STATUSES`, `PARTS_NOTE_STATUSES`). Un estado nuevo sin tono o sin
 *    texto falla aquí, no en pantalla.
 *
 * 3. **Un solo mapa.** Ningún archivo de `components/mantencion/app/**` define un mapa
 *    propio de estados: ni con nombre tipo `TAG_STYLE` / `STATE_TEXT`, ni como objeto
 *    que reúna dos estados del contrato. Y el texto de la nota en la app sale de
 *    `NOTE_STATUS_TEXT`.
 */
import { describe, it, expect } from "vitest"
import { readdirSync, readFileSync } from "node:fs"
import path from "node:path"
import ts from "typescript"
import { PARTS_NOTE_STATUSES } from "@/lib/mantencion/contracts"
import { NOTE_STATUS_TEXT, NOTE_STATUS_TONE } from "@/lib/mantencion/parts-note-status"
import { OT_STATUS_LABELS, OT_STATUS_TONES, OT_STATUSES } from "@/lib/mantencion/work-order-states"

const ROOT = process.cwd()
const MANT_APP_CSS = "app/(mecanico)/mant-app.css"
const PWA_DIR = "components/mantencion/app"
const PWA_NOTES_MODEL = "lib/mantencion/client/parts-notes-model.ts"

/** Nombres de mapa de estado que la app no debe declarar por su cuenta (TAG_STYLE, STATE_TEXT…). */
const MAP_NAME = /TAG_STYLE|STATE_TEXT|STATE_STYLE|STATE_TONE|STATE_LABEL|STATUS_TEXT|STATUS_TONE|STATUS_LABEL/

const STATUS_KEYS = new Set<string>([...OT_STATUSES, ...PARTS_NOTE_STATUSES])

const read = (relPath: string) => readFileSync(path.join(ROOT, relPath), "utf8")

function listFiles(root: string): string[] {
  return readdirSync(path.join(ROOT, root), { recursive: true, encoding: "utf8" })
    .map((entry) => `${root}/${entry.split(path.sep).join("/")}`)
    .filter((rel) => /\.(ts|tsx)$/.test(rel) && !/\.test\.(ts|tsx)$/.test(rel))
    .sort()
}

const css = read(MANT_APP_CSS)
const hasTagClass = (tone: string) => new RegExp(`\\.dtag\\.t-${tone}(?![\\w-])`).test(css)

/**
 * Mapas locales de estado de un archivo: declaraciones de nivel superior con nombre de
 * mapa, y objetos literales que reúnen dos o más estados del contrato.
 */
function mapasLocales(relPath: string, source: string): string[] {
  const sf = ts.createSourceFile(relPath, source, ts.ScriptTarget.Latest, true, relPath.endsWith(".tsx") ? ts.ScriptKind.TSX : ts.ScriptKind.TS)
  const hits: string[] = []
  for (const statement of sf.statements) {
    if (!ts.isVariableStatement(statement)) continue
    for (const declaration of statement.declarationList.declarations) {
      if (ts.isIdentifier(declaration.name) && MAP_NAME.test(declaration.name.text)) hits.push(`${declaration.name.text} (nombre de mapa)`)
    }
  }
  const walk = (node: ts.Node): void => {
    if (ts.isObjectLiteralExpression(node)) {
      const keys = node.properties.flatMap((prop) => {
        const name = prop.name
        return name && (ts.isIdentifier(name) || ts.isStringLiteral(name)) ? [name.text] : []
      })
      if (keys.filter((key) => STATUS_KEYS.has(key)).length >= 2) {
        hits.push(`{ ${keys.filter((key) => STATUS_KEYS.has(key)).join(", ")} … } (mapa de estados)`)
      }
    }
    ts.forEachChild(node, walk)
  }
  walk(sf)
  return hits
}

// ─── Pruebas del propio detector ──────────────────────────────────────────

describe("mantencion-paridad-estados — el detector", () => {
  it("un mapa con nombre de estado o con dos estados del contrato cuenta; uno con un solo estado no", () => {
    expect(mapasLocales("a.tsx", `const TAG_STYLE = { ok: "x" }`)).toHaveLength(1)
    expect(mapasLocales("a.tsx", `const LABELS = { solicitada: "Pedida", asignada: "Asignada" }`)).toHaveLength(1)
    expect(mapasLocales("a.tsx", `const LABELS = { solicitada: "Pedida" }`)).toHaveLength(0)
    expect(mapasLocales("a.tsx", `const ACCION = { cerrar: "Cerrar", anular: "Anular" }`)).toHaveLength(0)
  })
})

// ─── 1. Tono con clase en la app ──────────────────────────────────────────

describe("paridad — cada tono tiene su clase .dtag.t-<tono> en la app", () => {
  it.each(Object.entries(OT_STATUS_TONES))("OT «%s» → tono «%s» tiene .dtag.t-%s", (_status, tone) => {
    expect(hasTagClass(tone), `Falta .dtag.t-${tone} en ${MANT_APP_CSS}: la insignia de la app sale sin color.`).toBe(true)
  })

  it.each(Object.entries(NOTE_STATUS_TONE))("nota «%s» → tono «%s» tiene .dtag.t-%s", (_status, tone) => {
    expect(hasTagClass(tone), `Falta .dtag.t-${tone} en ${MANT_APP_CSS}: la insignia de la app sale sin color.`).toBe(true)
  })
})

// ─── 2. Claves completas en los mapas compartidos ─────────────────────────

describe("paridad — los mapas compartidos cubren el contrato", () => {
  it("OT_STATUS_TONES y OT_STATUS_LABELS tienen exactamente los estados de OT_STATUSES", () => {
    expect(Object.keys(OT_STATUS_TONES).sort()).toEqual([...OT_STATUSES].sort())
    expect(Object.keys(OT_STATUS_LABELS).sort()).toEqual([...OT_STATUSES].sort())
  })

  it("NOTE_STATUS_TONE y NOTE_STATUS_TEXT tienen exactamente los estados de PARTS_NOTE_STATUSES", () => {
    expect(Object.keys(NOTE_STATUS_TONE).sort()).toEqual([...PARTS_NOTE_STATUSES].sort())
    expect(Object.keys(NOTE_STATUS_TEXT).sort()).toEqual([...PARTS_NOTE_STATUSES].sort())
  })
})

// ─── 3. La app no tiene un mapa propio de estados ─────────────────────────

describe("paridad — la app del mecánico usa los mapas compartidos", () => {
  const pwaFiles = listFiles(PWA_DIR)

  it("encuentra los archivos de la app (el glob no quedó vacío)", () => {
    expect(pwaFiles.length).toBeGreaterThan(20)
  })

  it("ningún archivo de la app declara un mapa propio de estados", () => {
    const hits = pwaFiles.flatMap((relPath) => mapasLocales(relPath, read(relPath)).map((hit) => `${relPath}  ${hit}`))
    expect(hits, "\nUsa OT_STATUS_TONES/OT_STATUS_LABELS o NOTE_STATUS_TEXT/NOTE_STATUS_TONE (lib/mantencion), no un mapa local.").toEqual([])
  })

  it("el texto de la nota en la app sale de NOTE_STATUS_TEXT", () => {
    expect(read(PWA_NOTES_MODEL), `${PWA_NOTES_MODEL} debe leer NOTE_STATUS_TEXT`).toMatch(/NOTE_STATUS_TEXT\[/)
  })
})
