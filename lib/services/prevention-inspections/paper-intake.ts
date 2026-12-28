import { createHash } from "node:crypto"
import { and, asc, desc, eq, gt, gte, inArray, isNotNull, lt, lte, ne, sql } from "drizzle-orm"
import { db } from "@/db"
import {
  fuelEquipmentTypes,
  fuelMeterReadings,
  fuelVehicles,
  mantEquipmentProfiles,
  mantRecords,
  preventionInspectionAnswers,
  preventionInspectionIntakePages,
  preventionInspectionRunDocuments,
  preventionInspectionRuns,
  preventionInspectionTemplates,
  users,
  workerPositions,
  workers,
  worksites,
  worksiteUsers,
} from "@/db/schema"
import {
  history,
  NOT_FOUND,
  requireAccess,
  scopeCondition,
  type InspectionAccess,
} from "@/lib/services/prevention-inspections-access"
import { assertInspectionOperationEnabled } from "./module-toggle"
import { completeInspectionRun, createInspectionRun } from "./runs"
import { holdPolicyForInspectionDate } from "@/lib/prevention/equipment-holds"
import { addRunDocument, deleteRunDocument } from "./evidence"
import { inspectionErrorCodeOf } from "./errors"
import { splitUploadIntoPages } from "@/lib/services/inspection-forms/split-pages"
import {
  EMPTY_READ,
  PAPER_ROW_ITEM_IDS,
  proposedResult,
  readReporteEquiposPage,
  type PaperReadResult,
} from "@/lib/services/inspection-forms/read-reporte-equipos"
import {
  EMPTY_SUGGESTION,
  headerReadView,
  headerReadWanted,
  inkGated,
  resolvePaperDate,
  suggestFromHeader,
  type KnownMeterReading,
} from "@/lib/services/inspection-forms/header-read"
import {
  EMPTY_DETAIL_SUGGESTION,
  detailInkGated,
  detailReadView,
  suggestFromDetail,
  textKey,
} from "@/lib/services/inspection-forms/detail-read"
import { kickPaperHeaderReads, paperHeaderReaderAvailable } from "./paper-header-reads"
import { autoRegisterView } from "./paper-intake-auto"
import { autoRegisterActive, loadPaperReaderSettings } from "@/lib/services/inspection-forms/paper-reader-settings"
import { effectiveMeterSql } from "@/lib/services/mantencion/unit-sql"
import type {
  IngestUploadResult,
  IntakeDetailReview,
  IntakeHeaderReview,
  IntakePageReview,
  IntakePageStatus,
  IntakePageSummary,
  IntakePerson,
  IntakeTemplateRequirements,
  IntakeVehicleHints,
  IntakeVehicleOption,
  RegisterIntakePageInput,
  RegisterIntakePageResult,
} from "./paper-intake-types"
import type { ChecklistDefinition } from "@/lib/sst/types"
import type { WorksiteScope } from "@/lib/auth/scope"
import { operatingAccount } from "@/lib/auth/self-service-accounts"
import { REPORTE_EQUIPOS_SECTION_VEHICLE_TYPES, REPORTE_EQUIPOS_SECTIONS } from "@/lib/sst/definitions/reporte-equipos-sections"
import { generateStorageName } from "@/lib/services/prevention-documents/utils"
import { mkdirp, removeFile, writeBuffer } from "@/lib/storage/helpers"
import { createInspectionEvidencePath, resolveInspectionEvidenceDir, resolveStorageFile } from "@/lib/storage/config"
import { isUniqueViolation, safeActionMessage } from "@/lib/action-error"
import { nanoid } from "@/lib/id"
import { formatDate, todayInChile } from "@/lib/utils"
import { vehicleLabel } from "@/lib/services/fleet"
import { logger } from "@/lib/logger"

/* ── Carga masiva del Reporte de Equipos en papel (2026-12-09) ────────────
 * El supervisor sube el PDF de CamScanner del día; cada página queda como
 * PENDIENTE con su lectura local y una persona la revisa y la registra como la
 * ejecución del equipo y día. El registro pasa por las mismas puertas que una
 * transcripción a mano (`createInspectionRun` → `addRunDocument` →
 * `completeInspectionRun`): hallazgos, cumplimiento, historial y acreditación
 * PDTP salen de las mismas reglas, no de un atajo.
 */

const TEMPLATE_CODE = "reporte_equipos"
const PERMISSION_INGEST = "prevention:inspections:ingest"
const PERMISSION_EXECUTE = "prevention:inspections:execute"

/** Cuando el papel trae la firma pero no se reconoce el nombre, la plataforma lo dice en vez de inventarlo. */
export const SIGNATURE_WITHOUT_NAME = "Firma sin nombre en el papel"

/**
 * Filas comunes del papel (1 a 19): las que le tocan a todo equipo. Las de los
 * bloques exclusivos (cargador, ampliroll) sólo cuentan para la cola si el papel
 * trae una marca en ellas: en blanco, la revisión las oculta mientras no sepa el
 * tipo del equipo, y la cola no sabe el tipo (2026-12-16: a cada grúa le sumaba
 * 6 «filas por revisar» que la revisión no muestra).
 */
const COMMON_ROW_IDS: ReadonlySet<string> = new Set(
  REPORTE_EQUIPOS_SECTIONS.find((section) => section.id === "estado_camion")?.items.map((item) => item.id) ?? [],
)

/** Secciones del papel que NO son una fila NORMAL/FALLA. */
const FREE_SECTIONS = new Set(["identificacion", "horometro", "control_mantencion", "observaciones"])

/* ── Piezas puras ─────────────────────────────────────────────────────────── */

/** `true` si `yyyy-mm-dd` es un día real del calendario. */
function isRealDate(iso: string): boolean {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(iso)
  if (!match) return false
  const [year, month, day] = [Number(match[1]), Number(match[2]), Number(match[3])]
  const probe = new Date(Date.UTC(year, month - 1, day))
  return probe.getUTCFullYear() === year && probe.getUTCMonth() === month - 1 && probe.getUTCDate() === day
}

/**
 * La fecha que lleva el nombre del archivo del escáner («Report De Equipos
 * 02-12-2026.pdf», «report 23-11-2026.pdf», «reporte 2-12-26.pdf») como
 * `yyyy-mm-dd`, o `null` si no trae una fecha válida. Es una sugerencia: la
 * persona la corrige al revisar cada página.
 */
export function dateFromFileName(fileName: string | null | undefined): string | null {
  if (!fileName) return null
  const pattern = /(?<!\d)(\d{1,2})[-_./ ](\d{1,2})[-_./ ](\d{4}|\d{2})(?!\d)/g
  for (const match of fileName.matchAll(pattern)) {
    const day = Number(match[1])
    const month = Number(match[2])
    const rawYear = match[3]!
    const year = rawYear.length === 2 ? 2000 + Number(rawYear) : Number(rawYear)
    const iso = `${year}-${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}`
    if (isRealDate(iso)) return iso
  }
  return null
}

type SectionIndex = {
  /** ítem de fila NORMAL/FALLA → sección que lo contiene. */
  markSection: Map<string, string>
  /** ítems de «Control de mantención». */
  controlItems: Set<string>
  /** sección → tipos de equipo a los que corresponde (`null` = todos). */
  sectionTypes: Map<string, string[] | null>
}

