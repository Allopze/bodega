import { LEGACY_POTENTIAL, re20PublicDataSchema } from "@/lib/services/prevention-incident-re20-schema"
import { RE20_TASK_DEFINITIONS } from "@/lib/prevention/incidents"
import { RE20_ATTACHMENT_LIMITS } from "@/lib/prevention/re20-attachment-limits"
import type { Re20Conflict, Re20Data, Re20Sensitive, Re20Task } from "./types"

/* Funciones puras del expediente: normalización, rutas de edición, tareas,
 * fusión de tres vías y detección del tipo real de un anexo. Sin React. */

/**
 * JSON con claves ordenadas y sin vacíos (`undefined`, `null`, `""`): compara
 * dos versiones del expediente por contenido. Postgres (`jsonb`) reordena las
 * claves y un campo escrito y luego borrado no es un cambio.
 */
export function stableJson(value: unknown): string {
  return JSON.stringify(stabilize(value)) ?? ""
}

function stabilize(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(stabilize)
  if (value && typeof value === "object") {
    const out: Record<string, unknown> = {}
    for (const key of Object.keys(value as Record<string, unknown>).sort()) {
      const entry = (value as Record<string, unknown>)[key]
      if (entry === undefined || entry === null || entry === "") continue
      out[key] = stabilize(entry)
    }
    return out
  }
  return value
}

export function copyJson<T>(value: T): T {
  if (value === undefined || value === null) return value
  return JSON.parse(JSON.stringify(value)) as T
}

export function newRe20Id(prefix: string) {
  return `${prefix}-${globalThis.crypto?.randomUUID?.() ?? `${Date.now()}-${Math.random().toString(36).slice(2)}`}`
}

/**
 * Lleva cualquier forma guardada (servidor, borrador local antiguo) a la
 * forma vigente con sus valores por defecto. Un árbol estructuralmente inválido
 * —un borrador a medias— no impide abrir el expediente: se conserva tal cual.
 */
export function normalizeRe20Data(raw: unknown): Re20Data {
  const parsed = re20PublicDataSchema.safeParse(raw ?? {})
  if (parsed.success) return parsed.data
  const source = (raw && typeof raw === "object" ? raw : {}) as Record<string, unknown>
  const withoutTree = re20PublicDataSchema.safeParse({ ...source, causalTree: undefined })
  if (withoutTree.success) {
    return { ...withoutTree.data, causalTree: (source.causalTree as Re20Data["causalTree"] | undefined) ?? { events: [], relations: [] } }
  }
  return { ...re20PublicDataSchema.parse({}), ...source } as Re20Data
}

export interface Re20ReportPrefill {
  narrative?: string | null
  potentialSeverity?: string | null
  /** «No lo sé»: el potencial guardado (Baja) no es una evaluación, así que no se precarga. */
  potentialUnsure?: boolean
  managerName?: string | null
  /** `todayInChile()`. */
  today: string
}

/**
 * El preliminar parte con lo que el reporte ya tiene (M3): relato, potencial,
 * jefatura (quien abre el expediente) y fecha. Sólo llena campos VACÍOS; quien
 * llama decide cuándo (expediente nunca guardado y sin borrador local).
 * `fields` son los ids cortos de lo que se llenó, para el aviso «Viene del reporte».
 */
export function re20PrefillFromReport(data: Re20Data, source: Re20ReportPrefill): { data: Re20Data; fields: string[] } {
  const fields: string[] = []
  const empty = (value: unknown) => typeof value !== "string" || value.trim() === ""
  let preliminary = data.preliminary
  let nearMiss = data.nearMiss
  const narrative = source.narrative?.trim()
  if (narrative && empty(preliminary.eventDescription)) {
    preliminary = { ...preliminary, eventDescription: narrative }
    fields.push("eventDescription")
  }
  const manager = source.managerName?.trim()
  if (manager && empty(preliminary.managerName)) {
    preliminary = { ...preliminary, managerName: manager }
    fields.push("managerName")
  }
  if (empty(preliminary.reportDate)) {
    preliminary = { ...preliminary, reportDate: source.today }
    fields.push("reportDate")
  }
  const potential = source.potentialUnsure ? undefined : LEGACY_POTENTIAL[(source.potentialSeverity ?? "").trim().toLowerCase()]
  if (potential && empty(nearMiss.potential)) {
    nearMiss = { ...nearMiss, potential }
    fields.push("potential")
  }
  return fields.length === 0 ? { data, fields } : { data: { ...data, preliminary, nearMiss }, fields }
}

