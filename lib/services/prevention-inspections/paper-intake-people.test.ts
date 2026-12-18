/**
 * A quién de la lista corresponde un nombre escrito a mano. Los nombres son inventados; los errores de
 * lectura imitan los de las 56 páginas medidas con Claude (2026-12-16): la inicial del segundo apellido
 * cambiada, un apellido mal leído, el nombre de pila mal leído y un nombre que no es de nadie.
 */
import { describe, expect, it } from "vitest"
import { keysForNames, matchPerson, nameDistance, nameTokens, orderPeople } from "./paper-intake-people"
import type { IntakePerson } from "./paper-intake-types"

const person = (key: string, name: string, over: Partial<IntakePerson> = {}): IntakePerson =>
  ({ key, name, hint: null, inWorksite: true, hasAccount: false, operatesEquipment: false, ...over })

const PEOPLE: IntakePerson[] = [
  person("w:raul", "Raúl Ignacio Fuenzalida Toro"),
  person("w:raquel", "Raquel Fuentes Mora"),
  person("w:tomas", "Tomás Bravo Silva"),
  person("w:teresa", "Teresa Bravo Lagos"),
  person("w:ivan", "Iván Cáceres Opazo"),
  person("u:jefa", "Daniela Ortiz", { hint: "Cuenta de la plataforma", hasAccount: true }),
  person("w:otro", "Hernán Cáceres Pino", { inWorksite: false, hint: "Operador · Otra faena" }),
]

const keyOf = (written: string, level: "probable" | "strict") => matchPerson(written, PEOPLE, level)?.key ?? null

describe("nameTokens y nameDistance", () => {
  it("compara sin tildes, puntuación ni partículas", () => {
    expect(nameTokens("Raúl de la Fuenzalida T.")).toEqual(["raul", "fuenzalida", "t"])
    expect(nameDistance("Raul Fuenzalida T.", "Raúl Ignacio Fuenzalida Toro")).toBe(0.1)
  })

  it("una palabra de la persona que el papel no trae casi no cuenta; una inicial vale por su palabra", () => {
    expect(nameDistance("Tomás Bravo", "Tomás Bravo Silva")).toBe(0.1)
    expect(nameDistance("T. Bravo S.", "Tomás Bravo Silva")).toBe(0)
    // Una inicial que no calza cuenta menos que una letra: es lo que más llega cambiado.
    expect(nameDistance("Tomás Bravo P.", "Tomás Bravo Silva")).toBe(0.6)
    // Una inicial escrita que la cuenta no tiene (la cuenta sólo dice nombre y apellido).
    expect(nameDistance("Daniela Ortiz M.", "Daniela Ortiz")).toBe(0.5)
  })

  it("en el orden del papel, nombre primero: el nombre de pila no se empareja con un apellido", () => {
    // Con el orden dado vuelta, «Ivo» calzaba con «Pino» (segundo apellido de otro) y empataba.
    expect(nameDistance("Ivo Cáceres O.", "Hernán Cáceres Pino")).toBeGreaterThan(nameDistance("Ivo Cáceres O.", "Iván Cáceres Opazo") + 1.5)
    expect(nameDistance("...", "Tomás Bravo Silva")).toBe(Infinity)
  })
})

