/**
 * Guarda de regresión de contraste — WCAG 2.2.
 *
 * Los tokens de color viven en `app/globals.css` dentro de `@theme`, en OKLCH.
 * Este test los parsea, los convierte a luminancia relativa sRGB y verifica los
 * mínimos normativos. Existe porque el borde de los controles rendía 1.27:1
 * (auditoría 2026-07-24, hallazgo C-2): un ajuste de paleta no debe poder
 * reintroducir esa falla en silencio.
 */

import { describe, it, expect } from "vitest"
import { readFileSync } from "node:fs"
import path from "node:path"
import { OT_STATUS_TONES } from "@/lib/mantencion/work-order-states"

const CSS = readFileSync(path.join(process.cwd(), "app/globals.css"), "utf8")

/** Extrae `--color-x: oklch(L C H)` del bloque @theme. */
function readToken(name: string): [number, number, number] {
  const re = new RegExp(`--${name}:\\s*oklch\\(\\s*([\\d.]+)\\s+([\\d.]+)\\s+([\\d.]+)`)
  const m = CSS.match(re)
  if (!m) throw new Error(`Token --${name} no encontrado en app/globals.css`)
  return [Number(m[1]), Number(m[2]), Number(m[3])]
}

/** OKLab → sRGB lineal (Björn Ottosson). */
function oklchToLinearRgb(L: number, C: number, h: number): [number, number, number] {
  const hr = (h * Math.PI) / 180
  const a = C * Math.cos(hr)
  const b = C * Math.sin(hr)
  const l = (L + 0.3963377774 * a + 0.2158037573 * b) ** 3
  const m = (L - 0.1055613458 * a - 0.0638541728 * b) ** 3
  const s = (L - 0.0894841775 * a - 1.291485548 * b) ** 3
  return [
    4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s,
    -1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s,
    -0.0041960863 * l - 0.7034186147 * m + 1.707614701 * s,
  ]
}

/** Luminancia relativa WCAG. El sRGB lineal ya está des-gammado. */
function luminance(token: string): number {
  const [r, g, b] = oklchToLinearRgb(...readToken(token))
  const clamp = (c: number) => Math.min(1, Math.max(0, c))
  return 0.2126 * clamp(r) + 0.7152 * clamp(g) + 0.0722 * clamp(b)
}

function contrast(fg: string, bg: string): number {
  const a = luminance(fg)
  const b = luminance(bg)
  const hi = Math.max(a, b)
  const lo = Math.min(a, b)
  return (hi + 0.05) / (lo + 0.05)
}

/**
 * Contraste contra blanco puro.
 *
 * El texto del tile hero no sale de un token: es `text-white` sobre un relleno
 * macizo, así que no hay par de tokens que comparar.
 */
function contrastWithWhite(token: string): number {
  return (1 + 0.05) / (luminance(token) + 0.05)
}

