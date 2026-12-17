import { sectionAppliesToVehicleType } from "@/lib/prevention/inspections"
import { REPORTE_EQUIPOS_SECTIONS } from "@/lib/sst/definitions/reporte-equipos-sections"
import { proposedResult } from "@/lib/services/inspection-forms/paper-read"
import type { HeaderSuggestion } from "@/lib/services/inspection-forms/header-read"
import { observationComment, observationsByRow, type DetailSuggestion } from "@/lib/services/inspection-forms/detail-read"
import { keysForNames, matchPerson, orderPeople } from "@/lib/services/prevention-inspections/paper-intake-people"
import type {
  IntakeDetailReview,
  IntakeHeaderReview,
  IntakeMarkResult,
  IntakePageReview,
  IntakePerson,
  IntakeVehicleHints,
  IntakeVehicleOption,
  RegisterIntakePageInput,
} from "@/lib/services/prevention-inspections/paper-intake-types"

/**
 * Lógica pura de la revisión de una página del «Reporte de Equipos» en papel: el estado del
 * formulario, sus valores iniciales (lo que leyó la máquina), qué filas le corresponden al equipo,
 * la validación previa al envío y el armado de `RegisterIntakePageInput`. Sin React ni servidor,
 * para poder probarla sin montar la pantalla.
 *
 * Vive en `lib/` y no junto a la pantalla porque el registro automático de las páginas limpias
 * (`paper-intake-auto.ts`) arma el mismo formulario en el servidor: lo que se registra solo es
 * exactamente lo que la revisión habría propuesto, sin que nadie toque nada.
 */

export type ClosingResult = RegisterIntakePageInput["closing"]["result"]

export interface MarkState {
  /** `null` = sin responder: la persona decide mirando la foto. */
  result: IntakeMarkResult | null
  comment: string
  /**
   * Aviso para la persona: la fila quedó así por lo que dicen las observaciones y conviene mirarla en la
   * foto. Se resalta «Revisar» hasta que la persona la toque (`confirmed`).
   */
  note?: string | null
  /** La persona cambió el resultado de la fila: lo que lean las observaciones ya no la toca. */
  confirmed?: boolean
}

export interface ReviewFormState {
  vehicleId: string
  /** yyyy-mm-dd */
  date: string
  folio: string
  turno: string
  area: string
  /** Clave de la persona elegida de la lista (`IntakePerson.key`); "" = sin elegir. Nunca un nombre tecleado. */
  operadorEntrante: string
  /** Ídem; "" = el papel no lo nombra. */
  operadorSaliente: string
  horometroInicio: string
  horometroTermino: string
  /** Por id de ítem: el del camión (`luces`) y el del acoplado (`acoplado_luces`). */
  marks: Record<string, MarkState>
  controlMantencion: Record<string, string>
  observaciones: string
  solucionado: string
  /** `null` = el que sale de las fallas (`defaultClosingResult`). Al elegir uno, deja de seguirlas. */
  resultado: ClosingResult | null
  restrictions: string
  firmas: { entrante: boolean; saliente: boolean; supervisor: boolean }
  /** Clave del supervisor de turno elegido; "" = sin nombre (su firma queda «Firma sin nombre en el papel»). */
  supervisor: string
}

/* ── Qué filas le corresponden al equipo ──────────────────────────────────── */

const CAMION_SECTION_IDS = ["estado_camion", "exclusivo_carga", "exclusivo_camion"] as const
const ACOPLADO_SECTION_ID = "estado_acoplado"
const CONTROL_SECTION_ID = "control_mantencion"
export const ACOPLADO_PREFIX = "acoplado_"

export interface StateRowDef {
  /** Id del ítem del camión (`luces`). */
  id: string
  label: string
  /** Id del ítem del acoplado (`acoplado_luces`); `null` si el equipo no lleva acoplado. */
  acopladoId: string | null
}

export interface StateGroupDef {
  sectionId: string
  title: string
  rows: StateRowDef[]
}

function sectionById(sectionId: string) {
  return REPORTE_EQUIPOS_SECTIONS.find((section) => section.id === sectionId)
}

