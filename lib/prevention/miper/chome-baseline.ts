/**
 * Plantillas «Puestos de Chome» para la MIPER (RIE-01, RIE-02, RIE-07).
 *
 * Salen de la tabla de la sección 5 de la skill `/prevencion` («Riesgos de Chome
 * que deben aparecer») y son una REFERENCIA [BP], no una obligación legal: el
 * art. 7 DS 44 exige considerar todos los agentes y factores del lugar de trabajo
 * y esta lista sólo ayuda a detectar omisiones. La omisión contra el art. 7 sólo
 * se sostiene cuando la actividad existe en la faena; por eso la tarjeta de
 * cobertura la rotula «referencia» y dice que, si la faena no la realiza, no aplica.
 *
 * Una plantilla se COPIA a la MIPER como una tarea editable (actividad, tarea,
 * puesto y un riesgo por peligro). Después se edita como cualquier otra fila y
 * nunca se vuelve a aplicar sola.
 *
 * El código (`CHB-…`) es estable: no se renombra. La MIPER no guarda dónde vino
 * una fila (el esquema no tiene un campo para eso), así que la cobertura compara
 * por nombre normalizado y por las palabras clave de cada plantilla.
 */

export type BaselineScope = "puesto" | "transversal"

export type ChomeBaselineTemplate = {
  /** Estable: `CHB-…`. */
  code: string
  /** `puesto`: actividad propia de un puesto de Chome. `transversal`: riesgo de todos los puestos, ligado a un factor. */
  scope: BaselineScope
  /** Nombre del puesto que se precarga en «Nueva tarea». */
  position: string
  activity: string
  task: string
  /** Peligros mínimos esperables; el primero se precarga y el resto se ofrece como filas. */
  hazards: readonly string[]
  /** Código de `prevention_risk_factors` si todos los peligros son del mismo factor. */
  factorCode?: string
  /** Palabras (sin tildes, en minúscula) que, en la actividad, la tarea o el puesto de una fila, la dan por cubierta. */
  keywords: readonly string[]
  /** Norma de referencia, para el detalle. */
  reference: string
}

