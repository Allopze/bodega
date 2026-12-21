/**
 * lib/services/pdtp/activity-config-rules.ts
 *
 * Reglas puras de la configuración de una actividad: «¿cómo se acredita?»
 * (`PdtpActivityAccreditationInput`) y «¿cómo se mide?»
 * (`PdtpActivityMeasurementInput`).
 *
 * Las usan dos capas que no pueden divergir: el esquema zod de las acciones
 * (que devuelve el mensaje junto al campo) y los servicios (`activities.ts`,
 * que no confían en que alguien haya pasado por la acción). Sin base de datos
 * ni `server-only`: también las puede leer un componente cliente para
 * adelantar el mensaje.
 */

import { getPdtpExecutionConnector, pdtpConnectorCompletionEvents, type PdtpExecutionConnector } from "./connectors"
import {
  PDTP_NOMINAL_SUBJECT_SOURCES,
  parsePdtpCompletionEventKey,
  type PdtpAccreditationMode,
  type PdtpActivityAccreditationInput,
  type PdtpActivityMeasurementInput,
  type PdtpCoverageCounting,
  type PdtpSubjectSourceKey,
} from "./instrument-links-contract"

export type PdtpConfigIssue<Field extends string> = { field: Field; message: string }

/* ── ¿Cómo se acredita? ─────────────────────────────────────────────────── */

export type PdtpAccreditationField = "mode" | "completionEventKey" | "initialLink"

/**
 * El mecanismo clásico (`pdtp_activities.mechanism`) que corresponde a la forma
 * de acreditar. Lo que ya existía sigue leyendo el mecanismo —la lista de
 * Constancias, el aviso «se acredita desde el módulo de origen»—, así que la
 * intención nueva y el mecanismo viejo no pueden decir cosas distintas.
 */
export function pdtpMechanismForAccreditationMode(mode: PdtpAccreditationMode): "enganche" | "constancia" {
  return mode === "manual" ? "constancia" : "enganche"
}

/**
 * Cuándo se puede reasignar el mecanismo de una actividad existente: sólo si
 * todavía no tenía uno clasificado o si lo había derivado de la intención
 * anterior. Un `formulario` o una `compuesta` elegidos a propósito (o heredados
 * de la Base 2026) no se pisan por tocar «¿cómo se acredita?».
 */
export function canReassignPdtpMechanism(input: {
  currentMechanism: string
  previousMode: PdtpAccreditationMode | null
}): boolean {
  if (input.currentMechanism === "sin_definir") return true
  return input.previousMode !== null && input.currentMechanism === pdtpMechanismForAccreditationMode(input.previousMode)
}

/**
 * «curso», «plantilla de inspección», «tipo de documento»: lo que falta elegir,
 * en minúscula y sin paréntesis, para la frase «falta elegir …». Si el destino
 * admite varias clases se juntan con «o».
 */
export function pdtpInstrumentKindsPhrase(connector: Pick<PdtpExecutionConnector, "instrumentKinds">): string {
  const labels = new Set<string>()
  for (const kind of connector.instrumentKinds) {
    labels.add(kind.label.replace(/\s*\([^)]*\)\s*/g, " ").trim().toLocaleLowerCase("es-CL"))
  }
  return [...labels].join(" o ")
}

/** `<conector>:<evento>` de cada evento propio que el destino puede usar para acreditar. */
export function pdtpNativeCompletionEvents(connector: Pick<PdtpExecutionConnector, "key" | "supportedEvents">): Array<{ key: string; label: string }> {
  return pdtpConnectorCompletionEvents(connector).map((event) => ({ key: `${connector.key}:${event.key}`, label: event.label }))
}

/** Si la clave `<conector>:<evento>` existe de verdad en el destino. */
export function isValidPdtpCompletionEventKey(connectorKey: string | null | undefined, completionEventKey: string | null | undefined): boolean {
  const connector = getPdtpExecutionConnector(connectorKey)
  const parsed = parsePdtpCompletionEventKey(completionEventKey)
  if (!connector || !parsed || parsed.connectorKey !== connector.key) return false
  return pdtpConnectorCompletionEvents(connector).some((event) => event.key === parsed.eventKey)
}

export function pdtpAccreditationIssues(input: {
  accreditation: PdtpActivityAccreditationInput
  /** Destino operativo de la actividad; `undefined` = aún no se conoce (no se validan las reglas que lo necesitan). */
  destinationConnectorKey?: string | null
}): Array<PdtpConfigIssue<PdtpAccreditationField>> {
  const { accreditation } = input
  const issues: Array<PdtpConfigIssue<PdtpAccreditationField>> = []
  const connector = getPdtpExecutionConnector(input.destinationConnectorKey)
  const eventKey = accreditation.completionEventKey?.trim() || null

  if (accreditation.mode !== "native_event" && eventKey) {
    issues.push({ field: "completionEventKey", message: "El evento del sistema sólo corresponde cuando la actividad se acredita con un evento." })
  }
  if (accreditation.initialLink && accreditation.mode !== "instrument") {
    issues.push({ field: "initialLink", message: "Sólo se puede vincular un instrumento cuando la actividad se acredita con uno." })
  }

  if (accreditation.mode === "instrument" && connector && connector.instrumentKinds.length === 0) {
    issues.push({
      field: "mode",
      message: `«${connector.label}» no tiene instrumentos que vincular. Elige un evento del sistema o una constancia.`,
    })
  }
  if (accreditation.initialLink && accreditation.mode === "instrument" && connector && connector.instrumentKinds.length > 0) {
    const { instrument } = accreditation.initialLink
    const accepted = connector.instrumentKinds.some((kind) => kind.sourceType === instrument.sourceType && kind.eventType === instrument.eventType)
    if (!accepted) {
      issues.push({ field: "initialLink", message: `Ese instrumento no corresponde a «${connector.label}».` })
    }
  }

  if (accreditation.mode === "native_event") {
    if (!eventKey) {
      issues.push({ field: "completionEventKey", message: "Elige el evento del sistema que acredita la actividad." })
    } else if (connector) {
      const parsed = parsePdtpCompletionEventKey(eventKey)
      if (pdtpConnectorCompletionEvents(connector).length === 0) {
        issues.push({
          field: "completionEventKey",
          message: `«${connector.label}» no ofrece eventos propios para acreditar. Vincula un instrumento o deja constancia.`,
        })
      } else if (!parsed || parsed.connectorKey !== connector.key) {
        issues.push({ field: "completionEventKey", message: `El evento elegido no pertenece a «${connector.label}».` })
      } else if (!pdtpConnectorCompletionEvents(connector).some((event) => event.key === parsed.eventKey)) {
        issues.push({ field: "completionEventKey", message: `«${connector.label}» no ofrece ese evento. Elige uno de la lista.` })
      }
    } else if (!parsePdtpCompletionEventKey(eventKey)) {
      issues.push({ field: "completionEventKey", message: "El evento del sistema no tiene un formato válido." })
    }
  }
  return issues
}