/**
 * Tipos de equipo de una sección: los que declara la versión aprobada y, si no
 * declara ninguno (la v02), los de la definición vigente. Así la grúa horquilla
 * no ve ni registra el acoplado, el ampliroll ni los ítems de cargador aunque
 * Prevención todavía no apruebe la v03.
 */
export function sectionVehicleTypesOf(section: { id: string; appliesToVehicleTypes?: readonly string[] | null }): string[] | null {
  const declared = section.appliesToVehicleTypes
  if (declared && declared.length > 0) return [...declared]
  const fallback = REPORTE_EQUIPOS_SECTION_VEHICLE_TYPES[section.id]
  return fallback ? [...fallback] : null
}

function indexDefinition(definition: ChecklistDefinition): SectionIndex {
  const markSection = new Map<string, string>()
  const controlItems = new Set<string>()
  const sectionTypes = new Map<string, string[] | null>()
  for (const section of definition.sections) {
    sectionTypes.set(section.id, sectionVehicleTypesOf(section))
    if (section.id === "control_mantencion") {
      for (const item of section.items) controlItems.add(item.id)
    } else if (!FREE_SECTIONS.has(section.id)) {
      for (const item of section.items) markSection.set(item.id, section.id)
    }
  }
  return { markSection, controlItems, sectionTypes }
}

/** La sección corresponde al equipo; con el tipo desconocido corresponde todo (como el motor). */
function sectionApplies(types: string[] | null | undefined, vehicleType: string | null): boolean {
  return !types || !vehicleType || types.includes(vehicleType)
}

export type IntakeAnswerRow = {
  sectionId: string
  itemId: string
  result: "conforming" | "non_conforming" | "not_applicable" | "recorded"
  value?: string | null
  comment?: string | null
}

const text = (value: string | null | undefined) => {
  const trimmed = value?.trim()
  return trimmed ? trimmed : null
}

/**
 * Los nombres de las personas elegidas en la revisión, ya resueltos desde la
 * lista de la página (`resolveIntakePeople`): el formulario manda claves, nunca
 * un nombre tecleado.
 */
export interface IntakePeopleNames {
  operadorEntrante: string | null
  operadorSaliente: string | null
  supervisor: string | null
}

/**
 * Respuestas del run a partir de lo que confirmó la persona. Pura: es lo que
 * decide qué dice el reporte. Lo vacío no se envía (el motor lo toma como «sin
 * responder»), las filas de una sección que no corresponde al equipo se omiten
 * y `operador_saliente` sí se graba cuando viene.
 */
export function buildIntakeAnswers(
  input: RegisterIntakePageInput,
  definition: ChecklistDefinition,
  vehicleType: string | null,
  names: IntakePeopleNames,
): IntakeAnswerRow[] {
  const index = indexDefinition(definition)
  const rows: IntakeAnswerRow[] = []
  const recorded = (sectionId: string, itemId: string, value: string | null | undefined) => {
    const clean = text(value)
    if (clean) rows.push({ sectionId, itemId, result: "recorded", value: clean })
  }
  recorded("identificacion", "turno", input.turno)
  recorded("identificacion", "area_trabajo", input.area)
  recorded("identificacion", "operador_entrante", names.operadorEntrante)
  recorded("identificacion", "operador_saliente", names.operadorSaliente)
  recorded("identificacion", "folio_papel", input.folio)
  recorded("horometro", "horometro_inicio", input.horometroInicio)
  recorded("horometro", "horometro_termino", input.horometroTermino)
  for (const [itemId, value] of Object.entries(input.controlMantencion)) {
    if (index.controlItems.has(itemId)) recorded("control_mantencion", itemId, value)
  }

  // Una fila marcada dos veces queda con la última marca.
  const marks = new Map(input.marks.map((mark) => [mark.itemId, mark]))
  for (const mark of marks.values()) {
    const sectionId = index.markSection.get(mark.itemId)
    if (!sectionId || !sectionApplies(index.sectionTypes.get(sectionId), vehicleType)) continue
    rows.push({ sectionId, itemId: mark.itemId, result: mark.result, comment: text(mark.comment) })
  }

  recorded("observaciones", "observaciones", input.observaciones)
  recorded("observaciones", "solucionado", input.solucionado)
  return rows
}

/**
 * Firmas del acta: sólo las que el papel trae. El nombre del operador saliente
 * y del supervisor no se inventa: sin elegir a nadie se registra «Firma sin
 * nombre en el papel». El entrante es el operador del encabezado.
 */
export function buildIntakeSignatures(input: RegisterIntakePageInput, names: IntakePeopleNames): { role: string; name: string }[] {
  const signatures: { role: string; name: string }[] = []
  const { signatures: present } = input.closing
  if (present.entrante) signatures.push({ role: "operador_entrante", name: text(names.operadorEntrante) ?? SIGNATURE_WITHOUT_NAME })
  if (present.saliente) signatures.push({ role: "operador_saliente", name: text(names.operadorSaliente) ?? SIGNATURE_WITHOUT_NAME })
  if (present.supervisor) signatures.push({ role: "supervisor_turno", name: text(names.supervisor) ?? SIGNATURE_WITHOUT_NAME })
  return signatures
}

/**
 * Las personas elegidas, resueltas desde la lista de la página. Una clave que
 * no está en la lista (otra faena fuera de alcance, un trabajador dado de baja
 * mientras se revisaba, una clave inventada) no se registra.
 */
export function resolveIntakePeople(input: RegisterIntakePageInput, people: readonly IntakePerson[]): IntakePeopleNames {
  const byKey = new Map(people.map((person) => [person.key, person.name]))
  const pick = (key: string | null, who: string) => {
    if (!key) return null
    const name = byKey.get(key)
    if (!name) throw new Error(`${who} ya no figura en la lista de personas: elígelo de nuevo.`)
    return name
  }
  return {
    operadorEntrante: pick(input.operadorEntrante, "El operador entrante elegido"),
    operadorSaliente: pick(input.operadorSaliente, "El operador saliente elegido"),
    supervisor: pick(input.closing.supervisor, "El supervisor de turno elegido"),
  }
}

/**
 * La lectura del lector nuevo, en la forma que ya guarda
 * `prevention_inspection_run_documents.extraction` (modo sombra del detector de
 * marcas). Sólo viajan las celdas con marca NORMAL o FALLA: lo en blanco o
 * ambiguo no es una lectura que medir contra lo que tecleó la persona.
 */
export function extractionToLegacy(
  extraction: PaperReadResult,
  definition: ChecklistDefinition,
): { layoutVersion: string; cells: { sectionId: string; itemId: string; result: string; confidence: number }[] } | null {
  if (!extraction.tableFound) return null
  const { markSection } = indexDefinition(definition)
  const cells: { sectionId: string; itemId: string; result: string; confidence: number }[] = []
  const push = (itemId: string, cell: { mark: string; confidence: number }) => {
    const sectionId = markSection.get(itemId)
    if (!sectionId || (cell.mark !== "normal" && cell.mark !== "falla")) return
    cells.push({ sectionId, itemId, result: cell.mark === "normal" ? "conforming" : "non_conforming", confidence: cell.confidence })
  }
  for (const row of extraction.rows) {
    push(row.itemId, row.camion)
    push(`acoplado_${row.itemId}`, row.acoplado)
  }
  return cells.length > 0 ? { layoutVersion: extraction.readerVersion, cells } : null
}

