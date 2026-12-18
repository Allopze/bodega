import type { StageTab } from "@/components/ui/stage-tabs"
import type {
  PartsNoteFilterSet, PartsNoteLineStage, PartsNoteStatus, PartsNoteTab, RecordPartStockStatus,
} from "@/lib/services/mantencion/parts/types"
import { isPartsNoteOpen, PARTS_NOTE_STATUSES } from "@/lib/mantencion/contracts"
import type { NoteActionKey } from "@/lib/services/mantencion/parts-notes/transitions"
import { parseNoteAgeParam } from "@/lib/mantencion/parts-notes-age"
import { isCivilDate } from "@/lib/validation/dates"
import type { Permission } from "@/modules/permissions"
import { formatDateRelative, formatQty } from "@/lib/utils"
import { IN_FAENA_STAGE_TEXT, LINE_STAGE_TEXT, LINE_STAGE_TONE, PARTIAL_ARRIVAL_TEXT } from "@/lib/mantencion/parts-note-status"
import { noteDeliveryText } from "@/lib/mantencion/parts-note-delivery"
import { parseQuantity } from "@/lib/mantencion/quantity"
import { toCents } from "@/lib/stock/quantity"
import { REASON_MIN_LENGTH } from "@/lib/validation/reason-thresholds"

// Ojo: sólo `import type` de los servicios. Este módulo lo importan componentes de cliente y los
// servicios traen la base de datos; un import de valor la metería en el bundle.

export type RawSearchParams = Record<string, string | string[] | undefined>

/**
 * Largo mínimo del motivo al rechazar una línea, anular una nota, liberar una reserva o conciliar sin movimiento: el umbral único
 * del repo (`REASON_MIN_LENGTH`, UI-NP-30). El diálogo y el servidor leen la misma cifra.
 */
export const NOTE_REASON_MIN = REASON_MIN_LENGTH
export const NOTE_REASON_MAX = 1000

/**
 * Mensajes del servidor que dicen que lo que se ve ya no es lo vigente: la línea o la nota ya no existen, ya no están pendientes,
 * ya se conciliaron, la reserva ya no está activa, la línea cambió de faena o la acción ya no vale para el estado actual. La
 * acción los marca como `stale` y la pantalla se refresca por esa bandera. Frases concretas, no «ya no» suelto (UI-NP-32, M4).
 */
const STALE_MESSAGES: readonly RegExp[] = [
  /ya no existe\./,
  /ya no está pendiente|ya no están pendientes/,
  /ya estaba conciliada\./,
  /ya no está activa\./,
  /cambió de faena mientras se resolvía/,
  /^La nota \S+ está .+: no se puede /,
]
export function isStaleNoteMessage(message: string | null | undefined): boolean {
  return !!message && STALE_MESSAGES.some((pattern) => pattern.test(message))
}

/** Participio de la decisión en lote, en singular y plural: lo que dice el aviso de «Descontar»/«Enviar»/«Rechazar» en lote. */
export const BULK_DONE = {
  comprar: ["enviada a compra", "enviadas a compra"],
  bodega: ["reservada de bodega", "reservadas de bodega"],
  rechazar: ["rechazada", "rechazadas"],
} as const satisfies Record<"comprar" | "bodega" | "rechazar", readonly [string, string]>

/** Filas por página de la bandeja: la búsqueda de la barra superior filtra la página cargada, así que es holgada. */
export const PARTS_NOTES_PAGE_SIZE = 50

export type InboxTab = PartsNoteTab | "por_conciliar"