/* ── ¿Cómo se mide? ─────────────────────────────────────────────────────── */

export type PdtpMeasurementField = "indicatorMode" | "coverageCounting" | "targetValue" | "subjectSource" | "subjectCapabilityCodes"

export const PDTP_NOMINAL_COUNTING_MESSAGE =
  "Contar personas distintas necesita una población con nombres: la dotación o los trabajadores con una capacidad."

function isNominalSource(source: PdtpSubjectSourceKey | null | undefined): boolean {
  return Boolean(source && PDTP_NOMINAL_SUBJECT_SOURCES.includes(source))
}

/**
 * El modo de medir que cabe según cuándo se hace la actividad: lo programada se
 * contrasta con lo completado; lo que ocurre a demanda o por evento, con los
 * casos cerrados a tiempo. `coverage` sirve en los dos.
 */
export function pdtpAllowedIndicatorModes(scheduleMode: string): readonly PdtpActivityMeasurementInput["indicatorMode"][] {
  return scheduleMode === "scheduled" ? ["planned_vs_completed", "coverage"] : ["closed_on_time", "coverage"]
}

/** Los valores históricos con que se creaba toda actividad desde el creador. */
export function historicalPdtpMeasurement(scheduleMode: string): PdtpActivityMeasurementInput {
  return {
    indicatorMode: scheduleMode === "scheduled" ? "planned_vs_completed" : "closed_on_time",
    coverageCounting: "quantity",
    targetValue: 100,
    subjectSource: null,
    subjectCapabilityCodes: null,
  }
}

export function pdtpMeasurementIssues(input: {
  measurement: PdtpActivityMeasurementInput
  /** Cuándo se hace la actividad; `undefined` = no se conoce (se omite la regla de compatibilidad). */
  scheduleMode?: string
  /**
   * Al editar sólo una parte de la medición los campos ausentes se conservan,
   * así que la población no tiene por qué viajar de nuevo: el servicio valida
   * el resultado final con `requirePopulation: false`.
   */
  requirePopulation?: boolean
}): Array<PdtpConfigIssue<PdtpMeasurementField>> {
  const { measurement, scheduleMode } = input
  const requirePopulation = input.requirePopulation ?? true
  const issues: Array<PdtpConfigIssue<PdtpMeasurementField>> = []
  const counting: PdtpCoverageCounting = measurement.coverageCounting ?? "quantity"
  const isCoverage = measurement.indicatorMode === "coverage"

  if (scheduleMode && !pdtpAllowedIndicatorModes(scheduleMode).includes(measurement.indicatorMode)) {
    issues.push({
      field: "indicatorMode",
      message: scheduleMode === "scheduled"
        ? "Una actividad programada se mide contra lo planificado o por cobertura."
        : "Una actividad a demanda o por evento se mide por casos cerrados a tiempo o por cobertura.",
    })
  }

  if (isCoverage) {
    if (requirePopulation && !measurement.subjectSource) {
      issues.push({ field: "subjectSource", message: "Elige de dónde sale la población que se mide." })
    }
    if (requirePopulation && (measurement.targetValue === null || measurement.targetValue === undefined)) {
      issues.push({ field: "targetValue", message: "Indica la meta de cobertura, entre 1 % y 100 %." })
    }
  } else {
    if (measurement.subjectSource || measurement.subjectCapabilityCodes?.length) {
      issues.push({ field: "subjectSource", message: "La población sólo corresponde a una medición por cobertura." })
    }
    if (counting !== "quantity") {
      issues.push({ field: "coverageCounting", message: "Contar personas distintas sólo corresponde a una medición por cobertura." })
    }
  }

  if (typeof measurement.targetValue === "number" && (measurement.targetValue < 1 || measurement.targetValue > 100)) {
    issues.push({ field: "targetValue", message: "La meta debe estar entre 1 % y 100 %." })
  }

  if (isCoverage && counting === "distinct_subjects") {
    const nominal = isNominalSource(measurement.subjectSource)
      && (measurement.subjectSource !== "trabajadores_capacidad" || Boolean(measurement.subjectCapabilityCodes?.length))
    // Con `requirePopulation: false` una fuente ausente no se juzga aquí (se
    // conserva la guardada y el servicio la valida entera).
    if (!nominal && (requirePopulation || measurement.subjectSource !== undefined)) {
      issues.push({ field: "coverageCounting", message: PDTP_NOMINAL_COUNTING_MESSAGE })
    }
  }
  return issues
}