export function intakeDocumentCaption(args: { folio: string | null; date: string; pageNumber: number; sourceFileName: string | null }): string {
  const origin = args.sourceFileName ? ` de «${args.sourceFileName}»` : ""
  return `Reporte en papel N° ${args.folio?.trim() || "S/N"} del ${formatDate(args.date)} (página ${args.pageNumber}${origin}).`
}

/* ── Lecturas ─────────────────────────────────────────────────────────────── */

type PageRow = typeof preventionInspectionIntakePages.$inferSelect

function summarize(
  row: PageRow,
  names: { worksiteName: string; uploadedByName: string | null },
  run: IntakePageSummary["run"],
  reader: { available: boolean; autoRegister: boolean },
): IntakePageSummary {
  const extraction = row.extraction as PaperReadResult
  const camion = extraction.tableFound ? extraction.rows : []
  const headerRead = headerReadView(extraction.header, reader.available)
  // Mismo ciclo que el encabezado: sin tabla reconocida, la corrida la deja fallada al tomarla.
  const detailRead = detailReadView(extraction.detail, reader.available)
  return {
    id: row.id,
    worksiteId: row.worksiteId,
    worksiteName: names.worksiteName,
    status: row.status as IntakePageStatus,
    sourceFileName: row.sourceFileName,
    pageNumber: row.pageNumber,
    suggestedDate: row.suggestedDate,
    folio: extraction.folio ?? null,
    tableFound: extraction.tableFound,
    fallaRows: camion.filter((entry) => entry.camion.mark === "falla").length,
    // Sin tabla reconocida no se propone nada: las 25 filas las decide la persona.
    undecidedRows: extraction.tableFound
      ? camion.filter((entry) => proposedResult(entry.camion) === null
        && (COMMON_ROW_IDS.has(entry.itemId) || entry.camion.mark !== "blank")).length
      : PAPER_ROW_ITEM_IDS.length,
    headerRead,
    detailRead,
    autoRegister: autoRegisterView({
      status: row.status as IntakePageStatus,
      decided: extraction.autoRegister ?? null,
      readsDone: headerRead === "done" && detailRead === "done",
      active: reader.autoRegister,
    }),
    uploadedAt: row.createdAt,
    uploadedByName: names.uploadedByName,
    run,
    discardedReason: row.discardedReason,
  }
}

/** Páginas con sus nombres y su ejecución, dentro del alcance del actor. */
async function selectSummaries(access: InspectionAccess, where: ReturnType<typeof and>, limit?: number): Promise<IntakePageSummary[]> {
  const query = db.select({
    page: preventionInspectionIntakePages,
    worksiteName: worksites.name,
    uploadedByName: users.name,
    runId: preventionInspectionRuns.id,
    runCode: preventionInspectionRuns.code,
    runSubject: preventionInspectionRuns.subjectLabel,
    runScheduledFor: preventionInspectionRuns.scheduledFor,
  })
    .from(preventionInspectionIntakePages)
    .innerJoin(worksites, eq(worksites.id, preventionInspectionIntakePages.worksiteId))
    .leftJoin(users, eq(users.id, preventionInspectionIntakePages.uploadedByUserId))
    .leftJoin(preventionInspectionRuns, eq(preventionInspectionRuns.id, preventionInspectionIntakePages.runId))
    .where(and(where, scopeCondition(access.scope, preventionInspectionIntakePages.worksiteId)))
    .orderBy(asc(preventionInspectionIntakePages.createdAt), asc(preventionInspectionIntakePages.id))
  const [rows, readerAvailable, readerSettings] = await Promise.all([
    limit ? query.limit(limit) : query,
    paperHeaderReaderAvailable(),
    loadPaperReaderSettings(),
  ])
  const reader = { available: readerAvailable, autoRegister: autoRegisterActive(readerSettings) }
  return rows.map((row) => summarize(
    row.page,
    { worksiteName: row.worksiteName, uploadedByName: row.uploadedByName },
    row.runId ? { id: row.runId, code: row.runCode!, subjectLabel: row.runSubject, scheduledFor: row.runScheduledFor } : null,
    reader,
  ))
}

export async function listIntakePages(
  access: InspectionAccess,
  filters: { worksiteId?: string; status?: IntakePageStatus } = {},
): Promise<IntakePageSummary[]> {
  requireAccess(access, PERMISSION_INGEST, filters.worksiteId)
  return selectSummaries(access, and(
    filters.worksiteId ? eq(preventionInspectionIntakePages.worksiteId, filters.worksiteId) : undefined,
    filters.status ? eq(preventionInspectionIntakePages.status, filters.status) : undefined,
  ))
}

/** La plantilla aprobada del Reporte de Equipos (la más reciente si hubiera varias). */
async function approvedTemplate() {
  const [template] = await db.select().from(preventionInspectionTemplates)
    .where(and(
      eq(preventionInspectionTemplates.sourceDefinitionCode, TEMPLATE_CODE),
      eq(preventionInspectionTemplates.status, "approved"),
    ))
    .orderBy(desc(preventionInspectionTemplates.approvedAt))
    .limit(1)
  return template ?? null
}

function requirementsOf(template: NonNullable<Awaited<ReturnType<typeof approvedTemplate>>>): IntakeTemplateRequirements {
  const definition = template.definitionSnapshot as unknown as ChecklistDefinition
  const items = definition.sections.flatMap((section) => section.items)
  return {
    templateId: template.id,
    versionLabel: template.versionLabel,
    requiredItemIds: items.filter((item) => item.required).map((item) => item.id),
    allowMissingSignatures: definition.closingAct?.allowMissingSignatures === true,
    turnoOptions: (items.find((item) => item.id === "turno")?.options ?? []).map((option) => ({ value: option.value, label: option.label })),
    sectionVehicleTypes: Object.fromEntries(definition.sections.map((section) => [section.id, sectionVehicleTypesOf(section)])),
  }
}

/** Misma regla que `getRunVehicleType`, para todos los equipos de la faena de una vez. */
function canonicalVehicleType(slug: string | null, legacyType: string | null): string | null {
  const type = (slug ?? legacyType)?.trim().toLowerCase()
  return !type || type.startsWith("legacy-") ? null : type
}

/**
 * Sugerencias para teclear menos: de los reportes ya registrados de cada
 * equipo salen sus operadores y áreas más recientes y la última lectura de
 * horómetro. Una sola consulta por tabla, acotada a los reportes más nuevos.
 */
