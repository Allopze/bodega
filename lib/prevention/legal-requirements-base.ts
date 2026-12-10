/**
 * Catálogo base de requisitos legales por artículo (GOB-13).
 *
 * Sólo lleva artículos cuyo contenido respalda la skill de prevención
 * (/prevencion: secciones 6, 7 y 9). No se agrega aquí ningún artículo que la
 * skill no cite; lo no respaldado se registra a mano como «Verificar».
 *
 * Se carga como BORRADOR (`createLegalRequirementDraft`): la revisión y la
 * aprobación segregadas siguen siendo de las personas.
 */

export interface BaseLegalRequirement {
  code: string
  sourceType: "legal" | "regulatory"
  authority: string
  sourceTitle: string
  sourceReference: string
  sourceUrl: string
  article: string
  requirement: string
  versionLabel: string
  validFrom: string
  topic: string
  chomeRole: string
  evidenceRequired: string
  frequency: string
}

const DS44 = {
  sourceType: "regulatory",
  authority: "Ministerio del Trabajo y Previsión Social",
  sourceTitle: "DS 44/2023 MINTRAB, Reglamento sobre gestión preventiva de los riesgos laborales",
  sourceReference: "DS 44/2023 MINTRAB (idNorma 1205298)",
  sourceUrl: "https://www.leychile.cl/Navegar?idNorma=1205298",
  versionLabel: "Vigente desde 2025-02-01",
  validFrom: "2025-02-01",
} as const

const DS594 = {
  sourceType: "regulatory",
  authority: "Ministerio de Salud",
  sourceTitle: "DS 594/1999 MINSAL, Condiciones sanitarias y ambientales básicas en los lugares de trabajo",
  sourceReference: "DS 594/1999 MINSAL (idNorma 167766)",
  sourceUrl: "https://www.leychile.cl/Navegar?idNorma=167766",
  versionLabel: "Texto al corte 2026-01-16",
  validFrom: "2026-01-16",
} as const

const DS76 = {
  sourceType: "regulatory",
  authority: "Ministerio del Trabajo y Previsión Social",
  sourceTitle: "DS 76/2006 MINTRAB, Reglamento del art. 66 bis de la Ley 16.744 (faenas con contratistas)",
  sourceReference: "DS 76/2006 MINTRAB (idNorma 257601)",
  sourceUrl: "https://www.leychile.cl/Navegar?idNorma=257601",
  versionLabel: "Texto al corte 2007-01-18",
  validFrom: "2007-01-18",
} as const

