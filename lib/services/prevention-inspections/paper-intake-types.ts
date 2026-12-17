import type { PaperReadResult } from "@/lib/services/inspection-forms/paper-read"
import type { HeaderReadView, HeaderSuggestion, HeaderValues } from "@/lib/services/inspection-forms/header-read"
import type { DetailSuggestion, DetailValues } from "@/lib/services/inspection-forms/detail-read"

/**
 * Contrato de la carga de «Reporte de Equipos» en papel (2026-12-09).
 *
 * Flujo: se sube el PDF de CamScanner del día (o fotos) → se separa en páginas →
 * cada página queda PENDIENTE con su lectura local → la persona la revisa junto a
 * la foto, elige el equipo y la fecha y confirma → se registra como la ejecución
 * del Reporte de Equipos de ese equipo y día (la programada si existe; si no, una
 * nueva), con la foto como documento fuente, por el mismo camino que una
 * transcripción a mano (`completeInspectionRun`).
 *
 * Desde el 2026-12-16 una página LIMPIA (leída con Claude, sin fallas, sin dudas
 * y con todo lo que la plantilla exige) se registra sola por ese mismo camino,
 * a nombre de quien la subió (`paper-intake-auto-register.ts`).
 *
 * Los tipos viven aparte del servicio para que la UI los importe sin arrastrar
 * dependencias de servidor.
 */

export type IntakePageStatus = "pending" | "registered" | "discarded"

/** Lo que muestra la cola. */
export interface IntakePageSummary {
  id: string
  worksiteId: string
  worksiteName: string
  status: IntakePageStatus
  /** Nombre del archivo subido y número de página dentro de él. */
  sourceFileName: string | null
  pageNumber: number
  /** Fecha sugerida (yyyy-mm-dd): la del nombre del archivo, si trae una; si no, la de la subida. */
  suggestedDate: string | null
  /** N° impreso leído por el OCR. */
  folio: string | null
  tableFound: boolean
  /** Filas leídas con FALLA en la columna del camión (sólo como aviso en la cola). */
  fallaRows: number
  /** Filas que la persona debe decidir mirando la foto (sin propuesta). */
  undecidedRows: number
  /** Estado de la lectura de lo manuscrito del encabezado. */
  headerRead: HeaderReadView
  /** Estado de la lectura del resto de lo manuscrito (operador, área, control, observaciones). */
  detailRead: HeaderReadView
  /** Si la página se registra sola cuando está limpia (sin fallas ni dudas) y qué pasó. */
  autoRegister: IntakeAutoRegisterView
  uploadedAt: string
  uploadedByName: string | null
  /** Registrada: la ejecución creada o completada. */
  run: { id: string; code: string; subjectLabel: string | null; scheduledFor: string | null } | null
  discardedReason: string | null
}

/**
 * El registro automático de las páginas limpias, visto desde la cola y la revisión:
 * - `off`: no aplica (apagado, o el lector no es Claude): la página espera a una persona;
 * - `waiting`: las dos lecturas terminaron y falta decidir (unos segundos);
 * - `registered`: se registró sola;
 * - `skipped`: queda para revisar; `reasons` dice por qué (también si el registro falló).
 */
export type IntakeAutoRegisterView =
  | { state: "off" }
  | { state: "waiting" }
  | { state: "registered" }
  | { state: "skipped"; reasons: string[] }

/** Equipo elegible al revisar una página. */
export interface IntakeVehicleOption {
  id: string
  code: string
  plate: string | null
  /** `fuel_vehicles.type`, para saber qué secciones del papel le corresponden. */
  type: string | null
  /** Tiene una ejecución programada sin registrar para la fecha elegida. */
  plannedRunId: string | null
}

/** Lo que la plantilla aprobada exige, para validar antes de enviar. */
export interface IntakeTemplateRequirements {
  templateId: string
  versionLabel: string
  /** Ids de ítems con `required: true` en la definición aprobada (identificación y horómetro). */
  requiredItemIds: string[]
  /** v03+: el papel puede traer firmas en blanco. Con `false` las tres firmas son obligatorias. */
  allowMissingSignatures: boolean
  /** Opciones de turno de la definición aprobada. */
  turnoOptions: { value: string; label: string }[]
  /** Secciones condicionales por tipo de equipo (`appliesToVehicleTypes`). `null` = siempre. */
  sectionVehicleTypes: Record<string, string[] | null>
}

/**
 * Persona elegible como operador entrante, saliente o supervisor de turno (2026-12-16): esos tres
 * nombres se eligen de una lista, nunca se escriben. La lista son los trabajadores registrados
 * (`workers`, donde están los operadores: no tienen cuenta) de las faenas que ve quien revisa, más las
 * cuentas asignadas a la faena de la página que no son ya uno de esos trabajadores.
 */
