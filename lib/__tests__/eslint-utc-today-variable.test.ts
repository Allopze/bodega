/**
 * Guarda de UIUX-259: `local/no-utc-today-variable` cierra el hueco de la fecha
 * guardada en una variable.
 *
 * `const hoy = new Date(); hoy.toISOString().slice(0,10)` es el mismo bug que la
 * forma en línea —entre las 20:00 y la medianoche chilena contesta mañana— pero
 * ningún selector de `no-restricted-syntax` lo ve. La prueba fija las dos caras:
 * lo que la regla debe marcar y lo que NO debe marcar (fechas ya normalizadas con
 * argumento), que es lo que evita convertirla en una regla apagada por ruido.
 */
import { describe, expect, it } from "vitest"
import { Linter } from "eslint"

// El config es `.mjs` en la raíz; el import dinámico evita que el transformador
// de Vitest intente pasar por TS un módulo que ESLint carga como ESM nativo.
const eslintConfig = (await import("../../eslint.config.mjs")).default

const linter = new Linter()

function messagesFor(code: string, filename = "lib/ejemplo.ts"): string[] {
  return linter
    .verify(code, eslintConfig, { filename })
    .filter((message) => message.ruleId === "local/no-utc-today-variable")
    .map((message) => message.message)
}

describe("local/no-utc-today-variable", () => {
  it("marca la fecha de hoy en una variable leída con toISOString().slice", () => {
    const messages = messagesFor(`
      export function hoy() {
        const ahora = new Date()
        return ahora.toISOString().slice(0, 10)
      }
    `)
    expect(messages).toHaveLength(1)
    expect(messages[0]).toContain("ahora")
    expect(messages[0]).toContain("todayInChile()")
  })

  it("marca también split(\"T\")[0] sobre una variable", () => {
    const messages = messagesFor(`
      export function hoy() {
        const d = new Date()
        return d.toISOString().split("T")[0]
      }
    `)
    expect(messages).toHaveLength(1)
  })

  it("marca los accesores y mutadores UTC sobre la variable de hoy", () => {
    const messages = messagesFor(`
      export function corrido(dias: number) {
        const desde = new Date()
        desde.setUTCDate(desde.getUTCDate() - dias)
        return desde
      }
    `)
    // `setUTCDate` y `getUTCDate` son dos lecturas en UTC de la misma variable.
    expect(messages).toHaveLength(2)
  })

  it("no marca una fecha ya normalizada: `new Date(Date.UTC(...))` es aritmética correcta", () => {
    const messages = messagesFor(`
      export function plano(y: number, m: number, d: number) {
        const fecha = new Date(Date.UTC(y, m - 1, d))
        return fecha.toISOString().slice(0, 10)
      }
    `)
    expect(messages).toEqual([])
  })

  it("no marca `new Date(ms)` ni `new Date(iso)`: llevan argumento", () => {
    const messages = messagesFor(`
      export function desdeMs(ms: number, iso: string) {
        const a = new Date(ms)
        const b = new Date(iso)
        return [a.toISOString().slice(0, 10), b.toISOString().slice(0, 10)]
      }
    `)
    expect(messages).toEqual([])
  })

  it("no marca un `new Date()` que nunca se lee en UTC", () => {
    const messages = messagesFor(`
      export function cuando() {
        const inicio = new Date()
        return inicio.getTime()
      }
    `)
    expect(messages).toEqual([])
  })

  it("no marca tests ni scripts, que usan la forma UTC como control", () => {
    const code = `
      export function hoy() {
        const ahora = new Date()
        return ahora.toISOString().slice(0, 10)
      }
    `
    expect(messagesFor(code, "lib/ejemplo.test.ts")).toEqual([])
    expect(messagesFor(code, "scripts/ejemplo.ts")).toEqual([])
  })
})
