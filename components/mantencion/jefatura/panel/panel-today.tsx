import { SummaryBar, type SummaryStat } from "@/components/ui/summary-bar"
import type { PanelQueueCounts } from "@/lib/services/mantencion/panel"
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

/**
 * Los destinos de las cifras de la franja, con la faena elegida. Una prueba contra Postgres
 * (`indicators-pglite.test.ts`) abre cada uno con el parser de su pantalla y compara lo que lista con la cifra (R7).
 */
export function panelTodayHrefs(worksiteId: string | null): { unassigned: string; inWorkshop: string; review: string } {
  const faena = worksiteId ? `&faena=${encodeURIComponent(worksiteId)}` : ""
  return {
    unassigned: `/mantencion/ot?estado=solicitada${faena}`,
    inWorkshop: `/mantencion/equipos?taller=1${faena}`,
    review: pendingReviewHref(worksiteId),
  }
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
 * Máximo cuatro cifras (regla A1). Las notas de pedido por resolver ya tienen su número en el menú: no se repiten aquí.
 */
export function PanelToday({
  unassignedOrders,
  canAssign = true,
  queue = null,
  inWorkshop,
  inWorkshopByOrder = null,
  pendingReview,
  canReview,
  dueIn7Days,
  dueHref,
  worksiteId,
}: {
  unassignedOrders: number | null
  /** Quien asigna mecánico (`mant:ot:manage`): para él «por asignar» es su trabajo y va en tono de alerta. */
  canAssign?: boolean
  /** Lo que le toca a quien mira según la cola de trabajo (la definición del menú); `null` = no se pudo leer. */
  queue?: PanelQueueCounts | null
  inWorkshop: number | null
  /** De los equipos en taller, los que están por una OT en ejecución; el resto, por una correctiva sin OT. */
  inWorkshopByOrder?: number | null
  /** Pendientes de revisión visibles en la faena (todos, también los propios): la pestaña «Por revisar» de Registros. */
  pendingReview: number | null
  /** Quien revisa registros (`mant:records:review`) ve el pendiente en tono de alerta y con enlace (UI-PAN-37). */
  canReview: boolean
  /** Equipos vencidos o cuya próxima preventiva vence en 7 días (km y horas juntas); `null` = no se pudo calcular. */
  dueIn7Days: number | null
  /** Equipos con `?vence=7` y la faena elegida: la lista de los mismos equipos que cuenta la cifra. */
  dueHref: string
  worksiteId: string | null
}) {
  const hrefs = panelTodayHrefs(worksiteId)
  const stats: SummaryStat[] = []
  if (unassignedOrders !== null) {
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
  if (dueIn7Days !== null) {
    stats.push({
      key: "vencen-7-dias",
      label: "Vencen en 7 días",
      value: dueIn7Days === 0 ? "Ninguno" : dueIn7Days,
      valueKind: dueIn7Days === 0 ? "text" : "number",
      tone: dueIn7Days > 0 ? "signal" : undefined,
      secondary: "Equipos vencidos o con su preventiva en los próximos 7 días",
      ...(dueIn7Days > 0 ? { href: dueHref } : {}),
    })
  }
  if (stats.length === 0) return null

  return (
    // Sin título visible: la pestaña «Hoy» ya lo dice. El nombre accesible mantiene la franja como región.
    <section aria-label="Pendientes de hoy" className="mb-6">
      <SummaryBar numerals="sans" stats={stats} />
    </section>
  )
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
