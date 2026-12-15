import { BRM_KINDS, statusOptionsForKind } from "@/lib/sst/status-options"
import type { SignatureCaptureInput, SignatureRole } from "@/lib/prevention/signatures"
import type { ChecklistDefinition, FieldKind } from "@/lib/sst/types"

export const INSPECTION_KIND_LABELS: Record<string, string> = {
  inspection: "Inspección",
  observation: "Observación planeada",
  audit: "Auditoría",
}

/**
 * Estados de una ejecución, con el vocabulario de la bandeja y del detalle: lo
 * que describe es el trabajo pendiente, no el verbo. Antes el acta impresa y el
 * Excel decían «Planificada» y «Ejecutada» mientras la pantalla decía
 * «Pendiente de ejecución» y «Pendiente de revisión»: quien filtraba una cosa y
 * exportaba leía otra. Hay UN mapa; `inspectionTaskStatusLabel` lo reexpone.
 */
export const INSPECTION_RUN_STATUS_LABELS: Record<string, string> = {
  planned: "Pendiente de ejecución",
  in_progress: "En ejecución",
  completed: "Pendiente de revisión",
  reviewed: "Revisada y cerrada",
  cancelled: "Cancelada",
}

/** Estados de una versión de plantilla. «Retirada» es un `superseded` que nadie reemplazó. */
export const INSPECTION_TEMPLATE_STATUS_LABELS: Record<string, string> = {
  draft: "Borrador",
  approved: "Aprobada",
  superseded: "Reemplazada",
}

/**
 * Una plantilla retirada queda en `superseded` sin `supersededByTemplateId`:
 * «Reemplazada» afirma que existe una versión nueva y no existe.
 */
export function inspectionTemplateStatusLabel(status: string, supersededByTemplateId?: string | null): string {
  if (status === "superseded" && !supersededByTemplateId) return "Retirada"
  return INSPECTION_TEMPLATE_STATUS_LABELS[status] ?? status
}

/** De dónde viene el contenido de la plantilla. */
export const INSPECTION_PROVENANCE_LABELS: Record<string, string> = {
  platform_definition: "Definición de plataforma",
  official_document: "Documento oficial",
}

/** Daño potencial declarado de un ítem o de una desviación. */
export const DANO_POTENCIAL_LABELS: Record<string, string> = {
  leve: "Leve",
  moderado: "Moderado",
  grave: "Grave",
  fatal: "Fatal",
}

export const INSPECTION_RESULT_LABELS: Record<string, string> = {
  conforming: "Cumple",
  // "Regular" (escala B/R/M): puntúa 0,5 — ver PARTIAL_STATUS_WEIGHT en
  // lib/sst/compliance.ts. H-04, AUDITORIA_BUGS_2026-08-05.md.
  partial: "Regular",
  non_conforming: "No cumple",
  not_applicable: "No aplica",
  /**
   * "NT = NO TIENE" del Anexo 14 (Contenedores): el sujeto no posee el
   * componente. Distinto de "No aplica" en el papel —ahí el ítem no
   * corresponde, acá el componente no existe— y por eso es un estado propio y
   * no un N/A con comentario. Para el puntaje son idénticos: los dos salen del
   * denominador (ver EXCLUDED_RESULTS).
   */
  not_present: "No tiene",
  /**
   * Ítems que no puntúan (`text`, `textarea`, `date`, `select`…): su respuesta
   * es el `value`, no un juicio de conformidad. Antes no tenían dónde
   * guardarse y el formulario les ofrecía "Cumple / No cumple" sobre un relato
   * libre (B-08, auditoría 2026-08-18).
   */
  recorded: "Registrado",
}

export const FINDING_CRITICALITY_LABELS: Record<string, string> = {
  low: "Baja",
  medium: "Media",
  high: "Alta",
  critical: "Crítica",
}

export const FINDING_STATUS_LABELS: Record<string, string> = {
  open: "Abierto",
  capa_linked: "Con CAPA",
  closed: "Cerrado",
}

export const INSPECTION_FREQUENCY_LABELS: Record<string, string> = {
  daily: "Diaria",
  weekly: "Semanal",
  biweekly: "Quincenal",
  monthly: "Mensual",
  quarterly: "Trimestral",
  biannual: "Semestral",
  annual: "Anual",
  on_demand: "A demanda",
}

/**
 * Rótulo de la frecuencia de un programa. Un programa diario cuya plantilla
 * declara `scheduleSkipsSundays` se lee «Diaria (lunes a sábado)»: sin eso la
 * pantalla prometía siete días y el calendario entregaba seis.
 */
export function inspectionFrequencyLabel(frequency: string, options: { skipsSundays?: boolean } = {}): string {
  if (frequency === "daily" && options.skipsSundays) return "Diaria (lunes a sábado)"
  return INSPECTION_FREQUENCY_LABELS[frequency] ?? frequency
}

/** Días entre ejecuciones por frecuencia. Es el default; el programa lo puede sobrescribir. */
export const FREQUENCY_INTERVAL_DAYS: Record<string, number> = {
  daily: 1,
  weekly: 7,
  biweekly: 14,
  monthly: 30,
  quarterly: 90,
  biannual: 182,
  annual: 365,
  on_demand: 365,
}

export function runStatusBadgeVariant(status: string): "default" | "info" | "success" | "warning" | "outline" {
  if (status === "reviewed") return "success"
  if (status === "completed") return "info"
  if (status === "in_progress") return "warning"
  if (status === "cancelled") return "outline"
  return "default"
}

/**
 * Variante del badge de una respuesta. 'partial' tiene su propia rama a
 * propósito: antes de H-04 un estado no reconocido caía al `else` de
 * "success" (verde) por accidente — exactamente el riesgo que introducir un
 * estado nuevo sin actualizar este mapeo habría repetido.
 */
export function resultBadgeVariant(result: string): "success" | "warning" | "danger" | "outline" {
  if (result === "non_conforming") return "danger"
  if (result === "partial") return "warning"
  if (result === "not_applicable") return "outline"
  if (result === "not_present") return "outline"
  // 'recorded' no es conformidad: pintarlo verde afirmaría algo que el ítem
  // nunca evaluó. Es exactamente el accidente que el comentario de arriba
  // advierte para todo estado nuevo que caiga al `return` final.
  if (result === "recorded") return "outline"
  return "success"
}

/**
 * I-13 (auditoría UI/UX 2026-08-25): en el teléfono el resultado se edita con
 * un `Select`, que en texto plano pierde el color que el badge de lectura sí
 * tiene — recorrer 70 tarjetas buscando un "No cumple" es imposible ahí, que
 * es justo donde se ejecuta. Mismas categorías que `resultBadgeVariant`, como
 * clases de borde/fondo tenue para el `SelectTrigger` editable.
 */
export function resultSelectToneClass(result: string): string {
  if (result === "non_conforming") return "border-[var(--color-danger-line)] bg-[var(--color-danger-tint)]"
  if (result === "partial") return "border-[var(--color-warning-line)] bg-[var(--color-warning-tint)]"
  if (result === "conforming") return "border-[var(--color-success-line)] bg-[var(--color-success-tint)]"
  return ""
}

export function criticalityBadgeVariant(criticality: string): "default" | "warning" | "danger" {
  if (criticality === "critical" || criticality === "high") return "danger"
  if (criticality === "medium") return "warning"
  return "default"
}

/**
 * El daño potencial declarado en la plantilla define la criticidad del
 * hallazgo. No la decide quien ejecuta en terreno: así dos personas frente al
 * mismo incumplimiento producen la misma severidad.
 *
 * Un ítem sin `danoPotencial` cae a `medium`, igual que el default histórico
 * del checklist PDTP.
 */
export function criticalityFromDanoPotencial(dano: string | null | undefined): "low" | "medium" | "high" | "critical" {
  switch (dano) {
    case "fatal": return "critical"
    case "grave": return "high"
    case "leve": return "low"
    case "moderado": return "medium"
    default: return "medium"
  }
}

