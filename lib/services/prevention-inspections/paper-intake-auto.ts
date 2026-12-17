import { DETAIL_CONTROL_FIELDS, reportableFragments, textKey } from "@/lib/services/inspection-forms/detail-read"
import { normTurno, type HeaderField } from "@/lib/services/inspection-forms/header-read"
import type { PaperAutoRegister } from "@/lib/services/inspection-forms/paper-read"
import { formatDate } from "@/lib/utils"
import {
  acopladoColumn,
  buildRegisterInput,
  hintsFor,
  initialFormState,
  markNeedsConfirm,
  markOf,
  markTotals,
  meterWarning,
  stateGroupsFor,
  validateReview,
  vehicleLabelledType,
  visibleMarkIds,
} from "./paper-intake-form"
import { matchPerson } from "./paper-intake-people"
import type { IntakeAutoRegisterView, IntakePageReview, IntakePageStatus, RegisterIntakePageInput } from "./paper-intake-types"

/**
 * Registro automático de las páginas limpias (2026-12-16): qué página del «Reporte de Equipos» en
 * papel se registra sola y, si no, por qué. Puro: recibe la misma revisión que ve la persona
 * (`getIntakePageForReview`) y arma el formulario con las mismas reglas (`initialFormState`), sin que
 * nadie toque nada. Lo que se registra es exactamente lo que la revisión habría propuesto.
 *
 * «Limpia» es una página en la que una persona no tendría nada que decidir:
 * - la leyó Claude: es el único lector medido contra los papeles reales (encabezado: 220 datos bien y
 *   1 mal de 277; detalle: las 42 fallas esperadas, 2026-12-16);
 * - el equipo y la fecha quedaron leídos y ese equipo tiene un reporte programado sin registrar ese día;
 * - todo lo escrito a mano quedó propuesto: un horómetro que no cuadra o un renglón ilegible la dejan
 *   para revisar (un turno rotativo «B» no: la plantilla no tiene dónde guardarlo);
 * - el operador leído calza sin dudas con una persona de la faena en la lista de la plataforma
 *   (`matchPerson`, nivel `strict`: casi exacto y sin otro parecido); los nombres son lo que más se lee
 *   mal, así que uno dudoso lo elige una persona. El área ya figura en reportes registrados de la faena:
 *   una nueva la confirma una persona la primera vez;
 * - todas las filas que le tocan al equipo traen una marca clara y ninguna en Falla: las fallas siempre
 *   las ve una persona, porque levantan hallazgos y pueden dejar el equipo en «No operar»;
 * - no trae observaciones ni nada solucionado en el turno, salvo un «Sin novedad» o parecido: lo que se
 *   escribe ahí casi siempre es un problema, y en las 56 páginas medidas el único texto que no traía una
 *   palabra de falla era una («queda pegado el pedal de acercamiento»);
 * - trae lo que exige la versión aprobada (campos obligatorios y firmas).
 */

/** Versión de estas reglas: guardada con cada decisión, para volver a evaluar si cambian. */
export const AUTO_REGISTER_VERSION = "limpia/2026-12-16-personas"

/** Proveedores cuya lectura puede registrarse sola: sólo el medido contra los papeles. */
export const AUTO_REGISTER_PROVIDERS: readonly string[] = ["anthropic"]

export type AutoRegisterVerdict =
  | { clean: true; input: RegisterIntakePageInput }
  | { clean: false; reasons: string[] }

/**
 * Lo que la cola y la revisión dicen del registro automático de una página. Con el registro apagado
 * (o con otro lector) no se dice nada de las pendientes: esperan a una persona como siempre. Una
 * decisión con reglas viejas no cuenta: se vuelve a evaluar.
 */
export function autoRegisterView(page: {
  status: IntakePageStatus
  decided: PaperAutoRegister | null
  /** Terminaron las dos lecturas (encabezado y detalle). */
  readsDone: boolean
  /** Registro automático encendido y con Claude (`autoRegisterActive`). */
  active: boolean
}): IntakeAutoRegisterView {
  if (page.status === "registered") return page.decided?.status === "registered" ? { state: "registered" } : { state: "off" }
  if (page.status !== "pending" || !page.active) return { state: "off" }
  const current = page.decided?.version === AUTO_REGISTER_VERSION ? page.decided : null
  if (current) return current.status === "registered" ? { state: "off" } : { state: "skipped", reasons: current.reasons }
  return page.readsDone ? { state: "waiting" } : { state: "off" }
}

