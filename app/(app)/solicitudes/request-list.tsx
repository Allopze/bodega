"use client"

import * as React from "react"
import Link from "next/link"
import { useRouter } from "next/navigation"
import { navTransition } from "@/lib/navigation/transition-types"
import { Plus, Trash } from "@phosphor-icons/react"
import { DataTable } from "@/components/ui/data-table"
import { SOLICITUDES_PAGE_SIZE } from "@/lib/constants"
import { MetaBadge, StateBadge } from "@/components/states/state-badge"
import { StageProgressCompact } from "@/components/states/stage-progress-compact"
import type { RequestProgress } from "@/lib/work-queue.types"
import { hasServerListFilters, ServerListFilters, type ServerListFilterOption } from "@/components/ui/server-list-filters"
import { StageTabs, type StageTab } from "@/components/ui/stage-tabs"
import { OnboardingHint } from "@/components/ui/onboarding-hint"
import { TableRow, TableCell, TableCellNum } from "@/components/ui/table"
import { Button } from "@/components/ui/button"
import { ConfirmDialog } from "@/components/ui/confirm-dialog"
import { formatDate } from "@/lib/utils"
import { PriorityBadge } from "@/components/ui/priority-badge"
import { URGENCY_OPTIONS } from "@/lib/urgency-labels"
import { useOperation } from "@/lib/hooks/use-operation"
import { useUrlFilters } from "@/lib/hooks/use-url-filters"
import { deleteRequestAction } from "./actions"
import { LIST_DELETABLE_REQUEST_STATUSES, deleteRequestConfirmText } from "@/lib/services/requests-delete.constants"
import { INITIAL_STATE } from "@/lib/form-state"
import { REQUEST_TYPE_LABELS, REQUEST_TYPE_VARIANTS } from "@/lib/request-types"

export type RequestRow = {
  id:            string
  code:          string
  requestType:   string
  worksiteName:  string
  urgency:       string
  status:        string
  itemCount:     number
  submittedAt:   string | null
  createdAt:     string
  requesterId:   string
  requesterName: string
  /** Etapa + qué falta (sin lista de ítems), calculado en el servidor. */
  progress:      RequestProgress
}

const COLUMNS = [
  { key: "code",          label: "Código",     sortable: true,  width: "w-28" },
  { key: "requestType",   label: "Tipo",       sortable: true,  width: "w-28" },
  { key: "worksiteName",  label: "Faena",      sortable: true,  width: "w-44" },
  { key: "requesterName", label: "Solicita",   sortable: true,  width: "w-64" },
  { key: "urgency",       label: "Urgencia",   sortable: true,  width: "w-24" },
  { key: "itemCount",     label: "Ítems",      sortable: true,  numeric: true, width: "w-20" },
  // A5: la etapa reemplaza a la columna de estado; el badge de estado sólo
  // acompaña donde el stepper no informa (Borrador, Rechazada, Cancelada).
  { key: "stage",         label: "Etapa",      sortable: false },
  { key: "createdAt",     label: "Fecha",      sortable: true,  width: "w-28" },
  { key: "_actions",      label: "",           sortable: false, width: "w-10" },
]
// F46: con sólo lo propio, «Solicita» es siempre la misma persona.
const OWN_ONLY_COLUMNS = COLUMNS.filter((column) => column.key !== "requesterName")


function detailHref(r: RequestRow): string {
  return `/solicitudes/${r.id}`
}

/** Estados que el stepper no puede expresar: el badge sí aporta información. */
const BADGE_STATUSES = new Set(["draft", "rejected", "cancelled"])
/** Terminales sin camino por recorrer: el badge basta, sin stepper. */
const NO_STEPPER_STATUSES = new Set(["rejected", "cancelled"])

function RequestStage({ r }: { r: RequestRow }) {
  return (
    <div className="flex flex-col items-start gap-1.5">
      {BADGE_STATUSES.has(r.status) && <StateBadge state={r.status} entity="request" size="sm" />}
      {!NO_STEPPER_STATUSES.has(r.status) && <StageProgressCompact progress={r.progress} />}
    </div>
  )
}

function DeleteRequestButton({ requestId, code, status }: { requestId: string; code: string; status: string }) {
  // useOperation y no useActionState: al borrar, la lista se refresca y esta
  // fila se desmonta antes de que un efecto alcance a mostrar el aviso.
  const { pending, run } = useOperation({ feedback: "toast" })
  const [open, setOpen] = React.useState(false)

  function handleConfirm() {
    const fd = new FormData()
    fd.set("requestId", requestId)
    run(() => deleteRequestAction(INITIAL_STATE, fd))
    setOpen(false)
  }

  return (
    <>
      <Button
        type="button"
        variant="ghost"
        size="icon-sm"
        disabled={pending}
        onClick={(e) => { e.stopPropagation(); setOpen(true) }}
        className="text-[var(--color-text-subtle)] hover:bg-[var(--color-surface-2)] hover:text-[var(--color-danger)]"
        title="Eliminar solicitud"
        aria-label={`Eliminar solicitud ${code}`}
      >
        <Trash size={16} aria-hidden />
      </Button>
      <ConfirmDialog
        open={open}
        onOpenChange={setOpen}
        title="¿Eliminar solicitud?"
        description={deleteRequestConfirmText(code, status)}
        confirmLabel="Eliminar"
        variant="destructive"
        loading={pending}
        onConfirm={handleConfirm}
      />
    </>
  )
}