/** Postgres entrega `2026-10-20 21:35:00+00`; el esquema reservado exige ISO 8601. */
function toIsoTimestamp(value?: string | null) {
  if (!value) return null
  const time = Date.parse(value)
  return Number.isFinite(time) ? new Date(time).toISOString() : null
}

export function emptyRe20Sensitive(knownAt?: string | null): Re20Sensitive {
  return {
    declarations: [],
    injuredInterview: { attachmentReferences: [] },
    injuryClinical: {},
    diat: { form: {}, status: "draft", knownAt: toIsoTimestamp(knownAt) },
  }
}

export function normalizeRe20Sensitive(raw: unknown, knownAt?: string | null): Re20Sensitive {
  const empty = emptyRe20Sensitive(knownAt)
  if (!raw || typeof raw !== "object") return empty
  const source = raw as Partial<Re20Sensitive> & { purpose?: unknown; historicalStatements?: unknown }
  return {
    declarations: Array.isArray(source.declarations) ? source.declarations : [],
    injuredInterview: { ...empty.injuredInterview, ...(source.injuredInterview ?? {}) },
    injuryClinical: { ...(source.injuryClinical ?? {}) },
    diat: { ...empty.diat, ...(source.diat ?? {}) },
  }
}

export type Re20Path = string | ReadonlyArray<string | number>

function pathParts(path: Re20Path): Array<string | number> {
  return typeof path === "string" ? path.split(".").filter(Boolean) : [...path]
}

/** Lee un valor anidado: `getIn(data, "preliminary.temperature")`. */
export function getIn(target: unknown, path: Re20Path): unknown {
  let current = target
  for (const part of pathParts(path)) {
    if (current == null || typeof current !== "object") return undefined
    current = (current as Record<string | number, unknown>)[part]
  }
  return current
}

/** Copia inmutable con `value` en `path`; crea los objetos intermedios que falten. */
export function setIn<T>(target: T, path: Re20Path, value: unknown): T {
  const parts = pathParts(path)
  if (parts.length === 0) return value as T
  const head = parts[0] as string | number
  const rest = parts.slice(1)
  const source = (target ?? (typeof head === "number" ? [] : {})) as Record<string | number, unknown> | unknown[]
  const clone = (Array.isArray(source) ? [...source] : { ...source }) as Record<string | number, unknown>
  clone[head] = setIn(clone[head], rest, value)
  return clone as T
}

/** Tarea guardada o, si nunca se tocó, la definida por el protocolo (sin escribirla). */
export function re20TaskOf(data: Pick<Re20Data, "tasks">, taskId: string): Re20Task {
  const stored = data.tasks.find((task) => task.id === taskId)
  if (stored) return stored
  const definition = RE20_TASK_DEFINITIONS.find((task) => task.id === taskId)
  return {
    id: taskId,
    sheet: definition?.sheet ?? "PASO A PASO",
    label: definition?.label ?? taskId,
    status: "pending",
    responsibleRole: definition?.role ?? null,
    responsibleUserId: null,
    dueAt: null,
    completedAt: null,
    note: null,
  }
}

/** Cambia el estado de una tarea; la materializa en `data.tasks` sólo cuando alguien la mueve. */
export function withRe20TaskStatus(data: Re20Data, taskId: string, status: Re20Task["status"], at = new Date().toISOString()): Re20Data {
  const next = { ...re20TaskOf(data, taskId), status, completedAt: status === "completed" ? at : null }
  const exists = data.tasks.some((task) => task.id === taskId)
  return { ...data, tasks: exists ? data.tasks.map((task) => task.id === taskId ? next : task) : [...data.tasks, next] }
}

/**
 * Fusión de tres vías del expediente (IR-12, F55). Antes sólo se miraba la sección de primer nivel: si otra persona
 * completaba una tarea y tú otra (`tasks`), o ella escribía el clima y tú la jefatura (`preliminary`), el expediente
 * pedía elegir «qué conservar» de cosas que no eran tuyas. Ahora se baja al dato: dentro de una sección los objetos se
 * fusionan campo por campo y las listas de elementos con `id` (tareas, medidas, evidencias), elemento por elemento. Sólo
 * es conflicto lo que ambos lados cambiaron a la vez y de forma distinta, y las secciones con reglas que cruzan sus listas
 * (el árbol de causas, el verificador de las medidas) se cuidan abajo.
 */