/** Lo leído entre comillas, en un renglón y corto: para que la persona lo busque en la foto. */
function quote(value: string): string {
  const text = value.replace(/\s+/g, " ").trim()
  return `«${text.length > 40 ? `${text.slice(0, 39).trimEnd()}…` : text}»`
}

function plural(count: number, one: string, many: string): string {
  return `${count} ${count === 1 ? one : many}`
}

/**
 * Un turno rotativo («A», «B», «C») o un número: la plantilla no tiene dónde guardarlo y la persona
 * también lo deja en blanco (10 de las 56 páginas medidas traen «B»). No es una duda.
 */
const UNRECORDABLE_TURNO = /^(?:[ABC]|\d+)$/

/** Campos del encabezado que, si traen tinta, tienen que quedar propuestos. */
const HEADER_CHECKS: readonly { field: HeaderField; suggested: "turno" | "horometroInicio" | "horometroTermino"; label: string }[] = [
  { field: "turno", suggested: "turno", label: "el turno" },
  { field: "inicio", suggested: "horometroInicio", label: "el horómetro de inicio" },
  { field: "termino", suggested: "horometroTermino", label: "el horómetro de término" },
]

/**
 * ¿Se registra sola la página? `today` (yyyy-mm-dd, el día de Chile) descarta un papel con fecha de
 * mañana, que la ventana de lectura admite para la persona pero no para un registro sin nadie.
 */
