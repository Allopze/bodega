/**
 * Glosario de abreviaturas y códigos internos de Prevención (PRG-20, PRG-21,
 * RIE-28). Definiciones cortas para el `title` de la abreviatura; la fuente de
 * cada una es la planilla del programa o la skill de normativa, y ninguna cita
 * un artículo que no esté respaldado allí.
 */
export interface PreventionTermEntry {
  /** Nombre completo, para el `aria-label`. */
  expansion: string
  /** Una o dos frases: qué es y, si confunde, qué no es. */
  definition: string
}

export const PREVENTION_GLOSSARY = {
  "N°": {
    expansion: "Número de actividad",
    definition: "Número de la actividad en la planilla RE-36 del programa de trabajo preventivo. No es un artículo de ley ni un procedimiento.",
  },
  "RE-36": {
    expansion: "Planilla RE-36 del programa de trabajo preventivo",
    definition: "Planilla del programa de trabajo preventivo de Chome: lista las actividades numeradas con su plazo y responsable.",
  },
  JDPR: {
    expansion: "Jefe del Departamento de Prevención de Riesgos",
    definition: "Jefe del Departamento de Prevención de Riesgos: revisa técnicamente el programa y responde por varias actividades.",
  },
  PRF: {
    expansion: "Prevencionista de riesgos en faena",
    definition: "Prevencionista de riesgos en faena: la persona de Prevención que trabaja en terreno con cada faena.",
  },
  GES: {
    expansion: "Grupo de exposición similar",
    definition: "Grupo de exposición similar: personas que hacen tareas parecidas y están expuestas al mismo agente en niveles parecidos.",
  },
  PREXOR: {
    expansion: "Protocolo de vigilancia por exposición a ruido",
    definition: "Protocolo del Ministerio de Salud para la vigilancia de la salud de las personas expuestas a ruido en el trabajo.",
  },
  PLANESI: {
    expansion: "Plan nacional de erradicación de la silicosis",
    definition: "Protocolo de vigilancia de la salud de las personas expuestas a sílice.",
  },
  LOTO: {
    expansion: "Bloqueo y etiquetado de energías",
    definition: "Bloqueo y etiquetado (lockout-tagout): liberar y aislar las energías peligrosas de un equipo antes de intervenirlo.",
  },
  AST: {
    expansion: "Análisis seguro de trabajo",
    definition: "Análisis seguro de trabajo (también JSA, job safety analysis): la tarea desglosada en pasos con su peligro y su control.",
  },
  JSA: {
    expansion: "Análisis seguro de trabajo (job safety analysis)",
    definition: "Job safety analysis, el análisis seguro de trabajo (AST): la tarea desglosada en pasos con su peligro y su control.",
  },
  MIPER: {
    expansion: "Matriz de identificación de peligros y evaluación de riesgos",
    definition: "Matriz de identificación de peligros y evaluación de riesgos de la faena: lista cada peligro con su riesgo y sus controles. El permiso de trabajo se amarra a ella.",
  },
  Acuse: {
    expansion: "Acuse del AST por la cuadrilla",
    definition: "Constancia de que cada persona de la cuadrilla leyó el AST y los controles del permiso. Se firma una vez y, si el tipo lo exige, sin todos los acuses el permiso no se habilita.",
  },
  "DO-48": {
    expansion: "Registro DO-48 del control de alcohol",
    definition: "Código interno de Chome del registro de los controles de alcohol (alcotest) que se envía cada mes.",
  },
  TGBH: {
    expansion: "Temperatura de globo y bulbo húmedo",
    definition: "Temperatura de globo y bulbo húmedo: el índice con que se evalúa la exposición al calor en el puesto de trabajo.",
  },
  CPHS: {
    expansion: "Comité Paritario de Higiene y Seguridad",
    definition: "Comité Paritario de Higiene y Seguridad: representantes de la empresa y de las personas trabajadoras. Es obligatorio con más de 25 personas.",
  },
} as const satisfies Record<string, PreventionTermEntry>

export type PreventionTerm = keyof typeof PREVENTION_GLOSSARY

export function preventionTerm(term: string): PreventionTermEntry | null {
  return (PREVENTION_GLOSSARY as Record<string, PreventionTermEntry>)[term] ?? null
}