type Merge3 = { value: unknown; conflict: boolean }

const isPlainObject = (value: unknown): value is Record<string, unknown> => value !== null && typeof value === "object" && !Array.isArray(value)

type IdItem = Record<string, unknown> & { id: string }

/** Lista de objetos con `id` único: se puede fusionar por elemento. */
function isIdList(value: unknown): value is IdItem[] {
  if (!Array.isArray(value)) return false
  const ids = new Set<string>()
  for (const item of value) {
    if (!isPlainObject(item) || typeof item.id !== "string" || item.id === "" || ids.has(item.id)) return false
    ids.add(item.id)
  }
  return true
}

const sameSequence = (a: string[], b: string[]) => a.length === b.length && a.every((id, index) => id === b[index])

function mergeIdLists(before: IdItem[], local: IdItem[], remote: IdItem[]): Merge3 {
  const byId = (items: IdItem[]) => new Map(items.map((item) => [item.id, item]))
  const [b, l, r] = [byId(before), byId(local), byId(remote)]
  const merged = new Map<string, unknown>()
  for (const id of new Set([...b.keys(), ...l.keys(), ...r.keys()])) {
    const part = merge3(b.get(id), l.get(id), r.get(id))
    if (part.conflict) return { value: remote, conflict: true }
    if (part.value !== undefined) merged.set(id, part.value)
  }
  // Orden: el de quien reordenó lo que ya existía; si ambos lo reordenaron distinto, es conflicto.
  const stable = new Set([...b.keys()].filter((id) => l.has(id) && r.has(id)))
  const seq = (items: IdItem[]) => items.map((item) => item.id).filter((id) => stable.has(id))
  const [sb, sl, sr] = [seq(before), seq(local), seq(remote)]
  const localMoved = !sameSequence(sl, sb)
  const remoteMoved = !sameSequence(sr, sb)
  if (localMoved && remoteMoved && !sameSequence(sl, sr)) return { value: remote, conflict: true }
  const [first, second] = localMoved ? [local, remote] : [remote, local]
  const order = [...new Set([...first, ...second].map((item) => item.id))].filter((id) => merged.has(id))
  return { value: order.map((id) => merged.get(id)), conflict: false }
}

/** Un solo dato: sólo lo que cambió de un lado se fusiona; si ambos cambiaron distinto, es conflicto. */
function mergeAtomic(before: unknown, local: unknown, remote: unknown): Merge3 {
  const localChanged = stableJson(local) !== stableJson(before)
  const remoteChanged = stableJson(remote) !== stableJson(before)
  if (!localChanged) return { value: remote, conflict: false }
  if (!remoteChanged || stableJson(local) === stableJson(remote)) return { value: local, conflict: false }
  return { value: remote, conflict: true }
}

function merge3(before: unknown, local: unknown, remote: unknown): Merge3 {
  const localChanged = stableJson(local) !== stableJson(before)
  const remoteChanged = stableJson(remote) !== stableJson(before)
  if (!localChanged) return { value: remote, conflict: false }
  if (!remoteChanged || stableJson(local) === stableJson(remote)) return { value: local, conflict: false }
  // Los dos lados cambiaron, distinto: se baja al dato.
  const none = before === undefined || before === null
  if (isPlainObject(local) && isPlainObject(remote) && (none || isPlainObject(before))) {
    const base = (none ? {} : before) as Record<string, unknown>
    const out: Record<string, unknown> = {}
    let conflict = false
    for (const key of new Set([...Object.keys(base), ...Object.keys(local), ...Object.keys(remote)])) {
      const part = merge3(base[key], local[key], remote[key])
      if (part.conflict) conflict = true
      if (part.value !== undefined) out[key] = part.value
    }
    return { value: out, conflict }
  }
  if (isIdList(local) && isIdList(remote) && (none || isIdList(before))) return mergeIdLists(none ? [] : before as IdItem[], local, remote)
  return { value: remote, conflict: true }
}