function sectionApplies(
  sectionId: string,
  vehicleType: string | null,
  sectionVehicleTypes: Record<string, string[] | null>,
): boolean {
  return sectionAppliesToVehicleType({ appliesToVehicleTypes: sectionVehicleTypes[sectionId] ?? null }, vehicleType)
}

/** «4. Estado del camión / maquinaria» → «Estado del camión / maquinaria». */
function plainTitle(title: string): string {
  return title.replace(/^\d+\.\s*/, "")
}

export function vehicleLabelledType(vehicles: readonly IntakeVehicleOption[], vehicleId: string): string | null {
  return vehicles.find((vehicle) => vehicle.id === vehicleId)?.type ?? null
}

/**
 * Cómo va la columna del acoplado en la revisión:
 * - `excluded`: el tipo del equipo no lleva acoplado (grúa horquilla, cargador…): no se muestra.
 * - `used`: el papel trae la columna llena: se muestra y sus filas sin responder piden revisión.
 * - `collapsed`: el equipo podría llevarlo (o no se sabe su tipo) pero el papel no trae marcas ahí: se
 *   pliega tras «Mostrar la columna del acoplado», por si la lectura no vio unas marcas que sí están.
 */
export type AcopladoColumn = "excluded" | "used" | "collapsed"

export function acopladoColumn(
  vehicleType: string | null,
  sectionVehicleTypes: Record<string, string[] | null>,
  extraction: IntakePageReview["extraction"],
): AcopladoColumn {
  if (!sectionApplies(ACOPLADO_SECTION_ID, vehicleType, sectionVehicleTypes)) return "excluded"
  return acopladoUsedOnPaper(extraction) ? "used" : "collapsed"
}

/** Lo que decide qué filas y columnas se ven, además del tipo del equipo. */
export interface StateLayout {
  /** La lectura del papel: con el tipo del equipo desconocido, los bloques exclusivos salen sólo si traen marcas. */
  extraction: IntakePageReview["extraction"]
  /** La persona abrió la columna plegada del acoplado. */
  acopladoOpen: boolean
}

/** ¿El papel trae alguna marca (en la columna del camión) en estas filas? */
function paperMarksIn(extraction: IntakePageReview["extraction"], itemIds: ReadonlySet<string>): boolean {
  return extraction.rows.some((row) => itemIds.has(row.itemId) && row.camion.mark !== "blank")
}

/**
 * Las filas de las secciones de estado que le corresponden al equipo. Con el tipo conocido manda la
 * regla de la sección (la de la versión aprobada o, si no declara, la de la definición vigente). Sin
 * equipo elegido o con un tipo desconocido van las filas comunes y los bloques exclusivos que el papel
 * trae marcados (con la tabla sin reconocer, todos: la persona marca mirando la foto).
 */
export function stateGroupsFor(
  vehicleType: string | null,
  sectionVehicleTypes: Record<string, string[] | null>,
  layout: StateLayout,
): StateGroupDef[] {
  const column = acopladoColumn(vehicleType, sectionVehicleTypes, layout.extraction)
  const withAcoplado = column === "used" || (column === "collapsed" && layout.acopladoOpen)
  const typeKnown = Boolean(vehicleType?.trim())
  const groups: StateGroupDef[] = []
  for (const sectionId of CAMION_SECTION_IDS) {
    const section = sectionById(sectionId)
    if (!section || !sectionApplies(sectionId, vehicleType, sectionVehicleTypes)) continue
    const conditional = (sectionVehicleTypes[sectionId]?.length ?? 0) > 0
    if (conditional && !typeKnown && layout.extraction.tableFound
      && !paperMarksIn(layout.extraction, new Set(section.items.map((item) => item.id)))) continue
    groups.push({
      sectionId,
      title: plainTitle(section.title),
      rows: section.items.map((item) => ({
        id: item.id,
        // El papel rotula con punto final («Luces.»); en la pantalla sobra.
        label: item.label.replace(/\.$/, ""),
        acopladoId: withAcoplado ? `${ACOPLADO_PREFIX}${item.id}` : null,
      })),
    })
  }
  return groups
}