/**
 * Las pestañas siguen el recorrido de la compra (fase 2, 2026-11-27): «Pendientes» (valor de URL `por_revisar`, que no cambia)
 * son las notas con alguna línea por resolver (y la cifra del Panel); «En compra», las que ya se enviaron a compra y aún
 * esperan su orden de compra; «En recepción», las que ya tienen OC (o llegaron en parte) y esperan lo que falta; «Cerradas»,
 * lo cerrado, lo rechazado y lo anulado. «Por conciliar» no es una lista de notas: son consumos de mecánicos sin stock.
 *
 * El nombre de una pestaña nunca es el de un estado que sólo tienen algunas de sus filas: la cola se llamaba «Por resolver»
 * (UI-NP-8) y dentro de ella unas notas decían «Por resolver» (`en_gestion`) junto a otras que decían «Enviada». Hoy la pestaña
 * es «Pendientes», como la columna «Líneas pendientes» que cuenta lo que falta decidir; los estados de las filas no cambian.
 */
export const INBOX_TAB_LABELS: Record<InboxTab, string> = {
  por_aprobar: "Por aprobar",
  por_revisar: "Pendientes",
  en_compra: "En compra",
  en_recepcion: "En recepción",
  cerradas: "Cerradas",
  por_conciliar: "Por conciliar",
}

const NOTE_TABS: readonly PartsNoteTab[] = ["por_aprobar", "por_revisar", "en_compra", "en_recepcion", "cerradas"]

/** Las pestañas donde la nota sigue abierta: ahí hay urgencias y días de espera que mirar. */
export const OPEN_NOTE_TABS: readonly PartsNoteTab[] = ["por_aprobar", "por_revisar", "en_compra", "en_recepcion"]

/** Pestañas de antes de la fase 2 que siguen llegando en enlaces guardados: la página las redirige a la de hoy. */
const LEGACY_TABS: ReadonlyMap<string, PartsNoteTab> = new Map([["pendientes", "por_revisar"], ["en_gestion", "en_compra"]])

/**
 * Pestaña con la que abre la bandeja cuando la URL no trae ninguna: quien administra las notas parte de lo que hay que
 * revisar; quien sólo compra (`mant:np:purchase` sin `mant:np:manage`), de lo que espera su orden de compra; quien sólo ve
 * las suyas, de las que están por revisar (ahí le pide algo jefatura). Quien aprueba y no resuelve (`approverOnly`) abre en «Por aprobar».
 */
export function defaultInboxTab(access: { canManage: boolean; canPurchase: boolean; approverOnly?: boolean }): PartsNoteTab {
  if (access.approverOnly) return "por_aprobar"
  return access.canPurchase && !access.canManage ? "en_compra" : "por_revisar"
}

function first(raw: RawSearchParams, key: string): string | undefined {
  const value = raw[key]
  const text = Array.isArray(value) ? value[0] : value
  const trimmed = text?.trim()
  return trimmed ? trimmed : undefined
}

/** «Por conciliar» sólo existe para quien administra las notas (`mant:np:manage`); «Por aprobar», para quien aprueba y no resuelve. */
export function isInboxTab(value: string | undefined, canManage: boolean, approverOnly = false): value is InboxTab {
  if (!value) return false
  if (value === "por_conciliar") return canManage
  if (value === "por_aprobar") return approverOnly
  return (NOTE_TABS as readonly string[]).includes(value)
}

/**
 * Permisos que abren la bandeja y la ficha: ver las de sus faenas, resolverlas, aprobarlas, comprarlas (la persona de compras que no
 * resuelve) o ver las que pidió uno mismo. El alcance de cada una lo pone el servidor (`noteVisibility`).
 */
export const PARTS_NOTES_VIEW_PERMISSIONS: Permission[] = ["mant:np:view_worksite", "mant:np:manage", "mant:np:purchase", "mant:np:view_own", "mant:np:approve"]

/**
 * Parámetros de la URL que son filtros (los que limpia «Limpiar filtros»; la pestaña `estado` y la página no). `situacion` es el
 * estado exacto —uno de los nueve— DENTRO de la pestaña; `urgencia`, `urgente` o `normal` (`urgente=1` es un atajo de `urgencia=urgente`);
 * `antiguedad`, el tramo de días en el estado actual (lo elige el gráfico); `desde`/`hasta`, el día en que se creó la nota.
 */