export interface IntakePerson {
  /** `w:<id del trabajador>` o `u:<id de la cuenta>`. Es lo que viaja al registrar, nunca el nombre. */
  key: string
  name: string
  /** Cargo (o «Cuenta de la plataforma») y, si es de otra faena, cuál: distingue a dos con el mismo nombre. */
  hint: string | null
  /** Trabajador de la faena de la página, o cuenta asignada a ella. */
  inWorksite: boolean
  /** Tiene cuenta en la plataforma: los supervisores suelen tenerla, los operadores no. */
  hasAccount: boolean
  /** Su cargo es de operador o conductor: en la lista del operador van primero (como en Turnos de flota). */
  operatesEquipment: boolean
}

/** Sugerencias para teclear menos, por equipo (de sus reportes ya registrados). */
export interface IntakeVehicleHints {
  vehicleId: string
  operators: string[]
  areas: string[]
  /** Último horómetro conocido (término, o inicio si no hubo término) y su fecha. */
  lastMeter: { value: string; date: string } | null
}

/** Lo manuscrito del encabezado, para la revisión. */
export interface IntakeHeaderReview {
  view: HeaderReadView
  /** Propuesta para el formulario; con `view !== "done"`, todo en `null`. */
  suggestion: HeaderSuggestion
  /** Lo transcrito, sin los campos que no traen tinta: para decir «en el papel parece decir…». */
  read: HeaderValues | null
}

/** Lo manuscrito fuera del encabezado, para la revisión. */
export interface IntakeDetailReview {
  view: HeaderReadView
  /** Propuesta para el formulario; con `view !== "done"`, vacía (`EMPTY_DETAIL_SUGGESTION`). */
  suggestion: DetailSuggestion
  /** Lo transcrito, sin las zonas que no traen tinta: para decir «en el papel parece decir…». */
  read: DetailValues | null
}

/** Todo lo que necesita la pantalla de revisión de una página. */
export interface IntakePageReview {
  page: IntakePageSummary
  /** El día con que se calcularon los programados: `?fecha=`, la leída del papel, la sugerida u hoy. */
  date: string
  header: IntakeHeaderReview
  detail: IntakeDetailReview
  /** URL de la imagen de la página (ruta autenticada). */
  imageUrl: string
  extraction: PaperReadResult
  /** `null` si no hay una plantilla `reporte_equipos` aprobada: no se puede registrar. */
  requirements: IntakeTemplateRequirements | null
  /** Equipos de la faena de la página, con su ejecución programada para `suggestedDate`. */
  vehicles: IntakeVehicleOption[]
  hints: IntakeVehicleHints[]
  /** De dónde se eligen el operador entrante, el saliente y el supervisor, en orden alfabético. */
  people: IntakePerson[]
  /** Supervisores que firmaron con nombre los últimos reportes de la faena, del más reciente al más antiguo. */
  recentSupervisors: string[]
  /** Otra página registrada con el mismo N° impreso (posible duplicado). */
  duplicateOf: { pageId: string; runCode: string | null } | null
  /** Siguiente página pendiente de la misma faena, para «Registrar y siguiente». */
  nextPendingPageId: string | null
}

export type IntakeMarkResult = "conforming" | "non_conforming" | "not_applicable"

/** Lo que envía la revisión. Las secciones que no le corresponden al equipo se omiten. */
export interface RegisterIntakePageInput {
  pageId: string
  vehicleId: string
  /** yyyy-mm-dd: el día del turno del papel. */
  date: string
  folio: string | null
  turno: string | null
  area: string | null
  /** Clave de la persona elegida (`IntakePerson.key`); el nombre lo pone el servidor desde la lista. */
  operadorEntrante: string | null
  /** Clave de la persona elegida, o `null` si el papel no la nombra. */
  operadorSaliente: string | null
  horometroInicio: string | null
  horometroTermino: string | null
  /** Ítems de la sección `control_mantencion` que el papel trae (id → valor tal cual). */
  controlMantencion: Record<string, string>
  /** Una entrada por ítem marcado de las secciones de estado (camión, exclusivos y acoplado). */
  marks: { itemId: string; result: IntakeMarkResult; comment: string | null }[]
  observaciones: string | null
  solucionado: string | null
  closing: {
    result: "operativo" | "operativo_con_observaciones" | "fuera_de_servicio"
    restrictions: string | null
    /** Qué firmas trae el papel. */
    signatures: { entrante: boolean; saliente: boolean; supervisor: boolean }
    /** Clave del supervisor de turno elegido; sin elegir, su firma se registra «Firma sin nombre en el papel». */
    supervisor: string | null
  }
}

export interface RegisterIntakePageResult {
  runId: string
  runCode: string
  /** Hallazgos que levantó el reporte (fallas). */
  findings: number
  nextPendingPageId: string | null
}

export interface IngestUploadResult {
  batchId: string
  created: IntakePageSummary[]
  /** Páginas idénticas (mismo checksum) a una ya cargada y no descartada. */
  duplicates: { pageNumber: number; existingPageId: string }[]
  failed: { pageNumber: number | null; reason: string }[]
}
