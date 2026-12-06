import Link from "next/link"
import { SummaryBar, type SummaryStat } from "@/components/ui/summary-bar"
import { DUE_SOON_DAYS } from "@/lib/services/mantencion/equipment-list"
import type { PanelQueueCounts, QueueOrderAction } from "@/lib/services/mantencion/panel"
import { formatQty } from "@/lib/utils"

/**
 * «4 por una OT · 2 por una correctiva»: equipos, no órdenes. El gráfico de OT de al lado cuenta órdenes en
 * la etapa «En taller»; sin este desglose, «Equipos en taller 6» sobre «En taller 4 OT» parecía un error.
 */
export function workshopBreakdown(total: number, byOrder: number | null): string | undefined {
  if (byOrder === null || total === 0) return undefined
  const byRecord = Math.max(0, total - byOrder)
  const parts = [
    byOrder > 0 ? `${formatQty(byOrder)} por una OT` : null,
    byRecord > 0 ? `${formatQty(byRecord)} por una correctiva` : null,
  ].filter((part): part is string => part !== null)
  return parts.length > 0 ? parts.join(" · ") : undefined
}

/**
 * «9 esperan una acción tuya: 7 por asignar · 2 por recibir»: las OT de la cola de trabajo, las mismas que cuenta el
 * aviso de «Órdenes de trabajo» en el menú. La franja cuenta las OT por asignar de la faena (lo que lista la pestaña
 * «Por asignar»); el menú cuenta lo que le toca a quien mira. Sin este texto eran dos números para «mis OT» (P1).
 * `undefined` cuando no hay nada que aclarar: la cifra ya es lo mismo que el menú.
 */
export function orderQueueText(queue: PanelQueueCounts | null, unassigned: number, canAssign: boolean): string | undefined {
  const parts: string[] = []
  if (!canAssign) parts.push("Las asigna la jefatura")
  if (queue) {
    const { assign, receive, conform, start, work } = queue.orders
    const mine = assign + receive + conform + start + work
    // Sólo «por asignar» y es esta misma cifra: el menú dice lo mismo, no hay nada que aclarar.
    const same = canAssign && mine === assign && assign === unassigned
    if (mine > 0 && !same) {
      const kinds = [
        assign > 0 ? `${formatQty(assign)} por asignar` : null,
        receive > 0 ? `${formatQty(receive)} por recibir` : null,
        conform > 0 ? `${formatQty(conform)} por dar conformidad` : null,
        start + work > 0 ? `${formatQty(start + work)} ${start + work === 1 ? "asignada" : "asignadas"} a ti` : null,
      ].filter((part): part is string => part !== null)
      const head = `${formatQty(mine)} ${mine === 1 ? "espera" : "esperan"} una acción tuya`
      parts.push(kinds.length > 1 ? `${head}: ${kinds.join(" · ")}` : head)
    }
  }
  return parts.length > 0 ? parts.join(" · ") : undefined
}

/**
 * Los registros por revisar que NO le tocan a quien mira: los suyos (nadie revisa lo propio) y los de las faenas que
 * revisa otra persona (el supervisor de la faena va primero: `queue-owners.ts`). La cifra es la del menú; esto explica
 * la diferencia con la cola «Por revisar» de Registros, que los muestra todos: «De 71 pendientes; 3 los revisa otra
 * persona» (crítica 2026-12-01, R4: el «(1 tuyo)» de antes no se entendía sin leer el código). Que alguno sea propio lo
 * dice la cola misma, arriba de la tabla.
 */
export function reviewElsewhereText(visible: number | null, reviewable: number, own: number): string | undefined {
  const others = visible === null ? 0 : Math.max(0, visible - reviewable - own)
  const elsewhere = own + others
  if (elsewhere === 0) return undefined
  const who = `${formatQty(elsewhere)} ${elsewhere === 1 ? "lo revisa" : "los revisa"} otra persona`
  // Nada le toca a quien mira («Ninguno»): todos los pendientes son de otra persona.
  if (reviewable === 0) return elsewhere === 1 ? "El pendiente lo revisa otra persona" : `Los ${formatQty(elsewhere)} pendientes los revisa otra persona`
  if (visible === null) return who
  return `De ${formatQty(visible)} pendientes; ${who}`
}

/**
 * La cola «Por revisar» de Registros, con la faena elegida: el destino de «Registros por revisar» (R4). Lista todos los
 * pendientes visibles y dice arriba de la tabla cuántos revisa otra persona, la misma cuenta que el secundario de la
 * franja. La revisión ya implica registros vigentes: no hace falta `estado=vigente` (que además contaba como filtro).
 */