async function hintsFor(vehicleIds: string[]): Promise<{ hints: IntakeVehicleHints[]; readings: Map<string, KnownMeterReading[]> }> {
  const readings = new Map<string, KnownMeterReading[]>()
  if (vehicleIds.length === 0) return { hints: [], readings }
  const runs = await db.select({
    id: preventionInspectionRuns.id,
    vehicleId: preventionInspectionRuns.subjectVehicleId,
    scheduledFor: preventionInspectionRuns.scheduledFor,
  })
    .from(preventionInspectionRuns)
    .innerJoin(preventionInspectionTemplates, eq(preventionInspectionTemplates.id, preventionInspectionRuns.templateId))
    .where(and(
      eq(preventionInspectionTemplates.sourceDefinitionCode, TEMPLATE_CODE),
      inArray(preventionInspectionRuns.subjectVehicleId, vehicleIds),
      inArray(preventionInspectionRuns.status, ["completed", "reviewed"]),
    ))
    .orderBy(desc(preventionInspectionRuns.scheduledFor), desc(preventionInspectionRuns.createdAt))
    .limit(600)
  if (runs.length === 0) return { hints: vehicleIds.map((vehicleId) => ({ vehicleId, operators: [], areas: [], lastMeter: null })), readings }

  const answers = await db.select({
    runId: preventionInspectionAnswers.runId,
    itemId: preventionInspectionAnswers.itemId,
    value: preventionInspectionAnswers.value,
  })
    .from(preventionInspectionAnswers)
    .where(and(
      inArray(preventionInspectionAnswers.runId, runs.map((run) => run.id)),
      inArray(preventionInspectionAnswers.itemId, ["operador_entrante", "area_trabajo", "horometro_inicio", "horometro_termino"]),
    ))
  const byRun = new Map<string, Map<string, string>>()
  for (const answer of answers) {
    if (!answer.value?.trim()) continue
    const bucket = byRun.get(answer.runId) ?? new Map<string, string>()
    bucket.set(answer.itemId, answer.value.trim())
    byRun.set(answer.runId, bucket)
  }

  const hints = new Map<string, IntakeVehicleHints>(vehicleIds.map((vehicleId) => [vehicleId, { vehicleId, operators: [], areas: [], lastMeter: null }]))
  // `runs` ya viene del más nuevo al más viejo: el primero que aporta algo gana.
  for (const run of runs) {
    const hint = hints.get(run.vehicleId!)
    const values = byRun.get(run.id)
    if (!hint || !values) continue
    const operator = values.get("operador_entrante")
    if (operator && !hint.operators.includes(operator) && hint.operators.length < 5) hint.operators.push(operator)
    const area = values.get("area_trabajo")
    if (area && !hint.areas.includes(area) && hint.areas.length < 5) hint.areas.push(area)
    const meter = values.get("horometro_termino") ?? values.get("horometro_inicio")
    if (!hint.lastMeter && meter && run.scheduledFor) hint.lastMeter = { value: meter, date: run.scheduledFor }
    // Las lecturas de los reportes ya registrados también sirven para validar lo que lee el lector.
    const own = readings.get(run.vehicleId!) ?? []
    for (const itemId of ["horometro_inicio", "horometro_termino"]) {
      const value = Number(values.get(itemId)?.replace(",", "."))
      if (run.scheduledFor && Number.isFinite(value) && value > 0 && own.length < KNOWN_READINGS_PER_SOURCE) own.push({ value, date: run.scheduledFor })
    }
    readings.set(run.vehicleId!, own)
  }
  return { hints: [...hints.values()], readings }
}

const peopleCollator = new Intl.Collator("es", { sensitivity: "base" })

/** Cargos de quien maneja un equipo: «Operador de maquinaria», «Conductor de camión», «Chofer»… */
const OPERATOR_POSITION = /^(?:operador|operadora|conductor|conductora|chofer)\b/

/**
 * Las personas elegibles como operador entrante, saliente o supervisor de una
 * página (2026-12-16): los trabajadores activos de las faenas que ve quien
 * revisa —los operadores están ahí: no tienen cuenta, o sólo la de lo propio— y
 * las cuentas activas asignadas a la faena de la página que no son ya uno de esos
 * trabajadores (por vínculo o por llamarse igual que uno de la faena). Mismo registro que la
 * lista de operadores de Turnos de flota. En orden alfabético.
 */
export async function listIntakePeople(worksiteId: string, scope: WorksiteScope): Promise<IntakePerson[]> {
  const [workerRows, accountRows, linkedRows] = await Promise.all([
    db.select({
      id: workers.id,
      firstName: workers.firstName,
      lastName: workers.lastName,
      worksiteId: workers.worksiteId,
      worksiteName: worksites.name,
      positionName: workerPositions.name,
      legacyPosition: workers.position,
    })
      .from(workers)
      .leftJoin(workerPositions, eq(workerPositions.id, workers.positionId))
      .leftJoin(worksites, eq(worksites.id, workers.worksiteId))
      .where(and(eq(workers.isActive, true), scopeCondition(scope, workers.worksiteId))),
    db.select({ id: users.id, name: users.name, workerId: users.workerId })
      .from(users)
      .innerJoin(worksiteUsers, and(eq(worksiteUsers.userId, users.id), eq(worksiteUsers.worksiteId, worksiteId)))
      .where(operatingAccount),
    db.select({ workerId: users.workerId }).from(users).where(and(operatingAccount, isNotNull(users.workerId))),
  ])
  const withAccount = new Set(linkedRows.map((row) => row.workerId))
  const people: IntakePerson[] = workerRows.map((worker) => {
    const position = worker.positionName ?? worker.legacyPosition?.trim() ?? null
    const elsewhere = worker.worksiteId !== worksiteId ? worker.worksiteName : null
    return {
      key: `w:${worker.id}`,
      name: `${worker.firstName} ${worker.lastName}`.replace(/\s+/g, " ").trim(),
      hint: [position, elsewhere].filter(Boolean).join(" · ") || null,
      inWorksite: worker.worksiteId === worksiteId,
      hasAccount: withAccount.has(worker.id),
      operatesEquipment: OPERATOR_POSITION.test(textKey(position ?? "")),
    }
  })
  const workerIds = new Set(workerRows.map((worker) => worker.id))
  const namesHere = new Set(people.filter((person) => person.inWorksite).map((person) => textKey(person.name)))
  for (const account of accountRows) {
    if (account.workerId && workerIds.has(account.workerId)) continue
    if (namesHere.has(textKey(account.name))) continue
    people.push({ key: `u:${account.id}`, name: account.name.trim(), hint: "Cuenta de la plataforma", inWorksite: true, hasAccount: true, operatesEquipment: false })
  }
  return people.sort((a, b) => peopleCollator.compare(a.name, b.name))
}

/** Supervisores distintos que se miran en el historial de la faena. */
const RECENT_SUPERVISORS = 5

/**
 * Supervisores que firmaron con nombre los últimos reportes registrados de la
 * faena, del más reciente al más antiguo: el papel trae sólo su firma, así que
 * la lista los pone primero.
 */
async function recentSupervisorNames(worksiteId: string): Promise<string[]> {
  const rows = await db.select({ signatures: preventionInspectionRuns.closingSignatures })
    .from(preventionInspectionRuns)
    .innerJoin(preventionInspectionTemplates, eq(preventionInspectionTemplates.id, preventionInspectionRuns.templateId))
    .where(and(
      eq(preventionInspectionTemplates.sourceDefinitionCode, TEMPLATE_CODE),
      eq(preventionInspectionRuns.worksiteId, worksiteId),
      inArray(preventionInspectionRuns.status, ["completed", "reviewed"]),
      isNotNull(preventionInspectionRuns.closingSignatures),
    ))
    .orderBy(desc(preventionInspectionRuns.scheduledFor), desc(preventionInspectionRuns.createdAt))
    .limit(200)
  const names: string[] = []
  for (const row of rows) {
    for (const signature of row.signatures ?? []) {
      const name = signature.role === "supervisor_turno" ? signature.name.trim() : ""
      if (name && name !== SIGNATURE_WITHOUT_NAME && !names.includes(name)) names.push(name)
    }
    if (names.length >= RECENT_SUPERVISORS) break
  }
  return names.slice(0, RECENT_SUPERVISORS)
}