/**
 * Plazos (días) para cerrar la CAPA de un hallazgo, por criticidad.
 *
 * Los valores viven en `system_settings` (`prevention.capa.target_days_*`) y
 * los lee `getCapaTargets()` en `lib/settings/prevention.ts`; acá queda el
 * default puro porque esta función la importa también el cliente
 * (`finding-dialogs.tsx`) y no puede arrastrar la base al bundle del navegador.
 */
export interface CapaTargets {
  critical: number
  high: number
  medium: number
  low: number
}

/** Plazos históricos del módulo: el default mientras nadie configure otra cosa. */
export const DEFAULT_CAPA_TARGETS: CapaTargets = { critical: 3, high: 7, medium: 15, low: 30 }

/** Rango aceptado por los cuatro plazos: ni 0 (nace vencida) ni más de un año. */
export const CAPA_TARGET_DAYS_MIN = 1
export const CAPA_TARGET_DAYS_MAX = 365

/** 0 = escala en cuanto la acción está vencida; 90 días = sólo lo muy atrasado. */
export const CAPA_ESCALATION_DAYS_DEFAULT = 3
export const CAPA_ESCALATION_DAYS_MIN = 0
export const CAPA_ESCALATION_DAYS_MAX = 90

/**
 * Prioridad, plazo y respuesta de terreno de la CAPA derivada.
 *
 * `requiresImmediateStop` separa dos cosas que no son la misma: detener la
 * tarea en el acto —respuesta inmediata por definición— y el plazo
 * administrativo para cerrar la acción con evidencia. Expresar la urgencia
 * como un plazo de cero días sólo produce acciones vencidas al nacer.
 *
 * `targets` es el plazo configurado por criticidad. Va como argumento con
 * default en vez de leerse de la base: el servidor es quien lo lee y lo pasa
 * (`runs.ts`, `prevention-risk-legal.ts`), y el diálogo de derivación lo recibe
 * por prop para que su vista previa diga la misma fecha que se va a guardar.
 */
export function capaPriorityForCriticality(
  criticality: string,
  targets: CapaTargets = DEFAULT_CAPA_TARGETS,
): {
  priority: "low" | "medium" | "high" | "critical"
  dueInDays: number
  requiresImmediateStop: boolean
} {
  switch (criticality) {
    case "critical": return { priority: "critical", dueInDays: targets.critical, requiresImmediateStop: true }
    case "high": return { priority: "high", dueInDays: targets.high, requiresImmediateStop: false }
    case "low": return { priority: "low", dueInDays: targets.low, requiresImmediateStop: false }
    default: return { priority: "medium", dueInDays: targets.medium, requiresImmediateStop: false }
  }
}

/** ¿Este tipo de ítem admite la respuesta intermedia 'partial' (Regular)? */
export function fieldKindAcceptsPartial(kind: FieldKind | null | undefined): boolean {
  return kind === "cumple_parcial_nocumple_na_obs"
    || (kind !== null && kind !== undefined && BRM_KINDS.includes(kind))
}

/**
 * Tipos de campo que NO expresan un juicio de conformidad: su respuesta es un
 * dato (`value`), no cumple/no cumple. `observacion_planeada` es 100% de estos
 * —un relato libre— y `inspeccion_extintores` mezcla ambos (N° de serie, fecha
 * de vencimiento de carga, tipo).
 */
const NON_SCORABLE_KINDS: readonly FieldKind[] = [
  "text",
  "number",
  "textarea",
  "date",
  "select",
  "multiselect",
  "signature",
  "readonly",
]

/**
 * ¿Este ítem se puntúa en el porcentaje de cumplimiento?
 *
 * Discriminador único: ningún otro sitio debe reimplementar la lista. Un ítem
 * sin `kind` declarado se trata como puntuable, que es el comportamiento
 * histórico de todo el catálogo booleano.
 */
export function fieldKindIsScorable(kind: FieldKind | null | undefined): boolean {
  if (kind === null || kind === undefined) return true
  return !NON_SCORABLE_KINDS.includes(kind)
}

/**
 * Vocabulario del catálogo SST (`StatusValue`) → vocabulario de este motor.
 *
 * Son dos vocabularios porque el motor transversal puntúa cualquier
 * instrumento con el mismo conjunto de estados, mientras el catálogo conserva
 * el del papel: "Bueno" y "Entregado" y "Apto" son todos `conforming` acá.
 * La etiqueta que ve quien ejecuta sí vuelve a ser la del papel — ver
 * `inspectionResultOptionsFor`.
 */
const STATUS_TO_RESULT: Record<string, InspectionResult> = {
  cumple: "conforming",
  entregado: "conforming",
  apto: "conforming",
  si: "conforming",
  regular: "partial",
  no_cumple: "non_conforming",
  no_entregado: "non_conforming",
  no_apto: "non_conforming",
  no: "non_conforming",
  na: "not_applicable",
  no_tiene: "not_present",
}

/**
 * Conjunto histórico, para los ítems cuyo snapshot congelado no declara `kind`
 * (fixtures como INSP-DEMO y plantillas anteriores a que el catálogo lo
 * llevara). Tratarlos como no respondibles convertiría esas plantillas en
 * inejecutables, así que conservan lo que siempre ofrecieron.
 */
const LEGACY_RESULT_OPTIONS: { result: InspectionResult; label: string }[] = [
  { result: "conforming", label: "Cumple" },
  { result: "non_conforming", label: "No cumple" },
  { result: "not_applicable", label: "No aplica" },
]

/**
 * Qué puede responderse en este ítem, con la etiqueta del instrumento.
 *
 * Antes la pantalla ofrecía `INSPECTION_RESULT_LABELS` entero menos 'recorded'
 * y —salvo B/R/M— 'partial', así que un Anexo 13 aceptaba "No aplica" que ese
 * anexo no tiene. Como el N/A sale del denominador, marcarlo subía el
 * cumplimiento: un carro con 1 de 2 ítems en Malo pasaba de 50% a 100%.
 *
 * Lista vacía = el ítem no expresa conformidad y se responde con su `value`
 * ('recorded').
 */
export function inspectionResultOptionsFor(
  kind: FieldKind | null | undefined,
): { result: InspectionResult; label: string }[] {
  if (!fieldKindIsScorable(kind)) return []
  const options = statusOptionsForKind(kind)
  if (options.length === 0) return LEGACY_RESULT_OPTIONS
  return options.map((option) => {
    const result = STATUS_TO_RESULT[option.value as string] ?? "conforming"
    return {
      result,
      /* La escala decide QUÉ se ofrece; cómo se llama lo decide este motor
       * cuando ya tenía nombre propio. El catálogo SST rotula el escape "N/A"
       * —botones estrechos— y acá siempre fue "No aplica", que es lo que dicen
       * la bandeja, el acta y el Excel. Renombrarlo de paso sería un cambio
       * gratuito en la pantalla que se usa en terreno. */
      label: result === "not_applicable" ? INSPECTION_RESULT_LABELS.not_applicable! : option.label,
    }
  })
}

/**
 * ¿«Todo conforme» puede rellenar este ítem? Sólo los que expresan conformidad
 * y tienen «conforme» en su escala (Cumple, Bueno, Sí, Entregado, Apto): los
 * datos (texto, número, fecha, firma) no se rellenan en lote.
 */
export function inspectionKindAllowsBulkConforming(kind: FieldKind | null | undefined): boolean {
  return inspectionResultAllowed(kind, "conforming")
}

/**
 * Etiqueta de una respuesta ya guardada, en el vocabulario del instrumento.
 *
 * `INSPECTION_RESULT_LABELS` sigue siendo el fallback para lo que no cuelga de
 * un ítem (el Excel agregado, un `recorded`), pero leer "Cumple" donde el
 * papel firmado dice "Bueno" obliga a traducir mentalmente entre la pantalla y
 * el anexo — que es justo lo que el prevencionista está cotejando.
 */
export function inspectionResultLabel(
  kind: FieldKind | null | undefined,
  result: string,
): string {
  const option = inspectionResultOptionsFor(kind).find((entry) => entry.result === result)
  return option?.label ?? INSPECTION_RESULT_LABELS[result] ?? result
}

/** ¿Este ítem admite `result`? Fuente única del formulario y del validador. */
export function inspectionResultAllowed(
  kind: FieldKind | null | undefined,
  result: InspectionResult,
): boolean {
  return inspectionResultOptionsFor(kind).some((option) => option.result === result)
}