export function pendingReviewHref(worksiteId: string | null): string {
  return `/mantencion/registros?revision=pendiente${worksiteId ? `&faena=${encodeURIComponent(worksiteId)}` : ""}`
}

/** La pestaña de «Órdenes de trabajo» donde espera cada acción de la cola: la lista que abre «OT que te esperan». */
const ORDER_ACTION_TAB: Record<QueueOrderAction, string> = {
  assign: "solicitada",
  receive: "trabajo_terminado",
  conform: "recepcionada",
  start: "asignada",
  work: "en_ejecucion",
}

/** Las acciones de OT en el orden del flujo; la primera con trabajo es el destino de «OT que te esperan». */
const ORDER_ACTIONS: readonly QueueOrderAction[] = ["assign", "receive", "conform", "start", "work"]

/** Las que la cola reparte por mecánico asignado: su lista lleva `mecanico=<quien mira>` para mostrar sólo las suyas. */
const MINE_ACTIONS: readonly QueueOrderAction[] = ["start", "work"]

/**
 * Los destinos de las cifras de la franja, con la faena elegida. Una prueba contra Postgres
 * (`indicators-pglite.test.ts`) abre cada uno con el parser de su pantalla y compara lo que lista con la cifra (R7).
 * `userId` es quien mira: las OT «asignadas a ti» se listan con su `mecanico`.
 */
export function panelTodayHrefs(worksiteId: string | null, userId?: string): {
  unassigned: string
  inWorkshop: string
  review: string
  overdue: string
  dueSoon: string
  orders: Record<QueueOrderAction, string>
} {
  const faena = worksiteId ? `&faena=${encodeURIComponent(worksiteId)}` : ""
  const orders = Object.fromEntries(ORDER_ACTIONS.map((action) => {
    const mine = MINE_ACTIONS.includes(action) && userId ? `&mecanico=${encodeURIComponent(userId)}` : ""
    return [action, `/mantencion/ot?estado=${ORDER_ACTION_TAB[action]}${faena}${mine}`]
  })) as Record<QueueOrderAction, string>
  return {
    unassigned: orders.assign,
    inWorkshop: `/mantencion/equipos?taller=1${faena}`,
    review: pendingReviewHref(worksiteId),
    // Los equipos vencidos (`estado=vencida`) y los vencidos o por vencer en la semana (`vence=7`): Equipos mezcla km y horas.
    overdue: `/mantencion/equipos?estado=vencida${faena}`,
    dueSoon: `/mantencion/equipos?vence=${DUE_SOON_DAYS}${faena}`,
    orders,
  }
}

/** Las OT de la cola de quien mira, por acción, en el orden del flujo y sin las que están en cero. */
function waitingOrders(queue: PanelQueueCounts | null): Array<{ action: QueueOrderAction; count: number }> {
  if (!queue) return []
  return ORDER_ACTIONS.map((action) => ({ action, count: queue.orders[action] })).filter((item) => item.count > 0)
}

/**
 * Qué lleva la primera celda de la franja (crítica 2026-12-01, tercera tanda, R2): para quien asigna mecánico, las
 * órdenes por asignar; para quien no asigna pero tiene OT que esperan su acción (recibir el equipo, dar la conformidad,
 * ingresar o trabajar la suya), «OT que te esperan»; sin nada que hacer, la celda neutra de siempre. `null` = no ve las
 * órdenes y la celda no se ofrece. Lo usa también el gráfico de OT abiertas para no repetir «Por asignar» si la franja ya lo dice.
 */
export function ordersCellKind({ unassignedOrders, canAssign, queue }: { unassignedOrders: number | null; canAssign: boolean; queue: PanelQueueCounts | null }): "unassigned" | "waiting" | null {
  if (unassignedOrders === null) return null
  return !canAssign && waitingOrders(queue).length > 0 ? "waiting" : "unassigned"
}

/** «1 por recibir · 4 por dar conformidad»: de qué se componen las OT que te esperan. Una sola acción sólo nombra la etapa. */
function waitingText(items: Array<{ action: QueueOrderAction; count: number }>): string {
  const mine = items.filter((item) => MINE_ACTIONS.includes(item.action)).reduce((sum, item) => sum + item.count, 0)
  const kinds = [
    ...items.filter((item) => !MINE_ACTIONS.includes(item.action)).map((item) => ({
      count: item.count,
      text: item.action === "assign" ? "por asignar" : item.action === "receive" ? "por recibir" : "por dar conformidad",
    })),
    ...(mine > 0 ? [{ count: mine, text: mine === 1 ? "asignada a ti" : "asignadas a ti" }] : []),
  ]
  return kinds.length === 1 ? kinds[0]!.text : kinds.map((kind) => `${formatQty(kind.count)} ${kind.text}`).join(" · ")
}

