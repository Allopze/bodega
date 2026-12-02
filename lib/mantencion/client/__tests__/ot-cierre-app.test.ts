import { describe, expect, it } from "vitest"
import { workOrderOpRequestSchema } from "@/lib/mantencion/contracts"
import { applyOp } from "../ot-model"
import { closureTextErrors, closureTextRequired, reportedFailureMissing } from "../ot-closure"
import { UUID, workOrder } from "./fixtures"

/** Una salida tal como la encola la app: el mismo esquema que el servidor. */
const finishBody = (extra: Record<string, unknown> = {}) => ({
  id: UUID(1), workOrderId: "ot-1", createdAt: "2026-10-29T12:00:00.000Z", deviceId: UUID(900),
  action: "finish", exitAt: "2026-10-29T12:00:00.000Z", note: null, ...extra,
})

const issueOf = (result: ReturnType<typeof workOrderOpRequestSchema.safeParse>, field: string) => {
  if (result.success) return undefined
  return result.error.issues.find((issue) => issue.path[0] === field)?.message
}

describe("contrato de la salida desde la app: diagnóstico y trabajo realizado", () => {
  it("una cola de antes, sin diagnóstico ni trabajo, sigue siendo válida", () => {
    expect(workOrderOpRequestSchema.safeParse(finishBody()).success).toBe(true)
  })

  it("con los dos campos llega como se escribió, recortado de espacios; vacío equivale a no enviarlo", () => {
    const parsed = workOrderOpRequestSchema.parse(finishBody({ diagnosis: "  Manguera rota  ", workPerformed: "Cambio" }))
    expect(parsed).toMatchObject({ diagnosis: "Manguera rota", workPerformed: "Cambio" })
    expect(workOrderOpRequestSchema.safeParse(finishBody({ diagnosis: "", workPerformed: "" })).success).toBe(true)
  })

  it("un diagnóstico de menos de 5 caracteres se rechaza con el mensaje del cierre", () => {
    expect(issueOf(workOrderOpRequestSchema.safeParse(finishBody({ diagnosis: "abc" })), "diagnosis")).toBe("El diagnóstico necesita al menos 5 caracteres.")
    expect(workOrderOpRequestSchema.safeParse(finishBody({ diagnosis: "12345" })).success).toBe(true)
  })

  it("los dos tienen el tope de la base: más de 4.000 caracteres se rechaza", () => {
    expect(workOrderOpRequestSchema.safeParse(finishBody({ diagnosis: "x".repeat(4001) })).success).toBe(false)
    expect(workOrderOpRequestSchema.safeParse(finishBody({ workPerformed: "x".repeat(4001) })).success).toBe(false)
    expect(workOrderOpRequestSchema.safeParse(finishBody({ diagnosis: "x".repeat(4000), workPerformed: "x".repeat(4000) })).success).toBe(true)
  })

  it("una operación con diagnóstico y trabajo sigue el mismo esquema que la de la cola anterior (ningún otro campo cambia)", () => {
    expect(workOrderOpRequestSchema.safeParse(finishBody({ laborHours: 2.5 })).success).toBe(true)
    expect(workOrderOpRequestSchema.safeParse(finishBody({ laborHours: 2.555 })).success).toBe(false)
  })
})

describe("reglas de cierre en el teléfono (las del servidor)", () => {
  it("sólo una correctiva de reglas v1 exige diagnóstico y trabajo; una preventiva, una OT anterior o una predictiva no", () => {
    expect(closureTextRequired({ actionType: "correctiva", closureRulesVersion: 1, repair: true, maintenance: false })).toBe(true)
    // Sin tipo declarado, las casillas dicen «correctiva» (la misma regla que el servidor).
    expect(closureTextRequired({ actionType: null, closureRulesVersion: 1, repair: true, maintenance: false })).toBe(true)
    expect(closureTextRequired({ actionType: "preventiva", closureRulesVersion: 1, repair: false, maintenance: true })).toBe(false)
    expect(closureTextRequired({ actionType: "correctiva", closureRulesVersion: null, repair: true, maintenance: false })).toBe(false)
    expect(closureTextRequired({ actionType: "predictiva", closureRulesVersion: 1, repair: true, maintenance: false })).toBe(false)
    // Un catálogo anterior no trae los campos: se trata como sin reglas.
    expect(closureTextRequired({ repair: true, maintenance: false })).toBe(false)
  })

  it("con el campo obligatorio, faltan los dos; escritos, no falta nada", () => {
    expect(closureTextErrors({ diagnosis: "", workPerformed: "", required: true })).toEqual({
      diagnosis: "Falta el diagnóstico de la falla: escribe al menos 5 caracteres.",
      workPerformed: "Falta el trabajo realizado.",
    })
    expect(closureTextErrors({ diagnosis: "Manguera rota", workPerformed: "Cambio", required: true })).toEqual({})
    expect(closureTextErrors({ diagnosis: "abc", workPerformed: "Cambio", required: true })).toEqual({
      diagnosis: "Falta el diagnóstico de la falla: escribe al menos 5 caracteres.",
    })
  })

  it("sin el campo obligatorio, vacíos no pasan nada; un diagnóstico escrito con menos del mínimo sí", () => {
    expect(closureTextErrors({ diagnosis: "", workPerformed: "", required: false })).toEqual({})
    expect(closureTextErrors({ diagnosis: "  ", workPerformed: "", required: false })).toEqual({})
    expect(closureTextErrors({ diagnosis: "ok", workPerformed: "", required: false })).toEqual({ diagnosis: "El diagnóstico necesita al menos 5 caracteres." })
  })

  it("la falla reportada se avisa si falta o es muy corta", () => {
    expect(reportedFailureMissing({ repairDescription: null })).toBe(true)
    expect(reportedFailureMissing({ repairDescription: "  fuga " })).toBe(true)
    expect(reportedFailureMissing({ repairDescription: "Fuga de aceite" })).toBe(false)
  })
})

describe("vista optimista de la salida pendiente", () => {
  const context = { userId: "u-1", userName: "Javier Roa", workshops: [] }

  it("una salida con diagnóstico y trabajo los deja a la vista antes de enviarse", () => {
    const ot = workOrder({ status: "en_ejecucion" })
    const next = applyOp(ot, workOrderOpRequestSchema.parse(finishBody({ diagnosis: "Manguera rota", workPerformed: "Cambio" })), context)
    expect(next).toMatchObject({ status: "trabajo_terminado", diagnosis: "Manguera rota", workPerformed: "Cambio" })
  })

  it("una salida de una cola anterior no borra lo que la OT ya tenía", () => {
    const ot = workOrder({ status: "en_ejecucion", diagnosis: "Fuga en el retén", workPerformed: null })
    const next = applyOp(ot, workOrderOpRequestSchema.parse(finishBody()), context)
    expect(next).toMatchObject({ status: "trabajo_terminado", diagnosis: "Fuga en el retén", workPerformed: null })
  })

  it("una salida sobre una OT que ya no está en ejecución no cambia nada", () => {
    const ot = workOrder({ status: "asignada" })
    expect(applyOp(ot, workOrderOpRequestSchema.parse(finishBody({ diagnosis: "Manguera rota" })), context)).toBe(ot)
  })
})