/**
 * Estados que salen del denominador del cumplimiento: el ítem no se evaluó.
 * 'not_applicable' = no corresponde al sujeto · 'not_present' = el sujeto no
 * posee el componente (NT del Anexo 14). Distintos en el papel, idénticos para
 * el puntaje — mismo criterio que `EXCLUDED_STATUSES` en lib/sst/compliance.ts.
 */
export const EXCLUDED_RESULTS: readonly InspectionResult[] = ["not_applicable", "not_present"]

export function isExcludedResult(result: string): boolean {
  return (EXCLUDED_RESULTS as readonly string[]).includes(result)
}

export interface InspectionItemSpec {
  sectionId: string
  itemId: string
  label: string
  required: boolean
  countsForCompliance: boolean
  danoPotencial?: string | null
  /**
   * Tipo de campo del catálogo SST (lib/sst/types.ts). Determina si el ítem
   * admite 'partial' — sin esto se perdía la escala B/R/M al aplanar la
   * definición (H-04, AUDITORIA_BUGS_2026-08-05.md) — y si puntúa
   * (`fieldKindIsScorable`, B-08).
   */
  kind?: FieldKind
  /** Opciones del `select`. Sin ellas la UI no puede pintar el campo. */
  options?: { value: string; label: string }[]
  placeholder?: string
  /** Dos o más respuestas independientes presentadas en una misma fila. */
  matrix?: { rowId: string; rowLabel: string; columnLabel: string }
  /** Ítem `number` que no puede superar a éste (horómetro de término ≥ inicio). Ver `ChecklistItem`. */
  notLessThanItemId?: string
}

export type InspectionResult = "conforming" | "partial" | "non_conforming" | "not_applicable" | "not_present" | "recorded"

export interface InspectionAnswerInput {
  sectionId: string
  itemId: string
  result: InspectionResult
  comment?: string | null
  /** Respuesta de los ítems que no puntúan: es el dato en sí, no un juicio. */
  value?: string | null
  /**
   * La pre-llenó el reconocimiento de la planilla y falta que una persona la
   * ratifique. Sólo la marca la ingesta, y sólo en ítems `fatal`.
   */
  needsConfirmation?: boolean
}

/** Largo mínimo de la observación que justifica un 'no aplica' o un 'Regular'. */
export const ANSWER_COMMENT_MIN_LENGTH = 3

/**
 * Valida una respuesta contra el ítem al que responde. Devuelve el mensaje de
 * error, o `null` si es válida.
 *
 * Vive aquí, pura, porque la consumen **los dos lados**: el servicio antes de
 * tocar la BD y el formulario antes de enviar. Antes de B-03 la única guarda
 * era el CHECK `prevention_inspection_answer_requires_comment` de Postgres, que
 * reventaba el INSERT en lote completo —perdiendo las respuestas válidas del
 * mismo guardado— y devolvía el texto crudo de la violación al usuario.
 */
export function validateAnswerRow(
  item: Pick<InspectionItemSpec, "label" | "kind">,
  answer: Pick<InspectionAnswerInput, "result" | "comment" | "value">,
): string | null {
  // B-08: el vocabulario de conformidad y el de dato no se mezclan. Marcar
  // "Cumple" sobre un relato libre, o "Registrado" sobre un ítem que sí se
  // puntúa, corrompe el cálculo de cumplimiento en direcciones opuestas.
  const scorable = fieldKindIsScorable(item.kind)
  if (!scorable && answer.result !== "recorded") {
    return `"${item.label}" no se evalúa como cumple/no cumple: se responde con su contenido.`
  }
  if (scorable && answer.result === "recorded") {
    return `"${item.label}" exige una respuesta de conformidad, no un valor registrado.`
  }
  if (answer.result === "recorded" && (answer.value?.trim().length ?? 0) === 0) {
    return `"${item.label}" requiere un valor.`
  }
  if (item.kind === "number" && answer.result === "recorded") {
    const raw = answer.value?.trim() ?? ""
    // "134.122" en el papel son ciento treinta y cuatro mil, no 134,122.
    // `Number()` lo acepta en silencio y el horómetro entra mil veces menor,
    // que después puede reutilizarse como lectura de equipo. Se rechaza el
    // patrón de separador de miles en vez de adivinar cuál quiso decir.
    if (/^\d{1,3}(\.\d{3})+$/.test(raw)) {
      return `"${item.label}": escribe el número sin separador de miles (${raw.replace(/\./g, "")}).`
    }
    const parsed = Number(raw.replace(",", "."))
    if (!Number.isFinite(parsed) || parsed < 0) {
      return `"${item.label}" requiere un número válido de 0 o más.`
    }
  }
  // La escala del ítem manda: ofrecer "No aplica" donde el instrumento no lo
  // tiene (Anexo 13, B/R/M sin escape) permitía sacar del denominador un ítem
  // que el papel obliga a juzgar, inflando el cumplimiento. Subsume la regla
  // anterior de 'partial', que era este mismo problema visto en un solo estado.
  if (scorable && !inspectionResultAllowed(item.kind, answer.result)) {
    const admitido = inspectionResultOptionsFor(item.kind).map((option) => option.label)
    return admitido.length > 0
      ? `"${item.label}" se responde ${admitido.join(", ")}.`
      : `"${item.label}" no admite esa respuesta.`
  }
  // Una sola regla para los tres resultados que piden explicación: 'No aplica'
  // saca el ítem del denominador, 'Regular' puntúa 0,5 y 'No cumple' genera el
  // hallazgo (deriveFindings) y dispara CAPA obligatoria en alto/crítico
  // (CAPA_REQUIRED_CRITICALITIES) — el resultado más consecuente tenía el piso
  // más bajo del formulario hasta I-05. Mismo mínimo para los tres.
  //
  // El nombre del resultado es el de la ESCALA del ítem: en un B/R/M la persona
  // eligió «Malo», y decirle que «un "No cumple" exige…» la obliga a traducir
  // entre el botón que apretó y el aviso que lee (P1-13).
  const needsReason = answer.result === "not_applicable" || answer.result === "partial" || answer.result === "non_conforming"
  if (needsReason && (answer.comment?.trim().length ?? 0) < ANSWER_COMMENT_MIN_LENGTH) {
    return `"${item.label}": un "${inspectionResultLabel(item.kind, answer.result)}" exige indicar el motivo (mínimo ${ANSWER_COMMENT_MIN_LENGTH} caracteres).`
  }
  return null
}

export interface ComplianceSummary {
  conforming: number
  /** Respuestas 'partial' (Regular, escala B/R/M). Puntúan 0,5 en `compliancePercent`. */
  partial: number
  nonConforming: number
  notApplicable: number
  /**
   * Porcentaje sobre los ítems que cuentan para cumplimiento y fueron
   * respondidos como cumple/regular/no cumple. Los "no aplica" salen del
   * denominador: incluirlos castigaría o premiaría según cuántos ítems no
   * correspondan. Sin ítems evaluables devuelve `null`, no 0: no es cero
   * cumplimiento, es cumplimiento no calculable.
   *
   * Misma fórmula que `calculateCompliance` en lib/sst/compliance.ts —
   * (cumplidos + 0,5·regulares) / total — para que un mismo checklist B/R/M
   * puntúe igual sin importar por qué motor pasó (H-04).
   */
  compliancePercent: number | null
  /** Resultado normalizado exacto, en centésimas de punto porcentual. */
  normalizedComplianceBasisPoints: number | null
  /** Resultado definido por el documento; null si la fuente no declara fórmula. */
  officialComplianceBasisPoints: number | null
}