export const NOTE_FILTER_PARAMS = ["faena", "q", "situacion", "urgencia", "urgente", "destino", "antiguedad", "desde", "hasta", "solicitante", "equipo", "articulo"] as const

/**
 * Los estados exactos que la barra ofrece para afinar DENTRO de cada pestaña (`TAB_CONDITIONS`). «En compra» no ofrece
 * ninguno (la pestaña ya es el estado `en_compra`); «En recepción» ofrece sólo «Llegó una parte» (el resto de la pestaña
 * son notas `en_compra` con OC emitida, que se distinguen de las que ya recibieron algo).
 */
export const STATUSES_BY_TAB: Record<PartsNoteTab, readonly PartsNoteStatus[]> = {
  por_aprobar: [],
  por_revisar: ["enviada", "aceptada", "en_espera", "en_gestion"],
  en_compra: [],
  en_recepcion: ["recibida_parcial"],
  cerradas: ["cerrada", "rechazada", "anulada"],
}

export const URGENCY_OPTIONS = [{ value: "urgente", label: "Urgentes" }, { value: "normal", label: "Normales" }] as const

function isNoteStatus(value: string | undefined): value is PartsNoteStatus {
  return !!value && (PARTS_NOTE_STATUSES as readonly string[]).includes(value)
}

/**
 * Los filtros de la URL (todo menos la pestaña y la página), ya validados: un valor mal formado se ignora en vez de llegar a la
 * consulta. `urgencia=urgente` y su atajo `urgente=1` filtran lo mismo; `antiguedad` es el tramo de días en el estado actual.
 */
export function parsePartsNoteFilters(raw: RawSearchParams): PartsNoteFilterSet {
  const situacion = first(raw, "situacion")
  const urgencia = first(raw, "urgencia") ?? (first(raw, "urgente") === "1" ? "urgente" : undefined)
  const age = parseNoteAgeParam(first(raw, "antiguedad"))
  const desde = first(raw, "desde")
  const hasta = first(raw, "hasta")
  const worksiteId = first(raw, "faena")
  const q = first(raw, "q")
  const requester = first(raw, "solicitante")
  const equipment = first(raw, "equipo")
  const article = first(raw, "articulo")
  const destino = first(raw, "destino")
  return {
    ...(worksiteId ? { worksiteId } : {}),
    ...(q ? { q } : {}),
    ...(isNoteStatus(situacion) ? { status: situacion } : {}),
    ...(urgencia === "urgente" || urgencia === "normal" ? { urgent: urgencia === "urgente" } : {}),
    ...(age ? { age } : {}),
    ...(isCivilDate(desde) ? { from: desde } : {}),
    ...(isCivilDate(hasta) ? { to: hasta } : {}),
    ...(requester ? { requester } : {}),
    ...(equipment ? { equipment } : {}),
    ...(article ? { article } : {}),
    ...(destino === "faena" || destino === "taller" ? { destination: destino } : {}),
  }
}

/**
 * Cuántos filtros de «Más filtros» hay activos (estado exacto y destino): lo que dice el contador del botón. Solicitante, equipo y
 * repuesto ya no tienen control (los cubre la búsqueda, SIM-NP-1): un enlace viejo que los trae se ve como pastilla, no cuenta aquí.
 */
export function advancedFilterCount(filters: PartsNoteFilterSet): number {
  return [filters.status, filters.destination].filter(Boolean).length
}

/**
 * Los filtros que la pestaña puede usar (UI-NP-3). El estado exacto sólo es uno de los de su pestaña: si la URL trae otro (de la
 * pestaña anterior, que se queda al cambiar), no se consulta ni se dibuja, porque daría una pestaña vacía con su cifra mayor
 * que cero. La antigüedad sólo existe donde el gráfico se dibuja (las pestañas abiertas). «Por conciliar» no lista notas.
 */
