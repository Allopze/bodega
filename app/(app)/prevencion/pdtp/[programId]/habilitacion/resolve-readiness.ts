/**
 * Qué puede hacer **este** usuario con **esta** fila de «Problemas», decidido en el servidor.
 *
 * Vivía dentro de `page.tsx`; se separó para poder probarlo sin levantar una sesión ni la base:
 * recibe un `access` mínimo (si tiene un permiso, quién es) y devuelve la forma que la pantalla
 * tiene que pintar (`ReadinessResolution`). El cliente nunca ve permisos ni ids de usuario.
 */

import type { Permission } from "@/modules/permissions"
import type { PdtpCoverageInstrument, PdtpFulfillmentCoverageIssue } from "@/lib/services/prevention-pdtp"
import {
  applicabilityLink,
  instrumentLink,
  linkCenterLink,
  programEditorLink,
  programFixLink,
  rolesLink,
} from "@/lib/prevention/pdtp-readiness-links"
import { pdtpPermissionLabel } from "../pdtp-destination-labels"
import type { ReadinessResolution } from "./resolve-action"

export type ReadinessAccess = {
  can: (permission: Permission) => boolean
  userId: string
}

export type ReadinessContext = {
  programId: string
  canManageProgram: boolean
  programStatus: string
}

/**
 * Quién puede firmar cada instrumento, y quién lo escribió.
 *
 * Tener el permiso de aprobar no basta: los tres módulos exigen que el
 * aprobador sea distinto del autor, con una sola excepción
 * (`prevention:sign_own_work`, concedida sólo a `prevencionista`). Mandar al
 * autor a un botón que su propio servicio le va a rechazar es exactamente el
 * fallo que este rediseño corrige, así que la comparación se hace acá, donde
 * está el id del usuario, y no en el cliente.
 */
export function resolveInstrumentAction(
  instrument: PdtpCoverageInstrument,
  access: ReadinessAccess,
): ReadinessResolution {
  const link = instrumentLink(instrument)
  const signOwnWork = access.can("prevention:sign_own_work")

  if (instrument.kind === "inspection_template") {
    const canApprove = access.can("prevention:inspections:approve")
    const isAuthor = instrument.authorUserId === access.userId
    if (canApprove && !(isAuthor && !signOwnWork)) return { kind: "open", ...link }
    if (access.can("prevention:inspections:manage")) {
      return {
        kind: "request",
        target: { kind: "template", templateId: instrument.id },
        label: isAuthor ? "Pedir que otro la apruebe" : "Solicitar aprobación",
        hint: isAuthor ? "Quien escribe una versión no la aprueba." : undefined,
      }
    }
    return { kind: "blocked", askRoles: ["Jefatura de Prevención"], permissionLabel: pdtpPermissionLabel("prevention:inspections:execute") }
  }

  // Capacitación. No hay nada que aprobar ni que pedirle a un tercero: el
  // catálogo anual es un programa controlado, y lo único que bloquea es que la
  // actividad esté dada de baja. Se manda al control anual, que es donde se ve.
  if (instrument.kind === "training_catalog_item") {
    if (access.can("prevention:training:view")) return { kind: "open", ...link }
    return { kind: "blocked", askRoles: ["Jefatura de Prevención"], permissionLabel: pdtpPermissionLabel("prevention:training:view") }
  }

  // Plan de emergencia. Nunca se ofrece "Aprobar": `approveEmergencyPlan` falla
  // si el plan no está completo, y el detalle ya muestra qué le falta antes de
  // habilitar su propio botón.
  const first = instrument.worksites[0]
  if (access.can("prevention:emergency:approve") || access.can("prevention:emergency:manage")) {
    if (first?.planId && first.createdByUserId === access.userId && !access.can("prevention:emergency:approve")) {
      return { kind: "request", target: { kind: "plan", planId: first.planId }, label: "Pedir que otro lo apruebe" }
    }
    return { kind: "open", ...link }
  }
  return { kind: "blocked", askRoles: ["Jefatura de Prevención"], permissionLabel: pdtpPermissionLabel("prevention:emergency:approve") }
}

