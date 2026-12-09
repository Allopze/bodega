/**
 * Contenido mínimo declarado de un documento (GOB-26).
 *
 * El Reglamento Interno (DS 44 art. 58) y el Procedimiento de trabajo seguro
 * (arts. 9, 10, 13 y 15) comparten el mismo mecanismo: la persona declara dónde
 * está cada capítulo en el archivo (página o capítulo) y la plataforma mide
 * cuánto falta. No se escribe el contenido en la plataforma ni se lee el archivo.
 *
 * `assessDocumentSections(typeCode, sections)` generaliza `assessRiohsCompleteness`;
 * `lib/prevention/riohs.ts` la reexporta con su API anterior.
 */

export interface DocumentSection {
  id: string
  title: string
  legalBasis: string
  /** Si es false, se puede omitir sin declarar nada (recomendado, no bloquea). */
  mandatory: boolean
  /** Se satisface también con «No aplica» y su motivo (sustancias, manual del fabricante). */
  allowNotApplicable?: boolean
  /** Se declara en otra tarjeta (p. ej. los riesgos del PTS salen de sus vínculos con la MIPER). */
  derived?: boolean
}

/** Códigos de tipo documental con contenido mínimo declarado. */
export const RIOHS_DOCUMENT_TYPE_CODE = "RIOHS"
export const PTS_DOCUMENT_TYPE_CODE = "PTS"

export const RIOHS_SECTIONS: readonly DocumentSection[] = [
  {
    id: "preambulo",
    title: "Preámbulo: objetivo, alcance y mención al art. 67 de la ley 16.744 y al art. 154 del Código del Trabajo",
    legalBasis: "DS 44 art. 58 n°1",
    mandatory: true,
  },
  {
    id: "examenes_medicos",
    title: "Procedimientos para exámenes médicos y psicotécnicos (pre-ocupacionales, ocupacionales y de término)",
    legalBasis: "DS 44 art. 58 n°2 letra a)",
    mandatory: true,
  },
  {
    id: "notificacion_investigacion",
    title: "Procedimientos de notificación e investigación de accidentes y enfermedades profesionales",
    legalBasis: "DS 44 art. 58 n°2 letra b)",
    mandatory: true,
  },
  {
    id: "facilidades_cphs",
    title: "Facilidades para el funcionamiento del Comité Paritario y del Departamento de Prevención",
    legalBasis: "DS 44 art. 58 n°2 letra c)",
    mandatory: true,
  },
  {
    id: "responsabilidades_jefaturas",
    title: "Responsabilidades de jefaturas y líneas operativas en prevención de riesgos",
    legalBasis: "DS 44 art. 58 n°2 letra d)",
    mandatory: true,
  },
  {
    id: "epp",
    title: "Procedimientos para selección, uso y mantención de elementos de protección personal",
    legalBasis: "DS 44 art. 58 n°2 letra e)",
    mandatory: true,
  },
  {
    id: "riesgo_grave",
    title: "Procedimiento ante riesgo grave e inminente para la vida y salud",
    legalBasis: "DS 44 art. 58 n°2 letra f)",
    mandatory: true,
  },
  {
    id: "plan_emergencia",
    title: "Procedimiento para cumplir el plan de gestión de emergencias, catástrofes o desastres",
    legalBasis: "DS 44 art. 58 n°2 letra g)",
    mandatory: true,
  },
  {
    id: "propuestas_reclamos",
    title: "Procedimientos para propuestas de mejoramiento y reclamos sobre condiciones de trabajo",
    legalBasis: "DS 44 art. 58 n°2 letra h)",
    mandatory: true,
  },
  {
    id: "colaboracion_reconocimiento",
    title: "Mecanismos de colaboración y reconocimiento",
    legalBasis: "DS 44 art. 58 n°2 letra i)",
    mandatory: true,
  },
  {
    id: "protocolos_acoso_violencia",
    title: "Protocolos de prevención del acoso sexual, laboral y violencia, con procedimiento de investigación y sanción",
    legalBasis: "DS 44 art. 58 n°2 letra j); art. 154 n°12 del Código del Trabajo",
    mandatory: true,
  },
  {
    id: "alcohol_drogas",
    title: "Control de alcohol y drogas: qué se controla, procedimiento, consentimiento y reserva (sólo si el reglamento lo regula)",
    legalBasis: "Ord. DT 3032/047; art. 154 del Código del Trabajo; art. 59 n°10 DS 44",
    // Condicional: se exige si la empresa controla alcohol y drogas, pero no hay
    // una señal limpia de eso (el procedimiento DO-48 vive en el maestro
    // documental, no en un flag), así que queda recomendado y no bloquea.
    mandatory: false,
  },
  {
    id: "obligaciones",
    title: "Capítulo de obligaciones de las personas trabajadoras",
    legalBasis: "DS 44 art. 59",
    mandatory: true,
  },
  {
    id: "prohibiciones",
    title: "Capítulo de prohibiciones",
    legalBasis: "DS 44 art. 60",
    mandatory: true,
  },
  {
    id: "sanciones",
    title: "Sanciones a las infracciones del reglamento",
    legalBasis: "DS 44 art. 61",
    mandatory: true,
  },
] as const