export function filtersForTab(filters: PartsNoteFilterSet, tab: InboxTab): PartsNoteFilterSet {
  const next: PartsNoteFilterSet = { ...filters }
  if (tab === "por_conciliar" || !(STATUSES_BY_TAB[tab] as readonly string[]).includes(next.status ?? "")) delete next.status
  if (tab === "por_conciliar" || !(OPEN_NOTE_TABS as readonly string[]).includes(tab)) delete next.age
  return next
}

/** Hay algún filtro activo distinto de la pestaña. */
export function hasPartsNoteFilters(filters: PartsNoteFilterSet): boolean {
  return Object.values(filters).some((value) => value !== undefined)
}

/**
 * La URL de la bandeja (`?estado=&faena=&q=&situacion=&urgencia=&antiguedad=&desde=&hasta=&solicitante=&equipo=&articulo=&pagina=`)
 * como filtros. Sin `estado` rige `defaultTab` (`explicitTab: false`: la página redirige a una URL con `?estado=` para que la
 * pestaña quede marcada). Un enlace guardado con una pestaña de antes (`pendientes`, `en_gestion`) también pide redirigir, a la
 * de hoy. Un valor de pestaña que el usuario no puede ver («Por conciliar» sin `manage`) se trata como ausente.
 */
export function parsePartsNotesQuery(
  raw: RawSearchParams,
  canManage: boolean,
  defaultTab: PartsNoteTab = "por_revisar",
  approverOnly = false,
): { tab: InboxTab; explicitTab: boolean; page: number } & PartsNoteFilterSet {
  const estado = first(raw, "estado")
  const legacy = estado ? LEGACY_TABS.get(estado) : undefined
  const requested = legacy ?? estado
  const valid = isInboxTab(requested, canManage, approverOnly)
  const page = Number.parseInt(first(raw, "pagina") ?? "1", 10)
  return {
    tab: valid ? requested : defaultTab,
    explicitTab: valid && !legacy,
    ...parsePartsNoteFilters(raw),
    page: Number.isFinite(page) && page > 0 ? page : 1,
  }
}

/**
 * La URL de la bandeja con `patch` aplicado sobre la actual (`null` quita el parámetro): conserva la pestaña y los demás filtros
 * y descarta la página, porque al cambiar el conjunto el número de página ya no significa nada. Lo usan el gráfico de
 * antigüedad y la señal de urgentes. `URLSearchParams` codifica el `+` de «14+» como `%2B`.
 */
export function inboxHref(path: string, raw: RawSearchParams, patch: Record<string, string | null>): string {
  const params = new URLSearchParams()
  for (const key of Object.keys(raw)) {
    const value = first(raw, key)
    if (value) params.set(key, value)
  }
  params.delete("pagina")
  for (const [key, value] of Object.entries(patch)) {
    if (value === null) params.delete(key)
    else params.set(key, value)
  }
  const query = params.toString()
  return query ? `${path}?${query}` : path
}

/**
 * Los parámetros de la URL que lleva la exportación: la pestaña (salvo «Por conciliar», que no es una lista de notas) y los
 * filtros que la pestaña puede usar (`filtersForTab`). Un estado exacto o una antigüedad de otra pestaña no viajan: la
 * exportación sería distinta de lo que se ve en pantalla (I1). El servidor vuelve a leer lo que llega con `parsePartsNoteFilters`.
 */
export function exportParamsOf(raw: RawSearchParams, tab: InboxTab): Record<string, string | undefined> {
  const params: Record<string, string | undefined> = tab === "por_conciliar" ? {} : { estado: tab }
  const usable = filtersForTab(parsePartsNoteFilters(raw), tab)
  for (const key of NOTE_FILTER_PARAMS) {
    const dropped = (key === "situacion" && !usable.status) || (key === "antiguedad" && !usable.age)
    params[key] = dropped ? undefined : first(raw, key)
  }
  return params
}