export function autoRegisterVerdict(review: IntakePageReview, options: { today: string }): AutoRegisterVerdict {
  const { extraction, requirements, header, detail, vehicles, hints, page } = review
  if (page.status !== "pending") return { clean: false, reasons: ["La página ya no está pendiente."] }
  if (!requirements) return { clean: false, reasons: ["No hay una versión aprobada del Reporte de Equipos."] }
  if (!extraction.tableFound) return { clean: false, reasons: ["No se reconoció la tabla del papel."] }
  if (header.view !== "done" || detail.view !== "done") return { clean: false, reasons: ["La lectura de la letra no terminó."] }
  const providers = [extraction.header?.provider, extraction.detail?.provider]
  if (!providers.every((provider) => provider && AUTO_REGISTER_PROVIDERS.includes(provider))) {
    return { clean: false, reasons: ["La letra no la leyó Claude: sólo esas páginas se registran solas."] }
  }

  const reasons: string[] = []
  const state = initialFormState(review, review.date)
  const read = header.read
  const suggestion = header.suggestion

  /* Equipo y fecha: el equipo leído tiene que estar esperando un reporte ese día. */
  if (!suggestion.date) {
    reasons.push(read?.fecha ? `La fecha leída (${quote(read.fecha)}) no calza con la del archivo.` : "No se pudo leer la fecha.")
  } else if (suggestion.date > options.today) {
    reasons.push("La fecha leída es posterior a hoy.")
  }
  const vehicle = vehicles.find((entry) => entry.id === state.vehicleId) ?? null
  if (!vehicle) {
    reasons.push(read?.equipo ? `El equipo leído (${quote(read.equipo)}) no calza con los de la faena.` : "No se pudo leer el equipo.")
  } else if (suggestion.date && !vehicle.plannedRunId) {
    reasons.push(`${vehicle.code} no tiene un reporte programado sin registrar para el ${formatDate(suggestion.date)}.`)
  }
  if (review.duplicateOf) reasons.push("Ya hay otra página registrada con el mismo N° impreso.")

  /* Lo escrito en el encabezado que no quedó propuesto. */
  for (const check of HEADER_CHECKS) {
    const raw = read?.[check.field]
    if (raw && check.field === "turno" && UNRECORDABLE_TURNO.test(normTurno(raw) ?? "")) continue
    if (raw && !suggestion[check.suggested]) reasons.push(`Lo leído en ${check.label} (${quote(raw)}) no cuadra.`)
    else if (!raw && extraction.header?.ink?.[check.field] === true) reasons.push(`Hay algo escrito en ${check.label} que no se pudo leer.`)
  }
  // Sólo contra una lectura de un día anterior al papel: un papel más antiguo que el último registrado
  // trae, con razón, un horómetro menor (los horómetros con fecha ya los valida `suggestFromHeader`).
  const lastMeter = vehicle ? hintsFor(hints, vehicle.id)?.lastMeter ?? null : null
  if (lastMeter && suggestion.date && lastMeter.date < suggestion.date && meterWarning(state.horometroInicio, lastMeter)) {
    reasons.push("El horómetro de inicio es menor que la última lectura registrada del equipo.")
  }

  /* El resto de la letra: el operador es alguien de la faena sin dudas, el área ya se usó y nada sin leer. */
  const detailRead = detail.read
  const detailInk = extraction.detail?.ink
  const knownAreas = new Set(hints.flatMap((hint) => hint.areas).map(textKey))
  const operador = detail.suggestion.operador
  // Con el motivo del operador ya dicho, «Falta el operador entrante» de la validación sobra.
  let operatorExplained = false
  if (operador) {
    const person = matchPerson(operador, review.people, "strict")
    if (!person || person.key !== state.operadorEntrante) {
      reasons.push(`El operador leído (${quote(operador)}) no calza sin dudas con nadie de la faena en la lista de personas: lo elige una persona.`)
      operatorExplained = true
    }
  } else if (detailRead?.operador || detailInk?.operador === true) {
    reasons.push("No se pudo leer el operador.")
    operatorExplained = true
  }
  const area = detail.suggestion.area
  if (area) {
    if (!knownAreas.has(textKey(area))) reasons.push(`El área ${quote(area)} no figura en reportes anteriores de la faena: la primera vez la confirma una persona.`)
  } else if (detailRead?.area || detailInk?.area === true) {
    reasons.push("No se pudo leer el área de trabajo.")
  }
  const control = detail.suggestion.controlMantencion
  if (DETAIL_CONTROL_FIELDS.some((field) => detailRead?.[field] && !control[field])) {
    reasons.push("Un valor del control de mantención no se pudo leer como número u hora.")
  } else if ((extraction.ink?.controlMantencion === true || detailInk?.control === true) && Object.keys(control).length === 0) {
    reasons.push("Hay algo escrito en el control de mantención que no se pudo leer.")
  }
  const NOTES = [
    { field: "observaciones", says: "El papel trae observaciones: las lee una persona", zone: "las observaciones" },
    { field: "solucionado", says: "El papel anota algo solucionado en el turno: lo lee una persona", zone: "lo solucionado en el turno" },
  ] as const
  for (const note of NOTES) {
    const text = detail.suggestion[note.field]
    if (text) {
      const reportable = reportableFragments(text)
      if (reportable.length > 0) reasons.push(`${note.says} (${quote(reportable[0]!)}).`)
    } else if (detailRead?.[note.field] || detailInk?.[note.field] === true) {
      reasons.push(`Hay algo escrito en ${note.zone} que no se pudo leer.`)
    }
  }

  /* Las filas: todas con una marca clara y ninguna en Falla. */
  const vehicleType = vehicle ? vehicleLabelledType(vehicles, vehicle.id) : null
  const groups = stateGroupsFor(vehicleType, requirements.sectionVehicleTypes, { extraction, acopladoOpen: false })
  const acopladoUsed = acopladoColumn(vehicleType, requirements.sectionVehicleTypes, extraction) === "used"
  const totals = markTotals(state, groups, acopladoUsed)
  if (totals.falla > 0) reasons.push(`El papel marca ${plural(totals.falla, "fila", "filas")} en Falla.`)
  if (totals.unanswered > 0) reasons.push(`${plural(totals.unanswered, "fila", "filas")} sin una marca clara.`)
  if (visibleMarkIds(groups).some((id) => markNeedsConfirm(markOf(state, id)))) {
    reasons.push("Las observaciones contradicen una fila marcada Normal.")
  }

  /* Lo que exige la versión aprobada (el equipo y la fecha ya se dijeron arriba). */
  const errors = validateReview(state, { requirements, vehicles, groups, acopladoUsed })
  for (const [key, message] of Object.entries(errors)) {
    if (key === "vehicleId" || key === "date" || (key === "marks" && totals.unanswered > 0)) continue
    if (key === "operadorEntrante" && operatorExplained) continue
    const reason = key === "firmas" ? "El papel no trae las tres firmas que exige la versión aprobada." : message
    if (!reasons.includes(reason)) reasons.push(reason)
  }

  if (reasons.length > 0) return { clean: false, reasons }
  return { clean: true, input: buildRegisterInput(page.id, state, groups) }
}