export const BASE_LEGAL_REQUIREMENTS: readonly BaseLegalRequirement[] = [
  {
    ...DS44, code: "DS44-ART-07", article: "Art. 7",
    requirement: "Identificar los peligros y evaluar los riesgos de todos los agentes y factores del lugar de trabajo (matriz de riesgos), con al menos la probabilidad evaluada, y revisarla al menos una vez al año y ante cambios, accidente, enfermedad profesional o riesgo grave e inminente.",
    topic: "Matriz de riesgos (MIPER)", chomeRole: "Empleador: mantener la matriz vigente y disponible, informada a trabajadores, CPHS o Delegado y línea de mando.",
    evidenceRequired: "Matriz de riesgos vigente con su revisión anual y registro de difusión.", frequency: "Anual y ante cambios",
  },
  {
    ...DS44, code: "DS44-ART-08", article: "Art. 8",
    requirement: "Elaborar el programa preventivo dentro de 30 días corridos desde la confección o actualización de la matriz, difundirlo antes de implementarlo y remitir un ejemplar al CPHS.",
    topic: "Programa preventivo", chomeRole: "Empleador: programa de trabajo derivado de la matriz.",
    evidenceRequired: "Programa preventivo con fecha, registro de difusión y constancia de entrega al CPHS.", frequency: "Dentro de 30 días de cada actualización de la matriz",
  },
  {
    ...DS44, code: "DS44-ART-13", article: "Art. 13",
    requirement: "Entregar sin costo elementos de protección personal adecuados al riesgo residual, certificados o registrados en el ISP, con procedimiento de uso y mantención, y capacitar al menos 1 hora cronológica al ingresar, al cambiar de EPP y con reforzamiento anual.",
    topic: "Elementos de protección personal", chomeRole: "Empleador: entregar, registrar y capacitar.",
    evidenceRequired: "Registro de entrega con marca, modelo y certificación o registro; registro de la capacitación.", frequency: "Al ingreso, al cambiar de EPP y anual",
  },
  {
    ...DS44, code: "DS44-ART-15", article: "Art. 15",
    requirement: "Informar a cada persona, antes de iniciar labores y ante cada cambio de proceso, tecnología, materiales o sustancias, las características del lugar, los riesgos y medidas, los procedimientos de trabajo seguro y los productos y sustancias (con la hoja de datos de seguridad).",
    topic: "Información de los riesgos laborales", chomeRole: "Empleador: informar antes de iniciar labores y dejar registro.",
    evidenceRequired: "Registro de información de riesgos firmado por cada persona.", frequency: "Antes de iniciar labores y ante cada cambio",
  },
  {
    ...DS44, code: "DS44-ART-16", article: "Art. 16",
    requirement: "Capacitar en prevención con un curso de 8 horas como mínimo, de periodicidad no superior a 2 años, con los módulos completados en un máximo de 3 meses desde el inicio.",
    topic: "Curso de capacitación en prevención", chomeRole: "Empleador: programar y acreditar el curso, propio, de una OTEC acreditada o del organismo administrador.",
    evidenceRequired: "Certificación del curso por persona y registro de asistentes.", frequency: "Cada 2 años como máximo",
  },
  {
    ...DS44, code: "DS44-ART-19", article: "Art. 19",
    requirement: "Contar con un plan de gestión de emergencias, catástrofes o desastres que cubra las emergencias internas y externas, e incluir al menos un simulacro al año con informe y mejoras.",
    topic: "Plan de emergencia y simulacro", chomeRole: "Empleador: mantener el plan y ejecutar el simulacro anual.",
    evidenceRequired: "Plan de emergencia vigente e informe del último simulacro.", frequency: "Simulacro anual",
  },
  {
    ...DS44, code: "DS44-ART-23", article: "Art. 23",
    requirement: "Constituir un Comité Paritario de Higiene y Seguridad en toda empresa, faena, sucursal o agencia con más de 25 personas trabajadoras (uno en cada una).",
    topic: "Comité Paritario de Higiene y Seguridad", chomeRole: "Empleador: constituir y mantener vigente el comité de cada faena que supere el umbral.",
    evidenceRequired: "Acta de constitución y registro en la web de la Dirección del Trabajo.", frequency: "Permanente",
  },
  {
    ...DS44, code: "DS44-ART-36", article: "Art. 36",
    requirement: "Registrar el acta de constitución del Comité Paritario en la web de la Dirección del Trabajo dentro de 15 días hábiles desde la elección.",
    topic: "Registro del acta del CPHS", chomeRole: "Empleador: registrar el acta dentro del plazo.",
    evidenceRequired: "Comprobante del registro del acta en la DT.", frequency: "15 días hábiles desde cada elección",
  },
  {
    ...DS44, code: "DS44-ART-39", article: "Art. 39",
    requirement: "El Comité Paritario sesiona de forma mensual y de forma extraordinaria ante un accidente fatal o grave, un riesgo grave e inminente o petición conjunta.",
    topic: "Reuniones del CPHS", chomeRole: "Empleador: dar las facilidades y mantener las actas.",
    evidenceRequired: "Actas de las reuniones con materias, acuerdos y plazos.", frequency: "Mensual",
  },
  {
    ...DS44, code: "DS44-ART-57", article: "Art. 57",
    requirement: "Remitir el reglamento interno 30 días antes de su vigencia al CPHS o Delegado, a los sindicatos y a los trabajadores (observaciones fundadas en 10 días corridos) y revisarlo cada año.",
    topic: "Reglamento interno de higiene y seguridad", chomeRole: "Empleador: consultar, publicar y revisar el reglamento.",
    evidenceRequired: "Constancia de la consulta, ingreso en la web de la DT y revisión anual.", frequency: "Anual",
  },
  {
    ...DS44, code: "DS44-ART-62", article: "Arts. 62 y 63",
    requirement: "Contar con un mapa de riesgos en sitios visibles de cada lugar de trabajo, actualizado cada vez que cambia la matriz y elaborado con participación del CPHS o el Delegado.",
    topic: "Mapa de riesgos", chomeRole: "Empleador: elaborar y mantener el mapa en cada lugar de trabajo.",
    evidenceRequired: "Mapa de riesgos vigente por lugar de trabajo.", frequency: "Cada actualización de la matriz",
  },
  {
    ...DS44, code: "DS44-ART-71", article: "Art. 71",
    requirement: "Investigar los accidentes, los incidentes peligrosos y las enfermedades profesionales con enfoque de género, con la metodología del organismo administrador, medidas correctivas con responsable y plazo, y mantener el registro documental a disposición del fiscalizador.",
    topic: "Investigación de accidentes", chomeRole: "Empleador: investigar, corregir y actualizar la matriz.",
    evidenceRequired: "Informe de investigación con medidas correctivas y seguimiento.", frequency: "Por cada evento",
  },
  {
    sourceType: "legal", authority: "Ministerio del Trabajo y Previsión Social",
    sourceTitle: "Ley 16.744, Seguro social contra riesgos de accidentes del trabajo y enfermedades profesionales",
    sourceReference: "Ley 16.744 (idNorma 28650)", sourceUrl: "https://www.leychile.cl/Navegar?idNorma=28650",
    versionLabel: "Texto al corte 2021-12-10", validFrom: "2021-12-10",
    code: "L16744-ART-76", article: "Art. 76",
    requirement: "Ante un accidente fatal o grave, suspender la faena de inmediato, evacuar si hay riesgo de repetición, avisar de inmediato a la Inspección del Trabajo y a la SEREMI de Salud y reanudar sólo con autorización del fiscalizador; entregar la DIAT al organismo administrador.",
    topic: "Accidente fatal o grave", chomeRole: "Empleador: aviso inmediato, suspensión de la faena y DIAT.",
    evidenceRequired: "Registro del aviso a la IT y a la SEREMI, DIAT y autorización de reanudación.", frequency: "Por cada evento",
  },
  {
    ...DS594, code: "DS594-ART-98BIS", article: "Art. 98 bis",
    requirement: "Informarse a diario de las alertas meteorológicas y de SENAPRED, identificar y evaluar la exposición al calor por puesto, elaborar con el organismo administrador y con participación de las personas trabajadoras un plan de gestión frente a altas temperaturas y cumplir la norma técnica del MINSAL.",
    topic: "Exposición al calor", chomeRole: "Empleador: plan de calor por faena con trabajo al aire libre.",
    evidenceRequired: "Plan de gestión del calor, evaluación por puesto y registro de la alerta diaria.", frequency: "Diaria (alerta) y anual (plan)",
  },
  {
    ...DS594, code: "DS594-ART-45-48", article: "Arts. 45 a 48",
    requirement: "Extintores del tipo adecuado al riesgo, con potencial y distancia de traslado según la tabla del art. 46, a una altura máxima de 1,30 m, con acceso libre y señalización, y personal instruido en su uso.",
    topic: "Extintores", chomeRole: "Empleador: dotar, mantener y capacitar.",
    evidenceRequired: "Inventario y mantención de extintores y registro de la instrucción de uso.", frequency: "Anual",
  },
  {
    ...DS76, code: "DS76-ART-14", article: "Art. 14",
    requirement: "En una faena con más de 25 trabajadores propios y de contratistas por más de 30 días corridos, el mandante constituye un Comité Paritario de Faena.",
    topic: "Comité Paritario de Faena", chomeRole: "Mandante (cuando Chome administra la faena) o contratista (cuando el mandante la administra): participar en el comité de faena.",
    evidenceRequired: "Acta de constitución del comité de faena.", frequency: "Por faena",
  },
]
