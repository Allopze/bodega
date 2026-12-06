import { describe, expect, it } from "vitest"
import { readFileSync } from "node:fs"
import path from "node:path"
import { CHART_SERIES, CHART_STATE_PAIR, CVD_MIN_SEPARATION } from "@/lib/chart-palette"

/**
 * Paleta categórica bajo daltonismo (UIUX-155).
 *
 * El matiz de OKLCH no sobrevive a una simulación de deficiencia de visión del
 * color: el verde de marca y el rojo de peligro son el **mismo** tono para quien
 * tiene protanopía, y dos series vecinas de una pila se vuelven una sola mancha.
 * Esta guarda simula deuteranopía y protanopía (Machado 2009, severidad 1,0) y
 * mide la distancia en OKLab, no el ángulo de matiz.
 */

const CSS = readFileSync(path.join(process.cwd(), "app/globals.css"), "utf8")

function readToken(name: string): [number, number, number] {
  const match = CSS.match(new RegExp(`--${name}:\\s*oklch\\(\\s*([\\d.]+)\\s+([\\d.]+)\\s+([\\d.]+)`))
  if (!match) throw new Error(`Token --${name} no encontrado en app/globals.css`)
  return [Number(match[1]), Number(match[2]), Number(match[3])]
}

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
  ].map((value) => Math.min(1, Math.max(0, value))) as [number, number, number]
}

function linearRgbToOklab([r, g, b]: [number, number, number]): [number, number, number] {
  const l = Math.cbrt(0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b)
  const m = Math.cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b)
  const s = Math.cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b)
  return [
    0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s,
    1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s,
    0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s,
  ]
}

type Vision = "normal" | "deuteranopia" | "protanopia"

/** Machado, Oliveira & Fernandes (2009), severidad 1,0, sobre sRGB lineal. */
const SIMULATION: Record<Exclude<Vision, "normal">, number[][]> = {
  deuteranopia: [[0.367322, 0.860646, -0.227968], [0.280085, 0.672501, 0.047413], [-0.01182, 0.04294, 0.968881]],
  protanopia: [[0.152286, 1.052583, -0.204868], [0.114503, 0.786281, 0.099216], [-0.003882, -0.048116, 1.051998]],
}

function simulate(rgb: [number, number, number], vision: Vision): [number, number, number] {
  if (vision === "normal") return rgb
  const matrix = SIMULATION[vision]
  return matrix.map((row) => Math.min(1, Math.max(0, row[0]! * rgb[0] + row[1]! * rgb[1] + row[2]! * rgb[2]))) as [number, number, number]
}

function oklab(token: string, vision: Vision) {
  return linearRgbToOklab(simulate(oklchToLinearRgb(...readToken(token)), vision))
}

function distance(a: string, b: string, vision: Vision) {
  const x = oklab(a, vision)
  const y = oklab(b, vision)
  return Math.hypot(x[0] - y[0], x[1] - y[1], x[2] - y[2])
}

/** La peor distancia entre las tres visiones: si bajo una se confunden, se confunden. */
function minDistance(a: string, b: string) {
  const visions: Vision[] = ["normal", "deuteranopia", "protanopia"]
  return Math.min(...visions.map((vision) => distance(a, b, vision)))
}

const tokenOf = (value: string) => value.replace(/^var\(--/, "").replace(/\)$/, "")

describe("paleta de gráficos bajo daltonismo (Machado 2009, severidad 1,0)", () => {
  it("las series vecinas del orden de asignación se separan por ≥ 0,06 en OKLab", () => {
    const series = CHART_SERIES.map(tokenOf)
    for (let i = 1; i < series.length; i++) {
      expect(minDistance(series[i - 1]!, series[i]!), `${series[i - 1]} vs ${series[i]}`).toBeGreaterThanOrEqual(CVD_MIN_SEPARATION)
    }
  })

  it("el par de estados no se confunde: el rojo es la variante -ink, no `danger`", () => {
    const good = tokenOf(CHART_STATE_PAIR.good)
    const bad = tokenOf(CHART_STATE_PAIR.bad)
    expect(minDistance(good, bad)).toBeGreaterThanOrEqual(CVD_MIN_SEPARATION)
    // El defecto que esto evita: `success` contra `danger` es el mismo tono en protanopía.
    expect(minDistance("color-chart-1", "color-danger")).toBeLessThan(CVD_MIN_SEPARATION)
    expect(distance("color-chart-1", "color-danger", "protanopia")).toBeLessThan(0.02)
  })

  it("el par de estados cumple contraste de texto sobre blanco (WCAG 1.4.3)", () => {
    for (const value of Object.values(CHART_STATE_PAIR)) {
      const [r, g, b] = oklchToLinearRgb(...readToken(tokenOf(value)))
      const luminance = 0.2126 * r + 0.7152 * g + 0.0722 * b
      expect(1.05 / (luminance + 0.05), value).toBeGreaterThanOrEqual(4.5)
    }
  })
})