/**
 * Contenido de un PTS. Base: arts. 9 y 10 DS 44 (objetivo, alcance, responsables,
 * riesgos de la MIPER y controles en orden jerárquico; máquinas, equipos y
 * herramientas), art. 13 (EPP), art. 15 N°2 y N°4 (emergencias y sustancias).
 * No hay formato legal fijo: es la lista de lo que el procedimiento debe traer.
 */
export const PTS_SECTIONS: readonly DocumentSection[] = [
  { id: "alcance", title: "Objetivo, alcance y definiciones de la tarea", legalBasis: "DS 44 arts. 9 y 10", mandatory: true },
  { id: "responsables", title: "Responsables de la tarea y de hacer cumplir el procedimiento", legalBasis: "DS 44 arts. 9 y 10", mandatory: true },
  {
    id: "riesgos_medidas",
    title: "Riesgos de la MIPER asociados a la tarea y controles en orden jerárquico",
    legalBasis: "DS 44 arts. 7, 9 y 10",
    mandatory: true,
    derived: true,
  },
  { id: "epp", title: "Elementos de protección personal requeridos y su certificación", legalBasis: "DS 44 art. 13", mandatory: true },
  { id: "pasos", title: "Pasos de la tarea y forma de ejecutarla con seguridad", legalBasis: "DS 44 arts. 9 y 10", mandatory: true },
  { id: "emergencias", title: "Actuación ante las emergencias propias de la tarea", legalBasis: "DS 44 art. 15 N°2", mandatory: true },
  { id: "sustancias_hds", title: "Sustancias que se usan y datos de su hoja de datos de seguridad (HDS)", legalBasis: "DS 44 art. 15 N°4", mandatory: true, allowNotApplicable: true },
  {
    id: "manual_fabricante",
    title: "Máquinas, equipos y herramientas: contenido del manual del fabricante y programa de operación y mantenimiento",
    legalBasis: "DS 44 art. 10",
    mandatory: true,
    allowNotApplicable: true,
  },
] as const

export const PTS_SECTION_IDS = PTS_SECTIONS.map((section) => section.id)

const CATALOGS: Readonly<Record<string, readonly DocumentSection[]>> = {
  [RIOHS_DOCUMENT_TYPE_CODE]: RIOHS_SECTIONS,
  [PTS_DOCUMENT_TYPE_CODE]: PTS_SECTIONS,
}

/** El contenido mínimo de un tipo, o null si el tipo no lo declara. */
export function documentSectionsFor(typeCode: string | null | undefined): readonly DocumentSection[] | null {
  return (typeCode ? CATALOGS[typeCode] : null) ?? null
}

export const DOCUMENT_PAGE_REF_MAX = 60
export const DOCUMENT_NOT_APPLICABLE_REASON_MIN = 5

