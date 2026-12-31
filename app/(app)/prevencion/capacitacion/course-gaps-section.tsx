import Link from "next/link"
import { MetaBadge } from "@/components/states/state-badge"
import { Card } from "@/components/ui/card"
import { EmptyState } from "@/components/ui/empty-state"
import { ExportButton } from "@/components/ui/export-button"
import { ListingToolbar } from "@/components/ui/listing-toolbar"
import { ListingViews } from "@/components/ui/listing-views"
import { ResponsiveDataListCard, ResponsiveDataListField } from "@/components/ui/responsive-data-list"
import { ServerPagination } from "@/components/ui/server-pagination"
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRoot, TableRow } from "@/components/ui/table"
import {
  COURSE_GAP_STATUSES,
  COURSE_STATUS_META,
  formatMinutes,
  type CourseStatus,
} from "@/lib/prevention/courses"
import { buildPaginationHref, resolvePagination } from "@/lib/pagination"
import { listCourseGaps, type CourseAccess, type CourseGapRow } from "@/lib/services/prevention-courses"
import { formatDate } from "@/lib/utils"
import { exportCourseGapsAction } from "./actions"

const BASE_PATH = "/prevencion/capacitacion"
const PAGE_SIZE = 10
const PAGE_PARAM = "pagina_curso"
const INCLUDE_PARAM = "curso"
const INCLUDE_VALUE = "vencen"

function dueText(row: CourseGapRow): string {
  if (row.status === "vencido" && row.expiresOn) return `Venció el ${formatDate(row.expiresOn)}`
  if (row.status === "por_vencer" && row.expiresOn) return `Vence el ${formatDate(row.expiresOn)}`
  if (row.status === "no_completado_a_tiempo") return `${formatMinutes(row.totalMinutes)} de 8 h en el plazo`
  if (row.status === "en_curso") return `${formatMinutes(row.totalMinutes)} de 8 h`
  return "Sin sesiones registradas"
}

/**
 * «Personas sin curso o con curso vencido» (PER-03): la dotación activa de las
 * faenas del alcance que no tiene el curso de 8 h del art. 16 vigente. Con
 * `?curso=vencen` suma a quienes vencen dentro de 60 días.
 */
