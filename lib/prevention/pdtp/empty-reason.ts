import { countOf } from "@/lib/utils"

/**
 * PD-2 (A12): por qué el cumplimiento del PDTP marca 0 % o «—».
 *
 * Un programa en borrador, uno esperando una firma, uno activo sin actividades y
 * uno activo sin ejecuciones aprobadas se veían igual en el Inicio: «0 %» o «no
 * tiene avance acreditado». Quien lo mira (Gerencia, la jefa de Prevención) no
 * puede distinguir «nadie ejecuta» de «el programa aún no está activo».
 *
 * Función pura: recibe el estado real del programa y, si falta un paso, qué paso
 * es y quiénes pueden darlo (`holders`, resueltos por el servidor con
 * `listPermissionHolders`, el mismo reparto que los avisos). El texto sale de acá
 * para que el Inicio, la tarjeta y la ficha digan lo mismo.
 */
export type PdtpEmptyReasonCode =
  | "no_program"
  | "draft"
  | "in_review"
  | "rejected"
  | "archived"
  | "no_activities"
  | "pending_approval"
  | "no_executions"

export type PdtpEmptyReasonInput = {
  year: number
  /** El programa que el indicador mide (el activo del año o, sin activo, la última versión). */
  program: { id: string; status: string } | null
  /** Ejecuciones planificadas y aprobadas del indicador anual que se muestra. */
  planned: number
  executed: number
  /** Ejecuciones registradas que esperan aprobación (no cuentan todavía). */
  pendingExecutions: number
  /**
   * Lo que falta para que el programa acredite o para que lo registrado cuente:
   * una frase de acción («el paso «Representante legal (Legal y RRHH)»») y el
   * permiso que lo da (`requiredPermission` del paso de aprobación).
   */
  nextStep: { label: string; requiredPermission: string } | null
  /** Quiénes tienen ese permiso. `null` = no se consultó. */
  holders: {
    names: string[]
    more: number
    permissionDescription: string | null
    /** Hay titulares del permiso que la segregación del paso deja fuera (quien elaboró, quien firmó el paso previo). */
    blockedBySegregation?: boolean
  } | null
  /**
   * Permisos de quien mira. El enlace «Revisar las pendientes» o «Crear el
   * programa» sólo se ofrece a quien puede abrirlo: mandar a Gerencia a una
   * pantalla que responde 403 es peor que no decir nada. Sin esto, sólo se ofrecen
   * destinos de lectura (`prevention:pdtp:view`).
   */
  viewerPermissions?: readonly string[] | null
}

export type PdtpEmptyReason = {
  code: PdtpEmptyReasonCode
  /** Una línea: el estado, sin jerga («Borrador: no acredita ejecuciones»). */
  title: string
  /** Qué falta y quién lo hace. */
  detail: string
  /** Permiso del paso pendiente, cuando lo hay. */
  requiredPermission: string | null
  /** A dónde ir a corregirlo, o `null` si no hay un destino mejor que la pantalla actual. */
  href: string | null
  hrefLabel: string | null
}

/**
 * F103: por qué el panel no tiene ninguna faena que mostrar. «Sin faenas asignadas a tu usuario» valía para uno solo de
 * los tres casos y culpaba a la persona en los otros dos:
 * - `user_without_worksites`: la persona de verdad no tiene faenas autorizadas.
 * - `program_declares_none`: el programa (en borrador, en revisión, rechazado…) aún no declara a qué faenas aplica ni es
 *   corporativo: lo que falta es un paso del programa, no de la persona. El activo sin alcance es otro aviso (alcance no declarado).
 * - `outside_user_scope`: el programa sí declara faenas, pero ninguna es de la persona.
 */
export type PdtpEmptyScopeKind = "user_without_worksites" | "program_declares_none" | "outside_user_scope"

export function pdtpEmptyScopeKind(input: {
  userWorksiteCount: number
  appliesToAllWorksites: boolean
  declaredWorksiteCount: number
}): PdtpEmptyScopeKind {
  if (input.userWorksiteCount === 0) return "user_without_worksites"
  if (!input.appliesToAllWorksites && input.declaredWorksiteCount === 0) return "program_declares_none"
  return "outside_user_scope"
}