export function summarizeCompliance(
  items: InspectionItemSpec[],
  answers: InspectionAnswerInput[],
  scoringPolicy?: ChecklistDefinition["scoringPolicy"],
): ComplianceSummary {
  const spec = new Map(items.map((item) => [`${item.sectionId}::${item.itemId}`, item]))
  let conforming = 0
  let partial = 0
  let nonConforming = 0
  let notApplicable = 0
  let scored = 0
  // El numerador del porcentaje sale sólo de los ítems que puntúan, igual que
  // `scored`. Los contadores de arriba siguen contando todas las respuestas:
  // un «sí» en la reinstrucción del encabezado es conforme para el acta, pero
  // sumarlo al numerador daba 23/22 = 104,55 % y la restricción de la base
  // rechazaba el cierre.
  let scoredConforming = 0
  let scoredPartial = 0

  for (const answer of answers) {
    const item = spec.get(`${answer.sectionId}::${answer.itemId}`)
    if (answer.result === "conforming") conforming += 1
    else if (answer.result === "partial") partial += 1
    else if (answer.result === "non_conforming") nonConforming += 1
    // `else if` explícito, no `else`: el `else` capturaba como "no aplica"
    // cualquier estado desconocido, así que 'recorded' habría inflado ese
    // contador. Un dato registrado no es una exclusión.
    // 'not_present' (NT) suma en el mismo contador: en el papel son dos cosas
    // distintas, pero el resumen agregado del acta y del Excel las presenta
    // juntas como "no evaluados", y separarlas exigiría una columna nueva en
    // `prevention_inspection_runs` que ninguna pantalla pide. El detalle por
    // ítem sí conserva cuál fue.
    else if (isExcludedResult(answer.result)) notApplicable += 1

    if (!item?.countsForCompliance) continue
    if (isExcludedResult(answer.result) || answer.result === "recorded") continue
    scored += 1
    if (answer.result === "conforming") scoredConforming += 1
    else if (answer.result === "partial") scoredPartial += 1
  }

  const partialWeightBasisPoints = scoringPolicy?.normalized.partialWeightBasisPoints ?? 5_000
  const normalizedBasisPoints = scored === 0
    ? null
    : Math.round(((scoredConforming * 10_000) + (scoredPartial * partialWeightBasisPoints)) / scored)
  const official = scoringPolicy?.official
  const officialBasisPoints = official?.mode === "fixed_conforming_denominator"
    ? Math.round((scoredConforming * 10_000) / official.denominator)
    : null

  return {
    conforming,
    partial,
    nonConforming,
    notApplicable,
    // Alias de compatibilidad: las pantallas antiguas siguen recibiendo un
    // entero, pero la fuente exacta es el valor normalizado en puntos base.
    compliancePercent: normalizedBasisPoints === null ? null : Math.round(normalizedBasisPoints / 100),
    normalizedComplianceBasisPoints: normalizedBasisPoints,
    officialComplianceBasisPoints: officialBasisPoints,
  }
}

export interface DerivedFinding {
  sectionId: string
  itemId: string
  description: string
  criticality: "low" | "medium" | "high" | "critical"
  danoPotencial: "leve" | "moderado" | "grave" | "fatal" | null
}

/** Cada respuesta no conforme produce un hallazgo con su criticidad derivada. */
export function deriveFindings(items: InspectionItemSpec[], answers: InspectionAnswerInput[]): DerivedFinding[] {
  const spec = new Map(items.map((item) => [`${item.sectionId}::${item.itemId}`, item]))
  const findings: DerivedFinding[] = []
  for (const answer of answers) {
    if (answer.result !== "non_conforming") continue
    const item = spec.get(`${answer.sectionId}::${answer.itemId}`)
    if (!item) continue
    findings.push({
      sectionId: answer.sectionId,
      itemId: answer.itemId,
      // I-32: "etiqueta: comentario" con dos puntos se leía como una
      // estructura clave-valor que no es — un guion largo no la insinúa.
      description: answer.comment?.trim() ? `${item.label} — ${answer.comment.trim()}` : item.label,
      criticality: criticalityFromDanoPotencial(item.danoPotencial),
      danoPotencial: (item.danoPotencial as DerivedFinding["danoPotencial"]) ?? null,
    })
  }
  return findings
}

export interface CompletionBlocker {
  kind: "missing_required" | "missing_na_reason" | "missing_partial_reason" | "missing_nc_reason" | "missing_closing_act" | "unconfirmed_critical" | "invalid_value"
  detail: string
  /** Ítem que lo originó. Ausente sólo en `missing_closing_act`, que no cuelga de ningún ítem. */
  sectionId?: string
  itemId?: string
}

/**
 * Ítems que el gate de cierre exige responder.
 *
 * Unión, no ternario: obligatorio si lo declara la plantilla, o si puntúa
 * para el cumplimiento (C-04). Se expone porque el contador de avance que ve
 * el ejecutante y la regla que lo bloquea tienen que ser el MISMO conjunto —
 * 11 de 12 plantillas del catálogo declaran cero `required`, y contar contra
 * ese conjunto vacío daba siempre 0 sobre inspecciones terminadas.
 */
export function effectiveRequiredItems<T extends Pick<InspectionItemSpec, "required" | "countsForCompliance" | "kind">>(items: T[]): T[] {
  return items.filter((item) => item.required || (item.countsForCompliance && fieldKindIsScorable(item.kind)))
}

/**
 * Ítems cuya respuesta pre-llenada por el reconocimiento exige ratificación
 * humana antes de cerrar la subida.
 *
 * Son los de daño potencial `fatal` —frenos, dirección, sistema de acople—.
 * El reconocimiento sí los pre-llena (decisión del 2026-08-19), pero leídos al
 * revés dejan el equipo operando con la falla que mata, así que no pueden
 * quedar aprobados por omisión: el resto del formulario sí.
 */
export function requiresHumanConfirmation(item: Pick<InspectionItemSpec, "danoPotencial">): boolean {
  return item.danoPotencial === "fatal"
}

/* ── Acta de cierre (función #2) ──────────────────────────────────────────
 * Cada definición del catálogo declara `closingAct` con su resultado global y
 * los roles que firman, y el motor la descartaba entera.
 */

/**
 * I-21 (auditoría UI/UX 2026-08-25): `signatureRoles` en el catálogo SST son
 * claves crudas ("prevencionista", "jefe_area") sin un mapa de etiquetas —
 * el acta impresa las mostraba tal cual, en minúscula y con guion bajo. No hay
 * traducción curada por rol en la fuente, así que esto es un humanizado
 * genérico (capitaliza, cambia "_" por espacio), no una etiqueta por catálogo.
 */
export function formatSignatureRole(role: string): string {
  const spaced = role.replace(/_/g, " ")
  return spaced.charAt(0).toUpperCase() + spaced.slice(1)
}

export interface ClosingActSpec {
  title: string
  resultOptions: { value: string; label: string }[]
  hasRestrictions: boolean
  signatureRoles: string[]
  /** El papel puede traer firmas en blanco: los roles que falten no bloquean el cierre. */
  allowMissingSignatures?: boolean
}

export interface ClosingActInput {
  result: string
  restrictions?: string | null
  /**
   * Firma registrada: rol, nombre y momento. `capture` es la firma capturada (en
   * pantalla, en papel o «no pudo firmar», CTL-20); sin ella queda sólo el nombre.
   */
  signatures: { role: string; name: string; userId?: string | null; capture?: SignatureCaptureInput | null }[]
}

/** Extrae el acta del snapshot de la plantilla; `null` si no declara resultados. */
export function closingActFromDefinition(definition: {
  closingAct?: {
    title?: string
    resultOptions?: { value: string; label: string }[]
    hasRestrictions?: boolean
    signatureRoles?: string[]
    allowMissingSignatures?: boolean
  }
}): ClosingActSpec | null {
  const act = definition.closingAct
  if (!act?.resultOptions?.length) return null
  return {
    title: act.title ?? "Cierre",
    resultOptions: act.resultOptions,
    hasRestrictions: act.hasRestrictions ?? false,
    signatureRoles: act.signatureRoles ?? [],
    // Sólo cuando se declara `true`: una plantilla anterior sin el campo exige todas las firmas.
    ...(act.allowMissingSignatures === true ? { allowMissingSignatures: true } : {}),
  }
}

/**
 * El catálogo de `prevention_signatures` admite nueve roles de firma (CHECK en la
 * base) y las actas declaran los suyos (`supervisor_turno`, `jefe_area`,
 * `operador_entrante`…). El rol de la base es el más cercano; el del acta se
 * conserva en el `subject_id` (`<runId>:<rolDelActa>`), que es lo que lo distingue
 * cuando dos roles del acta caen en el mismo rol de la base.
 */
