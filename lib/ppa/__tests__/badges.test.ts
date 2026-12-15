import { describe, it, expect } from "vitest"
import {
  ppaCorrectivePriorityLabel,
  ppaCorrectiveStatusLabel,
  workerResultView,
} from "@/lib/ppa/badges"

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

  it("en corrección no manda a repetir el PPA: el supervisor autoriza sobre el mismo caso y esta página lo dirá", () => {
    const v = workerResultView("en_correccion")
    expect(v.message).toBe("Corrija lo indicado y avise a su supervisor. Cuando lo autoricen, esta misma página dirá que puede empezar.")
    expect(v.message).not.toMatch(/vuelva a realizar|nuevo PPA|otro PPA/i)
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

/**
 * F88: la ficha imprimía los valores internos de la acción correctiva («alta», «en_proceso»). Las listas son las
 * palabras que produce `ppaEstado`/`ppaPrioridad` (`lib/services/ppa-module/capa-view.ts`, que no se importa aquí
 * porque abre la base): si una cambia allá, este test es el que avisa que la ficha volvería a mostrarla cruda.
 */
describe("etiquetas de la acción correctiva del PPA", () => {
  it("cada estado y prioridad que produce la traducción de la CAPA tiene etiqueta en español", () => {
    for (const status of ["pendiente", "en_proceso", "completada", "verificada", "cerrada"]) {
      expect(ppaCorrectiveStatusLabel(status), status).not.toBe(status)
    }
    for (const priority of ["alta", "media", "baja"]) {
      expect(ppaCorrectivePriorityLabel(priority), priority).not.toBe(priority)
    }
  })

  it("usa mayúscula inicial, sin guiones bajos", () => {
    expect(ppaCorrectivePriorityLabel("alta")).toBe("Alta")
    expect(ppaCorrectiveStatusLabel("en_proceso")).toBe("En proceso")
    expect(ppaCorrectiveStatusLabel("completada")).toBe("Pendiente de verificación")
  })

  it("un valor que no conoce se muestra tal cual, sin esconderlo", () => {
    expect(ppaCorrectiveStatusLabel("otro")).toBe("otro")
    expect(ppaCorrectivePriorityLabel("otra")).toBe("otra")
  })
})