/**
 * «OT que te esperan N»: la primera celda de quien no asigna. Con una sola etapa abre su lista; con varias no enlaza y
 * el secundario dice cuántas hay en cada una (ninguna pestaña las lista todas). Para
 * las asignadas a ti (ingresar o trabajar la suya) la lista va filtrada por tu mecánico, y con la faena elegida.
 */
function waitingStat(queue: PanelQueueCounts | null, hrefs: ReturnType<typeof panelTodayHrefs>): SummaryStat | null {
  const items = waitingOrders(queue)
  if (items.length === 0) return null
  const total = items.reduce((sum, item) => sum + item.count, 0)
  return {
    key: "ot-te-esperan",
    label: "OT que te esperan",
    value: total,
    tone: "signal",
    secondary: waitingText(items),
    // Una cifra enlaza sólo a una lista que muestra lo mismo que cuenta: con OT en varias etapas ninguna pestaña las
    // lista todas, así que la cifra no enlaza y el secundario dice cuántas hay en cada una (integración 2026-12-01).
    href: items.length === 1 ? hrefs.orders[items[0]!.action] : undefined,
  }
}

/** Lo que VisionLink dice de los equipos Cat del alcance: con una falla grave o repetida, y los que dejaron de reportar. */
export interface CatAlerts {
  withAlerts: number
  notReporting: number
}

/**
 * Los equipos en alerta, con la faena elegida: `?telemetria=alerta` filtra la lista de Equipos por la misma regla de las
 * dos cifras de la celda (A1: la cifra lleva a su subconjunto). La hoja de vida de cada uno muestra su telemetría.
 */
export function catAlertsHref(worksiteId: string | null): string {
  return `/mantencion/equipos?telemetria=alerta${worksiteId ? `&faena=${encodeURIComponent(worksiteId)}` : ""}`
}

/**
 * «Equipos Cat · 2 con fallas · 1 sin reportar»: un aviso, no un pendiente de todos los días. Sólo existe si hay algo que
 * avisar: sin lectura (`null`: la consulta falló) o con 0 y 0 no se dibuja. Va como aviso bajo la franja y no como celda:
 * A1 admite cuatro cifras y ésta aparece y desaparece según el día (UIUX-233). La frase omite la parte en cero.
 */
function catAlertsText(alerts: CatAlerts | null): string | null {
  if (!alerts) return null
  const { withAlerts, notReporting } = alerts
  const parts = [
    withAlerts > 0 ? `${formatQty(withAlerts)} ${withAlerts === 1 ? "equipo Cat con fallas" : "equipos Cat con fallas"}` : null,
    notReporting > 0 ? `${formatQty(notReporting)} sin reportar` : null,
  ].filter((part): part is string => part !== null)
  return parts.length > 0 ? parts.join(" · ") : null
}

/**
 * Franja de pendientes de la pestaña «Hoy» del Panel de mantención: lo pendiente ahora, antes de los gráficos del período
 * (decisión del usuario 2026-11-14: el Panel abre con lo pendiente y debajo van los gráficos).
 * No depende del período elegido, sólo de la faena: un equipo en taller o una orden sin
 * mecánico es trabajo de hoy, no una cifra de los últimos seis meses.
 *
 * Cada cifra lleva a una lista que muestra exactamente lo que cuenta (DESIGN.md, «Drill-down»), con la faena elegida.
 * En cero no hay enlace: «Ninguna» no abre una lista vacía. `null` = la persona no puede ver ese dato (órdenes sin
 * `mant:ot:view_*`) o la consulta falló: la cifra no se ofrece en vez de mostrar un cero falso.
 * Cuatro cifras (regla A1). «Equipos Cat» va aparte, como aviso bajo la franja, y sólo cuando VisionLink avisa de fallas o
 * de equipos sin reportar (`catAlertsText`): con celda propia la franja pasaba a cinco y cambiaba de ancho según el día.
 * Las notas de pedido por resolver ya tienen su número en el menú: no se repiten aquí.
 *
 * Empieza por lo que le toca a quien mira (crítica 2026-12-01, tercera tanda, R2): «Órdenes por asignar» para quien asigna
 * mecánico; «OT que te esperan» para quien no asigna pero tiene OT que esperan su acción (`ordersCellKind`). Y separa lo
 * vencido de lo que vence: «Mantenciones vencidas» y, debajo, cuántas más vencen esta semana (antes eran las mismas 7).
 */