/** Lecturas por equipo y por fuente que bastan para validar un horómetro leído. */
const KNOWN_READINGS_PER_SOURCE = 6
/** Lecturas más lejanas que esto de la fecha del papel no discriminan (la ventana crece 24 h por día). */
const KNOWN_READINGS_WINDOW_DAYS = 120

function shiftDay(iso: string, days: number): string {
  const date = new Date(`${iso}T00:00:00Z`)
  date.setUTCDate(date.getUTCDate() + days)
  return date.toISOString().slice(0, 10)
}

/**
 * Horómetros conocidos de los equipos que se miden en horas, alrededor de
 * `date`: los de los reportes ya registrados (`paperReadings`), los de los
 * registros de mantención vigentes, la lectura inicial del perfil y el horómetro
 * de Cat (VisionLink). Sirven para que el lector desempate el código del equipo
 * y descarte un horómetro mal leído; con los de kilómetros no se valida nada.
 */
async function knownHourReadings(
  vehicleIds: string[],
  date: string,
  paperReadings: Map<string, KnownMeterReading[]>,
): Promise<Map<string, KnownMeterReading[]>> {
  const known = new Map<string, KnownMeterReading[]>()
  if (vehicleIds.length === 0) return known
  const hourRows = await db.select({ id: fuelVehicles.id, initialReading: mantEquipmentProfiles.initialReading, initialDate: mantEquipmentProfiles.initialReadingDate })
    .from(fuelVehicles)
    .leftJoin(fuelEquipmentTypes, eq(fuelEquipmentTypes.id, fuelVehicles.equipmentTypeId))
    .leftJoin(mantEquipmentProfiles, eq(mantEquipmentProfiles.vehicleId, fuelVehicles.id))
    .where(and(inArray(fuelVehicles.id, vehicleIds), sql`${effectiveMeterSql} = 'hour_meter'`))
  const hourIds = hourRows.map((row) => row.id)
  if (hourIds.length === 0) return known

  const from = shiftDay(date, -KNOWN_READINGS_WINDOW_DAYS)
  const to = shiftDay(date, KNOWN_READINGS_WINDOW_DAYS)
  const [records, telemetry] = await Promise.all([
    db.select({ vehicleId: mantRecords.vehicleId, value: mantRecords.reading, date: mantRecords.workDate })
      .from(mantRecords)
      .where(and(
        inArray(mantRecords.vehicleId, hourIds),
        eq(mantRecords.status, "vigente"),
        eq(mantRecords.unit, "h"),
        gte(mantRecords.workDate, from),
        lte(mantRecords.workDate, to),
      ))
      .orderBy(desc(mantRecords.workDate))
      .limit(KNOWN_READINGS_PER_SOURCE * hourIds.length),
    // Un valor por día y equipo: se piden los días más cercanos a la fecha, antes y después.
    db.select({ vehicleId: fuelMeterReadings.vehicleId, value: fuelMeterReadings.value, at: fuelMeterReadings.occurredAt })
      .from(fuelMeterReadings)
      .where(and(
        inArray(fuelMeterReadings.vehicleId, hourIds),
        eq(fuelMeterReadings.source, "visionlink_api"),
        eq(fuelMeterReadings.meterType, "hour_meter"),
        gt(fuelMeterReadings.occurredAt, shiftDay(date, -7)),
        lt(fuelMeterReadings.occurredAt, shiftDay(date, 8)),
      ))
      .limit(16 * hourIds.length),
  ])

  const push = (vehicleId: string | null, value: number | null, day: string | null) => {
    if (!vehicleId || value == null || !Number.isFinite(Number(value)) || !day) return
    const list = known.get(vehicleId) ?? []
    list.push({ value: Number(value), date: day.slice(0, 10) })
    known.set(vehicleId, list)
  }
  const hourSet = new Set(hourIds)
  for (const [vehicleId, list] of paperReadings) if (hourSet.has(vehicleId)) for (const reading of list) push(vehicleId, reading.value, reading.date)
  const perVehicle = new Map<string, number>()
  for (const record of records) {
    const count = perVehicle.get(record.vehicleId) ?? 0
    if (count >= KNOWN_READINGS_PER_SOURCE) continue
    perVehicle.set(record.vehicleId, count + 1)
    push(record.vehicleId, record.value, record.date)
  }
  for (const row of telemetry) push(row.vehicleId, row.value, row.at)
  for (const row of hourRows) push(row.id, row.initialReading, row.initialDate)
  return known
}

async function nextPendingPage(worksiteId: string, exceptPageId: string): Promise<string | null> {
  const [next] = await db.select({ id: preventionInspectionIntakePages.id })
    .from(preventionInspectionIntakePages)
    .where(and(
      eq(preventionInspectionIntakePages.worksiteId, worksiteId),
      eq(preventionInspectionIntakePages.status, "pending"),
      ne(preventionInspectionIntakePages.id, exceptPageId),
    ))
    .orderBy(asc(preventionInspectionIntakePages.createdAt), asc(preventionInspectionIntakePages.id))
    .limit(1)
  return next?.id ?? null
}