export const CHOME_BASELINE: readonly ChomeBaselineTemplate[] = [
  {
    code: "CHB-AMPLIROLL", scope: "puesto", position: "Conductor de camión ampliroll y tolva",
    activity: "Conducción y transporte con camión ampliroll y tolva", task: "Conducción en ruta y operación del ampliroll o la tolva",
    hazards: [
      "Volcamiento", "Colisión", "Atropello en patio", "Caída al subir o bajar de la cabina o de la caja",
      "Atrapamiento con el gancho o el brazo del ampliroll", "Contacto con líneas eléctricas al levantar la tolva",
      "Proyección y caída de material", "Fatiga", "Vibración de cuerpo entero",
    ],
    keywords: ["ampliroll", "tolva"],
    reference: "Ley de Tránsito (DFL 1/2009); art. 25 bis CT; arts. 8 y 59 N°9 DS 44",
  },
  {
    code: "CHB-GRUA", scope: "puesto", position: "Operador de grúa y rigger",
    activity: "Izaje de cargas con grúa", task: "Izaje y maniobras con grúa pluma o grúa móvil",
    hazards: [
      "Caída de carga suspendida", "Volcamiento por terreno o sobrecarga", "Contacto con líneas eléctricas", "Viento",
      "Falla de accesorios de izaje (eslingas, grilletes, gancho)", "Golpe por carga en movimiento", "Atrapamiento",
    ],
    keywords: ["grua", "izaje", "rigger"],
    reference: "Art. 184 CT; art. 10 DS 44. No hay ley general que exija certificar grúas fuera de la minería: la certificación es exigencia del mandante.",
  },
  {
    code: "CHB-HORQUILLA", scope: "puesto", position: "Operador de grúa horquilla",
    activity: "Movimiento de carga con grúa horquilla", task: "Operación de grúa horquilla",
    hazards: ["Volcamiento", "Atropello de peatones", "Caída de carga", "Colisión", "Monóxido de carbono por combustión en recintos"],
    keywords: ["horquilla"],
    reference: "Licencia clase D exigida por el mandante (verificar con la Ley de Tránsito)",
  },
  {
    code: "CHB-ALZAHOMBRE", scope: "puesto", position: "Operador de alzahombre",
    activity: "Trabajo en altura con plataforma elevadora", task: "Operación de alzahombre (plataforma elevadora)",
    hazards: ["Caída de altura", "Volcamiento", "Atrapamiento contra estructuras", "Contacto eléctrico", "Caída de objetos"],
    keywords: ["alzahombre", "plataforma elevadora", "trabajo en altura"],
    reference: "Compendio SUSESO (accidente grave: caída de más de 1,8 m); arts. 9 y 10 DS 44",
  },
  {
    code: "CHB-TALLER", scope: "puesto", position: "Mecánico o soldador de taller",
    activity: "Mantención y reparación en taller", task: "Mantención mecánica y soldadura en taller",
    hazards: [
      "Liberación de energías peligrosas", "Atrapamiento", "Caída de vehículo o equipo levantado", "Explosión de neumático o aro",
      "Humos y radiación de soldadura", "Quemaduras", "Incendio", "Ruido", "Proyección de partículas", "Exposición a sustancias químicas",
      "Manejo manual de carga", "Posturas forzadas",
    ],
    keywords: ["taller", "soldad", "mecanico", "mantencion"],
    reference: "DS 594 (ruido, agentes químicos, extintores); PREXOR; TMERT; DS 43 y DS 148; arts. 10 y 13 DS 44",
  },
  {
    code: "CHB-SUSPEL", scope: "puesto", position: "Conductor de transporte de sustancias peligrosas",
    activity: "Transporte de sustancias peligrosas", task: "Carga, transporte y descarga de sustancias peligrosas",
    hazards: ["Derrame", "Incendio o explosión", "Exposición química", "Volcamiento", "Carga mal estibada o incompatible"],
    keywords: ["sustancias peligrosas", "sustancia peligrosa", "combustible", "hds"],
    reference: "DS 298/1994 MTT (texto modificado por el DS 40/2022 MTT); DS 57/2019 (HDS y etiqueta SGA)",
  },
  {
    code: "CHB-LODOS", scope: "puesto", position: "Conductor de transporte de lodos sanitarios",
    activity: "Transporte de lodos sanitarios", task: "Carga, transporte y descarga de lodos sanitarios",
    hazards: ["Riesgo biológico", "Derrames y escurrimientos", "Gases y olores", "Contacto con piel y mucosas", "Higiene personal insuficiente"],
    keywords: ["lodo"],
    reference: "DS 4/2009 SEGPRES (art. 15: vehículo estanco y cerrado)",
  },
  {
    code: "CHB-PLANTA", scope: "puesto", position: "Personal en planta de mandante",
    activity: "Trabajo en planta de mandante", task: "Trabajo dentro de la planta del mandante",
    hazards: ["Interferencia con otras empresas", "Tránsito de equipos móviles", "Espacios confinados", "Energías del proceso", "Emergencias de la planta"],
    keywords: ["planta de", "mandante"],
    reference: "Art. 20 DS 44 (coordinación); DS 76; Reglas Clave del mandante",
  },
  // ── Riesgos de todos los puestos (cada uno ligado a su factor del art. 7) ──
  {
    code: "CHB-PSICOSOCIAL", scope: "transversal", position: "Todos los puestos",
    activity: "Condiciones generales de trabajo", task: "Exposición a riesgos psicosociales y a la organización del trabajo",
    hazards: ["Riesgos psicosociales (CEAL-SM/SUSESO)", "Fatiga y turnos"], factorCode: "psicosocial",
    keywords: ["psicosocial"], reference: "Art. 7 DS 44; Res. Ex. 1.448/2022 MINSAL",
  },
  {
    code: "CHB-VIOLENCIA", scope: "transversal", position: "Todos los puestos",
    activity: "Condiciones generales de trabajo", task: "Violencia y acoso en el trabajo",
    hazards: ["Violencia y acoso laboral", "Violencia externa (terceros)"], factorCode: "violencia_acoso",
    keywords: ["violencia", "acoso"], reference: "Art. 7 DS 44; arts. 211-F y ss. del Código del Trabajo (Ley Karin)",
  },
  {
    code: "CHB-CALOR", scope: "transversal", position: "Todos los puestos",
    activity: "Condiciones generales de trabajo", task: "Trabajo con altas temperaturas",
    hazards: ["Exposición a calor"], factorCode: "fisico_calor",
    keywords: ["calor", "altas temperaturas"], reference: "Art. 98 bis DS 594 (desde el 16-01-2026); arts. 96 a 98 (TGBH)",
  },
  {
    code: "CHB-UV", scope: "transversal", position: "Todos los puestos",
    activity: "Condiciones generales de trabajo", task: "Trabajo al aire libre",
    hazards: ["Radiación UV de origen solar"], factorCode: "fisico_uv",
    keywords: ["radiacion uv", "ultravioleta"], reference: "Art. 7 DS 44; protocolo MINSAL de radiación UV",
  },
  {
    code: "CHB-ERGONOMICO", scope: "transversal", position: "Todos los puestos",
    activity: "Condiciones generales de trabajo", task: "Manejo manual de carga y posturas",
    hazards: ["Manejo manual de carga", "Posturas forzadas y movimientos repetitivos"], factorCode: "ergonomico",
    keywords: ["manejo manual", "ergonom"], reference: "Art. 7 DS 44; Ley 20.001 (manejo manual de carga); TMERT",
  },
  {
    code: "CHB-EMERGENCIAS", scope: "transversal", position: "Todos los puestos",
    activity: "Condiciones generales de trabajo", task: "Emergencias internas y externas",
    hazards: ["Incendio", "Sismo", "Incendio forestal", "Derrame de sustancias peligrosas o lodos"], factorCode: "emergencias",
    keywords: ["emergencia"], reference: "Art. 7 y art. 19 DS 44",
  },
  {
    code: "CHB-TRAYECTO", scope: "transversal", position: "Todos los puestos",
    activity: "Condiciones generales de trabajo", task: "Trayecto, alcohol y drogas",
    hazards: ["Accidente de trayecto", "Consumo de alcohol y drogas"], factorCode: "transito",
    keywords: ["trayecto", "alcohol"], reference: "Art. 7 DS 44",
  },
]

/** Normaliza igual que los nombres de la MIPER: sin tildes, minúsculas y espacios simples. */
function norm(value: string): string {
  return value.normalize("NFD").replace(/\p{Diacritic}/gu, "").toLocaleLowerCase("es-CL").replace(/\s+/g, " ").trim()
}

export function baselineTemplate(code: string): ChomeBaselineTemplate | undefined {
  return CHOME_BASELINE.find((template) => template.code === code)
}

/** La plantilla transversal de un factor (calor, UV, violencia, psicosocial, ergonómico, emergencias), si existe. */
export function templateForFactor(factorCode: string): ChomeBaselineTemplate | undefined {
  return CHOME_BASELINE.find((template) => template.scope === "transversal" && template.factorCode === factorCode)
}

/** La plantilla de puesto que mejor describe a un cargo de la nómina (por palabra clave), si alguna. */
export function suggestTemplateForPositionName(name: string): ChomeBaselineTemplate | undefined {
  const key = norm(name)
  return CHOME_BASELINE.find((template) => template.scope === "puesto" && template.keywords.some((keyword) => key.includes(keyword)))
}
