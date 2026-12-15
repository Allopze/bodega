/**
 * lib/ppa/badges.ts
 * Labels y variantes de badge para estados/decisiones del PPA.
 */

import type { StateMetaInput } from "@/components/states/state-badge"
import type { EstadoPpa, PpaDecision } from "./types"

type BadgeVariant = StateMetaInput["variant"]

export const ESTADO_PPA_LABELS: Record<EstadoPpa, string> = {
  aprobado_auto: "Aprobado automáticamente",
  detenido:      "Trabajo detenido",
  en_correccion: "En corrección",
  pendiente_verificacion: "Pendiente de verificación",
  autorizado:    "Autorizado",
  rechazado:     "Rechazado",
  cancelado:     "Cancelado",
  cerrado:       "Cerrado",
}

export function estadoPpaLabel(estado: string): string {
  return ESTADO_PPA_LABELS[estado as EstadoPpa] ?? estado
}

/**
 * PPAI-001 (auditoría 2026-09-14), patrón P7: aceptar la verificación **no
 * cambia el estado** —`pendiente_verificacion` sigue igual— y el hito lo marca
 * `verifiedAt`. El siguiente paso, autorizar el reinicio, exige justamente
 * `estado === "pendiente_verificacion" && verifiedAt`.
 *
 * Con una sola etiqueta, dos colas de trabajo distintas y con permisos distintos
 * —`ppa:verify` y `ppa:authorize_restart`— se veían idénticas: quien debe
 * verificar y quien debe autorizar miraban lo mismo. El estado no cambia (eso
 * sería rediseñar la máquina); lo que cambia es que la etiqueta diga en qué
 * tramo está.
 */
export function ppaStageLabel(estado: string, verifiedAt: string | null | undefined): string {
  if (estado === "pendiente_verificacion" && verifiedAt) return "Verificado · pendiente de autorización"
  return estadoPpaLabel(estado)
}

/** Qué acción toca ahora, para que el atajo de la cola lleve al trabajo real. */
export function ppaStageCta(estado: string, verifiedAt: string | null | undefined): string {
  if (estado === "pendiente_verificacion") return verifiedAt ? "Autorizar reinicio" : "Verificar corrección"
  return "Revisar caso PPA"
}

export function estadoPpaBadgeVariant(estado: string): BadgeVariant {
  switch (estado as EstadoPpa) {
    case "aprobado_auto":
    case "autorizado":
      return "success"
    case "detenido":
      return "danger"
    case "en_correccion":
      return "warning"
    case "pendiente_verificacion":
      return "info"
    case "rechazado":
    case "cancelado":
      return "danger"
    case "cerrado":
      return "outline"
    default:
      return "default"
  }
}

/**
 * La acción correctiva de un PPA llega traducida al vocabulario del PPA
 * (`ppaEstado`/`ppaPrioridad`, en `capa-view.ts`): minúsculas sin tilde y sin
 * pensar en una pantalla. La ficha los imprimía tal cual («alta», «en_proceso»);
 * aquí se les pone la palabra que diría quien revisa (PREV-2, F88).
 */
export const PPA_CORRECTIVE_STATUS_LABELS: Record<string, string> = {
  pendiente:  "Pendiente",
  en_proceso: "En proceso",
  // `pending_verification` de la CAPA: los controles ya se declararon y falta quien los verifique.
  completada: "Pendiente de verificación",
  verificada: "Verificada",
  cerrada:    "Cerrada",
}

export function ppaCorrectiveStatusLabel(status: string): string {
  return PPA_CORRECTIVE_STATUS_LABELS[status] ?? status
}

export const PPA_CORRECTIVE_PRIORITY_LABELS: Record<string, string> = {
  alta:  "Alta",
  media: "Media",
  baja:  "Baja",
}

export function ppaCorrectivePriorityLabel(priority: string): string {
  return PPA_CORRECTIVE_PRIORITY_LABELS[priority] ?? priority
}

export const DECISION_PPA_LABELS: Record<PpaDecision, string> = {
  autorizado: "Solicitó implementar controles",
  rechazado:  "Rechazó el inicio",
  correccion: "Solicitó corrección",
}

