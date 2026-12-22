/**
 * lib/prevention/pdtp/creator-copy.ts
 *
 * Las palabras del creador de actividades, en un solo lugar: quien planifica
 * el programa es la jefa de prevención y el formulario habla como ella, no como
 * el sistema. Lo usan el formulario, sus secciones y las pruebas.
 *
 * Los estados de vinculación («Pendiente de vinculación»…) no están aquí: los
 * define `instrument-links-contract.ts` y son los mismos en el Centro.
 */

export const CREATOR_QUESTIONS = {
  what: "¿Qué hay que hacer?",
  who: "¿Quién responde?",
  when: "¿Para cuándo?",
  proof: "¿Cómo sabremos que se cumplió?",
  required: "¿Qué se exige?",
  details: "Ajustar detalles",
} as const

export const CREATOR_SOURCE_LABELS = { catalog: "Elegir una conocida", new: "Escribir una nueva" } as const

export const SCHEDULE_CHOICE_COPY = {
  deadline: { title: "Una fecha límite", description: "Se hace una vez, a más tardar ese día." },
  repeat: { title: "Se repite", description: "Cada semana, cada mes u otro intervalo." },
  on_demand: { title: "Cuando se necesite", description: "Queda disponible, sin fechas fijas." },
  event: { title: "Cuando ocurra algo", description: "Por ejemplo, cuando ingresa un trabajador." },
} as const

export const ACCREDITATION_CHOICE_TITLES = {
  link_now: "Sí, elegirlo ahora",
  link_later: "Todavía no, lo elijo después",
  native_event: "Se marca sola cuando ocurre",
  manual: "Alguien deja constancia",
} as const

export const MEASUREMENT_CHOICE_COPY = {
  planned_vs_completed: { title: "Cumplir cada fecha", description: "Cada fecha debe quedar hecha." },
  coverage: { title: "Llegar a un % de personas", description: "Por ejemplo, el 90 % de quienes conducen." },
  closed_on_time: { title: "Cerrar cada caso a tiempo", description: "Cuenta los casos cerrados dentro del plazo." },
} as const

/** Lo que se pide junto a su campo cuando falta contestar. */
export const CREATOR_ERRORS = {
  activity: "Elige una actividad.",
  activityInProgram: "Esta actividad ya está en el programa. Elige otra.",
  title: "Escribe qué hay que hacer.",
  responsible: "Elige quién responde.",
  schedule: "Elige para cuándo.",
  deadline: "Elige la fecha límite.",
  range: "Elige desde y hasta cuándo se repite.",
  event: "Elige qué tiene que ocurrir.",
  dueDays: "Escribe un plazo entero del 1 al 3650.",
  dueHours: "Escribe un plazo entero del 1 al 8760.",
  every: "Escribe un número entero del 1 al 366.",
  quantity: "Escribe una cantidad entre 0,25 y 100000.",
  dayOfMonth: "Escribe un día del 1 al 31.",
  empty: "Con esos días y fechas no cae ninguna vez. Cambia los días o el período.",
  reminderMissing: "Escribe cuánto antes o después.",
  reminderRange: "Escribe un número entero del 1 al 8760.",
  proof: "Elige cómo sabremos que se cumplió.",
} as const

const PROOF_LABELS: Record<string, string> = {
  inspections: "Con una inspección",
  training: "Con una capacitación",
  campaigns: "Con una campaña",
  documentation: "Con un documento",
  emergencies: "Con un simulacro de emergencia",
  incidents: "Con el registro de un incidente",
  hygiene: "Con una medición de higiene",
  alcotest: "Con un alcotest",
  miper: "Con una revisión de la MIPER",
  epp: "Con una entrega de EPP",
  cphs: "Con el Comité Paritario",
  cgrd: "Con el comité de gestión de riesgos de desastres",
  indicators: "Con el cierre de indicadores",
  worker: "Con el ingreso de un trabajador",
}

/** Cómo se nombra un destino al responder «¿Cómo sabremos que se cumplió?». Uno sin frase propia usa su rótulo. */
export function proofLabel(connector: { key: string; label: string }): string {
  return PROOF_LABELS[connector.key] ?? `Con ${connector.label}`
}