/** Todo lo que necesita la pantalla de revisión de una página. */
export async function getIntakePageForReview(
  pageId: string,
  access: InspectionAccess,
  options: {
    date?: string
    /** `false` desde la propia corrida en segundo plano (el registro automático): no se vuelve a disparar. */
    kickReads?: boolean
  } = {},
): Promise<IntakePageReview> {
  const [row] = await db.select({ worksiteId: preventionInspectionIntakePages.worksiteId })
    .from(preventionInspectionIntakePages).where(eq(preventionInspectionIntakePages.id, pageId)).limit(1)
  if (!row) throw new Error(NOT_FOUND)
  requireAccess(access, PERMISSION_INGEST, row.worksiteId)
  const [page] = await selectSummaries(access, eq(preventionInspectionIntakePages.id, pageId), 1)
  if (!page) throw new Error(NOT_FOUND)
  const [stored] = await db.select({ extraction: preventionInspectionIntakePages.extraction })
    .from(preventionInspectionIntakePages).where(eq(preventionInspectionIntakePages.id, pageId)).limit(1)
  const extraction = (stored?.extraction as PaperReadResult | undefined) ?? EMPTY_READ

  // Lo manuscrito del encabezado: la fecha leída (dentro de la ventana) manda sobre la sugerida.
  const headerView = page.headerRead
  const referenceDate = page.suggestedDate ?? todayInChile()
  const headerDate = headerView === "done" && extraction.header ? resolvePaperDate(inkGated(extraction.header).fecha, referenceDate) : null
  const date = options.date && isRealDate(options.date) ? options.date : (headerDate ?? referenceDate)
  // Si la página espera lectura (o el lector no respondía y quizá ya volvió), o ya se leyó y falta decidir
  // si se registra sola, se dispara ahora.
  const detailView = page.detailRead
  const wantsRun = headerReadWanted(headerView) || headerReadWanted(detailView) || page.autoRegister.state === "waiting"
  if (page.status === "pending" && wantsRun && options.kickReads !== false) {
    kickPaperHeaderReads()
  }
  const template = await approvedTemplate()

  const vehicleRows = await db.select({
    id: fuelVehicles.id, code: fuelVehicles.code, plate: fuelVehicles.plate,
    slug: fuelEquipmentTypes.slug, legacyType: fuelVehicles.type,
  })
    .from(fuelVehicles)
    .leftJoin(fuelEquipmentTypes, eq(fuelEquipmentTypes.id, fuelVehicles.equipmentTypeId))
    .where(and(eq(fuelVehicles.worksiteId, page.worksiteId), eq(fuelVehicles.isActive, true)))
    .orderBy(asc(fuelVehicles.code), asc(fuelVehicles.plate))

  // Ejecución programada sin registrar de cada equipo ese día. Con varias, la más antigua.
  const planned = new Map<string, string>()
  if (template) {
    const runs = await db.select({ id: preventionInspectionRuns.id, vehicleId: preventionInspectionRuns.subjectVehicleId })
      .from(preventionInspectionRuns)
      .where(and(
        eq(preventionInspectionRuns.templateId, template.id),
        eq(preventionInspectionRuns.worksiteId, page.worksiteId),
        eq(preventionInspectionRuns.scheduledFor, date),
        inArray(preventionInspectionRuns.status, ["planned", "in_progress"]),
      ))
      .orderBy(asc(preventionInspectionRuns.createdAt))
    for (const run of runs) if (run.vehicleId && !planned.has(run.vehicleId)) planned.set(run.vehicleId, run.id)
  }

  const vehicles: IntakeVehicleOption[] = vehicleRows.map((vehicle) => ({
    id: vehicle.id,
    code: vehicle.code?.trim() || vehicle.plate,
    plate: vehicle.plate,
    type: canonicalVehicleType(vehicle.slug, vehicle.legacyType),
    plannedRunId: planned.get(vehicle.id) ?? null,
  }))
  // Primero los que tienen reporte programado ese día: son los que se esperan.
  vehicles.sort((a, b) => Number(b.plannedRunId !== null) - Number(a.plannedRunId !== null))

  const vehicleIds = vehicles.map((vehicle) => vehicle.id)
  const [{ hints, readings: paperReadings }, people, recentSupervisors] = await Promise.all([
    hintsFor(vehicleIds),
    listIntakePeople(page.worksiteId, access.scope),
    recentSupervisorNames(page.worksiteId),
  ])
  const requirements = template ? requirementsOf(template) : null
  let header: IntakeHeaderReview = { view: headerView, suggestion: EMPTY_SUGGESTION, read: null }
  if (headerView === "done" && extraction.header) {
    const knownReadings = await knownHourReadings(vehicleIds, headerDate ?? referenceDate, paperReadings)
    header = {
      view: headerView,
      read: inkGated(extraction.header),
      suggestion: suggestFromHeader(extraction.header, {
        referenceDate,
        vehicles: vehicles.map((vehicle) => ({ id: vehicle.id, code: vehicle.code })),
        turnoOptions: requirements?.turnoOptions ?? [],
        knownReadings,
      }),
    }
  }

  // El resto de lo manuscrito: el operador y el área se ajustan a los ya usados en la faena (los del equipo leído primero).
  let detail: IntakeDetailReview = { view: detailView, suggestion: EMPTY_DETAIL_SUGGESTION, read: null }
  if (detailView === "done" && extraction.detail) {
    const suggestedVehicle = header.suggestion.vehicleId
    const ordered = [...hints].sort((a, b) => Number(b.vehicleId === suggestedVehicle) - Number(a.vehicleId === suggestedVehicle))
    const unique = (values: string[]) => [...new Set(values)]
    detail = {
      view: detailView,
      read: detailInkGated(extraction.detail),
      suggestion: suggestFromDetail(extraction.detail, {
        operators: unique(ordered.flatMap((hint) => hint.operators)),
        areas: unique(ordered.flatMap((hint) => hint.areas)),
      }),
    }
  }

  // Mismo N° impreso ya registrado en la faena: posible papel subido dos veces.
  let duplicateOf: IntakePageReview["duplicateOf"] = null
  if (extraction.folio) {
    const [dup] = await db.select({ id: preventionInspectionIntakePages.id, code: preventionInspectionRuns.code })
      .from(preventionInspectionIntakePages)
      .leftJoin(preventionInspectionRuns, eq(preventionInspectionRuns.id, preventionInspectionIntakePages.runId))
      .where(and(
        eq(preventionInspectionIntakePages.worksiteId, page.worksiteId),
        eq(preventionInspectionIntakePages.status, "registered"),
        ne(preventionInspectionIntakePages.id, pageId),
        sql`${preventionInspectionIntakePages.extraction}->>'folio' = ${extraction.folio}`,
      ))
      .limit(1)
    if (dup) duplicateOf = { pageId: dup.id, runCode: dup.code }
  }

  return {
    page,
    date,
    header,
    detail,
    imageUrl: `/api/prevencion/inspecciones/intake/${pageId}/imagen`,
    extraction,
    requirements,
    vehicles,
    hints,
    people,
    recentSupervisors,
    duplicateOf,
    nextPendingPageId: await nextPendingPage(page.worksiteId, pageId),
  }
}

/* ── Subida ───────────────────────────────────────────────────────────────── */

export async function ingestPaperUpload(
  input: {
    worksiteId: string
    fileName: string
    mimeType: string
    buffer: Buffer
    /** yyyy-mm-dd indicada al subir; manda sobre la del nombre del archivo. */
    paperDate?: string | null
    /** Para que varios archivos de una misma subida compartan lote. */
    batchId?: string
  },
  access: InspectionAccess,
): Promise<IngestUploadResult> {
  requireAccess(access, PERMISSION_INGEST, input.worksiteId)
  await assertInspectionOperationEnabled()
  const [worksite] = await db.select({ id: worksites.id }).from(worksites).where(eq(worksites.id, input.worksiteId)).limit(1)
  if (!worksite) throw new Error("La faena no existe.")
  if (input.paperDate && !isRealDate(input.paperDate)) throw new Error("La fecha del papel no es válida.")

  const batchId = input.batchId ?? `inspbatch-${nanoid()}`
  const result: IngestUploadResult = { batchId, created: [], duplicates: [], failed: [] }
  const suggestedDate = input.paperDate ?? dateFromFileName(input.fileName) ?? todayInChile()

  let pages: Awaited<ReturnType<typeof splitUploadIntoPages>>
  try {
    pages = await splitUploadIntoPages(input.buffer, input.mimeType)
  } catch (error) {
    result.failed.push({ pageNumber: null, reason: safeActionMessage(error, "No se pudo separar el archivo en páginas.") })
    return result
  }

  const createdIds: string[] = []
  for (const page of pages) {
    const checksum = createHash("sha256").update(page.image).digest("hex")
    try {
      const [existing] = await db.select({ id: preventionInspectionIntakePages.id }).from(preventionInspectionIntakePages)
        .where(and(
          eq(preventionInspectionIntakePages.worksiteId, input.worksiteId),
          eq(preventionInspectionIntakePages.checksumSha256, checksum),
          ne(preventionInspectionIntakePages.status, "discarded"),
        )).limit(1)
      if (existing) {
        result.duplicates.push({ pageNumber: page.pageNumber, existingPageId: existing.id })
        continue
      }

      // Un fallo del lector no tumba la subida: la foto es lo importante y la
      // persona puede marcar a mano con ella al lado.
      let extraction: PaperReadResult = EMPTY_READ
      try {
        extraction = await readReporteEquiposPage(page.image)
      } catch (error) {
        logger.error("[paper-intake] lectura de la página", error)
      }

      const storageName = generateStorageName("reporte.jpg")
      const dir = resolveInspectionEvidenceDir()
      await mkdirp(dir)
      const absolute = resolveStorageFile(dir, storageName)
      await writeBuffer(absolute, page.image)
      const id = `inspg-${nanoid()}`
      try {
        await db.insert(preventionInspectionIntakePages).values({
          id,
          worksiteId: input.worksiteId,
          batchId,
          sourceFileName: input.fileName,
          pageNumber: page.pageNumber,
          path: createInspectionEvidencePath(storageName),
          mimeType: "image/jpeg",
          fileSize: page.image.length,
          checksumSha256: checksum,
          extraction,
          suggestedDate,
          uploadedByUserId: access.userId,
        })
      } catch (error) {
        await removeFile(absolute).catch(() => undefined)
        // Otra subida idéntica ganó la carrera: es un duplicado, no una falla.
        if (!isUniqueViolation(error)) throw error
        const [winner] = await db.select({ id: preventionInspectionIntakePages.id }).from(preventionInspectionIntakePages)
          .where(and(
            eq(preventionInspectionIntakePages.worksiteId, input.worksiteId),
            eq(preventionInspectionIntakePages.checksumSha256, checksum),
            ne(preventionInspectionIntakePages.status, "discarded"),
          )).limit(1)
        if (!winner) throw error
        result.duplicates.push({ pageNumber: page.pageNumber, existingPageId: winner.id })
        continue
      }
      createdIds.push(id)
    } catch (error) {
      logger.error("[paper-intake] guardado de la página", error)
      result.failed.push({ pageNumber: page.pageNumber, reason: safeActionMessage(error, "No se pudo guardar la página.") })
    }
  }

  if (createdIds.length > 0) {
    result.created = await selectSummaries(access, inArray(preventionInspectionIntakePages.id, createdIds))
    await history(db, {
      entityType: "intake_batch", entityId: batchId, worksiteId: input.worksiteId,
      changeType: "created",
      reason: `Carga de reportes en papel: ${createdIds.length} página(s) de «${input.fileName}»`,
      actorUserId: access.userId,
    })
  }
  return result
}

