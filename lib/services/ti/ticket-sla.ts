/**
 * TIT-001 (auditoría 2026-09-14) — el plazo que la prioridad de un ticket TI
 * no gobernaba.
 *
 * Antes, un ticket declaraba prioridad (`baja | normal | alta | critica`) y esa
 * columna no cambiaba absolutamente nada: no había vencimiento, no había
 * cálculo de SLA y la única señal temporal era una alerta plana —«sin
 * actualización en más de 5 días»— que consultaba los tickets abiertos **sin
 * mirar la prioridad**. Un ticket `critica` y uno `baja` se avisaban igual, al
 * mismo quinto día.
 *
 * ── De dónde salen estas horas ──────────────────────────────────────────────
 * No hay una política de SLA de TI escrita en ninguna parte del repositorio ni
 * declarada por el negocio. La **única** tabla de plazos por prioridad que la
 * plataforma ya aplica es la del módulo de Soporte / feedback general
 * (`computeDueAt` en `lib/services/feedback.ts`): 24 h crítica, 48 h alta,
 * 5 días normal, 10 días baja. Se reutiliza tal cual —mismas cuatro
 * prioridades, mismo significado— en vez de inventar una segunda escala que
 * nadie podría explicar.
 *
 * Es, por lo tanto, un **valor por defecto pendiente de confirmación** por
 * quien define el servicio de TI. Está aquí, con nombre y en un solo lugar,
 * precisamente para que cambiarlo sea una línea y no una cacería.
 *
 * ── Ajustes configurables (2026-12) ────────────────────────────────────────
 * Las cuatro horas, la anticipación del aviso y el umbral de «ticket estancado»
 * se editan en `/admin/parametros/ti` (`lib/settings/ti.ts`). Este módulo sigue
 * siendo puro —sin `@/db`— porque lo importan componentes de cliente: las
 * funciones reciben el mapa y las horas como parámetro opcional cuyo default es
 * justamente el que estaba hardcodeado acá. Un llamador que aún no pasa el
 * valor configurado ve la misma escala de siempre; uno que sí, ve la vigente.
 */

export type TiTicketPriority = "baja" | "normal" | "alta" | "critica"

/** Prioridades en orden de urgencia (la más urgente primero). */
export const TICKET_PRIORITIES: readonly TiTicketPriority[] = ["critica", "alta", "normal", "baja"]

/**
 * Horas de compromiso por prioridad: el default histórico del módulo. La
 * pantalla de parámetros (`lib/settings/ti.ts`) parte de este mismo mapa.
 */
export const DEFAULT_TICKET_SLA_HOURS: Record<TiTicketPriority, number> = {
  critica: 24,
  alta: 48,
  normal: 5 * 24,
  baja: 10 * 24,
}

/**
 * Alias del default. Se conserva porque medio módulo (y su prueba) lo importa
 * con este nombre; la fuente sigue siendo `DEFAULT_TICKET_SLA_HOURS`.
 */
export const TICKET_SLA_HOURS = DEFAULT_TICKET_SLA_HOURS

/** Cuánto antes del vencimiento se avisa «por vencer» (default de Soporte). */
export const DEFAULT_TICKET_SLA_WARNING_HOURS = 24

/** Alias del default, por compatibilidad de imports. */
export const TICKET_SLA_WARNING_HOURS = DEFAULT_TICKET_SLA_WARNING_HOURS

/**
 * Días sin actualización para considerar estancado un ticket abierto. Es el
 * umbral del aviso `ti_ticket_stale` y el default de `ti.alerts.stale_ticket_days`.
 */
export const TICKET_STALE_DAYS = 5

const HOUR_MS = 60 * 60 * 1000

function normalizePriority(priority: string | null | undefined): TiTicketPriority {
  return priority && priority in DEFAULT_TICKET_SLA_HOURS
    ? (priority as TiTicketPriority)
    // Una prioridad desconocida (dato viejo o roto) recibe el plazo de
    // 'normal': degradar a "sin plazo" sería volver al defecto que TIT-001
    // describe.
    : "normal"
}

/** Horas configuradas de una prioridad, con el default como red de seguridad. */
function hoursFor(priority: string | null | undefined, hoursMap: Record<TiTicketPriority, number>): number {
  const normalized = normalizePriority(priority)
  return hoursMap[normalized] ?? hoursMap.normal ?? DEFAULT_TICKET_SLA_HOURS[normalized]
}

/**
 * Vencimiento comprometido de un ticket, en ISO, a partir de su prioridad.
 *
 * `hoursMap` permite que la creación use las horas vigentes del ajuste
 * (`lib/settings/ti.ts`). Sin él, la escala es la histórica: un `dueAt` ya
 * guardado no cambia nunca porque este cálculo sólo corre al crear.
 */