function whoClause(input: PdtpEmptyReasonInput): string {
  const { holders } = input
  if (!input.nextStep || !holders) return ""
  if (holders.names.length === 0 && holders.blockedBySegregation) {
    // Coherente con el aviso (PD-3): quien tiene el permiso pero la segregación le impide firmar no cuenta.
    return " Hoy nadie puede dar este paso: quienes tienen el permiso elaboraron el programa o ya firmaron el paso anterior. Asigna el permiso a otra persona (pídelo a TI)."
  }
  if (holders.names.length === 0) {
    const permission = holders.permissionDescription ? ` («${holders.permissionDescription}»)` : ""
    return ` Hoy nadie tiene el permiso${permission}: pídelo a TI.`
  }
  const rest = holders.more > 0 ? ` y ${holders.more} más` : ""
  return ` Lo puede hacer: ${holders.names.join(", ")}${rest}.`
}

/**
 * `null` cuando hay avance acreditado (nada que explicar): sólo se llama a la
 * explicación cuando el indicador está vacío (`planned === 0`) o en cero
 * (`executed === 0`).
 */
export function describePdtpEmptyReason(input: PdtpEmptyReasonInput): PdtpEmptyReason | null {
  const { program, nextStep } = input
  const viewer = new Set(input.viewerPermissions ?? [])
  const reachable = (permission: string) => viewer.has(permission)
  const permission = nextStep?.requiredPermission ?? null
  const programHref = program ? `/prevencion/pdtp/${program.id}` : null

  if (!program) {
    return {
      code: "no_program",
      title: `No hay un programa para ${input.year}`,
      detail: "Sin programa no hay avance que medir.",
      requiredPermission: null,
      href: reachable("prevention:pdtp:program:manage") ? "/prevencion/pdtp/nuevo" : null,
      hrefLabel: reachable("prevention:pdtp:program:manage") ? "Crear el programa" : null,
    }
  }

  const step = nextStep ? `Falta: ${nextStep.label}.` : ""
  const who = whoClause(input)

  switch (program.status) {
    case "draft":
      return {
        code: "draft",
        title: "Borrador: no acredita ejecuciones",
        detail: `${step || "Falta enviarlo a revisión."}${who} Mientras tanto nada de lo que se ejecute cuenta para el cumplimiento.`,
        requiredPermission: permission,
        href: programHref,
        hrefLabel: "Abrir el programa",
      }
    case "in_review":
      return {
        code: "in_review",
        title: "En revisión: aún no acredita ejecuciones",
        detail: `${step || "Falta completar la aprobación."}${who} El programa acredita desde que se activa.`,
        requiredPermission: permission,
        href: programHref,
        hrefLabel: "Ver la aprobación",
      }
    case "rejected":
      return {
        code: "rejected",
        title: "Rechazado: no acredita ejecuciones",
        detail: `${step || "Falta corregirlo y enviarlo de nuevo a revisión."}${who}`,
        requiredPermission: permission,
        href: programHref,
        hrefLabel: "Ver el motivo",
      }
    case "archived":
      return {
        code: "archived",
        title: "Versión archivada: ya no recibe ejecuciones",
        detail: "Abre la versión vigente del programa para ver el avance.",
        requiredPermission: null,
        href: "/prevencion/pdtp/programas",
        hrefLabel: "Ver los programas",
      }
    default:
      break
  }

  // Programa activo (o cerrado): la explicación sale de las cifras.
  if (input.planned === 0) {
    return {
      code: "no_activities",
      title: "Sin actividades con meta en este período",
      detail: "El programa no planifica ejecuciones para esta vista: el porcentaje aparece cuando haya actividades con meta.",
      requiredPermission: null,
      href: "/prevencion/pdtp/actividades",
      hrefLabel: "Ver las actividades",
    }
  }
  if (input.executed > 0) return null

  if (input.pendingExecutions > 0) {
    return {
      code: "pending_approval",
      title: "Hay ejecuciones registradas sin aprobar",
      detail: `${countOf(input.pendingExecutions, "ejecución espera", "ejecuciones esperan")} aprobación y no cuenta${input.pendingExecutions === 1 ? "" : "n"} hasta entonces.${who}`,
      requiredPermission: permission,
      href: reachable("prevention:pdtp:approve") ? "/prevencion/pdtp/aprobaciones" : null,
      hrefLabel: reachable("prevention:pdtp:approve") ? "Revisar las pendientes" : null,
    }
  }
  return {
    code: "no_executions",
    title: "Aún no hay ejecuciones aprobadas",
    detail: `Se planificaron ${countOf(input.planned, "ejecución", "ejecuciones")} y ninguna se ha registrado y aprobado todavía.`,
    requiredPermission: null,
    href: "/prevencion/pdtp/actividades",
    hrefLabel: "Ver las actividades",
  }
}