/** Los ítems de «Control de mantención» (id y rótulo), tal como los define el papel. */
export function controlMantencionItems(): { id: string; label: string; numeric: boolean }[] {
  return (sectionById(CONTROL_SECTION_ID)?.items ?? []).map((item) => ({
    id: item.id,
    label: item.label,
    numeric: item.kind === "number",
  }))
}

/** Ids de ítems visibles (camión y, si lleva, acoplado), en el orden del papel. */
export function visibleMarkIds(groups: readonly StateGroupDef[]): string[] {
  return groups.flatMap((group) => group.rows.flatMap((row) => (row.acopladoId ? [row.id, row.acopladoId] : [row.id])))
}

/* ── Estado inicial: lo que leyó la máquina ───────────────────────────────── */

/**
 * Filas con algo en la columna del acoplado desde las cuales se la da por usada. Quien lleva
 * acoplado lo marca fila por fila; en las 56 páginas reales medidas (2026-12-09) los restos de
 * línea impresa y los garabatos que cruzan desde la columna vecina llegaron a 5 filas.
 */
const ACOPLADO_MIN_ROWS = 8

/**
 * ¿El papel trae la columna del acoplado llena? Si no, el equipo no lleva acoplado y no hay nada que
 * revisar ahí: las filas no se resaltan, no se completan con «Normal» y no se propone ninguna marca.
 */
export function acopladoUsedOnPaper(extraction: IntakePageReview["extraction"]): boolean {
  return extraction.rows.filter((row) => row.acoplado.mark !== "blank").length >= ACOPLADO_MIN_ROWS
}

export function initialMarks(extraction: IntakePageReview["extraction"]): Record<string, MarkState> {
  const acopladoUsed = acopladoUsedOnPaper(extraction)
  const marks: Record<string, MarkState> = {}
  for (const row of extraction.rows) {
    marks[row.itemId] = { result: proposedResult(row.camion), comment: "" }
    marks[`${ACOPLADO_PREFIX}${row.itemId}`] = { result: acopladoUsed ? proposedResult(row.acoplado) : null, comment: "" }
  }
  return marks
}

export function initialFormState(review: IntakePageReview, date: string): ReviewFormState {
  const { extraction, page } = review
  const firmas = extraction.ink?.firmas
  // Lo manuscrito que leyó la máquina (si ya terminó): equipo, turno y horómetros llegan propuestos.
  const suggestion = review.header?.suggestion
  const state: ReviewFormState = {
    vehicleId: suggestion?.vehicleId && review.vehicles.some((vehicle) => vehicle.id === suggestion.vehicleId) ? suggestion.vehicleId : "",
    date,
    folio: extraction.folio ?? page.folio ?? "",
    turno: suggestion?.turno ?? "",
    area: "",
    operadorEntrante: "",
    operadorSaliente: "",
    horometroInicio: suggestion?.horometroInicio ?? "",
    horometroTermino: suggestion?.horometroTermino ?? "",
    marks: initialMarks(extraction),
    controlMantencion: {},
    observaciones: "",
    solucionado: "",
    resultado: null,
    restrictions: "",
    firmas: { entrante: firmas?.entrante ?? false, saliente: firmas?.saliente ?? false, supervisor: firmas?.supervisor ?? false },
    supervisor: "",
  }
  // El resto de la letra (operador, área, control, observaciones) y las fallas que éstas nombran.
  return review.detail?.view === "done" ? applyDetailSuggestion(state, review.detail.suggestion, extraction, review.people) : state
}

/**
 * Lo leído del encabezado cuando la lectura termina con la pantalla ya abierta: completa sólo lo que
 * la persona no tocó (campo vacío y, para la fecha, la misma con que se abrió). Nunca pisa lo tecleado.
 */
export function applyHeaderSuggestion(
  state: ReviewFormState,
  suggestion: HeaderSuggestion,
  options: { openedDate: string; vehicleIds: readonly string[] },
): ReviewFormState {
  const next = { ...state }
  if (!next.vehicleId && suggestion.vehicleId && options.vehicleIds.includes(suggestion.vehicleId)) next.vehicleId = suggestion.vehicleId
  if (next.date === options.openedDate && suggestion.date) next.date = suggestion.date
  if (!next.turno.trim() && suggestion.turno) next.turno = suggestion.turno
  if (!next.horometroInicio.trim() && suggestion.horometroInicio) next.horometroInicio = suggestion.horometroInicio
  if (!next.horometroTermino.trim() && suggestion.horometroTermino) next.horometroTermino = suggestion.horometroTermino
  return next
}

