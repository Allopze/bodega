import { describe, expect, it, beforeAll } from "vitest"
import { z } from "zod"
import { configureZodLocale, REQUIRED_FIELD_MESSAGE } from "@/lib/validation/zod-locale"

function firstMessage(schema: z.ZodType, input: unknown): string | undefined {
  const result = schema.safeParse(input)
  return result.success ? undefined : result.error.issues[0]?.message
}

describe("configureZodLocale", () => {
  beforeAll(() => configureZodLocale())

  it("un campo obligatorio que no llegó dice «Completa este campo», no el tipo esperado", () => {
    const schema = z.object({ plate: z.string(), worksiteId: z.string() })
    const result = schema.safeParse({})
    expect(result.success).toBe(false)
    expect(result.error?.issues.map((issue) => issue.message)).toEqual([REQUIRED_FIELD_MESSAGE, REQUIRED_FIELD_MESSAGE])
  })

  it("un texto vacío contra min(1) también es un campo vacío", () => {
    expect(firstMessage(z.string().min(1), "")).toBe(REQUIRED_FIELD_MESSAGE)
    expect(firstMessage(z.string().trim().min(1), "   ")).toBe(REQUIRED_FIELD_MESSAGE)
  })

  it("los demás errores siguen saliendo del locale en español", () => {
    expect(firstMessage(z.string().min(3), "ab")).toMatch(/^Demasiado pequeño/)
    expect(firstMessage(z.string(), 12)).toMatch(/^Entrada inválida: se esperaba texto/)
  })

  it("el mensaje propio del esquema gana", () => {
    expect(firstMessage(z.string().min(1, "Ingresa la patente"), "")).toBe("Ingresa la patente")
    expect(firstMessage(z.string({ error: "Elige una faena" }), undefined)).toBe("Elige una faena")
  })
})
