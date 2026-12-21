"use client"

import * as React from "react"
import Link from "next/link"
import { useRouter, useSearchParams } from "next/navigation"
import { MetaBadge } from "@/components/states/state-badge"
import { Button } from "@/components/ui/button"
import { Callout } from "@/components/ui/callout"
import { Card } from "@/components/ui/card"
import { EmptyState } from "@/components/ui/empty-state"
import { FilterSearchInput } from "@/components/ui/filter-search-input"
import { ResponsiveDataListCard, ResponsiveDataListField } from "@/components/ui/responsive-data-list"
import { RowActions } from "@/components/ui/row-actions"
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRoot, TableRow } from "@/components/ui/table"
import { toast } from "@/lib/toast"
import { useCourseActiveToggle } from "./course-active"
import { CourseSheet } from "./course-sheet"
import { NewCourseDialog, type CreatedCourse } from "./new-course-dialog"
import {
  courseLinkSummary,
  courseOriginLabel,
  parseCourseParam,
  safeReturnHref,
  withTrainingParams,
  type CourseListItem,
} from "./training-view"

/**
 * Un valor que vive en la URL pero que se aplica al instante: pedir un cambio lo
 * muestra de inmediato y la URL lo alcanza cuando el servidor termina de
 * responder. Sin esto la ficha tarda en abrirse lo que tarda la página en volver
 * a armarse (la lista se consulta de nuevo en cada cambio de URL). Cuando la URL
 * ya dice lo mismo, vuelve a mandar ella: el enlace sigue siendo la verdad.
 */
function useUrlBackedState<T>(urlValue: T): [T, (next: T) => void] {
  const [requested, setRequested] = React.useState<{ value: T } | null>(null)
  if (requested && Object.is(requested.value, urlValue)) setRequested(null)
  return [requested ? requested.value : urlValue, (next) => setRequested({ value: next })]
}

/**
 * «Cursos»: los cursos del año, con cuántas sesiones tienen y a qué actividades
 * del programa preventivo cuentan. Lista paginada y buscada en el servidor
 * (`?q=`, `?page=`); la ficha y el alta se abren por URL (`?curso=`, `?nuevo=1`)
 * para que cualquier otra pantalla pueda mandar a ellas con un enlace.
 */