/** Campo del formulario ↔ campo del encabezado leído. */
const HEADER_FIELD_OF = {
  vehicleId: { read: "equipo", suggested: "vehicleId" },
  date: { read: "fecha", suggested: "date" },
  turno: { read: "turno", suggested: "turno" },
  horometroInicio: { read: "inicio", suggested: "horometroInicio" },
  horometroTermino: { read: "termino", suggested: "horometroTermino" },
} as const

/**
 * El aviso bajo un campo del encabezado según lo leído: si el valor es el propuesto, que se confirme
 * con la foto; si se leyó algo pero no calzó (equipo de otra faena, fecha fuera de rango, horómetro
 * que no cuadra), qué se leyó, para que la persona lo busque en la foto. `undefined` = nada que decir.
 */
export function headerFieldNote(
  field: keyof typeof HEADER_FIELD_OF,
  value: string,
  header: IntakeHeaderReview | undefined,
): string | undefined {
  if (!header || header.view !== "done") return undefined
  const { read, suggested } = HEADER_FIELD_OF[field]
  const proposal = header.suggestion[suggested]
  if (proposal && value === proposal) return "Leído del papel: confírmalo con la foto."
  const raw = header.read?.[read]?.trim()
  if (!proposal && raw) return `Se leyó «${raw.slice(0, 30)}», pero no calza: revísalo en la foto.`
  return undefined
}

/* ── El resto de la letra: operador, área, control, observaciones y las fallas ── */

/**
 * Cruza las observaciones con las filas del papel (columna del camión; el acoplado no se toca):
 * - una falla sin comentario recibe lo que la observación dice de esa fila;
 * - una fila sin responder que la observación da por mala se propone en Falla, con su aviso;
 * - una fila en Normal que la observación da por mala conserva el resultado y lleva el aviso;
 * - una fila que la persona ya tocó (`confirmed`) no se toca nunca.
 * Lo de «solucionado durante el turno» sólo completa el comentario de una falla que siga sin él
 * (el papel de la H-15 del 23-11: FALLA en neumáticos y «Neumáticos 50%» en solucionado); no propone
 * ni avisa nada. Devuelve el mismo objeto si no cambió nada.
 */
export function fuseObservationMarks(
  marks: Record<string, MarkState>,
  extraction: IntakePageReview["extraction"],
  observaciones: string | null,
  solucionado: string | null = null,
): Record<string, MarkState> {
  const byRow = observationsByRow(observaciones)
  const solved = observationsByRow(solucionado)
  if (byRow.size === 0 && solved.size === 0) return marks
  const camionRows = new Set(extraction.rows.map((row) => row.itemId))
  let next = marks
  for (const [itemId, { fragments, failure }] of byRow) {
    if (!camionRows.has(itemId)) continue
    const current = marks[itemId] ?? { result: null, comment: "" }
    if (current.confirmed) continue
    let patch: Partial<MarkState> | null = null
    if (current.result === "non_conforming" && current.comment.trim() === "") {
      patch = { comment: observationComment(fragments) }
    } else if (current.result === null && failure) {
      patch = {
        result: "non_conforming",
        comment: observationComment(fragments),
        note: `Propuesto por las observaciones: «${fragments.join("; ")}». Confírmalo con la foto.`,
      }
    } else if (current.result === "conforming" && failure) {
      patch = { note: `Las observaciones dicen «${fragments.join("; ")}»: revisa la foto.` }
    }
    if (!patch) continue
    if (next === marks) next = { ...marks }
    next[itemId] = { ...current, ...patch }
  }
  for (const [itemId, { fragments }] of solved) {
    if (!camionRows.has(itemId)) continue
    const current = next[itemId] ?? { result: null, comment: "" }
    if (current.confirmed || current.result !== "non_conforming" || current.comment.trim() !== "") continue
    if (next === marks) next = { ...marks }
    next[itemId] = { ...current, comment: `Solucionado en el turno: ${observationComment(fragments)}`.slice(0, 500) }
  }
  return next
}