/**
 * Pestañas en el orden del recorrido de la compra. `conciliation` es `null` cuando quien mira no puede conciliar: la pestaña
 * no se ofrece. `workTab` es la pestaña donde está el trabajo de quien mira (`defaultInboxTab`): su conteo lleva el naranja.
 */
export function buildPartsNotesTabs(counts: Record<PartsNoteTab, number>, conciliation: number | null, workTab: PartsNoteTab = "por_revisar", approverOnly = false): StageTab[] {
  const tabs: StageTab[] = NOTE_TABS.filter((tab) => tab !== "por_aprobar" || approverOnly).map((tab) => ({
    value: tab,
    label: INBOX_TAB_LABELS[tab],
    count: counts[tab],
    countTone: tab === workTab ? "signal" : undefined,
  }))
  if (conciliation !== null) tabs.push({ value: "por_conciliar", label: INBOX_TAB_LABELS.por_conciliar, count: conciliation, countTone: "signal" })
  return tabs
}

// El vocabulario de los estados vive en `lib/mantencion/parts-note-status.ts` (fuente única de la web, la app, el impreso y
// el Excel). Aquí se reexporta con los mismos nombres para quien ya lo importaba de esta ruta.
export { NOTE_STATUS_DETAIL, NOTE_STATUS_TEXT, NOTE_STATUS_TONE, PARTIAL_ARRIVAL_TEXT } from "@/lib/mantencion/parts-note-status"

/** Rótulo de cada acción de cabecera. Es el mismo de `NOTE_ACTIONS` (el servicio); una prueba cuida que no se separen. */
export const NOTE_ACTION_LABELS: Record<NoteActionKey, string> = {
  aceptar: "Aceptar",
  en_espera: "Poner en espera",
  rechazar: "Rechazar nota",
  anular: "Anular nota",
  reabrir: "Reabrir",
}

/**
 * Con UNA sola línea pendiente, lo que la cabecera de la ficha ya hace por la nota entera no se repite en la línea: «Aceptar y
 * enviar a compra» envía a Compras justo esa línea, igual que «Enviar esta línea a compra», y «Rechazar nota» rechaza justo esa
 * línea, igual que «Rechazar esta línea». Ofrecer los dos pares era mostrar el mismo gesto en dos niveles (8 controles para una
 * nota de una línea). Queda la cabecera, que es donde el servidor decide qué vale para quien mira (`allowedNoteActions`), y la
 * línea conserva lo que la cabecera no puede hacer («Reservar de bodega», «Armar solicitud…»). La regla sigue lo que la cabecera
 * ofrece de verdad: «Aceptar» sólo existe con la nota «enviada» (o en espera, donde la línea no actúa), así que en una nota
 * «aceptada» o «en gestión» la línea conserva «Enviar esta línea a compra». Con varias líneas pendientes no hay equivalencia:
 * cada línea conserva sus acciones y la cabecera las suyas, sobre toda la nota.
 */
export function lineActionsCoveredByHeader(pendingLines: number, headerActions: readonly NoteActionKey[]): { send: boolean; reject: boolean } {
  const single = pendingLines === 1
  return { send: single && headerActions.includes("aceptar"), reject: single && headerActions.includes("rechazar") }
}

/** Cuántas líneas pendientes hay: un número (la ficha) o las líneas mismas (la bandeja, sólo en «Pendientes»). */
const pendingCount = (pending: number | readonly unknown[]) => (typeof pending === "number" ? pending : pending.length)

/** «2 de 3»: las líneas que faltan resolver sobre el total de la nota. */
export function pendingLinesText(pending: number | readonly unknown[], total: number): string {
  return `${pendingCount(pending)} de ${total}`
}

/** Una nota sigue pendiente mientras esté abierta y le falten líneas por resolver. */
export function isNotePending(row: { status: PartsNoteStatus; pendingLines: number | readonly unknown[] }): boolean {
  return isPartsNoteOpen(row.status) && pendingCount(row.pendingLines) > 0
}