/**
 * Secciones con una regla que cruza sus listas: fusionadas por elemento pueden quedar inválidas sin que nadie haya
 * chocado (el servidor las rechazaría al guardar). El árbol de causas es un solo dato: borrar un hecho y apuntar una
 * relación hacia él son cambios de lados distintos que juntos rompen `validateRe20CausalGraph`.
 */
const ATOMIC_SECTIONS: ReadonlySet<string> = new Set(["causalTree"])

/**
 * Reglas entre campos que la fusión por elemento no ve. Medidas: el verificador es distinto del responsable
 * (INV.DEF.ACC!B112, `re20PublicDataSchema`); una persona que lo pone de verificador y otra de responsable, sobre la
 * misma persona, dejan una medida inválida.
 */
const CROSS_FIELD_CLASH: Record<string, (value: unknown) => boolean> = {
  measures: (value) => Array.isArray(value) && value.some((measure) => isPlainObject(measure)
    && typeof measure.responsibleUserId === "string" && measure.responsibleUserId !== "" && measure.responsibleUserId === measure.verifierUserId),
}

/**
 * Fusión de tres vías: lo que sólo cambió aquí se conserva, lo que sólo cambió en el servidor se adopta, y lo que
 * cambió en ambos lados de forma distinta queda como conflicto de su sección (se muestra la versión del servidor hasta
 * que la persona elija). Si lo fusionado rompe una regla que ningún lado rompía por sí solo, también es conflicto.
 */
export function mergeWorkspaceDraft(base: Record<string, unknown>, local: Record<string, unknown>, remote: Record<string, unknown>) {
  const merged: Record<string, unknown> = {}
  const conflicts: Re20Conflict[] = []
  for (const key of new Set([...Object.keys(base), ...Object.keys(local), ...Object.keys(remote)])) {
    const part = ATOMIC_SECTIONS.has(key) ? mergeAtomic(base[key], local[key], remote[key]) : merge3(base[key], local[key], remote[key])
    const clash = CROSS_FIELD_CLASH[key]
    const breaksRule = !part.conflict && clash !== undefined && clash(part.value) && !clash(local[key]) && !clash(remote[key])
    if (part.conflict || breaksRule) {
      merged[key] = copyJson(remote[key])
      conflicts.push({ section: key, base: base[key], local: local[key], remote: remote[key] })
    } else {
      merged[key] = copyJson(part.value)
    }
  }
  return { merged, conflicts }
}

/**
 * Lo que queda en pantalla tras confirmarse un guardado con cambio incluido (`save(apply)`): lo confirmado (`sent`) más lo
 * que se escribió mientras el servidor respondía. Si nada cambió en ese lapso es exactamente `sent`; si algo cambió, la
 * fusión de tres vías conserva ambas cosas y, ante un choque en el mismo dato, gana lo confirmado.
 */
export function appliedAfterSave(before: Re20Data, current: Re20Data, sent: Re20Data): Re20Data {
  if (stableJson(current) === stableJson(before)) return sent
  return mergeWorkspaceDraft(before, current, sent).merged as Re20Data
}

/* ── Anexos ──────────────────────────────────────────────────────────────── */

export function bytesToBase64(bytes: Uint8Array) {
  let binary = ""
  for (let offset = 0; offset < bytes.length; offset += 0x8000) binary += String.fromCharCode(...bytes.subarray(offset, offset + 0x8000))
  return btoa(binary)
}

export function base64ToBytes(value: string) {
  const binary = atob(value)
  const bytes = new Uint8Array(binary.length)
  for (let index = 0; index < binary.length; index++) bytes[index] = binary.charCodeAt(index)
  return bytes
}

const ALLOWED = new Set<string>(RE20_ATTACHMENT_LIMITS.allowedMimeTypes)

/**
 * Tipo real por contenido, con las mismas firmas que acepta el servidor
 * (`detectRe20AttachmentMime`): el navegador declara el tipo por la extensión,
 * y una foto renombrada o un archivo sin tipo terminaba rechazado tras subirse.
 */