/* ── Registro y descarte ──────────────────────────────────────────────────── */

type RunRow = typeof preventionInspectionRuns.$inferSelect

/** Lo que queda en la revisión de un reporte que se registró solo (no lo transcribió una persona). */
export const AUTO_REGISTER_REVIEW_COMMENT =
  "Cerrada sola: la plataforma leyó el reporte firmado con Claude y no encontró fallas ni datos dudosos. Figura a nombre de quien subió el papel."

export interface RegisterIntakePageOptions {
  /**
   * Registro automático de una página limpia (`paper-intake-auto-register.ts`): sólo completa la
   * ejecución programada del equipo y día (nunca crea otra: si alguien ya la registró, no duplica el
   * día) y el historial y la revisión dicen que no la registró una persona.
   */
  auto?: boolean
}

export async function registerIntakePage(
  input: RegisterIntakePageInput,
  access: InspectionAccess,
  options: RegisterIntakePageOptions = {},
): Promise<RegisterIntakePageResult> {
  const [page] = await db.select().from(preventionInspectionIntakePages)
    .where(eq(preventionInspectionIntakePages.id, input.pageId)).limit(1)
  if (!page) throw new Error(NOT_FOUND)
  // Registrar es ejecutar el reporte Y adjuntar su documento: se exigen los dos permisos.
  requireAccess(access, PERMISSION_EXECUTE, page.worksiteId)
  requireAccess(access, PERMISSION_INGEST, page.worksiteId)
  await assertInspectionOperationEnabled()

  // Idempotente: reenviar una página ya registrada devuelve lo que quedó.
  if (page.status === "registered" && page.runId) return registeredResult(page)
  if (page.status === "discarded") throw new Error("La página fue descartada: no se puede registrar.")
  if (!isRealDate(input.date)) throw new Error("La fecha del reporte no es válida.")

  const template = await approvedTemplate()
  if (!template) throw new Error("No hay una plantilla aprobada del Reporte de Equipos: pide a Prevención que apruebe la vigente.")
  const definition = template.definitionSnapshot as unknown as ChecklistDefinition

  const [vehicle] = await db.select({
    id: fuelVehicles.id, plate: fuelVehicles.plate, code: fuelVehicles.code,
    slug: fuelEquipmentTypes.slug, legacyType: fuelVehicles.type,
  })
    .from(fuelVehicles)
    .leftJoin(fuelEquipmentTypes, eq(fuelEquipmentTypes.id, fuelVehicles.equipmentTypeId))
    .where(and(eq(fuelVehicles.id, input.vehicleId), eq(fuelVehicles.worksiteId, page.worksiteId)))
    .limit(1)
  if (!vehicle) throw new Error("El equipo no existe o pertenece a otra faena.")

  // Los nombres salen de la lista de personas, no del formulario.
  const names = resolveIntakePeople(input, await listIntakePeople(page.worksiteId, access.scope))
  const answers = buildIntakeAnswers(input, definition, canonicalVehicleType(vehicle.slug, vehicle.legacyType), names)
  const signatures = buildIntakeSignatures(input, names)

  // 1. La ejecución: la programada del equipo y día, o una nueva (idempotente por página).
  const [scheduled] = await db.select().from(preventionInspectionRuns)
    .where(and(
      eq(preventionInspectionRuns.templateId, template.id),
      eq(preventionInspectionRuns.worksiteId, page.worksiteId),
      eq(preventionInspectionRuns.subjectVehicleId, vehicle.id),
      eq(preventionInspectionRuns.scheduledFor, input.date),
      inArray(preventionInspectionRuns.status, ["planned", "in_progress"]),
    ))
    .orderBy(asc(preventionInspectionRuns.createdAt))
    .limit(1)
  let run: RunRow
  if (scheduled) {
    run = scheduled
  } else if (options.auto) {
    throw new Error("El reporte programado de ese equipo y día ya no está pendiente.")
  } else {
    const created = await createInspectionRun({
      templateId: template.id,
      worksiteId: page.worksiteId,
      subjectVehicleId: vehicle.id,
      origin: "prevencion",
      scheduledFor: input.date,
      clientSubmissionId: `intake-${page.id}`,
    }, access)
    run = created.run
    // Reintento tras corregir una validación con OTRO equipo o día: la ejecución
    // que dejó el intento anterior sigue sin ejecutar y se reapunta, en vez de
    // dejar un reporte del equipo equivocado.
    if (created.idempotentReplay && ["planned", "in_progress"].includes(run.status)
      && (run.subjectVehicleId !== vehicle.id || run.scheduledFor !== input.date)) {
      const [moved] = await db.update(preventionInspectionRuns).set({
        subjectVehicleId: vehicle.id,
        subjectLabel: vehicleLabel({ plate: vehicle.plate, code: vehicle.code }),
        scheduledFor: input.date,
        version: sql`${preventionInspectionRuns.version} + 1`,
      }).where(eq(preventionInspectionRuns.id, run.id)).returning()
      run = moved ?? run
    }
  }

  // 2. La foto como documento fuente, sin duplicarla si el run ya la tiene.
  const alreadyDone = run.status === "completed" || run.status === "reviewed"
  const [attached] = await db.select({ id: preventionInspectionRunDocuments.id })
    .from(preventionInspectionRunDocuments)
    .where(and(eq(preventionInspectionRunDocuments.runId, run.id), eq(preventionInspectionRunDocuments.path, page.path)))
    .limit(1)
  let attachedHere: string | null = null
  if (!attached) {
    const document = await addRunDocument({
      runId: run.id,
      path: page.path,
      fileName: `Reporte de equipos ${input.folio?.trim() || `pagina ${page.pageNumber}`}.jpg`,
      mimeType: page.mimeType,
      fileSize: page.fileSize,
      checksumSha256: page.checksumSha256,
      caption: intakeDocumentCaption({ folio: input.folio, date: input.date, pageNumber: page.pageNumber, sourceFileName: page.sourceFileName }),
      kind: "source_form",
      extraction: extractionToLegacy(page.extraction as PaperReadResult, definition),
    }, access)
    attachedHere = document.id
  }

  // 3. Declarar ejecutado. Si la plantilla rechaza (falta una firma, un
  // horómetro, una fila), la página sigue pendiente y el documento recién
  // adjuntado se quita: no debe quedar colgando de una ejecución que no es.
  let findings = 0
  if (!alreadyDone) {
    try {
      const [current] = await db.select({ version: preventionInspectionRuns.version }).from(preventionInspectionRuns)
        .where(eq(preventionInspectionRuns.id, run.id)).limit(1)
      const completed = await completeInspectionRun({
        runId: run.id,
        expectedVersion: current!.version,
        answers,
        closingAct: { result: input.closing.result, restrictions: text(input.closing.restrictions), signatures },
      }, access, {
        // T3-10: un papel viejo deja el hallazgo, pero no abre un paro «No operar» ni
        // avisa: el equipo pudo repararse hace semanas. Las 48 h corren desde el
        // final del día del papel, para que el reporte de ayer siga contando.
        holdPolicy: holdPolicyForInspectionDate(`${input.date}T23:59:59-03:00`),
        ...(options.auto ? { reviewComment: AUTO_REGISTER_REVIEW_COMMENT } : {}),
      })
      findings = completed.findings
    } catch (error) {
      if (attachedHere) await deleteRunDocument({ documentId: attachedHere }, access).catch(() => undefined)
      // Los errores de negocio ya traen un mensaje legible; los del driver o de
      // validación de esquema se reemplazan por el texto seguro.
      if (inspectionErrorCodeOf(error)) throw error
      throw new Error(safeActionMessage(error, "No se pudo registrar el reporte."))
    }
  }

  // 4. Marcar la página. El `where` evita pisar un registro simultáneo.
  const [marked] = await db.update(preventionInspectionIntakePages).set({
    status: "registered",
    runId: run.id,
    registeredByUserId: access.userId,
    registeredAt: new Date().toISOString(),
  }).where(and(eq(preventionInspectionIntakePages.id, page.id), eq(preventionInspectionIntakePages.status, "pending"))).returning()
  const origin = `la página ${page.pageNumber} de «${page.sourceFileName ?? "archivo"}»`
  await history(db, {
    entityType: "run", entityId: run.id, worksiteId: page.worksiteId,
    changeType: "intake_registered",
    reason: options.auto
      ? `Reporte en papel registrado solo desde ${origin}: lo leyó Claude y no traía fallas ni datos dudosos (a nombre de quien subió el papel)`
      : `Reporte en papel cargado desde ${origin}`,
    actorUserId: access.userId,
  })
  if (!marked) return registeredResult((await db.select().from(preventionInspectionIntakePages).where(eq(preventionInspectionIntakePages.id, page.id)).limit(1))[0]!)
  if (scheduled) {
    await cancelLeftoverIntakeRun(page.id, access, `Intento de carga reemplazado: el reporte se registró en la ejecución programada ${run.code}.`, run.id)
  }

  return {
    runId: run.id,
    runCode: run.code,
    findings,
    nextPendingPageId: await nextPendingPage(page.worksiteId, page.id),
  }
}

