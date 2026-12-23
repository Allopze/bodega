/**
 * lib/services/pdtp/link-requirement.ts
 *
 * Lo que la compuerta de cobertura (`assertPdtpFulfillmentCoverage`) necesita
 * saber de «¿cómo se acredita?» de una actividad configurada:
 *
 * - `instrument` sin vínculo abierto que cubra alguna faena donde aplica →
 *   `link_required`: pendiente de vinculación. NO bloquea el ciclo de vida
 *   (igual que `config_required` e `instrument_required`): el instrumento es un
 *   registro de otro submódulo y se elige después de firmar, sin invalidar la
 *   huella (los vínculos no entran a ella).
 * - `native_event` con un evento que el destino no ofrece (o que dejó de
 *   ofrecer) → `destination_not_configured`: la actividad apunta a un hecho que
 *   nunca va a ocurrir, y eso sí se corrige dentro del programa.
 *
 * El módulo separa lectura (`loadOpenInstrumentLinkCoverage`) de decisión
 * (`pdtpAccreditationIssueForActivity`, pura) para probar la regla sin base de
 * datos y para no crecer la sección compartida de `fulfillment.ts`.
 */

import { and, eq, inArray, isNull } from "drizzle-orm"
import type { DB, Tx } from "@/db"
import { pdtpAccreditationBindings, pdtpActivityInstrumentLinks } from "@/db/schema"
import { getPdtpExecutionConnector } from "./connectors"
import { isValidPdtpCompletionEventKey, pdtpInstrumentKindsPhrase } from "./activity-config-rules"
import type { PdtpAccreditationMode } from "./instrument-links-contract"

type QueryClient = DB | Tx

/** Dónde tiene vínculo abierto cada actividad: todas las faenas o una lista. */
export type PdtpOpenLinkCoverage = Map<string, { allWorksites: boolean; worksiteIds: Set<string> }>

/**
 * Vínculos abiertos (sin cierre) de compatibilidades vigentes. Un vínculo cuya
 * compatibilidad se desactivó no acredita nada, así que no cuenta como cubierto.
 */
export async function loadOpenInstrumentLinkCoverage(client: QueryClient, activityIds: string[]): Promise<PdtpOpenLinkCoverage> {
  const coverage: PdtpOpenLinkCoverage = new Map()
  if (activityIds.length === 0) return coverage
  const rows = await client.select({
    activityId: pdtpActivityInstrumentLinks.activityId,
    worksiteId: pdtpActivityInstrumentLinks.worksiteId,
  }).from(pdtpActivityInstrumentLinks)
    .innerJoin(pdtpAccreditationBindings, eq(pdtpAccreditationBindings.id, pdtpActivityInstrumentLinks.bindingId))
    .where(and(
      inArray(pdtpActivityInstrumentLinks.activityId, activityIds),
      isNull(pdtpActivityInstrumentLinks.validUntil),
      eq(pdtpAccreditationBindings.isActive, true),
    ))
  for (const row of rows) {
    const entry = coverage.get(row.activityId) ?? { allWorksites: false, worksiteIds: new Set<string>() }
    if (row.worksiteId === null) entry.allWorksites = true
    else entry.worksiteIds.add(row.worksiteId)
    coverage.set(row.activityId, entry)
  }
  return coverage
}

export type PdtpAccreditationConfigIssue = {
  status: "link_required" | "destination_not_configured"
  reason: string
  destinationModule: string
  requiredPermission: string
}

/**
 * El problema de acreditación de UNA actividad configurada, o `null`. Se evalúa
 * aparte del resto de la compuerta a propósito: la compuerta empuja este
 * problema ADEMÁS de los demás (responsable, ejecutor, permiso), nunca en lugar
 * de ellos, porque arreglar uno no arregla el otro.
 */
export function pdtpAccreditationIssueForActivity(input: {
  accreditationMode: string | null
  completionEventKey: string | null
  destinationConnectorKey: string
  /** Faenas del programa donde la actividad aplica (ya sin exclusiones ni alcance ajeno). */
  applicableWorksiteIds: readonly string[]
  openLinks: { allWorksites: boolean; worksiteIds: ReadonlySet<string> } | undefined
  worksiteNameById: ReadonlyMap<string, string>
}): PdtpAccreditationConfigIssue | null {
  const connector = getPdtpExecutionConnector(input.destinationConnectorKey)
  // Un conector que ya no existe lo reporta el resto de la compuerta.
  if (!connector) return null
  const mode = input.accreditationMode as PdtpAccreditationMode | null

  if (mode === "native_event") {
    if (isValidPdtpCompletionEventKey(connector.key, input.completionEventKey)) return null
    return {
      status: "destination_not_configured",
      reason: `El evento del sistema elegido no está disponible en ${connector.label}. Elige otro en el editor del programa.`,
      destinationModule: connector.label,
      requiredPermission: connector.configurePermission,
    }
  }

  if (mode !== "instrument") return null

  if (connector.instrumentKinds.length === 0) {
    return {
      status: "destination_not_configured",
      reason: `${connector.label} no tiene instrumentos que vincular. Elige un evento del sistema o una constancia en el editor del programa.`,
      destinationModule: connector.label,
      requiredPermission: connector.configurePermission,
    }
  }

  if (input.applicableWorksiteIds.length === 0) return null
  const covered = input.openLinks
  const missing = covered?.allWorksites
    ? []
    : input.applicableWorksiteIds.filter((id) => !covered?.worksiteIds.has(id))
  if (missing.length === 0) return null

  const phrase = pdtpInstrumentKindsPhrase(connector)
  const partial = missing.length < input.applicableWorksiteIds.length
  const where = partial ? ` en ${missing.map((id) => input.worksiteNameById.get(id) ?? id).join(", ")}` : ""
  return {
    status: "link_required",
    reason: `Pendiente de vinculación: falta elegir ${phrase}${where}.`,
    destinationModule: connector.label,
    requiredPermission: connector.configurePermission,
  }
}