/** Algún ítem de «Control de mantención» llegó propuesto. */
export function hasControlSuggestion(suggestion: DetailSuggestion): boolean {
  return Object.values(suggestion.controlMantencion).some((value) => Boolean(value))
}

/**
 * Lo leído del resto de la letra del papel: operador, área, control de mantención, observaciones y
 * solucionado completan sólo lo que la persona no tocó (campo vacío), y las observaciones se cruzan con
 * las filas del estado. El operador entra como la persona de la lista que corresponde a lo leído, si
 * hay una clara (`matchPerson`, nivel `probable`). Sirve al abrir la página y cuando la lectura termina
 * con la pantalla abierta.
 */
export function applyDetailSuggestion(
  state: ReviewFormState,
  suggestion: DetailSuggestion,
  extraction: IntakePageReview["extraction"],
  people: readonly IntakePerson[],
): ReviewFormState {
  const next = { ...state }
  if (!next.operadorEntrante && suggestion.operador) next.operadorEntrante = matchPerson(suggestion.operador, people, "probable")?.key ?? ""
  if (!next.area.trim() && suggestion.area) next.area = suggestion.area
  const control = { ...state.controlMantencion }
  for (const [itemId, value] of Object.entries(suggestion.controlMantencion)) {
    if (value && !(control[itemId] ?? "").trim()) control[itemId] = value
  }
  next.controlMantencion = control
  if (!next.observaciones.trim() && suggestion.observaciones) next.observaciones = suggestion.observaciones
  if (!next.solucionado.trim() && suggestion.solucionado) next.solucionado = suggestion.solucionado
  next.marks = fuseObservationMarks(state.marks, extraction, suggestion.observaciones, suggestion.solucionado)
  return next
}

/** Campo del formulario ↔ campo del detalle leído (el operador tiene su propio aviso: `operatorReadNote`). */
const DETAIL_FIELD_OF = {
  area: "area",
  observaciones: "observaciones",
  solucionado: "solucionado",
} as const

/** Lo que se muestra de lo leído: en un renglón y sin pasar de 30 caracteres. */
const READ_PREVIEW_CHARS = 30

/**
 * El aviso bajo un campo del detalle según lo leído: si el valor es el propuesto, que se confirme con la
 * foto; si no hubo propuesta pero se transcribió algo (la zona del papel trae tinta), qué se leyó para que
 * la persona lo busque en la foto. `undefined` = nada que decir.
 */
export function detailFieldNote(
  field: keyof typeof DETAIL_FIELD_OF,
  value: string,
  detail: IntakeDetailReview | undefined,
): string | undefined {
  if (!detail || detail.view !== "done") return undefined
  const key = DETAIL_FIELD_OF[field]
  const proposal = detail.suggestion[key]
  if (proposal && value === proposal) return "Leído del papel: confírmalo con la foto."
  const raw = detail.read?.[key]?.replace(/\s+/g, " ").trim()
  if (!proposal && raw) return `Se leyó «${raw.slice(0, READ_PREVIEW_CHARS).trimEnd()}»: revísalo en la foto.`
  return undefined
}

/* ── Personas: operador entrante, saliente y supervisor ───────────────────── */

/**
 * El aviso bajo el operador entrante: qué se leyó en el papel, para compararlo con la persona elegida.
 * Si la lectura no calza con nadie de la lista, lo dice. `undefined` = no hay nada leído.
 */
export function operatorReadNote(selectedKey: string, review: Pick<IntakePageReview, "detail" | "people">): string | undefined {
  if (review.detail.view !== "done") return undefined
  const written = review.detail.suggestion.operador
  const raw = review.detail.read?.operador?.replace(/\s+/g, " ").trim() || written
  if (!raw) return undefined
  const shown = raw.slice(0, READ_PREVIEW_CHARS).trimEnd()
  const proposed = matchPerson(written, review.people, "probable")
  if (proposed && proposed.key === selectedKey) return `En el papel se leyó «${shown}»: confírmalo con la foto.`
  if (!proposed && !selectedKey) return `En el papel se leyó «${shown}», pero no calza claro con nadie de la lista: búscalo por nombre.`
  return `En el papel se leyó «${shown}».`
}

