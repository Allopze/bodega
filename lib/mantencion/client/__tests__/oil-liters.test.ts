import { describe, expect, it } from "vitest"
import type { AppHistoryRecord } from "../../contracts"
import { frequentLiters, litersText } from "../oil-liters"

/** Sólo cuentan los cambios de aceite: el resto del registro no importa para sugerir litros. */
const record = (...changes: Array<{ component: string; liters: number | null }>): AppHistoryRecord => ({ oilChanges: changes }) as unknown as AppHistoryRecord

describe("frequentLiters (F62)", () => {
  it("devuelve los litros que el equipo ya puso en ese componente, los más repetidos primero", () => {
    const history = [
      record({ component: "Motor", liters: 38 }),
      record({ component: "Motor", liters: 40 }, { component: "Hidráulico", liters: 200 }),
      record({ component: "Motor", liters: 40 }),
    ]
    expect(frequentLiters(history, "Motor")).toEqual([40, 38])
    expect(frequentLiters(history, "Hidráulico")).toEqual([200])
  })

  it("a igual cantidad de veces, el más reciente (el historial viene del más reciente al más antiguo)", () => {
    expect(frequentLiters([record({ component: "Motor", liters: 36 }), record({ component: "Motor", liters: 40 })], "Motor")).toEqual([36, 40])
  })

  it("compara el componente sin tildes ni mayúsculas y se queda con tres a lo más", () => {
    const history = [10, 20, 30, 40].map((liters) => record({ component: "TRANSMISIÓN", liters }))
    expect(frequentLiters(history, "Transmisión")).toEqual([10, 20, 30])
    expect(frequentLiters(history, "Transmision", 2)).toEqual([10, 20])
  })

  it("no inventa nada: sin historial, sin litros anotados (registros antiguos) o de otro componente no sugiere", () => {
    expect(frequentLiters(null, "Motor")).toEqual([])
    expect(frequentLiters(undefined, "Motor")).toEqual([])
    expect(frequentLiters([], "Motor")).toEqual([])
    expect(frequentLiters([record({ component: "Motor", liters: null }), record({ component: "Motor", liters: 0 })], "Motor")).toEqual([])
    expect(frequentLiters([record({ component: "Corona", liters: 12 })], "Motor")).toEqual([])
    // Un registro de antes del campo (`oilChanges` ausente) tampoco rompe.
    expect(frequentLiters([{} as AppHistoryRecord], "Motor")).toEqual([])
  })

  it("el texto del campo usa coma decimal", () => {
    expect(litersText(40)).toBe("40")
    expect(litersText(37.5)).toBe("37,5")
  })
})