export function RequestList({
  requests,
  currentUserId,
  canDeleteAny = false,
  ownOnly = false,
  worksiteOptions = [],
  stageTabs = [],
}: {
  requests: RequestRow[]
  currentUserId: string
  canDeleteAny?: boolean
  /** La lista trae sólo las solicitudes de quien mira (`requests:view_own`): sin la columna «Solicita». */
  ownOnly?: boolean
  worksiteOptions?: ServerListFilterOption[]
  stageTabs?: StageTab[]
}) {
  const router = useRouter()
  const { searchParams, clearFilters } = useUrlFilters()

  // Lista compartida con la barra de filtros: la copia local se quedaba corta
  // cada vez que aparecía un filtro sin control propio.
  const hasActiveFilters = hasServerListFilters(searchParams)

  return (
    <div className="flex flex-col gap-4">
      <OnboardingHint
        storageKey="hint_solicitudes_v1"
        title="Solicitudes de EPPs, servicios, repuestos u otros"
        body="Crea solicitudes de EPPs, servicios, repuestos u otros para tus faenas. EPP y otros se envían a aprobación al crearlos; repuestos y servicios pasan antes por un borrador para adjuntar cotizaciones."
      />
      {/* A5: el estado vive en las tabs, así que la barra no repite su select. */}
      {stageTabs.length > 0 && <StageTabs tabs={stageTabs} ariaLabel="Etapa de la solicitud" />}
      {/* REQ-004: la barra pasaba sólo búsqueda y faena, así que `urgencia` —el
          parámetro al que apunta la señal del encabezado— no tenía ningún
          control en pantalla: ni para ponerlo ni para quitarlo. `URGENCY_OPTIONS`
          es la misma fuente única que ya usa Aprobaciones. */}
      <ServerListFilters
        searchPlaceholder="Buscar por código o producto..."
        urgencyOptions={[...URGENCY_OPTIONS]}
        worksiteOptions={worksiteOptions}
      />
      <DataTable
        caption="Solicitudes"
        enableColumnToggle
        hideDensityToggle
        viewKey="sol"
        stickyFirstColumn
        columns={ownOnly ? OWN_ONLY_COLUMNS : COLUMNS}
        rows={requests}
        searchKeys={["code", "worksiteName", "requesterName", "status", "requestType"]}
        disableInternalSearch
        pageSize={SOLICITUDES_PAGE_SIZE}
        emptyTitle="Sin solicitudes"
        emptyDescription={hasActiveFilters ? "No hay solicitudes que coincidan con los filtros aplicados." : "No hay solicitudes registradas aún."}
        emptyAction={
          hasActiveFilters ? (
            <Button
              type="button"
              size="sm"
              variant="secondary"
              onClick={() => clearFilters()}
            >
              Limpiar filtros
            </Button>
          ) : (
            <Button size="sm" variant="primary" asChild>
              <Link href="/solicitudes/nueva">
                <Plus weight="bold" size={16} />
                Nueva solicitud
              </Link>
            </Button>
          )
        }
        renderMobileCard={(r) => {
          const href = detailHref(r)
          // UX-20: la tarjeta entera es clicable para navegar (igual que la
          // fila desktop, role="link" + onClick en vez de envolver todo en
          // <Link>) — un <Link> envolvente no puede convivir con el botón de
          // eliminar sin caer en el mismo error de interactivo-anidado que ya
          // se corrigió una vez en este repo.
          const canDelete = canDeleteAny
            ? (LIST_DELETABLE_REQUEST_STATUSES as readonly string[]).includes(r.status)
            : (r.requesterId === currentUserId && (LIST_DELETABLE_REQUEST_STATUSES as readonly string[]).includes(r.status))
          return (
            <article
              role="link"
              tabIndex={0}
              aria-label={`Ver solicitud ${r.code}`}
              onClick={() => router.push(href, { transitionTypes: navTransition("avanzar") })}
              onKeyDown={(event) => {
                if (event.key === "Enter" || event.key === " ") {
                  event.preventDefault()
                  router.push(href, { transitionTypes: navTransition("avanzar") })
                }
              }}
              className="cursor-pointer rounded-[var(--radius-2xl)] bg-[var(--color-surface)] shadow-[var(--shadow-card)] p-4 transition-colors duration-[var(--duration-fast)] hover:bg-[var(--color-primary-tint)]"
            >
              <div className="flex items-start justify-between gap-3">
                <div className="min-w-0">
                  <p className="font-mono text-xs text-[var(--color-text-subtle)]">{r.code}</p>
                  <div className="mt-1 flex flex-wrap gap-1">
                    <MetaBadge meta={{ label: `${REQUEST_TYPE_LABELS[r.requestType] ?? r.requestType}`, variant: REQUEST_TYPE_VARIANTS[r.requestType] ?? "default" }} />
                    <PriorityBadge priority={r.urgency} size="sm" />
                  </div>
                </div>
                <div className="flex items-center gap-2">
                  {BADGE_STATUSES.has(r.status) && <StateBadge state={r.status} entity="request" size="sm" />}
                  {canDelete && (
                    <div onClick={(e) => e.stopPropagation()}>
                      <DeleteRequestButton requestId={r.id} code={r.code} status={r.status} />
                    </div>
                  )}
                </div>
              </div>

              <dl className={`mt-3 grid grid-cols-2 gap-x-3 gap-y-2 text-xs ${ownOnly ? "sm:grid-cols-3" : "sm:grid-cols-4"}`}>
                <div>
                  <dt className="text-[var(--color-text-subtle)]">Faena</dt>
                  <dd className="text-[var(--color-text-muted)] truncate">{r.worksiteName}</dd>
                </div>
                {!ownOnly && (
                  <div>
                    <dt className="text-[var(--color-text-subtle)]">Solicita</dt>
                    <dd className="text-[var(--color-text-muted)] truncate">{r.requesterName}</dd>
                  </div>
                )}
                <div>
                  <dt className="text-[var(--color-text-subtle)]">Ítems</dt>
                  <dd className="font-mono tabular-nums text-[var(--color-text)]">{r.itemCount}</dd>
                </div>
                <div className="text-right">
                  <dt className="text-[var(--color-text-subtle)]">Fecha</dt>
                  <dd className="text-[var(--color-text-muted)]">{formatDate(r.submittedAt ?? r.createdAt)}</dd>
                </div>
              </dl>

              {!NO_STEPPER_STATUSES.has(r.status) && (
                <div className="mt-3 border-t border-[var(--color-border)] pt-3">
                  <StageProgressCompact progress={r.progress} className="max-w-none" />
                </div>
              )}
            </article>
          )
        }}
        renderRow={(r) => {
          const href = detailHref(r)
          // B-1: con permiso privilegiado se pueden eliminar todos los estados borrables;
          // el dueño sin permiso, solo los que no están en el pipeline de aprobación.
          const canDelete = canDeleteAny
            ? (LIST_DELETABLE_REQUEST_STATUSES as readonly string[]).includes(r.status)
            : (r.requesterId === currentUserId && (LIST_DELETABLE_REQUEST_STATUSES as readonly string[]).includes(r.status))
          return (
            <TableRow
              key={r.id}
              className="cursor-pointer hover:bg-[var(--color-primary-tint)]"
              /* La fila conserva su rol implícito `row`: con role="link" encima,
                 sus celdas quedaban sin padre `row` (axe aria-required-parents)
                 y la tabla dejaba de anunciarse como tabla. El clic en la fila
                 sigue como comodidad de mouse; el destino accesible por teclado
                 es el enlace del código. La tarjeta móvil es un <article>, no
                 una fila, así que ahí el patrón role="link" sigue siendo válido. */
              onClick={() => router.push(href, { transitionTypes: navTransition("avanzar") })}
            >
              <TableCell nowrap>
                <Link
                  href={href}
                  transitionTypes={navTransition("avanzar")}
                  aria-label={`Ver solicitud ${r.code}`}
                  onClick={(e) => e.stopPropagation()}
                  className="font-mono text-xs text-(--color-text) hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-(--color-primary)"
                >{r.code}</Link>
              </TableCell>
              <TableCell>
                <MetaBadge meta={{ label: `${REQUEST_TYPE_LABELS[r.requestType] ?? r.requestType}`, variant: REQUEST_TYPE_VARIANTS[r.requestType] ?? "default" }} />
              </TableCell>
              <TableCell className="text-sm text-[var(--color-text-muted)]">
                {r.worksiteName}
              </TableCell>
              {!ownOnly && (
                <TableCell className="text-sm text-[var(--color-text-muted)]">
                  {r.requesterName}
                </TableCell>
              )}
              <TableCell>
                {/* A-14: `PriorityBadge` es el render único de urgencia (existía
                    para esto; esta lista era la que faltaba migrar). */}
                <PriorityBadge priority={r.urgency} size="sm" />
              </TableCell>
              {/* A-35: render canónico de columna numérica, alineado con su encabezado. */}
              <TableCellNum className="text-[var(--color-text-muted)]">
                {r.itemCount}
              </TableCellNum>
              <TableCell>
                <RequestStage r={r} />
              </TableCell>
              <TableCell className="text-xs text-[var(--color-text-subtle)]">
                {formatDate(r.submittedAt ?? r.createdAt)}
              </TableCell>
              <TableCell onClick={(e) => e.stopPropagation()}>
                {canDelete && (
                  <DeleteRequestButton requestId={r.id} code={r.code} status={r.status} />
                )}
              </TableCell>
            </TableRow>
          )
        }}
      />
    </div>
  )
}
