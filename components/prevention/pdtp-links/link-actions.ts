/**
 * components/prevention/pdtp-links/link-actions.ts
 *
 * Qué se le ofrece a la persona sobre una actividad según su estado. Es puro: lo comparten el
 * panel de la actividad y la fila del Centro de vinculaciones, así que una actividad dice lo
 * mismo en los dos sitios.
 *
 * UNA acción principal por actividad (TB3: la que resuelve lo que la fila señala); el resto va
 * en el menú de la fila. Qué acciones existen para esta persona lo decide el servidor, que ya
 * trae `nextAction` resuelto con sus permisos: aquí sólo se traduce a rótulo y destino.
 */

import {
  PDTP_LINK_STATE_RANK,
  type PdtpActivityLinkOverview,
  type PdtpLinkStateEntry,
} from "@/lib/services/pdtp/instrument-links-contract"
import { askRolesText, lowerKind } from "./labels"

export type PdtpPrimaryAction =
  /** Abre el panel o el diálogo de vincular. `worksiteId` es la faena que la fila señalaba. */
  | { kind: "link"; label: string; worksiteId: string | null }
  /** Lleva a la pantalla del instrumento, donde se aprueba o se publica. */
  | { kind: "enable"; label: string; href: string | null }
  /** Hay algo mal configurado: se corrige en el panel de la actividad. */
  | { kind: "fix"; label: string; message: string }
  /** La actividad se acredita con una constancia: va a registrarla. */
  | { kind: "manual"; label: string; href: string }
  /** La persona no puede hacerlo ella: se dice a quién pedírselo (sin botón). */
  | { kind: "request"; text: string }

/** La entrada de `byWorksite` que manda el estado agregado: la peor, y la primera si empatan. */
export function worstEntry(overview: Pick<PdtpActivityLinkOverview, "byWorksite" | "state">): PdtpLinkStateEntry | null {
  const sorted = [...overview.byWorksite].sort((a, b) => PDTP_LINK_STATE_RANK[a.state] - PDTP_LINK_STATE_RANK[b.state])
  return sorted.find((entry) => entry.state === overview.state) ?? sorted[0] ?? null
}

export function primaryActionOf(overview: PdtpActivityLinkOverview): PdtpPrimaryAction | null {
  const entry = worstEntry(overview)
  const next = entry?.nextAction ?? null

  if (next?.kind === "request") return { kind: "request", text: askRolesText(next.roleLabels) }
  if (next?.kind === "link") return { kind: "link", label: `Vincular ${lowerKind(next.kindLabel)}`, worksiteId: entry?.worksiteId ?? null }
  if (next?.kind === "enable") return { kind: "enable", label: "Habilitar", href: next.instrument.href }
  if (next?.kind === "fix") return { kind: "fix", label: "Corregir", message: next.message }
  if (next?.kind === "manual") return { kind: "manual", label: "Registrar constancia", href: next.href }

  // Sin `nextAction` del servidor se deduce del estado.
  switch (overview.state) {
    case "pending_link":
      return { kind: "link", label: "Vincular", worksiteId: entry?.worksiteId ?? null }
    case "pending_enablement":
      return { kind: "enable", label: "Habilitar", href: overview.links[0]?.instrument.href ?? null }
    case "invalid":
      return { kind: "fix", label: "Corregir", message: overview.reason }
    default:
      return null
  }
}

/**
 * Si la actividad pide algo a quien mira: lo que cuenta «Requiere tu atención» (TB5). Es la misma
 * condición que muestra una acción en la fila (TB3): una actividad pendiente cuya única salida es
 * «pídeselo a …» no es trabajo de esta persona, así que no cuenta.
 *
 * `canLink` dice si quien mira puede vincular en el submódulo de la actividad. Es lo que decide el
 * servidor al resolver `nextAction`, pero el servidor del Centro la resuelve con los permisos de
 * lectura: una persona que sólo ve el programa recibía «Vincular» como acción y la fila contaba,
 * aunque la pantalla le diga «Pídeselo a …». Vincular y corregir exigen `canLink`; habilitar lleva
 * a la pantalla del instrumento, donde el permiso lo juzga ese módulo.
 */
export function needsAttention(overview: PdtpActivityLinkOverview, options: { canLink?: boolean } = {}): boolean {
  const pending = overview.state === "invalid" || overview.state === "pending_link" || overview.state === "pending_enablement"
  if (!pending) return false
  const action = primaryActionOf(overview)
  if (!action || action.kind === "request") return false
  if ((action.kind === "link" || action.kind === "fix") && options.canLink === false) return false
  return true
}