const CLOSING_ROLE_TO_SIGNATURE_ROLE: Record<string, SignatureRole> = {
  prevencionista: "prevencionista",
  trabajador: "trabajador",
  supervisor: "supervisor",
  representante_legal: "representante_legal",
  supervisor_turno: "supervisor",
  jefe_area: "supervisor",
  auditor: "prevencionista",
  operador_entrante: "trabajador",
  operador_saliente: "trabajador",
}

export function signatureRoleForClosingRole(role: string): SignatureRole {
  return CLOSING_ROLE_TO_SIGNATURE_ROLE[role] ?? "supervisor"
}

/** `subject_id` de la firma de un rol del acta de cierre. */
export function inspectionCloseSubjectId(runId: string, closingRole: string): string {
  return `${runId}:${closingRole}`
}

/** Rol del acta que lleva un `subject_id` de cierre; `null` si no es de esta forma. */
export function closingRoleOfSubjectId(subjectId: string): string | null {
  const index = subjectId.indexOf(":")
  return index > 0 ? subjectId.slice(index + 1) : null
}

/** Firma de un acta anterior a la captura de firmas (CTL-20): sólo quedó el nombre. */
export const LEGACY_NAME_SIGNATURE_LABEL = "Firma registrada como nombre (anterior)"

/** Cómo se firmó, en palabras, para el acta (en pantalla y en el impreso). */
export function describeClosingSignatureMethod(signature: { method?: string | null; unableReason?: string | null }): string {
  switch (signature.method) {
    case "pantalla": return "Firmada en pantalla"
    case "papel": return "Firmada en papel (escaneo guardado como respaldo)"
    case "no_pudo_firmar": return `No pudo firmar: ${signature.unableReason ?? "sin motivo registrado"}`
    default: return LEGACY_NAME_SIGNATURE_LABEL
  }
}

/** Lo que se lee en lugar del nombre cuando el papel no trae esa firma. */
export const MISSING_PAPER_SIGNATURE_LABEL = "Sin firma en el papel"

/**
 * Valida el acta contra lo que declara la plantilla. Devuelve el mensaje de
 * error o `null`.
 *
 * `resultOptions` es dinámico por plantilla, así que no puede ser un CHECK de
 * base: la validación vive aquí y la consumen el servicio y el formulario.
 */
export function validateClosingAct(spec: ClosingActSpec, act: ClosingActInput | null | undefined): string | null {
  if (!act) return `Falta completar el acta de cierre "${spec.title}".`
  // «Sin elegir» no es «inválido»: lo primero lo corrige quien ejecuta; lo segundo es de la plantilla.
  if (!act.result || act.result.trim().length === 0) return `Falta elegir el resultado del acta de cierre "${spec.title}".`
  if (!spec.resultOptions.some((option) => option.value === act.result)) {
    return `El resultado del acta no corresponde a las opciones de la plantilla.`
  }
  const signed = new Set(act.signatures.filter((item) => item.name.trim().length > 0).map((item) => item.role))
  const missing = spec.signatureRoles.filter((role) => !signed.has(role))
  // Con `allowMissingSignatures` el papel manda: una firma en blanco ahí no se
  // inventa en la plataforma. Las que sí vienen exigieron su nombre arriba.
  if (missing.length > 0 && spec.allowMissingSignatures !== true) {
    // «Jefe area», no `jefe_area`: la clave cruda es del catálogo, no de quien firma.
    return `Faltan firmas del acta: ${missing.map(formatSignatureRole).join(", ")}.`
  }
  return null
}

/** Número de una lectura como la escribe el papel: acepta coma decimal. `null` si no es número. */
export function parseMeterValue(raw: string | null | undefined): number | null {
  const text = raw?.trim() ?? ""
  if (text.length === 0) return null
  const parsed = Number(text.replace(",", "."))
  return Number.isFinite(parsed) ? parsed : null
}

/**
 * Mensaje de error si un ítem con `notLessThanItemId` quedó por debajo del ítem
 * al que apunta; `null` si no aplica, si falta alguno de los dos valores o si
 * está en orden. Pura: la consumen el formulario (error en línea) y
 * `assessRunCompletion` (bloqueo en el servidor), para decir lo mismo en ambos.
 */
export function notLessThanProblem(
  item: Pick<InspectionItemSpec, "sectionId" | "itemId" | "label" | "notLessThanItemId">,
  items: readonly Pick<InspectionItemSpec, "sectionId" | "itemId" | "label">[],
  valueOf: (sectionId: string, itemId: string) => string | null | undefined,
): string | null {
  if (!item.notLessThanItemId) return null
  const other = items.find((entry) => entry.sectionId === item.sectionId && entry.itemId === item.notLessThanItemId)
  if (!other) return null
  const own = parseMeterValue(valueOf(item.sectionId, item.itemId))
  const floor = parseMeterValue(valueOf(other.sectionId, other.itemId))
  if (own === null || floor === null || own >= floor) return null
  const name = (label: string) => label.replace(/\.$/, "").trim().toLowerCase()
  const shown = (id: string) => valueOf(item.sectionId, id)?.trim() ?? ""
  return `El ${name(item.label)} (${shown(item.itemId)}) es menor que el ${name(other.label)} (${shown(other.itemId)}).`
}

/**
 * ¿La sección corresponde al equipo inspeccionado? Sin lista, sin equipo o con un
 * tipo que no se pudo leer: sí (se muestra todo, como antes de este campo). La
 * comparación ignora mayúsculas y espacios, porque `fuel_vehicles.type` es texto libre
 * con catálogo (`fuel_equipment_types`) y no una enumeración de base.
 */
export function sectionAppliesToVehicleType(
  section: { appliesToVehicleTypes?: readonly string[] | null },
  vehicleType: string | null | undefined,
): boolean {
  const allowed = section.appliesToVehicleTypes
  if (!allowed || allowed.length === 0) return true
  const type = vehicleType?.trim().toLowerCase()
  if (!type) return true
  return allowed.some((entry) => entry.trim().toLowerCase() === type)
}

/** Las secciones que le corresponden al equipo; la definición original no se muta. */
export function sectionsForVehicleType<T extends { appliesToVehicleTypes?: readonly string[] | null }>(
  sections: readonly T[],
  vehicleType: string | null | undefined,
): T[] {
  return sections.filter((section) => sectionAppliesToVehicleType(section, vehicleType))
}

/**
 * La definición reducida a lo que le toca al equipo. Devuelve la MISMA definición
 * si ninguna sección se filtra (y si no trae `sections`, como los fixtures
 * legados), de modo que una plantilla sin `appliesToVehicleTypes` no cambia en
 * nada.
 */
export function definitionForVehicleType<T extends { sections?: readonly { appliesToVehicleTypes?: readonly string[] | null }[] }>(
  definition: T,
  vehicleType: string | null | undefined,
): T {
  if (!Array.isArray(definition.sections)) return definition
  const sections = sectionsForVehicleType(definition.sections, vehicleType)
  return sections.length === definition.sections.length ? definition : { ...definition, sections }
}

/* ── Programación de lunes a sábado ────────────────────────────────────────
 * Un programa diario cuya plantilla declara `scheduleSkipsSundays` no tiene
 * ejecuciones en domingo. Las fechas son días civiles ISO (`YYYY-MM-DD`); el
 * día de la semana se lee a mediodía UTC, que no cruza de día en ningún huso.
 */

export function isSunday(date: string): boolean {
  return new Date(`${date}T12:00:00.000Z`).getUTCDay() === 0
}

/** La misma fecha, o el lunes siguiente si cae en domingo. */
export function skipSunday(date: string): string {
  return isSunday(date) ? addDays(date, 1) : date
}

/**
 * Qué hace el materializador con un programa vencido.
 *
 * - `create`: crea la ejecución con `scheduledFor`.
 * - `advance`: no crea nada; sólo mueve `nextDueOn` a `scheduledFor` (un domingo
 *   que aún es hoy: la ejecución del lunes nace cuando el lunes llegue).
 *
 * Sin `skipSundays` es siempre `create` sobre el vencimiento, como antes.
 * `manual` ("Ejecutar ahora") siempre crea, pero con el primer día hábil.
 */