/** El cargo de una nota sin OT en una celda: los dos primeros (equipo, centro de costo o texto original) y cuántos más hay. */
export function chargesText(charges: readonly string[], shown = 2): string {
  if (charges.length <= shown) return charges.join(", ")
  return `${charges.slice(0, shown).join(", ")} +${charges.length - shown}`
}

/** «Hoy», «Ayer», «Hace 5 días»: desde cuándo espera la nota. */
export function ageText(createdAt: string, now: Date = new Date()): string {
  const text = formatDateRelative(createdAt, now)
  return text === "—" ? text : text.charAt(0).toUpperCase() + text.slice(1)
}

/**
 * Cuándo llega lo que falta de una nota en curso (M13), con la misma frase de la app del mecánico: «Llega el 18-12-2026» con la fecha
 * de la OC; con la nota en compra (o con una parte llegada) y sin fecha, «Sin fecha de llegada todavía». Una nota cerrada, rechazada
 * o anulada ya no espera nada, y en los demás estados (aún no se compra) no hay nada que decir: `null`.
 */
export function arrivalText(note: { status: PartsNoteStatus; estimatedDelivery: string | null }, now: number = Date.now()): string | null {
  return isPartsNoteOpen(note.status) ? noteDeliveryText({ state: note.status, estimatedDelivery: note.estimatedDelivery }, now) : null
}

// ── Etapa de una línea ───────────────────────────────────────────────────────

/** El rótulo de cada etapa de la línea: el de `LINE_STAGE_TEXT` (fuente única), con el nombre que ya tenía este módulo. */
export const STAGE_TEXT = LINE_STAGE_TEXT

/** Insignia de la etapa: el naranja signal es de lo pendiente («Pedido»); lo ya resuelto va en otro tono. */
export const STAGE_META: Record<PartsNoteLineStage, { label: string; variant: "signal" | "info" | "success" | "danger" }> = {
  pedido: { label: LINE_STAGE_TEXT.pedido, variant: LINE_STAGE_TONE.pedido },
  en_compra: { label: LINE_STAGE_TEXT.en_compra, variant: LINE_STAGE_TONE.en_compra },
  en_bodega: { label: LINE_STAGE_TEXT.en_bodega, variant: LINE_STAGE_TONE.en_bodega },
  rechazado: { label: LINE_STAGE_TEXT.rechazado, variant: LINE_STAGE_TONE.rechazado },
}

/**
 * La insignia de la etapa. Con llegada parcial (`partial`: llegó algo, pero no todo lo pedido) dice «Llegó una parte», en vez de
 * «Reservado», que daría la línea por cerrada (UI-NP-10). Sin OT lo que llega entra a stock libre de la faena, no queda reservado
 * para ninguna orden: dice «En la faena».
 */
export function stageMeta(stage: PartsNoteLineStage, hasWorkOrder: boolean, partial = false): (typeof STAGE_META)[PartsNoteLineStage] {
  if (stage === "en_bodega" && partial) return { label: PARTIAL_ARRIVAL_TEXT, variant: "signal" }
  return !hasWorkOrder && stage === "en_bodega" ? { label: IN_FAENA_STAGE_TEXT, variant: "success" } : STAGE_META[stage]
}

/**
 * El motivo de un evento del historial, con su rótulo. Algunos motivos ya lo traen dentro: «Vuelve a pendiente: se canceló la
 * solicitud REP-1 que la compraba. Motivo: …» (A7). Anteponerle otro «Motivo:» lo repetía dos veces en la misma línea (F111).
 */
export function eventReasonText(reason: string): string {
  return /\bmotivo:/i.test(reason) ? reason : `Motivo: ${reason}`
}

/** Un paso de la cadena. `label` es el texto completo («Llegó 2/5»); `word` y `figure` lo parten para que la cifra vaya en mono y la palabra en sans (UI-NP-21). */
export type ProgressStep = {
  key: "pedido" | "en_compra" | "llego" | "usado"
  label: string
  word: string
  figure: string | null
  state: "done" | "current" | "todo"
}