describe("contraste de tokens de diseño", () => {
  describe("texto sobre superficie — WCAG 1.4.3 (AA, 4.5:1)", () => {
    const TEXT_TOKENS = ["color-text", "color-text-muted", "color-text-subtle", "color-text-faint"]

    it.each(TEXT_TOKENS)("%s cumple 4.5:1 sobre --color-surface", (token) => {
      expect(contrast(token, "color-surface")).toBeGreaterThanOrEqual(4.5)
    })

    it.each(TEXT_TOKENS)("%s cumple 4.5:1 sobre --color-chrome (sidebar/topbar)", (token) => {
      expect(contrast(token, "color-chrome")).toBeGreaterThanOrEqual(4.5)
    })

    // El texto no vive sólo sobre `surface`: `surface-2` es hover y secundario,
    // `surface-3` es inset y `bg` es el lienzo. El par más ajustado de la paleta
    // es text-faint sobre surface-3 (4.53:1): 0.03 de margen, así que oscurecer
    // ese fondo o aclarar ese texto rompe AA sin que nada más lo note.
    const SURFACES = ["color-surface-2", "color-surface-3", "color-bg"]
    it.each(TEXT_TOKENS.flatMap((token) => SURFACES.map((surface) => [token, surface])))(
      "%s cumple 4.5:1 sobre --%s",
      (token, surface) => {
        expect(contrast(token, surface)).toBeGreaterThanOrEqual(4.5)
      },
    )
  })

  /**
   * `--color-primary-deep` está documentado en DESIGN.md como "Fondo hero card"
   * y no se usó hasta el tile hero del tablero. El mínimo se fija acá porque si
   * un ajuste de paleta lo aclara, el número blanco deja de leerse y nadie lo
   * nota a ojo: la tarjeta sigue viéndose "verde y bonita".
   *
   * AAA (7:1) y no AA: el valor del tile es la cifra, y va en grande sobre un
   * relleno macizo — es el peor caso de lectura de toda la pantalla.
   */
  describe("tile hero — texto blanco sobre relleno macizo", () => {
    it("primary-deep sostiene texto blanco con contraste AAA", () => {
      expect(contrastWithWhite("color-primary-deep")).toBeGreaterThanOrEqual(7)
    })

    // El detalle del tile va a 70% de opacidad sobre el mismo fondo. La
    // aproximación conservadora es exigirle AA al blanco pleno con margen.
    it("y su texto secundario al 70% sigue sobre AA", () => {
      expect(contrastWithWhite("color-primary-deep")).toBeGreaterThanOrEqual(4.5 / 0.7)
    })
  })

  describe("texto de badge sobre su propio tint — WCAG 1.4.3", () => {
    it.each(["primary", "signal", "accent", "warning", "danger", "info", "success"])(
      "%s-ink cumple 4.5:1 sobre %s-tint",
      (family) => {
        expect(contrast(`color-${family}-ink`, `color-${family}-tint`)).toBeGreaterThanOrEqual(4.5)
      },
    )
  })

  describe("límite de controles — WCAG 1.4.11 (AA, 3:1)", () => {
    // Los campos son blancos sobre lienzo blanco: el borde es su único identificador.
    it("--color-border-control cumple 3:1 sobre --color-surface", () => {
      expect(contrast("color-border-control", "color-surface")).toBeGreaterThanOrEqual(3)
    })

    it("--color-border-control cumple 3:1 sobre --color-surface-2", () => {
      expect(contrast("color-border-control", "color-surface-2")).toBeGreaterThanOrEqual(3)
    })

    it("el hover del control no es más claro que su estado por defecto", () => {
      expect(luminance("color-border-control-hover")).toBeLessThan(luminance("color-border-control"))
    })
  })

  describe("paleta de gráficos — WCAG 1.4.11 (objetos gráficos, 3:1)", () => {
    // Una serie, una barra o una celda que el lector necesita distinguir es un
    // objeto gráfico: 3:1 contra la superficie donde se dibuja. Los gráficos
    // viven sobre `surface` (tarjeta) y el tablero también sobre `surface-2`.
    const CHART_TOKENS = ["chart-1", "chart-2", "chart-3", "chart-4", "chart-5", "chart-6", "chart-reference"].map((n) => `color-${n}`)
    it.each(CHART_TOKENS.flatMap((token) => ["color-surface", "color-surface-2"].map((surface) => [token, surface])))(
      "%s cumple 3:1 sobre %s",
      (token, surface) => {
        expect(contrast(token, surface)).toBeGreaterThanOrEqual(3)
      },
    )

    it("las seis series categóricas se distinguen entre sí por luminancia o por matiz", () => {
      const tokens = CHART_TOKENS.slice(0, 6)
      const hues = tokens.map((token) => readToken(token)[2])
      for (let i = 0; i < hues.length; i++) {
        for (let j = i + 1; j < hues.length; j++) {
          const hueGap = Math.min(Math.abs(hues[i]! - hues[j]!), 360 - Math.abs(hues[i]! - hues[j]!))
          const lumGap = Math.abs(luminance(tokens[i]!) - luminance(tokens[j]!))
          expect(hueGap >= 25 || lumGap >= 0.05, `${tokens[i]} vs ${tokens[j]}`).toBe(true)
        }
      }
    })
  })

  describe("texto blanco sobre rellenos sólidos — WCAG 1.4.3", () => {
    // Sólo las familias que efectivamente se usan como relleno con texto blanco.
    // signal/accent/warning NO se usan así (van como tint+ink); ver DESIGN.md.
    it.each(["primary", "danger", "info"])("blanco cumple 4.5:1 sobre --color-%s", (family) => {
      expect(contrast("color-bg", `color-${family}`)).toBeGreaterThanOrEqual(4.5)
    })
  })
})

// ─── Excepciones de paleta y tipografía de la PWA y del Panel (DESIGN.md, «Excepciones de paleta») ───
// Estos valores son hex, no oklch: se leen de los bloques CSS que los declaran.

const MANT_APP_CSS = readFileSync(path.join(process.cwd(), "app/(mecanico)/mant-app.css"), "utf8")
const MANT_SCREENS_CSS = readFileSync(path.join(process.cwd(), "app/(mecanico)/mant-screens.css"), "utf8")