export function resolveProgramSlot(args: {
  nextDueOn: string
  today: string
  skipSundays: boolean
  manual: boolean
}): { action: "create" | "advance"; scheduledFor: string } {
  const scheduledFor = args.skipSundays ? skipSunday(args.nextDueOn) : args.nextDueOn
  const shifted = scheduledFor !== args.nextDueOn
  if (shifted && !args.manual && scheduledFor > args.today) return { action: "advance", scheduledFor }
  return { action: "create", scheduledFor }
}

/**
 * ¿Este programa salta los domingos? Lo decide el snapshot de la plantilla (no el
 * registro de definiciones en código) y sólo con frecuencia diaria: una plantilla
 * anterior que no trae el campo se programa exactamente como siempre.
 */
export function programSkipsSundays(frequency: string, definitionSnapshot: unknown): boolean {
  if (frequency !== "daily") return false
  return (definitionSnapshot as { scheduleSkipsSundays?: unknown } | null | undefined)?.scheduleSkipsSundays === true
}

/**
 * Una inspección no se declara ejecutada con ítems obligatorios sin responder.
 *
 * Piso de seguridad: el catálogo SST heredado no declara `required` en ningún
 * ítem, así que confiar sólo en esa marca dejaría el gate inerte y permitiría
 * cerrar una inspección sin una sola respuesta. Cuando la plantilla no declara
 * obligatorios, se exigen todos los ítems que cuentan para cumplimiento. En
 * cuanto Prevención marque obligatorios reales, manda la marca por ítem.
 */
export function assessRunCompletion(
  items: InspectionItemSpec[],
  answers: InspectionAnswerInput[],
  /** Acta declarada por la plantilla y lo que el ejecutante llenó (función #2). */
  closing?: { spec: ClosingActSpec | null; act: ClosingActInput | null | undefined },
): { allowed: boolean; blockers: CompletionBlocker[] } {
  const answered = new Map(answers.map((answer) => [`${answer.sectionId}::${answer.itemId}`, answer]))
  const blockers: CompletionBlocker[] = []

  // Unión, no ternario. El criterio anterior era
  // `declaresRequired ? item.required : item.countsForCompliance`, y como
  // `observacion_planeada` es la ÚNICA definición del catálogo que declara
  // `required: true`, el piso de seguridad se apagaba justo donde más falta
  // hacía y quedaba activo donde no. `effectiveRequiredItems` es el MISMO
  // conjunto que consume el contador de avance de la UI (I-02): un ítem
  // obligatorio para el gate no puede ser "0 de N" en la pantalla.
  for (const item of effectiveRequiredItems(items)) {
    const answer = answered.get(`${item.sectionId}::${item.itemId}`)
    if (!answer) {
      blockers.push({ kind: "missing_required", detail: item.label, sectionId: item.sectionId, itemId: item.itemId })
      continue
    }
    // Un ítem que no puntúa se responde con su `value`; sin contenido, no está
    // respondido por más que exista la fila.
    if (!fieldKindIsScorable(item.kind) && (answer.value?.trim().length ?? 0) === 0) {
      blockers.push({ kind: "missing_required", detail: item.label, sectionId: item.sectionId, itemId: item.itemId })
      continue
    }
    if (answer.result === "not_applicable" && (answer.comment?.trim().length ?? 0) < ANSWER_COMMENT_MIN_LENGTH) {
      blockers.push({ kind: "missing_na_reason", detail: item.label, sectionId: item.sectionId, itemId: item.itemId })
    }
    // 'Regular' (escala B/R/M) exige justificarse por escrito, igual que en
    // el motor SST — ver requiresObservation en lib/sst/compliance.ts.
    if (answer.result === "partial" && (answer.comment?.trim().length ?? 0) < ANSWER_COMMENT_MIN_LENGTH) {
      blockers.push({ kind: "missing_partial_reason", detail: item.label, sectionId: item.sectionId, itemId: item.itemId })
    }
    // I-05: el resultado que genera el hallazgo era el único sin piso de
    // comentario — espejo de `validateAnswerRow`, para que una respuesta
    // guardada antes de este fix bloquee el cierre explicando por qué.
    if (answer.result === "non_conforming" && (answer.comment?.trim().length ?? 0) < ANSWER_COMMENT_MIN_LENGTH) {
      blockers.push({ kind: "missing_nc_reason", detail: item.label, sectionId: item.sectionId, itemId: item.itemId })
    }
  }
  // Un número que no puede ser menor que otro de la misma sección (horómetro de
  // término ≥ inicio). Sólo si AMBOS tienen valor: un campo en blanco no es un
  // error de orden, y si es obligatorio ya lo dijo el recorrido de arriba.
  for (const item of items) {
    if (!item.notLessThanItemId) continue
    const problem = notLessThanProblem(item, items, (sectionId, itemId) => answered.get(`${sectionId}::${itemId}`)?.value)
    if (problem) blockers.push({ kind: "invalid_value", detail: problem, sectionId: item.sectionId, itemId: item.itemId })
  }
  // Ratificación de lo que leyó la máquina en los ítems que matan. Va después
  // del recorrido de obligatorios para que el mensaje liste sólo lo que queda
  // realmente pendiente de confirmar, no lo que además falta responder.
  for (const answer of answers) {
    if (!answer.needsConfirmation) continue
    const item = items.find((entry) => entry.sectionId === answer.sectionId && entry.itemId === answer.itemId)
    if (!item || !requiresHumanConfirmation(item)) continue
    blockers.push({ kind: "unconfirmed_critical", detail: item.label, sectionId: item.sectionId, itemId: item.itemId })
  }

  // El acta sólo se exige si la plantilla la declara. `closing` es opcional
  // para no romper a los llamadores que sólo evalúan las respuestas.
  if (closing?.spec) {
    const problem = validateClosingAct(closing.spec, closing.act)
    if (problem) blockers.push({ kind: "missing_closing_act", detail: problem })
  }
  return { allowed: blockers.length === 0, blockers }
}

export interface ReviewBlocker {
  kind: "executor_is_reviewer" | "critical_finding_without_capa"
  detail: string
  /** Sólo en `critical_finding_without_capa`: el hallazgo que falta derivar. */
  findingId?: string
}

/**
 * Criticidades que **obligan** a una acción correctiva: sin ella la inspección
 * no cierra.
 *
 * `medium` queda deliberadamente fuera. Se evaluó incluirlo (2026-08-23) y se
 * descartó al ver el costo con la calibración real de desviaciones: la mayoría
 * de lo que levanta una caminata semanal o una inspección de área cae en
 * moderado, así que obligar CAPA ahí convierte un recorrido de seis hallazgos
 * en cinco acciones con plazo y responsable. El seguimiento formal se reserva
 * para lo que tiene consecuencia grave; el resto se cierra con su motivo.
 *
 * Vive acá y no como literal repetido porque la regla gobierna dos puertas —el
 * cierre de la inspección y el aviso a las 48 h— y tenerla escrita dos veces
 * garantiza que alguna se quede atrás. Cambiar el criterio es cambiar esta
 * lista, en un solo lugar.
 *
 * Ojo: la propuesta de sacar un equipo de servicio NO usa esta lista, aunque
 * hoy coincidan. Que un hallazgo exija acción correctiva no es lo mismo que
 * detener un camión en faena: son dos decisiones y pueden divergir.
 */
export const CAPA_REQUIRED_CRITICALITIES = ["high", "critical"] as const

export function requiresCapa(criticality: string): boolean {
  return (CAPA_REQUIRED_CRITICALITIES as readonly string[]).includes(criticality)
}

/**
 * ¿Firmar la revisión rompería la independencia de quien ejecutó?
 *
 * Con `declared_in_form`, `executedByUserId` es quien transcribió y no quien
 * ejecutó el acto —esa persona está nombrada dentro del formulario—, así que no
 * hay conflicto en que firme (D04). Es la única definición de la regla: el
 * servidor la aplica en `assessRunReview` y la ficha la usa para decidir si
 * ofrece "Revisar y cerrar" (#47). Duplicarla en la vista es cómo se
 * desalinearon.
 */
