/**
 * Lista CORTA de lo que merece sonar en el teléfono (decisión D4, 2026-12-14).
 *
 * El web push es la vía más invasiva que tiene la plataforma: si suena por todo, la gente lo apaga y
 * deja de servir para lo que no puede esperar. Por eso no depende del tipo de aviso (casi todos los de
 * Prevención son `system_alert`) sino de una lista cerrada que el EMISOR del aviso declara con
 * `push: "<clase>"`. Agregar una clase exige tocar este archivo y su test (`urgent.test.ts` fija la
 * lista completa), no sólo un emisor.
 *
 * Todo lo demás sigue por la campana y el correo, como hasta hoy.
 */
export const PUSH_URGENT_KINDS = [
  /** Una OT se le asignó al mecánico. */
  "ot_assigned",
  /** Una OT volvió a taller (devuelta o reabierta): el mecánico tiene trabajo nuevo. */
  "ot_returned",
  /** Los repuestos que esperaba para su OT ya están en faena. */
  "ot_parts_received",
  /** Accidente grave o fatal reportado (D4). */
  "incident_serious",
  /** PPA detenido: un trabajador detuvo la tarea y alguien debe revisarla. */
  "ppa_stopped",
  /** Permiso de trabajo suspendido o detenido: el trabajo debe parar. */
  "permit_stopped",
  /** Alguien pidió vacaciones o un permiso y le toca resolver a su jefatura directa (pedido 2026-12-31, app `/mi`). */
  "hr_pending",
  /** A la persona: le aprobaron, rechazaron, anularon, registraron o cambiaron una ausencia. */
  "hr_absence",
  /** A la persona: RR. HH. le pide el certificado que falta. */
  "hr_certificate",
] as const

export type PushUrgentKind = (typeof PUSH_URGENT_KINDS)[number]

export function isPushUrgentKind(value: unknown): value is PushUrgentKind {
  return typeof value === "string" && (PUSH_URGENT_KINDS as readonly string[]).includes(value)
}

/**
 * Cuánto retiene el servicio de push el mensaje si el teléfono no está al alcance (apagado, sin señal).
 * Un aviso urgente que llega al día siguiente ya no lo es: se descarta a las 12 h en vez de las 4 semanas
 * que el protocolo da por defecto.
 */
export const PUSH_TTL_SECONDS = 12 * 60 * 60

/** Lo de RR. HH. sigue sirviendo al otro día: a quien tuvo el teléfono apagado el fin de semana igual le llega. */
const HR_TTL_SECONDS = 3 * 24 * 60 * 60

/** Cuánto se retiene y con qué prisa. Lo de RR. HH. puede esperar a que el teléfono despierte solo. */
export function pushDelivery(kind: PushUrgentKind): { TTL: number; urgency: "high" | "normal" } {
  return kind.startsWith("hr_") ? { TTL: HR_TTL_SECONDS, urgency: "normal" } : { TTL: PUSH_TTL_SECONDS, urgency: "high" }
}

/**
 * Clases cuyo texto NO viaja al teléfono: lo que dice el aviso de la campana y del correo puede traer texto libre de una
 * persona (el nombre del trabajador en un PPA, el motivo de una suspensión o de la devolución de una OT) y una
 * notificación en la pantalla bloqueada la ve cualquiera que tenga el teléfono en la mano. El título dice qué pasó; el
 * detalle se abre en la plataforma.
 */
const FIXED_BODY: Partial<Record<PushUrgentKind, string>> = {
  ppa_stopped: "Un trabajador detuvo la tarea. Abre el aviso para revisarla y registrar la acción correctiva.",
  permit_stopped: "El trabajo debe detenerse. Abre el aviso.",
  ot_returned: "La OT volvió a «En taller». Abre el aviso para ver el motivo y qué registrar.",
  hr_pending: "Abre el aviso para ver de quién es y las fechas.",
  hr_absence: "Abre el aviso para ver las fechas.",
  hr_certificate: "Abre el aviso para adjuntarlo.",
}

/** Clases cuyo título tampoco viaja: el de una solicitud dice quién pide y qué. */
const FIXED_TITLE: Partial<Record<PushUrgentKind, string>> = {
  hr_pending: "Tienes una solicitud por resolver",
}

/** Lo que se le manda al teléfono. Corto a propósito: sin cuerpos largos ni datos que no hagan falta. */
export interface PushMessage {
  kind: PushUrgentKind
  title: string
  body: string
  /** Ruta de la plataforma (empieza con «/»); el worker la abre al tocar el aviso. */
  url: string
  /** Agrupa avisos del mismo asunto en el teléfono (el siguiente reemplaza al anterior). */
  tag: string
}

const TITLE_MAX = 90
const BODY_MAX = 160

function clip(text: string, max: number): string {
  const clean = text.replace(/\s+/g, " ").trim()
  return clean.length <= max ? clean : `${clean.slice(0, max - 1).trimEnd()}…`
}

/** Origen de mentira contra el que se resuelve el enlace: sólo importa que el resultado siga en él. */
const OWN_ORIGIN = "https://chome.invalid"

/**
 * Sólo rutas propias. No basta mirar cómo empieza el texto: el analizador de URL quita tabuladores y saltos de línea, así que
 * «/\t/evil.com» pasa un filtro de «empieza con / y no con //» y se resuelve a «//evil.com». Se resuelve como lo hará el
 * navegador y se exige que el origen siga siendo el propio; se entrega la ruta ya normalizada.
 */
export function safePushUrl(href: string | null | undefined): string {
  if (!href || !href.startsWith("/") || href.startsWith("//") || href.includes("\\")) return "/dashboard"
  try {
    const resolved = new URL(href, OWN_ORIGIN)
    return resolved.origin === OWN_ORIGIN ? `${resolved.pathname}${resolved.search}${resolved.hash}` : "/dashboard"
  } catch {
    return "/dashboard"
  }
}

export function buildPushMessage(input: {
  kind: PushUrgentKind
  title: string
  body?: string | null
  entityHref?: string | null
  dedupeKey?: string | null
}): PushMessage {
  return {
    kind: input.kind,
    title: clip(FIXED_TITLE[input.kind] ?? input.title, TITLE_MAX),
    body: clip(FIXED_BODY[input.kind] ?? input.body ?? "", BODY_MAX),
    url: safePushUrl(input.entityHref),
    tag: clip(input.dedupeKey ?? input.kind, 64),
  }
}
