import { describe, it, expect } from "vitest"
import { workerResultView } from "@/lib/ppa/badges"

describe("workerResultView", () => {
  it("permite iniciar cuando fue aprobado automáticamente", () => {
    const v = workerResultView("aprobado_auto")
    expect(v.canStart).toBe(true)
    expect(v.tone).toBe("success")
    expect(v.showReasons).toBe(false)
  })

  it("permite iniciar cuando el responsable autorizó", () => {
    const v = workerResultView("autorizado")
    expect(v.canStart).toBe(true)
    expect(v.tone).toBe("success")
  })

  it("detiene y muestra motivos cuando está detenido", () => {
    const v = workerResultView("detenido")
    expect(v.canStart).toBe(false)
    expect(v.tone).toBe("danger")
    expect(v.showReasons).toBe(true)
    expect(v.title.toLowerCase()).toContain("detenga")
  })

  it("refleja la solicitud de corrección del responsable", () => {
    const v = workerResultView("en_correccion")
    expect(v.canStart).toBe(false)
    expect(v.tone).toBe("warning")
  })

  it("refleja el rechazo del responsable", () => {
    const v = workerResultView("rechazado")
    expect(v.canStart).toBe(false)
    expect(v.tone).toBe("danger")
  })

  it("muestra el caso cerrado en tono neutral", () => {
    const v = workerResultView("cerrado")
    expect(v.canStart).toBe(false)
    expect(v.tone).toBe("neutral")
    expect(v.showReasons).toBe(false)
  })
})

/**
 * F25: sólo los estados en que el caso sigue abierto y puede terminar en «autorizado» le piden al trabajador
 * que guarde la página; los que ya se resolvieron (o ya pueden empezar) no.
 */
describe("workerResultView: quién debe volver a esta página", () => {
  it("detenido, en corrección y pendiente de verificación esperan la autorización", () => {
    for (const estado of ["detenido", "en_correccion", "pendiente_verificacion"]) {
      expect(workerResultView(estado).awaitsAuthorization, estado).toBe(true)
    }
  })

  it("los demás no la esperan: ya puede empezar, ya se resolvió o es un estado desconocido", () => {
    for (const estado of ["aprobado_auto", "autorizado", "rechazado", "cancelado", "cerrado", "estado_nuevo"]) {
      expect(workerResultView(estado).awaitsAuthorization, estado).toBe(false)
    }
  })

  it("lo que espera autorización nunca dice que se puede empezar", () => {
    for (const estado of ["detenido", "en_correccion", "pendiente_verificacion", "autorizado", "aprobado_auto", "rechazado", "cancelado", "cerrado"]) {
      const view = workerResultView(estado)
      if (view.awaitsAuthorization) expect(view.canStart, estado).toBe(false)
    }
  })
})