/** Quienes operaron el equipo en sus últimos reportes, ya como personas de la lista. */
function vehicleOperatorKeys(review: Pick<IntakePageReview, "hints" | "people">, vehicleId: string): string[] {
  return keysForNames(vehicleId ? hintsFor(review.hints, vehicleId)?.operators ?? [] : [], review.people)
}

/** Operador entrante: primero lo más parecido a lo escrito en el papel; después, quienes operaron el equipo. */
export function entranteChoices(review: Pick<IntakePageReview, "detail" | "hints" | "people">, vehicleId: string): IntakePerson[] {
  return orderPeople(review.people, {
    written: review.detail.view === "done" ? review.detail.suggestion.operador : null,
    preferredKeys: vehicleOperatorKeys(review, vehicleId),
    prefer: "operators",
  })
}

/**
 * Operador saliente: el papel trae sólo su firma. Entrega el equipo al entrante, así que primero van
 * quienes lo operaron en los últimos reportes (sin repetir al entrante elegido).
 */
export function salienteChoices(review: Pick<IntakePageReview, "hints" | "people">, vehicleId: string, entranteKey: string): IntakePerson[] {
  return orderPeople(review.people, { preferredKeys: vehicleOperatorKeys(review, vehicleId), exclude: entranteKey ? [entranteKey] : [], prefer: "operators" })
}

/** Supervisor de turno: el papel trae sólo su firma. Primero quienes firmaron con nombre los últimos reportes de la faena. */
export function supervisorChoices(review: Pick<IntakePageReview, "recentSupervisors" | "people">): IntakePerson[] {
  return orderPeople(review.people, { preferredKeys: keysForNames(review.recentSupervisors, review.people), prefer: "accounts" })
}

export function markOf(state: Pick<ReviewFormState, "marks">, itemId: string): MarkState {
  return state.marks[itemId] ?? { result: null, comment: "" }
}

/**
 * Cambia una fila por lo que hizo la persona. Elegir un resultado (o dejarlo sin responder) la da por
 * confirmada: el aviso de las observaciones y el cruce posterior ya no la tocan.
 */
export function patchMark(marks: Record<string, MarkState>, itemId: string, patch: Partial<MarkState>): Record<string, MarkState> {
  const current = marks[itemId] ?? { result: null, comment: "" }
  return { ...marks, [itemId]: { ...current, ...patch, ...(patch.result !== undefined ? { confirmed: true } : {}) } }
}

/** ¿La fila trae un aviso de las observaciones que la persona todavía no resolvió? */
export function markNeedsConfirm(mark: MarkState): boolean {
  return Boolean(mark.note) && !mark.confirmed
}

/** El resultado de cierre que sigue a las fallas mientras la persona no elija uno. */
export function defaultClosingResult(marks: readonly { result: IntakeMarkResult | null }[]): ClosingResult {
  return marks.some((mark) => mark.result === "non_conforming") ? "operativo_con_observaciones" : "operativo"
}

/**
 * Cuántas filas visibles están en falla y cuántas por responder, para el resumen del pie. Las filas del
 * acoplado sólo cuentan como «por responder» si el papel trae algo en esa columna.
 */
export function markTotals(state: Pick<ReviewFormState, "marks">, groups: readonly StateGroupDef[], acopladoUsed: boolean) {
  let falla = 0
  let unanswered = 0
  for (const id of visibleMarkIds(groups)) {
    const result = markOf(state, id).result
    if (result === "non_conforming") falla += 1
    else if (result === null && (acopladoUsed || !id.startsWith(ACOPLADO_PREFIX))) unanswered += 1
  }
  return { falla, unanswered }
}

/**
 * «Marcar como Normal las filas sin responder»: sólo la columna del camión y, si el papel trae algo
 * en la del acoplado, también esa. Nunca inventa 25 marcas de un acoplado que el equipo no lleva.
 */