/** Variables `--nombre: #rrggbb` del bloque `selector { … }` que empieza una línea. */
function hexVars(css: string, selector: string): Record<string, string> {
  const escaped = selector.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")
  const block = new RegExp(`^${escaped} \\{([^}]*)\\}`, "m").exec(css)?.[1]
  if (block === undefined) throw new Error(`Bloque ${selector} no encontrado`)
  const vars: Record<string, string> = {}
  for (const match of block.matchAll(/--([a-z0-9-]+):\s*(#[0-9a-fA-F]{6})\b/g)) vars[match[1]!] = match[2]!.toLowerCase()
  return vars
}

/** Luminancia relativa de un hex `#rrggbb` (WCAG). */
function hexLuminance(hex: string): number {
  const n = Number.parseInt(hex.slice(1), 16)
  const lin = (c: number) => {
    const v = c / 255
    return v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4
  }
  return 0.2126 * lin((n >> 16) & 255) + 0.7152 * lin((n >> 8) & 255) + 0.0722 * lin(n & 255)
}

/** Contraste entre dos colores; cada uno es un hex o un token `color-*` de globals.css. */
function contrastOf(a: string, b: string): number {
  const lum = (color: string) => (color.startsWith("#") ? hexLuminance(color) : luminance(color))
  const x = lum(a)
  const y = lum(b)
  return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05)
}

describe("paleta de la PWA del mecánico — .mant (excepción documentada en DESIGN.md)", () => {
  const mant = hexVars(MANT_APP_CSS, ".mant")

  // Texto sobre su fondo: WCAG 1.4.3 (4,5:1). Incluye los pares de los tonos `.dtag.t-*` y el texto sobre relleno.
  const TEXT_PAIRS: Array<[string, string, string]> = [
    ["texto sobre blanco", mant.ink!, "#ffffff"],
    ["texto secundario sobre blanco", mant.gr!, "#ffffff"],
    ["texto secundario sobre el lienzo", mant.gr!, mant.bg!],
    ["texto de ayuda sobre blanco", mant.mu!, "#ffffff"],
    ["texto de ayuda sobre el lienzo", mant.mu!, mant.bg!],
    ["verde de texto sobre blanco", mant.gi!, "#ffffff"],
    ["verde de texto sobre el lienzo", mant.gi!, mant.bg!],
    ["error sobre blanco", mant.err!, "#ffffff"],
    ["error sobre el lienzo", mant.err!, mant.bg!],
    ["blanco sobre el verde del botón principal", "#ffffff", mant.gi!],
    ["blanco sobre el rojo del descarte", "#ffffff", mant.err!],
    ["texto sobre el naranja de relleno", mant.ink!, mant.or!],
    ["tono por defecto (gris)", mant.gr!, mant.ln3!],
    ["tono de éxito", mant.gi!, mant.gt!],
    ["tono de pendiente (ámbar)", mant.pnt!, mant.pn!],
    ["tono de señal (naranja)", mant.ord!, mant.ort!],
    ["tono de rechazo", mant.rjt!, mant.rj!],
    ["tono informativo (azul)", mant.blt!, mant.bl!],
    // Texto de estado de una línea (`.pst.<tono>`) sobre la tarjeta blanca.
    ["estado de línea pendiente (naranja)", mant.ord!, "#ffffff"],
    ["estado de línea informativo (azul)", mant.blt!, "#ffffff"],
    ["estado de línea rechazada", mant.rjt!, "#ffffff"],
  ]
  it.each(TEXT_PAIRS)("%s cumple 4.5:1", (_label, fg, bg) => {
    expect(contrastOf(fg, bg)).toBeGreaterThanOrEqual(4.5)
  })

  // Bordes de controles y de estado: WCAG 1.4.11 (3:1) sobre blanco y sobre el lienzo. `--or` es sólo relleno.
  const BORDER_COLORS: Array<[string, string]> = [
    ["borde de controles (botones, chips, segmentos)", mant.mu!],
    ["borde del motivo «No realizado» y del pedido vencido", mant.ord!],
    ["borde de campo", mant.gr!],
  ]
  it.each(BORDER_COLORS)("%s cumple 3:1 sobre blanco y sobre el lienzo", (_label, color) => {
    expect(contrastOf(color, "#ffffff")).toBeGreaterThanOrEqual(3)
    expect(contrastOf(color, mant.bg!)).toBeGreaterThanOrEqual(3)
  })

  it("el ámbar es #ffd51e (corrección de UI-PAN-17: antes #ffd21e)", () => {
    expect(mant.am).toBe("#ffd51e")
  })
})

describe("paleta del Panel de mantención — .mant-looker (excepción documentada en DESIGN.md, UI-PAN-17)", () => {
  const looker = hexVars(CSS, ".mant-looker")

  it("sólo declara verde, naranja de relleno y el borde naranja (los demás tokens no tenían uso)", () => {
    expect(Object.keys(looker).sort()).toEqual(["mant-green", "mant-orange", "mant-orange-edge"])
  })

  // El naranja de relleno (#f39200) mide 2,35:1 sobre blanco: las barras lo llevan con este borde, que sí cumple 3:1.
  it.each(["#ffffff", "color-surface-3", "color-surface-2"])("el borde naranja cumple 3:1 sobre %s", (surface) => {
    expect(contrastOf(looker["mant-orange-edge"]!, surface)).toBeGreaterThanOrEqual(3)
  })

  it("el verde de las barras cumple 3:1 sobre la pista de la barra (color-surface-3)", () => {
    expect(contrastOf(looker["mant-green"]!, "color-surface-3")).toBeGreaterThanOrEqual(3)
  })
})

describe("tipografía de la PWA del mecánico — UI-TRV-12 (DESIGN.md, «Tipografía de la PWA»)", () => {
  const LINES = [MANT_APP_CSS, MANT_SCREENS_CSS].flatMap((css) => css.split("\n"))
  const ruleOf = (selector: string) => LINES.find((line) => line.startsWith(`${selector} {`)) ?? ""

  it("el peso 700 queda sólo para la marca (.brand b)", () => {
    const offenders = LINES.filter((line) => /\b700\b/.test(line) && !line.startsWith(".brand b {"))
    expect(offenders).toEqual([])
  })

  it.each([".dtag", ".pill", ".cap"])("%s pesa 600 y su texto no baja de 14 px", (selector) => {
    const rule = ruleOf(selector)
    expect(rule, `regla ${selector}`).not.toBe("")
    const size = /(?:font-size:\s*|font:\s*\d+\s+)(\d+)px/.exec(rule)
    const weight = /(?:font-weight:\s*|font:\s*)(\d+)\b/.exec(rule)
    expect(Number(size?.[1])).toBeGreaterThanOrEqual(14)
    expect(Number(weight?.[1])).toBe(600)
  })

  // Los rótulos de sección y de paso no son datos: van en sans. El mono queda para patentes, folios, lecturas y fechas.
  it.each([".cap", ".stepn"])("%s va en sans, peso 600 y al menos 14 px", (selector) => {
    const rule = ruleOf(selector)
    expect(rule, `regla ${selector}`).not.toBe("")
    expect(rule).not.toContain("var(--fm)")
    expect(rule).toMatch(/var\(--fb\)/)
    expect(Number(/font:\s*\d+\s+(\d+)px/.exec(rule)?.[1])).toBeGreaterThanOrEqual(14)
    expect(Number(/font:\s*(\d+)\b/.exec(rule)?.[1])).toBe(600)
  })
})

describe("tonos de estado de la PWA — UI-APP-9 (los mismos tonos que la jefatura)", () => {
  const TONES = ["default", "outline", "warning", "success", "danger", "signal", "info", "neutral"]

  it.each(TONES)(".dtag.t-%s existe en mant-app.css", (tone) => {
    // Sin ancla: `t-neutral` comparte línea con `t-default` en la hoja.
    expect(MANT_APP_CSS).toMatch(new RegExp(`\\.dtag\\.t-${tone}\\b`))
  })

  // Los cinco nombres canónicos de `NoteStatusTone` (P1d) tienen regla en la etiqueta, la línea y el texto de estado.
  it.each(["signal", "info", "success", "danger", "neutral"])("el tono de nota «%s» tiene .dtag.t-, .pico. y .pst.", (tone) => {
    expect(MANT_APP_CSS).toMatch(new RegExp(`\\.dtag\\.t-${tone}\\b`))
    expect(MANT_SCREENS_CSS).toMatch(new RegExp(`\\.pico\\.${tone}\\b`))
    expect(MANT_SCREENS_CSS).toMatch(new RegExp(`\\.pst\\.${tone}\\b`))
  })

  it("cada tono que usa la jefatura (OT_STATUS_TONES) tiene su clase", () => {
    for (const tone of new Set(Object.values(OT_STATUS_TONES))) expect(TONES).toContain(tone)
  })

  it("los mapas de estado de la app no llevan colores sueltos", () => {
    for (const file of ["components/mantencion/app/ot-lists.tsx", "components/mantencion/app/my-notes-sheet.tsx"]) {
      expect(readFileSync(path.join(process.cwd(), file), "utf8"), file).not.toMatch(/#[0-9a-fA-F]{3,8}\b/)
    }
  })
})