describe("matchPerson", () => {
  it("propone a la persona aunque el apellido llegue mal leído, si le gana clara a las demás", () => {
    expect(keyOf("Raul Fuensalda T.", "probable")).toBe("w:raul")
    expect(keyOf("Ivan Casares", "probable")).toBe("w:ivan")
    // El nombre de pila mal leído con el apellido bien: igual es él.
    expect(keyOf("Ivo Cáceres O.", "probable")).toBe("w:ivan")
  })

  it("no propone a nadie si dos se parecen igual o si nadie se parece", () => {
    // «T. Bravo» puede ser Tomás o Teresa.
    expect(keyOf("T. Bravo", "probable")).toBeNull()
    expect(keyOf("Gabriela Montes", "probable")).toBeNull()
    expect(keyOf("", "probable")).toBeNull()
    expect(keyOf(null as unknown as string, "probable")).toBeNull()
  })

  it("dos personas con el mismo nombre empatan: elige una persona mirando el cargo", () => {
    const twins = [...PEOPLE, person("w:tomas-2", "Tomás Bravo Silva", { hint: "Mecánico" })]
    expect(matchPerson("Tomás Bravo S.", twins, "probable")).toBeNull()
  })

  it("para registrar sin nadie exige casi exacto, de la faena y sin otra parecida", () => {
    expect(keyOf("Raul Fuenzalida T.", "strict")).toBe("w:raul")
    expect(keyOf("Tomás Bravo S.", "strict")).toBe("w:tomas")
    // La inicial del segundo apellido cambiada sigue siendo la misma persona sin dudas.
    expect(keyOf("Tomás Bravo P.", "strict")).toBe("w:tomas")
    // Una letra cambiada en el apellido sí; dos ya no: alcanza para proponer, no para registrar solo.
    expect(keyOf("Ivan Caseres", "strict")).toBe("w:ivan")
    expect(keyOf("Ivan Casares", "strict")).toBeNull()
    // De otra faena: se propone, pero no se registra sin una persona.
    expect(keyOf("Hernán Cáceres", "probable")).toBe("w:otro")
    expect(keyOf("Hernán Cáceres", "strict")).toBeNull()
  })

  it("las iniciales del nombre de pila cuentan: «J.R. Molina» no empata con otro Molina de segundo apellido", () => {
    const crew = [
      person("w:jr", "Jorge Ramón Molina Parra"),
      person("w:ga", "Gonzalo Andrés Vera Molina"),
      person("w:pe", "Pablo Esteban Vera Molina"),
    ]
    expect(matchPerson("J.R. Molina", crew, "probable")?.key).toBe("w:jr")
    // Saltarse una inicial antes del apellido cuesta una letra; la del final, media.
    expect(nameDistance("J.R. Molina", "Gonzalo Andrés Vera Molina")).toBe(2.1)
    expect(nameDistance("Daniela Ortiz M.", "Daniela Ortiz")).toBe(0.5)
  })

  it("alguien de otra faena no le quita la propuesta a uno de la faena que se parece claramente", () => {
    // El apellido llega mal leído y el homónimo de pila de otra faena queda cerca en letras.
    const crew = [
      person("w:barra", "Mauricio Elías Barrientos Soto"),
      person("w:otro-mauricio", "Rodrigo Mauricio Lemus Rojas", { inWorksite: false }),
    ]
    expect(matchPerson("Mauricio Bustos S.", crew, "probable")?.key).toBe("w:barra")
    // Pero no se registra solo: el apellido no calza.
    expect(matchPerson("Mauricio Bustos S.", crew, "strict")).toBeNull()
    // Uno de otra faena que calza claramente se sigue proponiendo.
    expect(matchPerson("Rodrigo Lemus R.", crew, "probable")?.key).toBe("w:otro-mauricio")
  })

  it("toda coincidencia estricta es también la propuesta", () => {
    for (const written of ["Raul Fuenzalida T.", "Tomás Bravo S.", "Tomás Bravo P.", "Teresa Bravo", "Daniela Ortiz"]) {
      const strict = keyOf(written, "strict")
      if (strict) expect(keyOf(written, "probable")).toBe(strict)
    }
  })
})

describe("keysForNames y orderPeople", () => {
  it("los nombres del historial se vuelven personas de la lista, sin repetir", () => {
    expect(keysForNames(["Tomás Bravo", "Tomás Bravo S.", "Nadie Conocido", "Daniela Ortiz"], PEOPLE)).toEqual(["w:tomas", "u:jefa"])
  })

  it("con algo escrito, lo más parecido primero; después las preferidas, la faena y las otras faenas", () => {
    const order = orderPeople(PEOPLE, { written: "Ivan Casares", preferredKeys: ["w:tomas"] }).map((entry) => entry.key)
    expect(order[0]).toBe("w:ivan")
    expect(order.indexOf("w:tomas")).toBeLessThan(order.indexOf("w:raquel"))
    expect(new Set(order).size).toBe(PEOPLE.length)
    // Sin parecido con lo escrito ni preferencia, la otra faena va al final.
    expect(orderPeople(PEOPLE, { written: "Raquel Fuentes" }).map((entry) => entry.key).at(-1)).toBe("w:otro")
  })

  it("sin nada escrito: las preferidas en su orden, la faena en orden alfabético y al final las otras faenas", () => {
    expect(orderPeople(PEOPLE, { preferredKeys: ["w:teresa", "w:ivan"] }).map((entry) => entry.key))
      .toEqual(["w:teresa", "w:ivan", "u:jefa", "w:raquel", "w:raul", "w:tomas", "w:otro"])
  })

  it("`exclude` saca a alguien de los primeros lugares pero lo deja en la lista", () => {
    const order = orderPeople(PEOPLE, { preferredKeys: ["w:tomas", "w:teresa"], exclude: ["w:tomas"] }).map((entry) => entry.key)
    expect(order[0]).toBe("w:teresa")
    expect(order).toContain("w:tomas")
  })

  it("dentro de la faena, `prefer` sube a quienes operan equipos (cuentas al final) o a las cuentas", () => {
    const crew = [
      person("u:bodega", "Ana Bodega", { hasAccount: true }),
      person("w:mecanico", "Bruno Mecánico"),
      person("w:operadora", "Zoe Operadora", { operatesEquipment: true }),
      person("w:otra", "Carla Otra Faena", { operatesEquipment: true, inWorksite: false }),
    ]
    expect(orderPeople(crew, { prefer: "operators" }).map((entry) => entry.key)).toEqual(["w:operadora", "w:mecanico", "u:bodega", "w:otra"])
    expect(orderPeople(crew, { prefer: "accounts" }).map((entry) => entry.key)).toEqual(["u:bodega", "w:mecanico", "w:operadora", "w:otra"])
    expect(orderPeople(crew).map((entry) => entry.key)).toEqual(["u:bodega", "w:mecanico", "w:operadora", "w:otra"])
  })
})
