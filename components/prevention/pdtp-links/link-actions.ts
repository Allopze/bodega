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
 * El servidor del Centro resuelve `nextAction` con los permisos de lectura: una persona que sólo ve
 * el programa recibía «Vincular», «Corregir» o «Habilitar» como acción y la fila contaba, aunque no
 * pudiera resolverla. `options` trae lo que sí puede (`PdtpActionPermissions`).
 */
export function needsAttention(overview: PdtpActivityLinkOverview, options: PdtpActionPermissions = {}): boolean {
  const pending = overview.state === "invalid" || overview.state === "pending_link" || overview.state === "pending_enablement"
  if (!pending) return false
  const action = primaryActionOf(overview)
  if (!action) return false
  return canTakeAction(action, options)
}

/**
 * Lo que quien mira puede hacer. Cada campo ausente se asume que sí (el servidor sigue siendo quien
 * rechaza); sólo un `false` explícito esconde la acción.
 *
 * - `canLink`: vincular en el submódulo de la actividad (programa + permiso del destino).
 * - `canFix`: corregir la configuración de la actividad (administrar el programa).
 * - `canEnable`: habilitar el instrumento: el permiso del módulo del instrumento, el mismo con que
 *   «Problemas» ofrece su remedio.
 * - `canRecordManual`: registrar la constancia: programa activo y los permisos de Constancias.
 */
export type PdtpActionPermissions = { canLink?: boolean; canFix?: boolean; canEnable?: boolean; canRecordManual?: boolean }

/**
 * Si la persona puede resolver esta acción. Una que no puede no se ofrece como botón (queda el
 * estado, el motivo y «Pídeselo a …») ni cuenta en «Requiere tu atención»: antes se ofrecía y abría
 * un panel de sólo lectura.
 */
export function canTakeAction(action: PdtpPrimaryAction, permissions: PdtpActionPermissions = {}): boolean {
  switch (action.kind) {
    case "request": return false
    case "link": return permissions.canLink !== false
    case "fix": return permissions.canFix !== false
    case "enable": return permissions.canEnable !== false
    case "manual": return permissions.canRecordManual !== false
  }
}
