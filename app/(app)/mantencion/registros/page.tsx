import type { Metadata } from "next"
import Link from "next/link"
import { Suspense } from "react"
import { redirect } from "next/navigation"
import { Button } from "@/components/ui/button"
import { EmptyState } from "@/components/ui/empty-state"
import { PageContainer } from "@/components/ui/page-container"
import { PageHeader } from "@/components/ui/page-header"
import { PeriodControl } from "@/components/ui/period-control"
import { ServerPagination } from "@/components/ui/server-pagination"
import { StageTabs, type StageTab } from "@/components/ui/stage-tabs"
import { SummaryBar, type SummaryLinkProps } from "@/components/ui/summary-bar"
import { RecordsFilters } from "@/components/mantencion/jefatura/registros/records-filters"
import { RecordSelectionProvider, RecordsBulkBar, RecordsSelectAll } from "@/components/mantencion/jefatura/registros/record-selection"
import { RecordsTable } from "@/components/mantencion/jefatura/registros/records-table"
import { can, requireAnyPermission } from "@/lib/auth/can"
import { allWorksitesLabel } from "@/lib/auth/worksite-label"
import { REVIEW_LABEL, plural } from "@/lib/mantencion/format"
import { isSelectableForReview } from "@/lib/mantencion/record-review-batch"
import type { MantReview } from "@/lib/mantencion/types"
import { buildPaginationHref, resolvePagination } from "@/lib/pagination"
import { recordVisibility, viewerFromSession } from "@/lib/services/mantencion/access"
import {
  RECORDS_PAGE_SIZE, RECORD_FILTER_PARAMS, defaultRecordDir, hasRecordFilters, parseRecordQuery, recordIndicatorStats, recordQueryToParams,
  type RawSearchParams, type RecordSortKey,
} from "@/lib/services/mantencion/records-filters"
import { loadPanelQueueCounts } from "@/lib/services/mantencion/panel"
import { listRecords, loadOwnPendingCount, loadRecordFilterOptions, loadRecordIndicators, loadRecordReviewCounts } from "@/lib/services/mantencion/records-query"
import { formatDate } from "@/lib/utils"
import { RecordsExportButton } from "./records-export-button"
import { emptyCopy, isSearchOnly } from "./records-empty"

export const metadata: Metadata = { title: "Registros firmados" }
export const dynamic = "force-dynamic"

const PATHNAME = "/mantencion/registros"

/** Los parámetros de la URL como un objeto plano de textos (lo que viaja al botón de Excel). */
function flatParams(raw: RawSearchParams): Record<string, string> {
  const flat: Record<string, string> = {}
  for (const [key, value] of Object.entries(raw)) {
    const first = Array.isArray(value) ? value[0] : value
    if (first) flat[key] = first
  }
  return flat
}

/** La misma lista con otros parámetros; `null` quita el parámetro y la página vuelve a la 1. */
function hrefWith(current: Record<string, string>, overrides: Record<string, string | null>): string {
  const params = new URLSearchParams(current)
  params.delete("page")
  for (const [key, value] of Object.entries(overrides)) {
    if (value === null) params.delete(key)
    else params.set(key, value)
  }
  const query = params.toString()
  return query ? `${PATHNAME}?${query}` : PATHNAME
}

/**
 * Pestañas de revisión: la única representación de la revisión (regla A5). «Por revisar» es la primera y la que
 * abre la lista (como «Por asignar» en Órdenes de trabajo); «Todos» es la última y lleva `revision=todos`, un valor
 * que el servicio no interpreta como filtro (auditoría 2026-11-13, M8).
 */
function buildReviewTabs(counts: Record<MantReview, number>): StageTab[] {
  return [
    // El rótulo sale de la fuente única del estado de revisión (UI-REG-6): el Excel y la insignia dicen lo mismo.
    { value: "pendiente", label: REVIEW_LABEL.pendiente, count: counts.pendiente, countTone: "signal" },
    { value: "observado", label: "Observados", count: counts.observado },
    { value: "revisado", label: "Revisados", count: counts.revisado },
    { value: "todos", label: "Todos" },
  ]
}