export function fillUnansweredNormal(
  state: ReviewFormState,
  groups: readonly StateGroupDef[],
  acopladoUsed: boolean,
): ReviewFormState {
  const marks = { ...state.marks }
  for (const group of groups) {
    for (const row of group.rows) {
      const ids = row.acopladoId && acopladoUsed ? [row.id, row.acopladoId] : [row.id]
      for (const id of ids) {
        if (markOf(state, id).result === null) marks[id] = { result: "conforming", comment: "" }
      }
    }
  }
  return { ...state, marks }
}

/* ── Validación ───────────────────────────────────────────────────────────── */

/** Qué campo del formulario respalda cada ítem de identificación de la plantilla. */
const FIELD_BY_ITEM_ID: Record<string, keyof ReviewFormState & string> = {
  turno: "turno",
  area_trabajo: "area",
  operador_entrante: "operadorEntrante",
  operador_saliente: "operadorSaliente",
  folio_papel: "folio",
  horometro_inicio: "horometroInicio",
  horometro_termino: "horometroTermino",
}

const FIELD_LABEL: Record<string, string> = {
  turno: "el turno",
  area: "el área de trabajo",
  operadorEntrante: "el operador entrante",
  operadorSaliente: "el operador saliente",
  folio: "el N° del reporte",
  horometroInicio: "el horómetro de inicio",
  horometroTermino: "el horómetro de término",
}

const ISO_DAY = /^\d{4}-\d{2}-\d{2}$/
const METER = /^\d+([.,]\d+)?$/

/** «134.122,5» no es válido: la plantilla pide la lectura sin separador de miles. */
export function parseMeter(value: string): number | null {
  const text = value.trim()
  if (!METER.test(text)) return null
  return Number(text.replace(",", "."))
}

export interface ReviewContext {
  requirements: NonNullable<IntakePageReview["requirements"]>
  vehicles: readonly IntakeVehicleOption[]
  groups: readonly StateGroupDef[]
  acopladoUsed: boolean
}

/** Errores por campo; vacío = se puede enviar. Las claves son las del formulario (`vehicleId`, `date`…, `firmas`, `marks`). */
export function validateReview(state: ReviewFormState, context: ReviewContext): Record<string, string> {
  const errors: Record<string, string> = {}
  const { requirements } = context

  if (!state.vehicleId || !context.vehicles.some((vehicle) => vehicle.id === state.vehicleId)) {
    errors.vehicleId = "Elige el equipo del reporte."
  }
  if (!ISO_DAY.test(state.date)) errors.date = "Indica la fecha del turno."

  const required = new Set(requirements.requiredItemIds)
  for (const [itemId, field] of Object.entries(FIELD_BY_ITEM_ID)) {
    if (!required.has(itemId)) continue
    const value = state[field as keyof ReviewFormState]
    if (typeof value === "string" && value.trim() === "") errors[field] = `Falta ${FIELD_LABEL[field] ?? "este dato"}.`
  }

  const turnoValues = requirements.turnoOptions.map((option) => option.value)
  if (state.turno && turnoValues.length > 0 && !turnoValues.includes(state.turno)) errors.turno = "Elige uno de los turnos."

  const inicio = state.horometroInicio.trim() === "" ? null : parseMeter(state.horometroInicio)
  const termino = state.horometroTermino.trim() === "" ? null : parseMeter(state.horometroTermino)
  if (state.horometroInicio.trim() !== "" && inicio === null && !errors.horometroInicio) {
    errors.horometroInicio = "Escribe sólo números, sin separador de miles."
  }
  if (state.horometroTermino.trim() !== "" && termino === null && !errors.horometroTermino) {
    errors.horometroTermino = "Escribe sólo números, sin separador de miles."
  }
  if (inicio !== null && termino !== null && termino < inicio && !errors.horometroTermino) {
    errors.horometroTermino = "El término no puede ser menor que el inicio."
  }

  // Un ítem de estado marcado como obligatorio en la versión aprobada tiene que traer respuesta.
  const missingRows = visibleMarkIds(context.groups).filter((id) => {
    if (!required.has(id)) return false
    return markOf(state, id).result === null
  })
  if (missingRows.length > 0) errors.marks = `Faltan ${missingRows.length} filas obligatorias por responder.`

  if (!requirements.allowMissingSignatures && !(state.firmas.entrante && state.firmas.saliente && state.firmas.supervisor)) {
    errors.firmas = "La versión aprobada del reporte exige las tres firmas. Marca las que trae el papel."
  }
  return errors
}