export function reviewerIsExecutorOfRecord(args: {
  executedByUserId: string | null
  reviewerUserId: string
  executorOfRecord?: string | null
}): boolean {
  if (args.executorOfRecord === "declared_in_form") return false
  return Boolean(args.executedByUserId) && args.executedByUserId === args.reviewerUserId
}

/**
 * Revisar y cerrar exige independencia de quien ejecutó y que todo hallazgo alto
 * o crítico tenga una CAPA enlazada — ver `CAPA_REQUIRED_CRITICALITIES`. Un
 * hallazgo grave sin acción es exactamente lo que la auditoría no acepta como
 * cierre.
 */
export function assessRunReview(args: {
  executedByUserId: string | null
  reviewerUserId: string
  /**
   * `status` es opcional para los llamadores que ya filtran, pero quien lo pase
   * obtiene la regla completa: un hallazgo `closed` ya se resolvió —a mano con
   * motivo, o al cerrar su CAPA— y no puede seguir exigiendo una acción que el
   * propio cierre declaró innecesaria (#17). Es el mismo criterio con que
   * `completeInspectionRun` decide el cierre automático (`ne(status, 'closed')`).
   */
  findings: { id: string; description: string; criticality: string; capaActionId: string | null; status?: string }[]
  /**
   * De la plantilla. Con `declared_in_form`, `executedByUserId` es quien
   * transcribió y no quien ejecutó el acto, así que no hay conflicto de
   * independencia en que firme: la persona que lo hizo está nombrada dentro del
   * formulario. Ver el comentario del campo en el esquema (D04).
   */
  executorOfRecord?: string | null
}): { allowed: boolean; blockers: ReviewBlocker[] } {
  const blockers: ReviewBlocker[] = []
  if (reviewerIsExecutorOfRecord(args)) {
    blockers.push({ kind: "executor_is_reviewer", detail: "Quien ejecutó la inspección no puede revisarla y cerrarla." })
  }
  for (const finding of args.findings) {
    if (finding.status === "closed") continue
    if (requiresCapa(finding.criticality) && !finding.capaActionId) {
      blockers.push({
        kind: "critical_finding_without_capa",
        detail: `El hallazgo "${finding.description}" es ${FINDING_CRITICALITY_LABELS[finding.criticality] ?? finding.criticality} y no tiene CAPA.`,
        findingId: finding.id,
      })
    }
  }
  return { allowed: blockers.length === 0, blockers }
}

/* ── Motor de transiciones del run ────────────────────────────────────────
 * Una sola puerta para cancelar, reabrir y cerrar, al estilo de
 * `assertCapaTransition` (lib/services/prevention-capa.ts). Tres funciones
 * ad-hoc serían tres lugares donde olvidar una guarda.
 */

export type InspectionRunStatus = "planned" | "in_progress" | "completed" | "reviewed" | "cancelled"

export const RUN_TRANSITIONS: Record<InspectionRunStatus, readonly InspectionRunStatus[]> = {
  planned: ["in_progress", "cancelled"],
  in_progress: ["completed", "cancelled"],
  // Reabrir devuelve a `in_progress`: rectificar es volver a ejecutar, no un
  // estado nuevo.
  completed: ["reviewed", "in_progress", "cancelled"],
  reviewed: ["in_progress"],
  cancelled: [],
}

/**
 * Permiso exigido según el estado destino.
 *
 * Reabrir pide `:review` y no `:execute` a propósito: deshacer una ejecución
 * declarada es una decisión de supervisión, no de terreno.
 */
export const RUN_TRANSITION_PERMISSION: Record<InspectionRunStatus, string> = {
  planned: "prevention:inspections:manage",
  in_progress: "prevention:inspections:review",
  completed: "prevention:inspections:execute",
  reviewed: "prevention:inspections:review",
  cancelled: "prevention:inspections:manage",
}

/** Motivo mínimo para las transiciones que destruyen o revierten trabajo. */
export const TRANSITION_REASON_MIN_LENGTH = 10

export function requireTransitionReason(reason: string | undefined, label: string, min = TRANSITION_REASON_MIN_LENGTH) {
  if ((reason?.trim().length ?? 0) < min) {
    throw new Error(`${label} requiere un motivo de al menos ${min} caracteres.`)
  }
}

/**
 * Guarda única de una transición de estado del run: legalidad, permiso, motivo
 * e independencia del revisor.
 *
 * `assessRunReview` sigue existiendo como la vista que consume el formulario
 * de revisión; esta función es la que el servicio no puede saltarse.
 */
export function assertInspectionRunTransition(args: {
  fromStatus: InspectionRunStatus
  toStatus: InspectionRunStatus
  permissions: readonly string[]
  actorUserId: string
  executedByUserId?: string | null
  reason?: string
  findings?: { id: string; description: string; criticality: string; capaActionId: string | null; status?: string }[]
  /** De la plantilla del run; ver `assessRunReview`. */
  executorOfRecord?: string | null
}) {
  if (!RUN_TRANSITIONS[args.fromStatus].includes(args.toStatus)) {
    throw new Error(`Transición inválida: ${INSPECTION_RUN_STATUS_LABELS[args.fromStatus] ?? args.fromStatus} → ${INSPECTION_RUN_STATUS_LABELS[args.toStatus] ?? args.toStatus}.`)
  }
  if (!args.permissions.includes(RUN_TRANSITION_PERMISSION[args.toStatus])) {
    throw new Error("Inspección no encontrada o fuera de alcance.")
  }
  // Cancelar destruye una ejecución planificada; reabrir borra cumplimiento y
  // hallazgos ya calculados. Ambas exigen dejar dicho por qué.
  if (args.toStatus === "cancelled") requireTransitionReason(args.reason, "Cancelar la inspección")
  if (args.toStatus === "in_progress") requireTransitionReason(args.reason, "Reabrir la inspección")

  if (args.toStatus === "reviewed") {
    const review = assessRunReview({
      executedByUserId: args.executedByUserId ?? null,
      reviewerUserId: args.actorUserId,
      findings: args.findings ?? [],
      executorOfRecord: args.executorOfRecord ?? null,
    })
    if (!review.allowed) {
      throw new Error(`No se puede cerrar la inspección: ${review.blockers.map((item) => item.detail).join(" ")}`)
    }
  }
}

export interface EnrichmentCoverage {
  totalItems: number
  withDanoPotencial: number
  withRequired: number
  /** `true` cuando ningún ítem declara daño potencial. */
  criticalityInert: boolean
}

/**
 * Mide cuánto de la plantilla está realmente calibrado.
 *
 * `danoPotencial` es el campo que gobierna la criticidad del hallazgo aquí y
 * la prioridad y el plazo de la acción correctiva en PDTP: sin él, todo cae al
 * default medio, incluidos incumplimientos de consecuencia fatal. La mayoría
 * del catálogo SST ya lo declara (auditoría 2026-08-18); la excepción es
 * `observacion_planeada`, cuyo formulario es un relato libre sin ítems
 * puntuables.
 *
 * Esta función no inventa severidades —eso lo decide Prevención— pero deja el
 * vacío a la vista en la bandeja y en la exportación, en vez de degradarse en
 * silencio.
 */
export function assessEnrichmentCoverage(items: InspectionItemSpec[]): EnrichmentCoverage {
  const withDanoPotencial = items.filter((item) => Boolean(item.danoPotencial)).length
  return {
    totalItems: items.length,
    withDanoPotencial,
    withRequired: items.filter((item) => item.required).length,
    criticalityInert: items.length > 0 && withDanoPotencial === 0,
  }
}

/** Largo mínimo de la «Acción correctiva» al derivar un hallazgo a CAPA (el del formulario y el del servidor). */
export const CAPA_ACTION_MIN_LENGTH = 10
/** Largo máximo de la «Acción correctiva» (el del formulario y el del servidor). */
const CAPA_ACTION_MAX_LENGTH = 3000