/**
 * Un intento de registro que la plantilla rechazó deja creada la ejecución
 * `intake-<página>` sin ejecutar. Si la página termina registrada en OTRA
 * ejecución (la programada del equipo y día) o se descarta, esa ejecución
 * sobrante quedaría como pendiente y contaría como inspección no hecha: se
 * cancela con el motivo, igual que cualquier otra cancelación (queda auditada
 * y fuera de los cumplimientos).
 */
async function cancelLeftoverIntakeRun(pageId: string, access: InspectionAccess, reason: string, exceptRunId?: string) {
  const cancelled = await db.update(preventionInspectionRuns).set({
    status: "cancelled",
    cancelledByUserId: access.userId,
    cancelledAt: new Date().toISOString(),
    cancellationReason: reason,
    version: sql`${preventionInspectionRuns.version} + 1`,
  }).where(and(
    eq(preventionInspectionRuns.clientSubmissionId, `intake-${pageId}`),
    inArray(preventionInspectionRuns.status, ["planned", "in_progress"]),
    exceptRunId ? ne(preventionInspectionRuns.id, exceptRunId) : undefined,
  )).returning({ id: preventionInspectionRuns.id, worksiteId: preventionInspectionRuns.worksiteId })
  for (const run of cancelled) {
    await history(db, {
      entityType: "run", entityId: run.id, worksiteId: run.worksiteId,
      changeType: "cancelled", reason, actorUserId: access.userId,
    })
  }
}

async function registeredResult(page: PageRow): Promise<RegisterIntakePageResult> {
  const [run] = await db.select({ id: preventionInspectionRuns.id, code: preventionInspectionRuns.code })
    .from(preventionInspectionRuns).where(eq(preventionInspectionRuns.id, page.runId!)).limit(1)
  if (!run) throw new Error(NOT_FOUND)
  return { runId: run.id, runCode: run.code, findings: 0, nextPendingPageId: await nextPendingPage(page.worksiteId, page.id) }
}

export async function discardIntakePage(
  input: { pageId: string; reason: string },
  access: InspectionAccess,
): Promise<{ pageId: string; nextPendingPageId: string | null }> {
  const reason = input.reason.trim()
  if (reason.length < 3) throw new Error("Indica por qué se descarta la página.")
  if (reason.length > 500) throw new Error("El motivo es demasiado largo (máximo 500 caracteres).")
  const [page] = await db.select().from(preventionInspectionIntakePages)
    .where(eq(preventionInspectionIntakePages.id, input.pageId)).limit(1)
  if (!page) throw new Error(NOT_FOUND)
  requireAccess(access, PERMISSION_INGEST, page.worksiteId)
  await assertInspectionOperationEnabled()
  if (page.status !== "pending") throw new Error("Sólo se pueden descartar páginas pendientes.")
  const [updated] = await db.update(preventionInspectionIntakePages)
    .set({ status: "discarded", discardedReason: reason })
    .where(and(eq(preventionInspectionIntakePages.id, page.id), eq(preventionInspectionIntakePages.status, "pending")))
    .returning({ id: preventionInspectionIntakePages.id })
  if (!updated) throw new Error("La página ya no está pendiente.")
  await history(db, {
    entityType: "intake_page", entityId: page.id, worksiteId: page.worksiteId,
    changeType: "discarded", reason, actorUserId: access.userId,
  })
  await cancelLeftoverIntakeRun(page.id, access, `Página en papel descartada: ${reason}`)
  return { pageId: page.id, nextPendingPageId: await nextPendingPage(page.worksiteId, page.id) }
}
