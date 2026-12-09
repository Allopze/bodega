/**
 * «Hechos que no cuentan para el programa» (PRG-11 + PRG-19): por qué el
 * sistema no los contó y qué hacer, sin lenguaje del motor.
 *
 * La razón técnica viene ya traducida de `describePdtpRejection`
 * (`lib/services/pdtp/backlog.ts`); aquí se reconoce su forma para devolver
 * un motivo en palabras del oficio y una acción en infinitivo (TB3) con el
 * enlace a donde se corrige.
 */

export type UnaccreditedExplanation = {
  /** Por qué el hecho no cuenta, en una frase. */
  why: string
  /** Acción en infinitivo. */
  action: string
  /** Dónde se corrige; sin enlace cuando la acción es un botón de la propia ficha. */
  href?: string
}

export type UnaccreditedContext = {
  programId: string
  programStatus: string
  canManageProgram: boolean
}

export function explainUnaccreditedFact(reason: string, context: UnaccreditedContext): UnaccreditedExplanation {
  const editable = context.programStatus === "draft"
  const manage = context.canManageProgram

  if (reason.startsWith("La faena no está en la membresía")) {
    return {
      why: "La faena no es parte del programa, así que el hecho quedó registrado pero no cuenta.",
      action: !manage
        ? "Pedir a quien administra el programa que agregue la faena"
        : editable
          ? "Agregar la faena al programa"
          : "Agregar la faena al programa con «Crear revisión v+1»",
      href: manage && editable ? `/prevencion/pdtp/${context.programId}/editar` : undefined,
    }
  }
  if (reason.includes("ya fue cerrado formalmente")) {
    return {
      why: "El año del programa ya está cerrado: el hecho llegó tarde y no cuenta.",
      action: "Revisar el programa del año vigente",
      href: "/prevencion/pdtp/programas",
    }
  }
  if (/^El hecho ocurrió en /.test(reason)) {
    return {
      why: "La fecha del hecho cae en otro año que el del programa.",
      action: "Corregir la fecha del hecho o revisar el programa de ese año",
      href: "/prevencion/pdtp/programas",
    }
  }
  if (/excluidas? de esta faena/.test(reason)) {
    return {
      why: "La actividad está excluida de esta faena y no suma a su cumplimiento.",
      action: "Revisar la aplicabilidad por faena",
      href: "/prevencion/pdtp/aplicabilidad",
    }
  }
  if (/no existen? en el programa vigente/.test(reason)) {
    return {
      why: "La actividad del hecho no existe en el programa.",
      action: manage ? "Revisar las actividades del programa" : "Pedir a quien administra el programa que revise sus actividades",
      href: manage && editable ? `/prevencion/pdtp/${context.programId}/editar` : undefined,
    }
  }
  return {
    why: "Ninguna actividad del programa corresponde a este hecho.",
    action: manage ? "Revisar que el programa incluya la actividad correspondiente" : "Pedir a quien administra el programa que revise sus actividades",
    href: manage && editable ? `/prevencion/pdtp/${context.programId}/editar` : undefined,
  }
}

/** Palabras del motor que no deben llegar a la pantalla del programa. */
export const UNACCREDITED_FORBIDDEN_JARGON = ["motor", "membresía", "acreditar", "acreditan", "acreditarse"]