export function CoursesView({ courses, hasMore, page, year, search, years, canRecord, canLink = canRecord, loadError }: {
  courses: CourseListItem[]
  hasMore: boolean
  page: number
  year: number
  search: string
  /** Años con catálogo publicado, para el alta. */
  years: number[]
  canRecord: boolean
  /**
   * ¿Puede vincular cursos a actividades del programa? Vincular exige administrar el programa preventivo Y
   * registrar capacitación (el servidor lo vuelve a decidir): a quien sólo registra se le muestra el estado, no
   * una acción que terminaría en «Pídeselo a …».
   */
  canLink?: boolean
  /** El servidor no pudo armar la lista (permiso o falla): se dice en vez de mostrar un vacío falso. */
  loadError?: string | null
}) {
  const router = useRouter()
  const searchParams = useSearchParams()
  const [courseId, setCourseId] = useUrlBackedState(parseCourseParam(searchParams.get("curso")))
  const [newOpen, setNewOpen] = useUrlBackedState(searchParams.get("nuevo") === "1")
  const returnHref = safeReturnHref(searchParams.get("volver"))
  const toggle = useCourseActiveToggle()

  /** Estado de la vista que viaja en la URL: `replace` + `scroll: false`, como el resto de los filtros. */
  const go = React.useCallback((patch: Record<string, string | null>, options?: { keepPage?: boolean }) => {
    router.replace(withTrainingParams(searchParams, patch, { keepPage: true, ...options }), { scroll: false })
  }, [router, searchParams])

  const courseHref = (id: string) => withTrainingParams(searchParams, { curso: id }, { keepPage: true })

  /** El enlace de la ficha de un curso: abre al instante con un clic normal y sigue siendo un enlace (nueva pestaña, copiar). */
  const courseLink = (id: string) => ({
    href: courseHref(id),
    replace: true,
    scroll: false,
    onClick: (event: React.MouseEvent<HTMLAnchorElement>) => {
      if (event.defaultPrevented || event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return
      event.preventDefault()
      openCourse(id)
    },
  })

  function openCourse(id: string) {
    setCourseId(id)
    go({ curso: id })
  }

  function onCreated(course: CreatedCourse) {
    toast.success(course.code ? `Curso ${course.code} creado.` : "Curso creado.")
    // La ficha se abre sola: lo que sigue es vincularlo a una actividad.
    setNewOpen(false)
    setCourseId(course.id)
    go({ nuevo: null, curso: course.id })
  }

  const newCourseHref = withTrainingParams(searchParams, { nuevo: "1" }, { keepPage: true })
  const clearSearchHref = withTrainingParams(searchParams, { q: null })

  return (
    <div className="flex flex-col gap-4">
      {returnHref && (
        <Callout tone="info" role="status">
          <span className="flex flex-wrap items-center justify-between gap-2">
            <span>Estás armando una actividad del programa preventivo. Crea o elige el curso y vuelve cuando termines: lo que escribiste se conserva.</span>
            <Button asChild variant="secondary" size="sm"><Link href={returnHref}>Volver al programa preventivo</Link></Button>
          </span>
        </Callout>
      )}

      <Card variant="floating" className="flex flex-wrap items-center gap-3 px-4 py-3">
        {/* La ruta tiene buscador propio (`ROUTES_WITH_OWN_SEARCH`): el de la cabecera no aparece. */}
        <React.Suspense fallback={null}>
          <FilterSearchInput
            param="q"
            placeholder="Buscar curso por código o nombre"
            ariaLabel="Buscar curso por código o nombre"
            className="h-11 w-full pl-8 text-sm sm:h-9 sm:w-80"
          />
        </React.Suspense>
        <p className="ml-auto text-xs text-[var(--color-text-subtle)]">Cursos del programa {year}</p>
      </Card>

      {loadError ? (
        <EmptyState tone="danger" title="No se pudo cargar la lista de cursos" description={loadError} />
      ) : courses.length === 0 ? (
        search ? (
          <EmptyState
            title="Sin coincidencias"
            description={`Ningún curso de ${year} coincide con «${search}». Prueba con otro nombre o con el código.`}
            action={<Button asChild variant="secondary"><Link href={clearSearchHref} replace scroll={false}>Limpiar búsqueda</Link></Button>}
          />
        ) : (
          <EmptyState
            title={`Aún no hay cursos en ${year}`}
            description="Los cursos del programa anual aparecen aquí. También puedes crear uno propio para registrar sus sesiones y vincularlo a una actividad del programa preventivo."
            action={canRecord ? <Button asChild><Link href={newCourseHref} replace scroll={false} onClick={() => setNewOpen(true)}>Nuevo curso</Link></Button> : undefined}
          />
        )
      ) : (
        <Card variant="floating" as="section" aria-label={`Cursos del programa ${year}`} className="overflow-hidden">
          {/* `grid-cols-1` es `minmax(0, 1fr)`: con la columna implícita (`auto`) un título largo de una sola línea
            * ensanchaba la tarjeta entera (1.642 px a 390 px con títulos de 283 caracteres del programa anual) y
            * dejaba «Programa preventivo» y su acción fuera de la pantalla. Cada `li` lleva `min-w-0` por lo mismo. */}
          <ul className="grid grid-cols-1 gap-2.5 p-4 md:hidden">
            {courses.map((course) => (
              <li key={course.id} className="min-w-0">
                <ResponsiveDataListCard
                  headingLevel={2}
                  // El título pasa a dos líneas en vez de cortarse en una: varios cursos del programa anual (las charlas
                  // CAP-22 a CAP-26) sólo se distinguen al final del nombre. El `span` saca al enlace de los selectores
                  // `[&>a]:truncate` de la tarjeta, y `whitespace-normal` le quita el `nowrap` del encabezado.
                  title={<span className="block whitespace-normal break-words line-clamp-2"><Link {...courseLink(course.id)}>{course.title}</Link></span>}
                  description={<><span className="font-mono">{course.code}</span> · {courseOriginLabel(course.origin)} · {sessionsLabel(course.sessionCount)}</>}
                  status={<CourseBadges course={course} />}
                  actions={canRecord && course.origin === "user" ? <CourseActions course={course} onToggle={toggle.request} /> : undefined}
                >
                  <ResponsiveDataListField label="Programa preventivo" className="col-span-2">
                    <LinkSummary course={course} canLink={canLink} link={courseLink(course.id)} />
                  </ResponsiveDataListField>
                </ResponsiveDataListCard>
              </li>
            ))}
          </ul>
          <TableRoot aria-label={`Cursos del programa ${year}`} className="hidden md:block" framed={false}>
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Curso</TableHead>
                  <TableHead className="text-right">Sesiones</TableHead>
                  <TableHead>Programa preventivo</TableHead>
                  <TableHead className="w-14"><span className="sr-only">Acciones</span></TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {courses.map((course) => (
                  <TableRow key={course.id} className={course.isActive ? undefined : "opacity-70"}>
                    <TableCell>
                      <div className="flex flex-wrap items-center gap-2">
                        <Link {...courseLink(course.id)} className="font-medium text-[var(--color-text)] hover:underline">{course.title}</Link>
                        <CourseBadges course={course} />
                      </div>
                      <p className="text-xs text-[var(--color-text-muted)]">
                        <span className="font-mono">{course.code}</span> · {courseOriginLabel(course.origin)}
                      </p>
                    </TableCell>
                    <TableCell className="text-right tabular-nums">{course.sessionCount}</TableCell>
                    <TableCell className="text-sm">
                      <LinkSummary course={course} canLink={canLink} link={courseLink(course.id)} />
                    </TableCell>
                    <TableCell>
                      {/* Activar y desactivar sólo existe para los cursos creados aquí; los del programa anual no se tocan. */}
                      {canRecord && course.origin === "user" && <CourseActions course={course} onToggle={toggle.request} />}
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </TableRoot>
          <CoursesPager page={page} hasMore={hasMore} hrefForPage={(next) => withTrainingParams(searchParams, { page: next > 1 ? String(next) : null }, { keepPage: true })} />
        </Card>
      )}

      <NewCourseDialog
        open={newOpen && canRecord}
        onOpenChange={(open) => { setNewOpen(open); go({ nuevo: open ? "1" : null }) }}
        years={years}
        defaultYear={year}
        onCreated={onCreated}
      />
      <CourseSheet
        courseId={courseId}
        canRecord={canRecord}
        returnHref={returnHref}
        onClose={() => { setCourseId(null); go({ curso: null }) }}
      />
      {toggle.dialog}
    </div>
  )
}

function sessionsLabel(count: number): string {
  return `${count} ${count === 1 ? "sesión" : "sesiones"}`
}

/** Sólo lo que se aparta de lo normal se marca (TB2): casi todos los cursos están activos. */
function CourseBadges({ course }: { course: CourseListItem }) {
  return course.isActive ? null : <MetaBadge meta={{ label: "Inactivo", variant: "default" }} />
}

/**
 * Cómo cuenta el curso en el programa preventivo. Sin vínculos, la acción que lo
 * resuelve es «Vincular actividad» (TB3); con ellos, el número que lleva a la ficha.
 */
function LinkSummary({ course, canLink, link }: { course: CourseListItem; canLink: boolean; link: React.ComponentProps<typeof Link> }) {
  if (course.linkCount > 0) {
    return (
      <Link {...link} className="text-[var(--color-primary-ink)] underline-offset-2 hover:underline">
        {courseLinkSummary(course.linkCount)}
      </Link>
    )
  }
  return (
    <span className="inline-flex flex-wrap items-center gap-x-2">
      <span className="text-[var(--color-text-muted)]">{courseLinkSummary(0)}</span>
      {canLink && (
        <Link
          {...link}
          aria-label={`Vincular actividad a ${course.code}`}
          className="inline-flex min-h-11 items-center text-xs font-medium text-[var(--color-primary-ink)] underline-offset-2 hover:underline sm:min-h-0"
        >
          Vincular actividad
        </Link>
      )}
    </span>
  )
}

function CourseActions({ course, onToggle }: { course: CourseListItem; onToggle: (course: { id: string; code: string; title: string; isActive: boolean }) => void }) {
  return (
    <RowActions
      label={`curso ${course.code}`}
      actions={[{
        label: course.isActive ? "Desactivar" : "Activar",
        onSelect: () => onToggle({ id: course.id, code: course.code, title: course.title, isActive: course.isActive }),
      }]}
    />
  )
}

/** La lista no conoce su total (sólo si hay más): anterior y siguiente, con la página en medio. */
function CoursesPager({ page, hasMore, hrefForPage }: { page: number; hasMore: boolean; hrefForPage: (page: number) => string }) {
  if (page <= 1 && !hasMore) return null
  return (
    <nav aria-label="Paginación de cursos" className="flex items-center justify-between gap-3 border-t border-[var(--color-border)] px-4 py-3">
      {page > 1
        ? <Button asChild variant="secondary" size="sm"><Link href={hrefForPage(page - 1)} replace scroll={false}>Anterior</Link></Button>
        : <Button variant="secondary" size="sm" disabled>Anterior</Button>}
      <span className="text-xs text-[var(--color-text-subtle)]">Página <span className="font-mono tabular-nums">{page}</span></span>
      {hasMore
        ? <Button asChild variant="secondary" size="sm"><Link href={hrefForPage(page + 1)} replace scroll={false}>Siguiente</Link></Button>
        : <Button variant="secondary" size="sm" disabled>Siguiente</Button>}
    </nav>
  )
}
