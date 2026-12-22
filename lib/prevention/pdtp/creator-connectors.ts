import { getPdtpExecutionConnector, listPdtpExecutionConnectors, pdtpConnectorCompletionEvents } from "@/lib/services/pdtp/connectors"
import type { CreatorConnectorOption } from "@/components/prevention/pdtp-activity-creator/types"
import type { PdtpScheduleDefinition } from "@/lib/services/pdtp/schedule-definition"
import type { Permission } from "@/modules/permissions"

/**
 * Los submódulos destino tal como los necesita el creador de actividades, con lo
 * que cada uno permite acreditar (`instrumentKinds`, `supportedEvents`).
 *
 * Con `can`, cada uno trae `canConfigure`: el servidor exige el permiso de
 * configuración del submódulo destino al guardar o vincular, y así el
 * formulario no ofrece lo que sabe que va a rechazar. Sin `can`, el flag no va
 * y el formulario supone que sí (el servidor decide igual).
 */
export function listCreatorConnectors(can?: (permission: Permission) => boolean): CreatorConnectorOption[] {
  return listPdtpExecutionConnectors().map((connector) => ({
    key: connector.key,
    label: connector.label,
    moduleHref: connector.moduleHref,
    supportedEvents: connector.supportedEvents.map((event) => ({ key: event.key, label: event.label })),
    // Los que además pueden acreditar por sí mismos («Usar evento del sistema»).
    // `supportedEvents` sigue siendo la lista de disparadores de obligaciones.
    completionEvents: pdtpConnectorCompletionEvents(connector).map((event) => ({ key: event.key, label: event.label })),
    supportedBindingSourceTypes: connector.supportedBindingSourceTypes,
    supportedCompletionPolicies: connector.supportedCompletionPolicies,
    supportedEvidenceKinds: connector.supportedEvidenceKinds,
    instrumentKinds: connector.instrumentKinds,
    ...(can ? { canConfigure: can(connector.configurePermission) } : {}),
  }))
}

/** El hecho que dispara la actividad, con su nombre («Ingreso de trabajador»); `null` si no depende de uno. */
export function pdtpTriggerEventLabel(definition: PdtpScheduleDefinition | null | undefined): string | null {
  if (definition?.kind !== "event") return null
  return getPdtpExecutionConnector(definition.triggerConnectorKey)?.supportedEvents
    .find((event) => event.key === definition.triggerEventKey)?.label ?? null
}