export function PanelToday({
  unassignedOrders,
  canAssign = true,
  queue = null,
  userId,
  inWorkshop,
  inWorkshopByOrder = null,
  pendingReview,
  canReview,
  overdue = null,
  dueIn7Days,
  catAlerts = null,
  worksiteId,
}: {
  unassignedOrders: number | null
  /** Quien asigna mecánico (`mant:ot:manage`): para él «por asignar» es su trabajo y va en tono de alerta. */
  canAssign?: boolean
  /** Lo que le toca a quien mira según la cola de trabajo (la definición del menú); `null` = no se pudo leer. */
  queue?: PanelQueueCounts | null
  /** Quien mira: «asignadas a ti» se abre con su mecánico. Sin él esa lista no se puede acotar a él. */
  userId?: string
  inWorkshop: number | null
  /** De los equipos en taller, los que están por una OT en ejecución; el resto, por una correctiva sin OT. */
  inWorkshopByOrder?: number | null
  /** Pendientes de revisión visibles en la faena (todos, también los propios): la pestaña «Por revisar» de Registros. */
  pendingReview: number | null
  /** Quien revisa registros (`mant:records:review`) ve el pendiente en tono de alerta y con enlace (UI-PAN-37). */
  canReview: boolean
  /** Equipos con la próxima mantención vencida (km y horas juntas): lo que lista `/mantencion/equipos?estado=vencida`. */
  overdue?: number | null
  /** Equipos vencidos o cuya próxima preventiva vence en 7 días (km y horas juntas): lo que lista `?vence=7`; `null` = no se pudo calcular. */
  dueIn7Days: number | null
  /** Equipos Cat con fallas graves o repetidas y sin reportar (VisionLink); `null` = no se pudo leer. Con 0 y 0 no se dibuja. */
  catAlerts?: CatAlerts | null
  worksiteId: string | null
}) {
  const hrefs = panelTodayHrefs(worksiteId, userId)
  const stats: SummaryStat[] = []
  const first = ordersCellKind({ unassignedOrders, canAssign, queue })
  if (first === "waiting") {
    const waiting = waitingStat(queue, hrefs)
    if (waiting) stats.push(waiting)
  } else if (first === "unassigned" && unassignedOrders !== null) {
    stats.push({
      key: "ot-por-asignar",
      label: "Órdenes por asignar",
      value: unassignedOrders === 0 ? "Ninguna" : unassignedOrders,
      valueKind: unassignedOrders === 0 ? "text" : "number",
      // Para quien no asigna es un dato, no su pendiente: sin tono de alerta.
      ...(canAssign && unassignedOrders > 0 ? { tone: "signal" as const } : {}),
      secondary: orderQueueText(queue, unassignedOrders, canAssign),
      ...(unassignedOrders > 0 ? { href: hrefs.unassigned } : {}),
    })
  }
  if (inWorkshop !== null) {
    stats.push({
      key: "en-taller",
      label: "Equipos en taller",
      value: inWorkshop === 0 ? "Ninguno" : inWorkshop,
      valueKind: inWorkshop === 0 ? "text" : "number",
      secondary: workshopBreakdown(inWorkshop, inWorkshopByOrder),
      ...(inWorkshop > 0 ? { href: hrefs.inWorkshop } : {}),
    })
  }
  if (pendingReview !== null) stats.push(reviewStat({ pendingReview, canReview, queue, worksiteId }))
  if (overdue !== null && dueIn7Days !== null) stats.push(overdueStat(overdue, dueIn7Days, hrefs))
  const catText = catAlertsText(catAlerts)
  if (stats.length === 0 && !catText) return null

  return (
    // Sin título visible: la pestaña «Hoy» ya lo dice. El nombre accesible mantiene la franja como región.
    <section aria-label="Pendientes de hoy" className="mb-6">
      {stats.length > 0 && <SummaryBar numerals="sans" stats={stats} />}
      {catText && (
        // Fuera de la franja (regla A1: cuatro cifras): es un aviso de VisionLink, no un pendiente de todos los días.
        <p className="mt-2 text-sm text-[var(--color-text-muted)]">
          Equipos Cat: {catText} · <Link href={catAlertsHref(worksiteId)} className="font-semibold text-[var(--color-primary-ink)] underline underline-offset-2">Ver los equipos</Link>
        </p>
      )}
    </section>
  )
}