export function sniffRe20MimeType(bytes: Uint8Array): string | null {
  const at = (index: number) => bytes[index]
  if (bytes.length >= 4 && at(0) === 0x25 && at(1) === 0x50 && at(2) === 0x44 && at(3) === 0x46) return "application/pdf"
  if (bytes.length >= 3 && at(0) === 0xff && at(1) === 0xd8 && at(2) === 0xff) return "image/jpeg"
  if (bytes.length >= 8 && at(0) === 0x89 && at(1) === 0x50 && at(2) === 0x4e && at(3) === 0x47 && at(4) === 0x0d && at(5) === 0x0a && at(6) === 0x1a && at(7) === 0x0a) return "image/png"
  if (bytes.length >= 12 && at(0) === 0x52 && at(1) === 0x49 && at(2) === 0x46 && at(3) === 0x46 && at(8) === 0x57 && at(9) === 0x45 && at(10) === 0x42 && at(11) === 0x50) return "image/webp"
  if (bytes.length >= 1) {
    try {
      const text = new TextDecoder("utf-8", { fatal: true }).decode(bytes)
      if (!/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/.test(text)) return "text/plain"
    } catch {
      return null
    }
  }
  return null
}

export function isAllowedRe20MimeType(mimeType: string | null): mimeType is string {
  return mimeType !== null && ALLOWED.has(mimeType)
}

export function formatBytes(size: number) {
  if (size < 1024) return `${size} B`
  if (size < 1024 * 1024) return `${Math.round(size / 1024)} KB`
  return `${(size / (1024 * 1024)).toFixed(1).replace(".", ",")} MB`
}

/* ── Guardado con otra versión de por medio (IR-12, F55) ─────────────────── */

/** El servidor rechazó el guardado porque otra persona guardó antes (`savePreventionIncidentRe20Workspace`). */
export function isRe20VersionConflict(message: string | null | undefined) {
  return /Otra persona modificó el expediente/i.test(message ?? "")
}

/**
 * Lo que se le dice a quien guarda: el expediente no pide «recargar» —la pantalla trae sola lo que la otra persona guardó
 * y lo combina con lo escrito aquí—; pide revisar y volver a guardar. Si algo se pisó, aparece el aviso de diferencias.
 */
export const RE20_VERSION_CONFLICT_MESSAGE =
  "Otra persona guardó el expediente mientras trabajabas. Tus cambios siguen aquí: traemos lo que guardó y, si algo se pisa, te pedimos elegir qué conservar. Revisa y vuelve a guardar."

/* ── Etiquetas humanas de las secciones (conflictos, faltantes) ──────────── */

export const RE20_SECTION_LABELS: Record<string, string> = {
  methodology: "Método de análisis",
  methodologyNote: "Nota sobre el método",
  tasks: "Avance de las etapas",
  team: "Equipo investigador",
  conflictOfInterestNotes: "Conflictos de interés",
  preliminary: "Informe preliminar",
  affectedPerson: "Persona afectada",
  evidences: "Evidencias",
  definitive: "Informe definitivo",
  causalTree: "Árbol de causas",
  measures: "Medidas",
  nearMiss: "Cuasi accidente",
  attachmentIds: "Anexos",
  legacy: "Datos anteriores",
}

export function re20SectionLabel(section: string) {
  return RE20_SECTION_LABELS[section] ?? "Otros datos del expediente"
}

/** Qué cambió un guardado del expediente (`changeSet` de la línea de tiempo): secciones y tareas, en español. */
export function re20ChangeSummary(changeSet: unknown): string | null {
  const set = (changeSet ?? {}) as { sections?: unknown; tasks?: unknown }
  const sections = Array.isArray(set.sections) ? [...new Set((set.sections as string[]).map(re20SectionLabel))] : []
  const tasks = Array.isArray(set.tasks) ? (set.tasks as Array<{ label?: string; status?: string }>)
    .map((task) => `${task.label ?? "Tarea"} (${task.status === "completed" ? "completada" : task.status === "in_progress" ? "en curso" : task.status === "blocked" ? "bloqueada" : "pendiente"})`) : []
  const parts = [...sections, ...tasks]
  return parts.length > 0 ? parts.join(" · ") : null
}

/** « por Nombre» de quien completó la tarea (lo fija el servidor), o vacío si no consta o no está en la lista. */
export function re20DoneBy(task: Re20Task, people: ReadonlyArray<{ id: string; name: string }>) {
  const name = people.find((person) => person.id === task.completedByUserId)?.name
  return name ? ` por ${name}` : ""
}