export async function CourseGapsSection({
  access,
  params,
  worksiteId,
  canExport,
}: {
  access: CourseAccess
  params: Record<string, string | string[] | undefined>
  worksiteId: string
  canExport: boolean
}) {
  const includeExpiring = params[INCLUDE_PARAM] === INCLUDE_VALUE
  const statuses: CourseStatus[] = includeExpiring ? [...COURSE_GAP_STATUSES, "por_vencer"] : [...COURSE_GAP_STATUSES]
  const requested = Array.isArray(params[PAGE_PARAM]) ? params[PAGE_PARAM][0] : params[PAGE_PARAM]
  const first = await listCourseGaps(access, { worksiteId: worksiteId || undefined, statuses, limit: PAGE_SIZE, offset: 0 })
  const pagination = resolvePagination({ pageParam: requested, totalItems: first.total, pageSize: PAGE_SIZE })
  const page = pagination.offset === 0 ? first : await listCourseGaps(access, { worksiteId: worksiteId || undefined, statuses, limit: PAGE_SIZE, offset: pagination.offset })

  const gapTotal = first.counts.sin_curso + first.counts.vencido + first.counts.no_completado_a_tiempo
  return (
    <Card variant="floating" as="section" aria-labelledby="course-gaps-title" className="mt-4 overflow-hidden">
      <div className="flex flex-wrap items-start justify-between gap-3 px-4 pt-4">
        <div className="min-w-0">
          <h2 id="course-gaps-title" className="text-base font-semibold text-[var(--color-text)]">Personas sin curso o con curso vencido</h2>
          <p className="mt-0.5 text-xs text-[var(--color-text-muted)]">
            Curso de prevención del art. 16 (8 horas como mínimo, completado en 3 meses y vigente 2 años). Dotación activa de {worksiteId ? "la faena elegida" : "tus faenas"}.
            {" "}{gapTotal} {gapTotal === 1 ? "persona sin curso vigente" : "personas sin curso vigente"}; {first.counts.vigente + first.counts.por_vencer} con curso al día.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {canExport && (
            <ExportButton action={exportCourseGapsAction} filters={{ worksiteId: worksiteId || undefined, includeExpiring }} ariaLabel="Exportar Excel de personas sin curso o con curso vencido" />
          )}
        </div>
      </div>

      <ListingToolbar
        className="mb-0 px-4 pt-1"
        views={(
          <ListingViews
            ariaLabel="Personas sin curso: alcance"
            pageKeys={[PAGE_PARAM]}
            views={[
              { key: "brechas", label: "Sin curso vigente", count: gapTotal, active: !includeExpiring, params: { [INCLUDE_PARAM]: null } },
              { key: INCLUDE_VALUE, label: "Con las que vencen en 60 días", count: gapTotal + first.counts.por_vencer, active: includeExpiring, params: { [INCLUDE_PARAM]: INCLUDE_VALUE } },
            ]}
          />
        )}
      />

      {page.rows.length === 0 ? (
        <EmptyState
          compact
          as="p"
          title="Todas las personas tienen el curso al día"
          description="No hay dotación activa sin curso del art. 16 vigente en este alcance. Registra una sesión cuando alguien lo complete o lo renueve."
        />
      ) : (
        <>
          {/* `grid-cols-1` (`minmax(0, 1fr)`) y `min-w-0`: ver la lista de «Cursos»; un nombre largo no debe ensanchar la tarjeta. */}
          <ul className="grid grid-cols-1 gap-2.5 p-4 md:hidden">
            {page.rows.map((row) => (
              <li key={row.workerId} className="min-w-0">
                <ResponsiveDataListCard
                  title={row.workerName}
                  description={worksiteId ? row.rut : `${row.worksiteName}${row.rut ? ` · ${row.rut}` : ""}`}
                  status={<MetaBadge meta={COURSE_STATUS_META[row.status]} />}
                >
                  <ResponsiveDataListField label="Situación" className="col-span-2">{dueText(row)}</ResponsiveDataListField>
                </ResponsiveDataListCard>
              </li>
            ))}
          </ul>
          <TableRoot aria-label="Personas sin curso o con curso vencido" className="hidden md:block" framed={false}>
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Persona</TableHead>
                  {!worksiteId && <TableHead>Faena</TableHead>}
                  <TableHead>Estado del curso</TableHead>
                  <TableHead>Situación</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {page.rows.map((row) => (
                  <TableRow key={row.workerId}>
                    <TableCell>
                      <Link href={`/prevencion/trabajador/${row.workerId}`} className="font-medium text-[var(--color-text)] hover:underline">{row.workerName}</Link>
                      <p className="text-xs text-[var(--color-text-muted)]">{[row.rut, row.position].filter(Boolean).join(" · ")}</p>
                    </TableCell>
                    {!worksiteId && <TableCell className="text-sm">{row.worksiteName}</TableCell>}
                    <TableCell><MetaBadge meta={COURSE_STATUS_META[row.status]} /></TableCell>
                    <TableCell className="text-sm text-[var(--color-text-muted)]">{dueText(row)}</TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </TableRoot>
          {/* Esta pantalla ya tiene otra paginación (la lista de actividades): el
            * landmark dice cuál pagina para no repetir «Paginación» dos veces. */}
          <ServerPagination
            pagination={pagination}
            hrefForPage={(next) => buildPaginationHref(BASE_PATH, params, next, PAGE_PARAM)}
            ariaLabel="Paginación de personas sin curso"
          />
        </>
      )}
    </Card>
  )
}