/**
 * Cuántas mantenciones vencen esta semana además de las ya vencidas: lo que `?vence=7` lista de más sobre `estado=vencida`
 * (la cifra «vencen en 7 días» incluye a las vencidas). Nunca negativa.
 */
export function dueThisWeek(overdue: number, dueIn7Days: number): number {
  return Math.max(0, dueIn7Days - overdue)
}

/**
 * «Mantenciones vencidas» (antes «Vencen en 7 días», que eran las mismas 7 vencidas: ninguna vencía esa semana). La cifra
 * es sólo lo vencido, y el secundario dice cuántas más vencen esta semana. El enlace abre lo que la cifra cuenta:
 * `estado=vencida`. Sin vencidas pero con alguna por vencer, abre `vence=7`, que entonces lista justo esas. Con vencidas y
 * por vencer a la vez, la semana es su propio enlace (`secondaryHref`, `vence=7`).
 */
function overdueStat(overdue: number, dueIn7Days: number, hrefs: ReturnType<typeof panelTodayHrefs>): SummaryStat {
  const soon = dueThisWeek(overdue, dueIn7Days)
  const soonText = soon === 0
    ? overdue === 0 ? "ni vence ninguna esta semana" : "ninguna vence esta semana"
    : `${overdue === 0 ? "" : "y "}${formatQty(soon)} ${soon === 1 ? "vence" : "vencen"} esta semana`
  return {
    key: "vencidas",
    label: "Mantenciones vencidas",
    value: overdue === 0 ? "Ninguna" : overdue,
    valueKind: overdue === 0 ? "text" : "number",
    tone: overdue > 0 ? "signal" : undefined,
    secondary: soonText,
    // Con vencidas, la cifra abre las vencidas y el «y N vencen esta semana» abre `vence=7` (que lista también
    // las vencidas, arriba de esas N). Sin vencidas, la cifra es el texto «Ninguna» y el enlace va en la semana.
    ...(overdue > 0
      ? { href: hrefs.overdue, ...(soon > 0 ? { secondaryHref: hrefs.dueSoon } : {}) }
      : soon > 0 ? { href: hrefs.dueSoon } : {}),
  }
}

/**
 * «Registros por revisar». Para quien revisa, la cifra es la del menú (los que puede resolver) y el secundario dice de
 * cuántos pendientes sale y cuántos revisa otra persona; el enlace abre la cola «Por revisar» de Registros, que lista
 * todos los pendientes y repite esa misma cuenta arriba de la tabla (crítica 2026-12-01, R4). Antes, con pendientes
 * ajenos, abría Mis pendientes: siete filas agrupadas por faena en vez de los registros. Para quien no revisa, la cifra
 * es informativa: todos los pendientes visibles, sin alerta ni enlace (UI-PAN-37).
 */
function reviewStat({ pendingReview, canReview, queue, worksiteId }: {
  pendingReview: number
  canReview: boolean
  queue: PanelQueueCounts | null
  worksiteId: string | null
}): SummaryStat {
  const recordsHref = pendingReviewHref(worksiteId)
  const base = { key: "por-revisar", label: "Registros por revisar" }
  if (!canReview) {
    return { ...base, value: pendingReview === 0 ? "Ninguno" : pendingReview, valueKind: pendingReview === 0 ? "text" : "number" }
  }
  // Sin la cola (la lectura falló) queda la cifra de la pestaña de Registros, que sí coincide con su destino.
  if (!queue) {
    return {
      ...base,
      value: pendingReview === 0 ? "Ninguno" : pendingReview,
      valueKind: pendingReview === 0 ? "text" : "number",
      ...(pendingReview > 0 ? { tone: "signal" as const, href: recordsHref, secondary: "Incluye los que revisa otra persona" } : {}),
    }
  }
  const mine = queue.reviewable ?? 0
  const elsewhere = reviewElsewhereText(pendingReview, mine, queue.ownPending)
  // En cero no hay enlace: «Ninguno» no abre una cola que no es de quien mira.
  const href = mine === 0 ? undefined : recordsHref
  return {
    ...base,
    value: mine === 0 ? "Ninguno" : mine,
    valueKind: mine === 0 ? "text" : "number",
    ...(mine > 0 ? { tone: "signal" as const } : {}),
    secondary: elsewhere,
    ...(href ? { href } : {}),
  }
}