/**
 * Si quien mira puede «habilitar» los instrumentos de un submódulo (aprobar una plantilla, publicar
 * un plan, ver el control anual): el mismo permiso con que `resolveInstrumentAction` ofrece el
 * remedio en «Problemas». El Centro lo usa para no ofrecer «Habilitar» a quien no puede, y para no
 * contarlo en «Requiere tu atención». Un submódulo sin remedio propio cae en su permiso de
 * configuración.
 */
export function canEnableInstrumentsIn(
  connectorKey: string,
  configurePermission: Permission,
  access: Pick<ReadinessAccess, "can">,
): boolean {
  switch (connectorKey) {
    case "inspections":
      return access.can("prevention:inspections:approve") || access.can("prevention:inspections:manage")
    case "training":
      return access.can("prevention:training:view")
    case "emergencies":
      return access.can("prevention:emergency:approve") || access.can("prevention:emergency:manage")
    default:
      return access.can(configurePermission)
  }
}

/**
 * La acción de una fila que no se resuelve con un instrumento concreto (o la general de la fila
 * cuando sí tiene alternativas: cada alternativa lleva la suya).
 */
export function resolveGeneralAction(
  issue: PdtpFulfillmentCoverageIssue,
  access: ReadinessAccess,
  context: ReadinessContext,
): ReadinessResolution {
  if (issue.status === "executor_permission_gap") {
    if (access.can("admin:roles")) return { kind: "roles", href: rolesLink().href }
    return {
      kind: "blocked",
      askRoles: issue.executorRoleLabels ?? [],
      permissionLabel: pdtpPermissionLabel(issue.requiredPermission),
    }
  }

  if (issue.status === "decision_required") {
    if (context.canManageProgram) return { kind: "open", ...applicabilityLink() }
    return { kind: "blocked", askRoles: ["quien administra el programa"], permissionLabel: "declarar el padrón por faena" }
  }

  if (issue.status === "segregated_valid") return { kind: "none" }

  // Falta vincular un instrumento. Se resuelve en el Centro, sobre la actividad: los vínculos
  // viven fuera de la huella firmada, así que sirve igual con el programa activo y NO hace falta
  // una revisión v+1. Antes el remedio de «Sin declarar en la faena» mandaba a un ancla del
  // editor que no existía y, con el programa activo, a crear una revisión por nada.
  if (issue.status === "link_required" || issue.status === "config_required") {
    if (context.canManageProgram) return { kind: "open", ...linkCenterLink(context.programId, issue.activityId) }
    return { kind: "blocked", askRoles: ["quien administra el programa"], permissionLabel: "vincular instrumentos a las actividades" }
  }

  // El resto se arregla en el editor del programa, y sólo sobre un borrador:
  // cambiar el catálogo de una versión firmada invalidaría su huella.
  if (context.canManageProgram && context.programStatus === "draft") {
    // Los ejecutores se asignan en «Revisión»; el resto, en la actividad. Sin decir la sección, el
    // enlace caía en «Revisión» y ahí, en verde, decía que no había brechas.
    const link = programEditorLink(context.programId, issue.n, issue.status === "executor_required" ? "revision" : "actividades")
    const needsForm = issue.status === "code_gap" || issue.status === "destination_not_configured" || issue.status === "permission_gap"
    return {
      kind: "open",
      ...link,
      ...(needsForm ? { href: programFixLink(context.programId, issue.n, issue.activityId).href } : {}),
    }
  }
  // Con el programa activo la corrección pasa por una revisión v+1: quien
  // puede administrar el programa la crea desde aquí, no se le dice que se lo
  // pida a sí mismo.
  if (context.canManageProgram && context.programStatus === "active") {
    return {
      kind: "revision",
      programId: context.programId,
      label: issue.status === "executor_required" ? "Crear revisión y asignar ejecutor" : "Crear revisión y corregir",
    }
  }
  return {
    kind: "blocked",
    askRoles: ["quien administra el programa"],
    permissionLabel: "editar el catálogo de actividades",
  }
}