export function computeTicketDueAt(
  priority: string | null | undefined,
  fromIso: string = new Date().toISOString(),
  hoursMap: Record<TiTicketPriority, number> = DEFAULT_TICKET_SLA_HOURS,
): string {
  const hours = hoursFor(priority, hoursMap)
  return new Date(new Date(fromIso).getTime() + hours * HOUR_MS).toISOString()
}

export type TicketSlaStage = "on_track" | "due_soon" | "overdue"

/**
 * En qué tramo del compromiso está un ticket. `null` en `dueAt` es un ticket
 * anterior a la migración: no se inventa un vencimiento retroactivo, se declara
 * que no tiene plazo.
 *
 * `warningHours` es la anticipación de «por vencer» configurada; su default es
 * el mismo que usa el aviso del cron.
 */
export function ticketSlaStage(
  dueAt: string | null | undefined,
  now: Date = new Date(),
  warningHours: number = DEFAULT_TICKET_SLA_WARNING_HOURS,
): TicketSlaStage | null {
  if (!dueAt) return null
  const due = new Date(dueAt).getTime()
  if (due < now.getTime()) return "overdue"
  if (due <= now.getTime() + warningHours * HOUR_MS) return "due_soon"
  return "on_track"
}

/** Prioridades en orden de urgencia (la más urgente primero). */
export const TICKET_PRIORITY_RANK: Record<TiTicketPriority, number> = {
  critica: 0,
  alta: 1,
  normal: 2,
  baja: 3,
}

/** Rango para ordenar; una prioridad desconocida va con 'normal', como en el plazo. */
export function ticketPriorityRank(priority: string | null | undefined): number {
  return TICKET_PRIORITY_RANK[normalizePriority(priority)]
}

/**
 * Una duración en lenguaje de persona: «40 min», «5 h», «2 días». Redondea
 * hacia abajo salvo por debajo del minuto, donde dice «1 min»: «Atrasado 0 min»
 * contradice el «Atrasado» que lo precede.
 */
export function formatTicketSpan(ms: number): string {
  const abs = Math.abs(ms)
  const minutes = Math.max(1, Math.floor(abs / 60_000))
  if (minutes < 60) return `${minutes} min`
  const hours = Math.floor(abs / HOUR_MS)
  if (hours < 48) return `${hours} h`
  const days = Math.floor(abs / (24 * HOUR_MS))
  return days === 1 ? "1 día" : `${days} días`
}

export type TicketDueKind = "on_track" | "due_soon" | "overdue" | "met" | "missed"

export interface TicketDueInfo {
  kind: TicketDueKind
  /** Cuánto falta (abiertos al día o por vencer) o cuánto se pasó (atrasados). */
  span: string | null
}

/**
 * Lo que la ficha debe decir del compromiso de un ticket.
 *
 * Un ticket abierto cuenta contra el reloj: «vence en 2 días» o «atrasado 5 h».
 * Uno resuelto o cerrado ya no tiene un vencimiento vigente —mostrarlo sería
 * decir que algo sigue corriendo cuando el trabajo terminó—, así que se
 * contrasta cuándo se resolvió con lo comprometido: dentro o fuera de plazo.
 * Sin fecha de resolución (cerrado antes de que se guardara) no se adivina.
 *
 * `warningHours` es la misma anticipación configurada que usa `ticketSlaStage`.
 */
export function ticketDueInfo(
  ticket: { status: string; dueAt: string | null | undefined; resolvedAt?: string | null },
  now: Date = new Date(),
  warningHours: number = DEFAULT_TICKET_SLA_WARNING_HOURS,
): TicketDueInfo | null {
  if (!ticket.dueAt) return null
  const due = new Date(ticket.dueAt).getTime()
  if (ticket.status === "resuelto" || ticket.status === "cerrado") {
    if (!ticket.resolvedAt) return null
    return { kind: new Date(ticket.resolvedAt).getTime() <= due ? "met" : "missed", span: null }
  }
  const stage = ticketSlaStage(ticket.dueAt, now, warningHours)
  if (!stage) return null
  return { kind: stage, span: formatTicketSpan(due - now.getTime()) }
}

/** Cómo se ordena la lista de tickets. `urgencia` es el orden de quien gestiona. */
export const TICKET_ORDERS = ["urgencia", "vence", "prioridad", "actualizado", "creado"] as const
export type TicketOrder = typeof TICKET_ORDERS[number]
export const DEFAULT_TICKET_ORDER: TicketOrder = "urgencia"

export function parseTicketOrder(value: unknown): TicketOrder {
  return (TICKET_ORDERS as readonly string[]).includes(value as string) ? (value as TicketOrder) : DEFAULT_TICKET_ORDER
}