/**
 * La cadena «Pedido → En compra → Llegó 2/2 → Usado 1/2» de una línea. Una línea rechazada no avanza
 * (`null`: se dice «Rechazado» con su motivo). Los números sólo aparecen donde ya hay algo que contar;
 * el paso actual se marca con `aria-current` y peso, no sólo con color.
 */
export function lineProgress(
  line: { stage: PartsNoteLineStage; quantity: number; arrived: number; used: number },
  options: { usage?: boolean } = {},
): ProgressStep[] | null {
  if (line.stage === "rechazado") return null
  const usage = options.usage ?? true
  const arrived = line.stage === "en_bodega" ? line.arrived : 0
  const used = line.stage === "en_bodega" ? line.used : 0
  // Mientras falte algo por llegar, el paso actual es «Llegó», aunque ya se haya usado lo que sí llegó (UI-NP-10).
  const allArrived = arrived > 0 && toCents(arrived) >= toCents(line.quantity)
  const reached = line.stage === "pedido" ? 0 : line.stage === "en_compra" ? 1 : usage && used > 0 && allArrived ? 3 : 2
  // Lo llegado tiene que ser todo lo pedido; con OT, además, usado. Sin OT no hay consumo de una reserva: la cadena termina en lo
  // que llegó a la faena.
  const complete = allArrived && (!usage || toCents(used) >= toCents(arrived))
  const steps: Array<{ key: ProgressStep["key"]; word: string; figure: string | null }> = [
    { key: "pedido", word: "Pedido", figure: null },
    { key: "en_compra", word: "En compra", figure: null },
    { key: "llego", word: "Llegó", figure: arrived > 0 ? `${formatQty(arrived)}/${formatQty(line.quantity)}` : null },
    ...(usage ? [{ key: "usado" as const, word: "Usado", figure: arrived > 0 && used > 0 ? `${formatQty(used)}/${formatQty(arrived)}` : null }] : []),
  ]
  return steps.map(({ key, word, figure }, index) => ({
    key,
    word,
    figure,
    label: figure ? `${word} ${figure}` : word,
    state: complete || index < reached ? "done" : index === reached ? "current" : "todo",
  }))
}

// ── Consumos de la OT ────────────────────────────────────────────────────────

export type ConsumptionMeta = { label: string; variant: "success" | "signal" | "neutral" } | null

/** Estado de stock de un repuesto declarado en un registro; `no_aplica` (texto libre) no lleva insignia. */
export function consumptionMeta(status: RecordPartStockStatus): ConsumptionMeta {
  switch (status) {
    case "descontado": return { label: "Descontado", variant: "success" }
    case "pendiente_conciliar": return { label: "Pendiente de conciliar", variant: "signal" }
    case "revertido": return { label: "Revertido", variant: "neutral" }
    case "sin_movimiento": return { label: "Sin movimiento", variant: "neutral" }
    case "no_aplica": return null
  }
}

/**
 * «1,5» → 1,5 y «1.500» → 1500, como en el formulario de nueva nota y en la app (UI-NP-2). Una cantidad ilegible vale 0 y no pasa
 * la validación. Delega en el parser único (`parseQuantity`).
 */
export function parseQty(text: string): number {
  return parseQuantity(text) ?? 0
}

/** Cantidad para un campo de texto: coma decimal, sin ceros de más. */
export function qtyInputText(value: number): string {
  return String(Math.round(value * 100) / 100).replace(".", ",")
}

/**
 * Una cantidad de repuesto con su unidad, concordada: «2 bidones», «1,5 litros», «12 unidades». Es la forma de cualquier cifra de
 * una nota (la línea, lo libre, lo reservado, lo que se descuenta), en vez de un número pelado o el código crudo de la unidad
 * (UI-NP-9). Sin unidad, sólo el número.
 */
export function quantityWithUnit(value: number, unit?: string | null): string {
  return formatQty(value, unit?.trim() || undefined)
}