/* ── Armado del envío ─────────────────────────────────────────────────────── */

function textOrNull(value: string): string | null {
  const text = value.trim()
  return text === "" ? null : text
}

function meterOrNull(value: string): string | null {
  const text = value.trim()
  return text === "" ? null : text.replace(",", ".")
}

/**
 * `RegisterIntakePageInput` desde el estado del formulario. Las secciones que no le corresponden al
 * equipo se omiten, y sólo viajan las filas con respuesta (una sin responder no es «Normal»).
 */
export function buildRegisterInput(
  pageId: string,
  state: ReviewFormState,
  groups: readonly StateGroupDef[],
): RegisterIntakePageInput {
  const marks = visibleMarkIds(groups).flatMap((itemId) => {
    const mark = markOf(state, itemId)
    if (!mark.result) return []
    return [{ itemId, result: mark.result, comment: mark.result === "non_conforming" ? textOrNull(mark.comment) : null }]
  })

  const controlMantencion: Record<string, string> = {}
  for (const item of controlMantencionItems()) {
    const value = (state.controlMantencion[item.id] ?? "").trim()
    if (value !== "") controlMantencion[item.id] = item.numeric ? value.replace(",", ".") : value
  }

  const resultado = state.resultado ?? defaultClosingResult(marks)
  return {
    pageId,
    vehicleId: state.vehicleId,
    date: state.date,
    folio: textOrNull(state.folio),
    turno: textOrNull(state.turno),
    area: textOrNull(state.area),
    operadorEntrante: state.operadorEntrante || null,
    operadorSaliente: state.operadorSaliente || null,
    horometroInicio: meterOrNull(state.horometroInicio),
    horometroTermino: meterOrNull(state.horometroTermino),
    controlMantencion,
    marks,
    observaciones: textOrNull(state.observaciones),
    solucionado: textOrNull(state.solucionado),
    closing: {
      result: resultado,
      restrictions: textOrNull(state.restrictions),
      signatures: { ...state.firmas },
      supervisor: state.supervisor || null,
    },
  }
}

/* ── Avisos de horómetro y sugerencias ────────────────────────────────────── */

export function hintsFor(hints: readonly IntakeVehicleHints[], vehicleId: string): IntakeVehicleHints | null {
  return hints.find((entry) => entry.vehicleId === vehicleId) ?? null
}

/** Aviso (no bloquea) si el inicio es menor que la última lectura conocida del equipo. */
export function meterWarning(inicio: string, lastMeter: IntakeVehicleHints["lastMeter"]): { value: number; date: string } | null {
  if (!lastMeter) return null
  const start = parseMeter(inicio)
  const last = parseMeter(lastMeter.value)
  if (start === null || last === null || start >= last) return null
  return { value: last, date: lastMeter.date }
}

/** Los equipos con reporte programado ese día sin registrar van primero. */
export function plannedVehicles(vehicles: readonly IntakeVehicleOption[]): IntakeVehicleOption[] {
  return vehicles.filter((vehicle) => vehicle.plannedRunId !== null)
}

/** Motivos de descarte que ofrece la pantalla. */
export const DISCARD_REASONS = [
  { value: "no_es_reporte", label: "No es un reporte de equipo" },
  { value: "duplicada", label: "Página duplicada" },
  { value: "ilegible", label: "Ilegible" },
  { value: "otro", label: "Otro motivo" },
] as const

export type DiscardReasonValue = (typeof DISCARD_REASONS)[number]["value"]

/** El texto del motivo que viaja al servidor; «otro» exige el detalle. */
export function discardReasonText(reason: DiscardReasonValue, detail: string): string | null {
  const option = DISCARD_REASONS.find((entry) => entry.value === reason)
  if (!option) return null
  const text = detail.trim()
  if (reason === "otro") return text === "" ? null : `Otro: ${text}`
  return text === "" ? option.label : `${option.label}: ${text}`
}