export default async function RecordsPage({ searchParams }: { searchParams: Promise<RawSearchParams> }) {
  let session
  try {
    session = await requireAnyPermission(["mant:records:view_own", "mant:records:view_worksite", "mant:records:view_all"])
  } catch {
    redirect("/forbidden")
  }
  const viewer = viewerFromSession(session)
  const raw = await searchParams
  const params = flatParams(raw)
  const canReview = can(session, "mant:records:review")
  if (raw.revision === undefined || raw.revision === "") {
    // Sin pestaña en la URL: «Por revisar» para quien revisa y «Todos» para quien sólo mira. El destino lleva
    // `?revision=` para que la pestaña activa se vea marcada y los enlaces que piden «todos» lo digan.
    // Si la URL ya trae un filtro (`?estado=anulado`, `?equipo=…`), quien la armó pidió ese subconjunto
    // completo: recortarlo a «Por revisar» escondía, p. ej., los anulados enlazados desde un registro.
    // La página se conserva: quien llega con `?page=4` sin pestaña no vuelve a la primera (UI-REG-1).
    const hasFilters = Object.keys(params).some((key) => key !== "pagina" && key !== "page")
    const target = new URLSearchParams(params)
    target.set("revision", canReview && !hasFilters ? "pendiente" : "todos")
    redirect(`${PATHNAME}?${target.toString()}`)
  }
  const query = parseRecordQuery(raw)
  // Las cifras de gestión (equipos en taller, ítems no realizados) viven en «Todos»: en una pestaña de revisión
  // empujaban la cola a media pantalla y sus enlaces sacaban de ella (crítica 2026-12-01, R4).
  const showIndicators = !query.filters.review
  const inQueue = canReview && query.filters.review === "pendiente"
  // La cola tal cual (a lo más filtrada por faena) es la que cuenta el aviso del menú: sólo ahí las dos cifras
  // son comparables. Con otro filtro puesto la nota habla sólo de lo propio.
  const plainQueue = inQueue && !hasRecordFilters({
    ...query.filters,
    review: undefined,
    worksiteId: undefined,
    status: query.filters.status === "vigente" ? undefined : query.filters.status,
  })

  const [options, list, indicators, reviewCounts, ownPending, queueCounts] = await Promise.all([
    loadRecordFilterOptions(viewer),
    listRecords(viewer, query),
    // El titular cuenta el total de la lista sin la pestaña: la revisión ya la dicen las pestañas (UI-REG-13).
    showIndicators ? loadRecordIndicators(viewer, { ...query.filters, review: undefined }) : Promise.resolve(null),
    loadRecordReviewCounts(viewer, query.filters),
    inQueue ? loadOwnPendingCount(viewer, query.filters) : Promise.resolve(0),
    // El mismo conteo que usa la franja del Panel y que coincide con el aviso del menú.
    plainQueue ? loadPanelQueueCounts(session, viewer, query.filters.worksiteId) : Promise.resolve(null),
  ])

  // Las pestañas de revisión sólo existen para quien revisa: al mecánico le mostrarían tres colas vacías que no son suyas
  // (A5/A2, UIUX-234). Él ve «Todos», que es lo que firmó.
  const reviewTabs = canReview ? buildReviewTabs(reviewCounts) : [{ value: "todos", label: "Todos" }]
  const pagination = resolvePagination({ pageParam: String(list.page), totalItems: list.total, pageSize: RECORDS_PAGE_SIZE })
  // La pestaña de revisión no es un «filtro» para el aviso de lista vacía: vaciarla es una buena noticia, no un error de filtros.
  const filtered = hasRecordFilters({ ...query.filters, review: undefined })
  // Sólo la búsqueda por folio, código o patente (sin otro filtro): su vacío tiene texto y salida propios.
  const searchOnly = isSearchOnly(query.filters)
  const canExport = can(session, "mant:export")
  // «Abrir la app del mecánico» es para quien firma desde ella: quien sólo ve lo propio. A la oficina no le sirve.
  const isMechanic = can(session, "mant:app:use") && can(session, "mant:records:view_own")
    && !can(session, "mant:records:view_worksite") && !can(session, "mant:records:view_all")
  // Los filtros y el orden de esta lista: cada fila los lleva al detalle para que ofrezca anterior y siguiente.
  const listParams = recordQueryToParams(query)
  if (!query.filters.review) listParams.set("revision", "todos")
  const listQuery = listParams.toString()

  const sortHref = (key: RecordSortKey) => {
    const sameColumn = query.sort === key
    const next = sameColumn ? (query.dir === "asc" ? "desc" : "asc") : defaultRecordDir(key)
    return hrefWith(params, { orden: key, dir: next })
  }

  const range = !indicators
    ? null
    : indicators.range
      ? `${plural(indicators.total, "registro vigente", "registros vigentes")} del ${formatDate(indicators.range.from)} al ${formatDate(indicators.range.to)}`
      : query.filters.status === "anulado"
        ? "Los registros anulados no cuentan en el Panel"
        : "Sin registros con estos filtros"

  // Una fila compacta, no tarjetas (regla A1): sólo lo que lleva a un subconjunto. El total vive en el
  // titular y la revisión en las pestañas (A5: una cifra no se repite en dos controles). Un indicador en
  // cero no se dibuja: «0 · Ninguno detenido» no cambia ninguna decisión (auditoría 2026-11-13, M9).
  // Las cifras enlazan a la lista en «Todos» con la misma consulta (`recordIndicatorStats`, UI-REG-13).
  const stats = indicators ? recordIndicatorStats(indicators, params) : []

  // La pestaña cuenta también lo que firmó o ejecutó quien mira (es trabajo de su faena) y el menú no (nadie revisa
  // lo suyo): sin decirlo, 71 y 68 parecían un error (UI-REG-4).
  const ownOnlyNote = inQueue && ownPending > 0
    ? ownPending === reviewCounts.pendiente
      ? ownPending === 1 ? "Es tuyo: lo revisa otra persona." : "Todos son tuyos: los revisa otra persona."
      : `${ownPending} de los ${reviewCounts.pendiente} ${ownPending === 1 ? "es tuyo: lo revisa" : "son tuyos: los revisa"} otra persona.`
    : null
  // Además de lo propio, la cola de cada quien deja fuera lo que revisa primero otra persona (el supervisor de la
  // faena): la nota dice el total que no le toca, para que la pestaña menos la nota dé la cifra del menú.
  const elsewhere = queueCounts?.reviewable != null ? Math.max(0, reviewCounts.pendiente - queueCounts.reviewable) : 0
  const ownWithin = Math.min(ownPending, elsewhere)
  const ownNote = elsewhere > ownPending && elsewhere < reviewCounts.pendiente
    ? `${elsewhere} de los ${reviewCounts.pendiente} los revisa otra persona${ownWithin > 0 ? ` (${ownWithin} ${ownWithin === 1 ? "es tuyo" : "son tuyos"})` : ""}.`
    : ownOnlyNote

  const empty = emptyCopy(query.filters.review, filtered, searchOnly)
  // «Quitar los filtros» deja la pestaña y el orden en los que se está: sólo suelta lo que filtra.
  const clearFiltersHref = hrefWith(params, Object.fromEntries(RECORD_FILTER_PARAMS.map((key) => [key, null])))
  const allHref = hrefWith(params, { revision: "todos" })
  const clearSearchHref = hrefWith(params, { equipo: null })

  // Las cifras y las pestañas sólo cambian la consulta: se reemplaza la entrada del historial, sin mover el scroll (UI-REG-10).
  const statLink = ({ href, className, children, "data-pressable": pressable }: SummaryLinkProps) => (
    <Link href={href} replace scroll={false} className={className} data-pressable={pressable}>{children}</Link>
  )
  const worksitesLabel = allWorksitesLabel(recordVisibility(viewer).kind === "all")

  return (
    <PageContainer>
      <PageHeader
        title="Registros firmados"
        // Quien revisa no necesita una bajada que repita el título (SIM-TRV-3). Quien sólo ve lo propio no revisa ni anula: a él sí se le
        // dice que son sus registros, no los de la jefatura (UIUX-234).
        {...(canReview ? {} : { description: "Lo que firmaste en la app, con su revisión." })}
        breadcrumb={[{ label: "Control operacional", href: "/control-operacional" }, { label: "Mantención" }, { label: "Registros firmados" }]}
        actions={
          <>
            {/* Período de calendario: `PeriodControl` (regla de período, UI-HIS-4). Sin rango, el listado es todo el historial. */}
            <PeriodControl mode="range" from={query.filters.from ?? ""} to={query.filters.to ?? ""} groupLabel="Período de los registros" />
            {(can(session, "mant:records:view_worksite") || can(session, "mant:records:view_all")) && (
              <Button asChild variant="secondary" size="sm"><Link href="/mantencion/registros/historicos">Historial de mantenciones</Link></Button>
            )}
            {canExport && <RecordsExportButton params={params} />}
          </>
        }
      />

      {range && stats.length > 0 && (
        <section aria-labelledby="registros-indicadores" className="mb-5">
          <h2 id="registros-indicadores" className="mb-2 text-sm font-semibold text-[var(--color-text)]">{range}</h2>
          <SummaryBar stats={stats} renderLink={statLink} />
        </section>
      )}

      <div className="mb-3">
        <Suspense fallback={<div className="h-11 border-b border-[var(--color-border)] sm:h-9" aria-hidden />}>
          <StageTabs tabs={reviewTabs} ariaLabel="Revisión de los registros" param="revision" historyMode="replace" />
        </Suspense>
      </div>

      <RecordsFilters options={options} allWorksitesLabel={worksitesLabel} />

      {list.rows.length === 0 ? (
        <EmptyState
          title={empty.title}
          description={empty.description}
          action={searchOnly
            ? <Button asChild variant="secondary"><Link href={clearSearchHref}>Quitar la búsqueda</Link></Button>
            : filtered
              ? <Button asChild variant="secondary"><Link href={clearFiltersHref}>Quitar los filtros</Link></Button>
              : query.filters.review
                ? <Button asChild variant="secondary"><Link href={allHref}>Ver todos los registros</Link></Button>
                : isMechanic
                  ? <Button asChild><Link href="/m/mantencion">Abrir la app del mecánico</Link></Button>
                  : undefined}
          // Una pestaña de revisión recorta la búsqueda: el folio puede estar en otra. «Todos» la repite sin recorte.
          secondaryAction={searchOnly && query.filters.review
            ? <Button asChild variant="secondary"><Link href={allHref}>Buscar en todos los registros</Link></Button>
            : undefined}
        />
      ) : (
        <>
          {/* «Marcar como revisados» en lote: sólo para quien revisa; observar y anular siguen caso por caso. Lo que
              no se puede elegir (de otra faena, lo propio) llega sin casilla: el servidor lo calcula por fila. */}
          {canReview ? (
            <RecordSelectionProvider rows={list.rows.map((row) => ({
              id: row.id,
              status: row.status,
              review: row.review,
              canAct: row.canAct,
              ownRecord: row.ownRecord,
              alerted: Object.values(row.alerts).some(Boolean),
            }))}>
              <RecordsBulkBar />
              {/* «Seleccionar todos» y por qué algunas filas no tienen casilla, en una sola línea sobre la tabla. */}
              <div className="mb-2 flex flex-wrap items-center justify-between gap-x-4 gap-y-1 empty:hidden">
                <RecordsSelectAll />
                {ownNote && <p className="px-1 text-xs text-[var(--color-text-muted)]">{ownNote}</p>}
              </div>
              <RecordsTable rows={list.rows} sort={query.sort} dir={query.dir} sortHref={sortHref} listQuery={listQuery} selectable={list.rows.some(isSelectableForReview)} />
            </RecordSelectionProvider>
          ) : (
            <RecordsTable rows={list.rows} sort={query.sort} dir={query.dir} sortHref={sortHref} listQuery={listQuery} />
          )}
          <ServerPagination pagination={pagination} hrefForPage={(page) => buildPaginationHref(PATHNAME, raw, page)} />
        </>
      )}
    </PageContainer>
  )
}