export function decisionPpaLabel(decision: string | null | undefined): string {
  if (!decision) return "—"
  return DECISION_PPA_LABELS[decision as PpaDecision] ?? decision
}

/** ¿El estado representa un PPA pendiente de acción del responsable? */
export function isPendienteRevision(estado: string): boolean {
  return estado === "detenido"
}

/* ── Vista de cara al trabajador (página pública de resultado) ────────────────
 * El resultado de la auto-evaluación (`resultado`) es inmutable, pero el estado
 * del caso cambia cuando el responsable revisa. La pantalla pública debe reflejar
 * ese estado actual, no el resultado original.
 */
export interface WorkerResultView {
  tone: "success" | "danger" | "warning" | "neutral"
  title: string
  message: string
  /** El trabajo puede iniciar. */
  canStart: boolean
  /** Mostrar los motivos de la detención al trabajador. */
  showReasons: boolean
  /**
   * El caso sigue abierto y todavía puede terminar en «autorizado»: el trabajador
   * debe saber que tiene que volver a esta página para enterarse (F25). Nadie le
   * avisa —el PPA es anónimo y sin cuenta—, así que la página dice cómo.
   */
  awaitsAuthorization: boolean
}

export function workerResultView(estado: string): WorkerResultView {
  switch (estado as EstadoPpa) {
    case "aprobado_auto":
      return {
        tone: "success",
        title: "Puede iniciar el trabajo de forma segura",
        message: "Recuerde mantener los controles durante toda la tarea.",
        canStart: true,
        showReasons: false,
        awaitsAuthorization: false,
      }
    case "autorizado":
      return {
        tone: "success",
        title: "El supervisor autorizó el inicio",
        message: "Puede iniciar el trabajo. Mantenga los controles durante toda la tarea.",
        canStart: true,
        showReasons: false,
        awaitsAuthorization: false,
      }
    case "detenido":
      return {
        tone: "danger",
        title: "Detenga el trabajo",
        message:
          "Comuníquese con su supervisor. El trabajo no debe comenzar hasta que el supervisor revise la situación y autorice el inicio.",
        canStart: false,
        showReasons: true,
        awaitsAuthorization: true,
      }
    case "en_correccion":
      return {
        tone: "warning",
        title: "El supervisor solicitó correcciones",
        // El caso sigue siendo el mismo: el supervisor autoriza sobre este PPA y esta página lo dice. Un PPA nuevo no lo destraba (Oleada 4, 2026-12-14).
        message: "Corrija lo indicado y avise a su supervisor. Cuando lo autoricen, esta misma página dirá que puede empezar.",
        canStart: false,
        showReasons: true,
        awaitsAuthorization: true,
      }
    case "pendiente_verificacion":
      return {
        tone: "warning",
        title: "Corrección pendiente de verificación",
        message: "No inicie el trabajo hasta que un verificador confirme los controles y se autorice el reinicio.",
        canStart: false,
        showReasons: true,
        awaitsAuthorization: true,
      }
    case "rechazado":
      return {
        tone: "danger",
        title: "El supervisor rechazó el inicio",
        message: "No inicie el trabajo. Comuníquese con su supervisor para más información.",
        canStart: false,
        showReasons: true,
        awaitsAuthorization: false,
      }
    case "cancelado":
      return {
        tone: "neutral",
        title: "Tarea cancelada",
        message: "La tarea asociada a este PPA no se ejecutará.",
        canStart: false,
        showReasons: false,
        awaitsAuthorization: false,
      }
    case "cerrado":
      return {
        tone: "neutral",
        title: "Caso cerrado",
        message: "Este PPA fue cerrado. Si necesita iniciar un trabajo, realice un nuevo PPA.",
        canStart: false,
        showReasons: false,
        awaitsAuthorization: false,
      }
    default:
      return {
        tone: "neutral",
        title: estadoPpaLabel(estado),
        message: "",
        canStart: false,
        showReasons: false,
        awaitsAuthorization: false,
      }
  }
}