/**
 * M17: la «Acción correctiva» de la CAPA parte con algo que el hallazgo ya traía, si alcanza como texto de una acción:
 * - la medida inmediata (la del ítem o la del catálogo), tal cual; o
 * - si no hay, una acción derivada mínima del propio hallazgo: «Corregir: <ítem> — <observación>». Los hallazgos de
 *   checklist no traen medida inmediata, pero su descripción ya es «<ítem> — <observación>» (`deriveFindings`).
 * Vacía si el hallazgo no trae texto útil: se escribe a mano, como siempre. La persona siempre puede cambiarla.
 */
export function capaActionFromFinding(finding: { immediateMeasure?: string | null; description?: string | null }): string {
  const measure = finding.immediateMeasure?.trim() ?? ""
  if (measure.length >= CAPA_ACTION_MIN_LENGTH) return measure
  const description = finding.description?.trim() ?? ""
  return description.length >= CAPA_ACTION_MIN_LENGTH ? `Corregir: ${description}`.slice(0, CAPA_ACTION_MAX_LENGTH) : ""
}

export function addDays(date: string, days: number): string {
  const value = new Date(`${date}T12:00:00.000Z`)
  value.setUTCDate(value.getUTCDate() + days)
  return value.toISOString().slice(0, 10)
}

/**
 * Próximo vencimiento de una programación, anclado a la fecha comprometida.
 *
 * Antes se calculaba `addDays(hoy, intervalDays)` al completar la ejecución
 * (A-12): una inspección mensual ejecutada con 20 días de atraso corría el
 * calendario 20 días, y el corrimiento se acumulaba hasta convertir una
 * obligación mensual en una de ~50 días sin que nada lo señalara.
 *
 * Avanza desde `dueOn` y, si eso sigue en el pasado, rueda en intervalos
 * completos hasta superar hoy: un programa diario abandonado seis meses genera
 * UNA ejecución, no 180.
 */
export function nextDueAfter(
  dueOn: string,
  intervalDays: number,
  today: string,
  options: { skipSundays?: boolean } = {},
): string {
  const next = rollForward(dueOn, intervalDays, today)
  // Un domingo pasa al lunes: sigue siendo posterior a hoy, y sólo se agrega
  // un día, así que la cadencia no se desordena.
  return options.skipSundays ? skipSunday(next) : next
}

function rollForward(dueOn: string, intervalDays: number, today: string): string {
  const step = Math.max(1, Math.trunc(intervalDays))
  let next = addDays(dueOn, step)
  if (next > today) return next
  // Salto directo en vez de bucle: con un programa diario abandonado años,
  // iterar día a día sería miles de vueltas.
  const gapDays = Math.floor((Date.parse(`${today}T12:00:00.000Z`) - Date.parse(`${next}T12:00:00.000Z`)) / 86_400_000)
  const periods = Math.floor(gapDays / step) + 1
  next = addDays(next, periods * step)
  // Red de seguridad ante bordes de redondeo: nunca devolver una fecha pasada.
  while (next <= today) next = addDays(next, step)
  return next
}

/**
 * Una programación está "vencida y accionable" sólo si además su plantilla
 * sigue aprobada: `materializeProgramRuns` salta las que no lo están y sólo
 * notifica, así que perseguirlas como vencidas manda al usuario a un botón
 * que no puede producir nada.
 *
 * Vive acá porque la regla la leen varios sitios —el KPI de la bandeja, el
 * filtro/badge de Programación, la celda de la tabla— y escrita más de una
 * vez ya se había desincronizado una.
 */
export function inspectionProgramIsOverdue(
  program: { isActive: boolean; templateApproved: boolean; nextDueOn: string },
  today: string,
): boolean {
  return program.isActive && program.templateApproved && program.nextDueOn < today
}

/* ── Origen de la inspección y oportunidad del cierre ──────────────────────
 * La certificación Mutual distingue las inspecciones del comité paritario de
 * las del Departamento de Prevención, y pide demostrar seguimiento de las
 * medidas que generan. El indicador de cierre oportuno responde eso: no cuántos
 * hallazgos hubo, sino cuántos se cerraron dentro del plazo comprometido.
 */

export const INSPECTION_ORIGIN_LABELS: Record<string, string> = {
  prevencion: "Departamento de Prevención",
  cphs: "Comité Paritario",
  mandante: "Mandante",
}

export interface FindingClosureRow {
  /** Plazo comprometido de la acción correctiva, `YYYY-MM-DD`. */
  targetDate: string | null
  /** Fecha de cierre efectivo, `YYYY-MM-DD`; `null` si sigue abierto. */
  closedOn: string | null
}

export interface TimelyClosureSummary {
  /** Hallazgos con acción correctiva y plazo comprometido. */
  tracked: number
  closedOnTime: number
  closedLate: number
  /** Abiertos cuyo plazo ya venció. */
  overdue: number
  openOnTime: number
  /** Porcentaje de cierre oportuno sobre lo ya resuelto o vencido; `null` si nada venció aún. */
  timelyPct: number | null
}

/**
 * Un hallazgo cerrado después de su plazo cuenta como cerrado, pero no como
 * cerrado a tiempo: si no se distinguen, un módulo que cierra todo con seis
 * meses de atraso se ve idéntico a uno que cumple.
 */
export function summarizeTimelyClosure(findings: FindingClosureRow[], asOf: string): TimelyClosureSummary {
  const tracked = findings.filter((finding) => finding.targetDate !== null)
  let closedOnTime = 0
  let closedLate = 0
  let overdue = 0
  let openOnTime = 0

  for (const finding of tracked) {
    const target = finding.targetDate!
    if (finding.closedOn) {
      if (finding.closedOn <= target) closedOnTime++
      else closedLate++
    } else if (target < asOf) {
      overdue++
    } else {
      openOnTime++
    }
  }

  // El denominador es lo que ya se puede juzgar: cerrado o vencido. Lo que
  // sigue abierto dentro de plazo no es ni cumplimiento ni incumplimiento.
  const judged = closedOnTime + closedLate + overdue
  return {
    tracked: tracked.length,
    closedOnTime,
    closedLate,
    overdue,
    openOnTime,
    timelyPct: judged === 0 ? null : Math.round((closedOnTime / judged) * 100),
  }
}

/**
 * Una ejecución está vencida sólo si sigue pendiente de hacerse. Una cancelada
 * —o ya ejecutada, o revisada— con fecha programada en el pasado no está
 * vencida: no hay nada que reclamar.
 *
 * Es la misma condición que el KPI "Vencidas" aplica en SQL
 * (`summarizeInspectionRuns`: `status IN ('planned','in_progress') AND
 * scheduled_for < today`). Vivía escrita a mano en la tarjeta móvil y, mal, en
 * la celda de la tabla de escritorio: ahí sólo se comparaba la fecha, así que
 * una inspección `Cancelada` se pintaba en rojo como "Vencida" mientras el KPI
 * la contaba en cero. Los dos árboles —`md:hidden` y `hidden md:block`— leen
 * ahora esta función.
 */
export function inspectionRunIsOverdue(
  run: { status: string; scheduledFor: string | null },
  today: string,
): boolean {
  if (run.status !== "planned" && run.status !== "in_progress") return false
  return run.scheduledFor !== null && run.scheduledFor < today
}

/**
 * Por qué una ejecución no tiene porcentaje de cumplimiento.
 *
 * `compliancePercent` es nulo cuando `summarizeCompliance` no encontró un solo
 * ítem puntuable respondido (`scored === 0`), y eso ocurre por dos motivos muy
 * distintos que la celda mostraba igual: la inspección todavía no se ejecutó, o
 * se ejecutó y todo lo respondido quedó fuera del puntaje (N/A, "no tiene",
 * ítems de registro). "No calculable" a secas obligaba a abrir la ejecución
 * para saber cuál de los dos era.
 *
 * A6 pide `title`/Tooltip para la jerga de dominio; esto es el texto de ese
 * atributo, y por eso empieza repitiendo la etiqueta de la celda.
 */
export function complianceUnavailableReason(status: string): string {
  if (status === "planned" || status === "in_progress") {
    return "No calculable: la inspección aún no se ejecuta."
  }
  if (status === "cancelled") {
    return "No calculable: la inspección se canceló sin ejecutarse."
  }
  return "No calculable: ningún ítem respondido puntúa para el cumplimiento (no aplica, no tiene o sólo registro)."
}