export interface DocumentSectionsState {
  /** Ids declarados como presentes. */
  checked?: readonly string[] | null
  /** Id → motivo, para las secciones que admiten «No aplica». */
  notApplicable?: Readonly<Record<string, string>> | null
  /** Ids que se dan por presentes desde otra tarjeta (no se marcan a mano). */
  derived?: readonly string[] | null
}

export interface DocumentSectionsCompleteness {
  typeCode: string
  catalog: readonly DocumentSection[]
  checked: string[]
  /** Obligatorias sin declarar ni «No aplica» con motivo. */
  missing: DocumentSection[]
  percent: number
  complete: boolean
  /** Obligatorias declaradas y total de obligatorias, para «N de M». */
  declaredCount: number
  mandatoryCount: number
}

/** Limpia las referencias de página: sólo ids del catálogo, texto corto, sin vacíos. */
export function sanitizeSectionPages(
  catalog: readonly DocumentSection[],
  pages: Record<string, string> | null | undefined,
): Record<string, string> {
  const ids = new Set(catalog.map((section) => section.id))
  const out: Record<string, string> = {}
  for (const [id, value] of Object.entries(pages ?? {})) {
    if (!ids.has(id) || typeof value !== "string") continue
    const text = value.trim().slice(0, DOCUMENT_PAGE_REF_MAX)
    if (text) out[id] = text
  }
  return out
}

/** Limpia los «No aplica»: sólo secciones que lo admiten y con motivo suficiente. */
export function sanitizeNotApplicable(
  catalog: readonly DocumentSection[],
  reasons: Record<string, string> | null | undefined,
): Record<string, string> {
  const allowed = new Set(catalog.filter((section) => section.allowNotApplicable).map((section) => section.id))
  const out: Record<string, string> = {}
  for (const [id, value] of Object.entries(reasons ?? {})) {
    if (!allowed.has(id) || typeof value !== "string") continue
    const text = value.trim().slice(0, 300)
    if (text.length >= DOCUMENT_NOT_APPLICABLE_REASON_MIN) out[id] = text
  }
  return out
}

/**
 * Qué capítulos del contenido mínimo están declarados y cuáles faltan.
 *
 * Se ignoran los ids desconocidos: si mañana se retira un capítulo del
 * catálogo, un documento viejo no debe quedar con un porcentaje inflado por
 * marcas que ya no corresponden a nada. Devuelve null si el tipo no declara
 * contenido mínimo.
 */
export function assessDocumentSections(
  typeCode: string | null | undefined,
  sections: readonly string[] | DocumentSectionsState | null | undefined,
): DocumentSectionsCompleteness | null {
  const catalog = documentSectionsFor(typeCode)
  if (!catalog || !typeCode) return null
  const state: DocumentSectionsState = Array.isArray(sections)
    ? { checked: sections as readonly string[] }
    : ((sections ?? {}) as DocumentSectionsState)
  const ids = new Set(catalog.map((section) => section.id))
  const valid = new Set<string>([
    ...(state.checked ?? []).filter((id) => ids.has(id)),
    ...(state.derived ?? []).filter((id) => ids.has(id)),
  ])
  const notApplicable = sanitizeNotApplicable(catalog, state.notApplicable as Record<string, string> | undefined)
  const mandatory = catalog.filter((section) => section.mandatory)
  const satisfied = (section: DocumentSection) => valid.has(section.id) || section.id in notApplicable
  const missing = mandatory.filter((section) => !satisfied(section))
  return {
    typeCode,
    catalog,
    checked: catalog.map((section) => section.id).filter((id) => valid.has(id)),
    missing,
    percent: mandatory.length === 0 ? 100 : Math.round(((mandatory.length - missing.length) / mandatory.length) * 100),
    complete: missing.length === 0,
    declaredCount: mandatory.length - missing.length,
    mandatoryCount: mandatory.length,
  }
}

/** Estado que se guarda en `sstDocuments.extraMetadata` de un PTS. */
export interface PtsMetadata {
  ptsSections?: string[]
  ptsSectionPages?: Record<string, string>
  ptsSectionsNotApplicable?: Record<string, string>
}
