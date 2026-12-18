import { readFileSync } from "node:fs"
import { join } from "node:path"
import { describe, expect, it } from "vitest"
import { MOTION_EASE, MOTION_MS } from "./motion"

// El espejo JS de los tokens no puede divergir del CSS: una librería que anima por JS y el CSS que
// anima lo mismo tienen que moverse al mismo ritmo (DESIGN.md § Motion).
const css = readFileSync(join(__dirname, "..", "app", "globals.css"), "utf8")
// Sólo el bloque `@theme`: el kill switch de movimiento reducido redefine los tokens a 0 ms.
const theme = css.slice(css.indexOf("@theme"), css.indexOf("Excepción documentada en DESIGN.md § Motion"))

function token(name: string): string {
  const match = theme.match(new RegExp(`--${name}:\\s*([^;]+);`))
  if (!match) throw new Error(`token --${name} no encontrado en globals.css`)
  return (match[1] ?? "").trim()
}

const normalize = (value: string) => value.replace(/\s+/g, "")

describe("lib/motion · paridad con los tokens de globals.css", () => {
  it.each([
    ["duration-fast", MOTION_MS.fast],
    ["duration-default", MOTION_MS.default],
    ["duration-slow", MOTION_MS.slow],
  ])("--%s = %i ms", (name, ms) => {
    expect(token(name)).toBe(`${ms}ms`)
  })

  it.each([
    ["ease-out", MOTION_EASE.out],
    ["ease-in-out", MOTION_EASE.inOut],
    ["ease-drawer", MOTION_EASE.drawer],
    ["ease-panel", MOTION_EASE.panel],
  ])("--%s coincide", (name, curve) => {
    expect(normalize(token(name))).toBe(normalize(curve))
  })
})
