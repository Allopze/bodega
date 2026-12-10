import Link from "next/link"
import { MetaBadge, type StateMetaInput } from "@/components/states/state-badge"
import { EmptyState } from "@/components/ui/empty-state"
import { ResponsiveDataListCard } from "@/components/ui/responsive-data-list"
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRoot, TableRow } from "@/components/ui/table"
import type { ExpertReportMonthRow, ExpertReportWorksiteState, ExpertReports } from "@/lib/services/prevention-department"
import { MONTH_LABELS, formatDate } from "@/lib/utils"

const STATE_META: Record<ExpertReportWorksiteState, StateMetaInput> = {
  signed: { label: "Firmado", variant: "success" },
  unsigned: { label: "Cerrado sin firma", variant: "warning" },
  pending: { label: "Sin cerrar", variant: "danger" },
  upcoming: { label: "Aún no corresponde", variant: "outline" },
  not_applicable: { label: "No aplica", variant: "outline" },
}

/** «3 de 5 faenas firmadas»; sin faenas en el programa, lo dice. */
function monthSummary(row: ExpertReportMonthRow): string {
  if (row.total === 0 && row.worksites.length > 0) return "El programa aún no exigía este mes"
  if (row.total === 0) return "Sin faenas en el programa"
  return `${row.signed} de ${row.total} ${row.total === 1 ? "faena firmada" : "faenas firmadas"}`
}

function monthBadge(row: ExpertReportMonthRow): StateMetaInput {
  // Sin faena a la que se le exija el mes: no hay faenas, o todas son anteriores al inicio del programa.
  if (row.total === 0) return row.worksites.length > 0 ? { label: "No aplica", variant: "outline" } : { label: "Sin faenas", variant: "outline" }
  if (row.signed === row.total) return { label: "Completo", variant: "success" }
  const applicable = row.worksites.filter((worksite) => worksite.state !== "not_applicable")
  if (applicable.every((worksite) => worksite.state === "upcoming")) return { label: "Aún no corresponde", variant: "outline" }
  if (row.worksites.some((worksite) => worksite.state === "pending")) return { label: "Incompleto", variant: "danger" }
  return { label: "Falta firma", variant: "warning" }
}

function WorksiteDetail({ row, programHref }: { row: ExpertReportMonthRow; programHref: string | null }) {
  if (row.worksites.length === 0) return null
  return (
    <details className="text-sm">
      <summary className="min-h-11 cursor-pointer py-2 font-medium sm:min-h-0 sm:py-0">Ver por faena</summary>
      <ul className="mt-2 space-y-1.5">
        {row.worksites.map((worksite) => (
          <li key={worksite.worksiteId} className="flex flex-wrap items-center justify-between gap-2">
            <span className="min-w-0">
              {worksite.worksiteName}
              {worksite.signedAt && (
                <span className="block text-xs text-[var(--color-text-subtle)]">
                  Firmado el {formatDate(worksite.signedAt)}{worksite.expertName ? ` por ${worksite.expertName}` : ""}
                  {worksite.deliveredToCphsAt ? ` · entregado al CPHS el ${formatDate(worksite.deliveredToCphsAt)}` : ""}
                </span>
              )}
            </span>
            <span className="flex items-center gap-2">
              <MetaBadge meta={STATE_META[worksite.state]} />
              {programHref && worksite.closureId && (
                <Link className="text-xs font-medium underline" href={programHref}>Ver cierre</Link>
              )}
            </span>
          </li>
        ))}
      </ul>
    </details>
  )
}

/**
 * GOB-04: tabla «Informes del experto». Una fila por mes del programa vigente
 * con «N de M faenas firmadas» y el detalle por faena, y una fila anual con la
 * evaluación anual firmada (art. 14 DS 44). En móvil, tarjetas.
 *
 * Los textos normativos van rotulados como los de la página: el artículo del
 * informe mensual (art. 52 N°15 DS 44) ya lo cita la pantalla de cierres.
 */
export function ExpertReportsSection({ reports, canOpenProgram }: { reports: ExpertReports; canOpenProgram: boolean }) {
  const programHref = canOpenProgram && reports.programId ? `/prevencion/pdtp/${reports.programId}/cierres` : null
  const annual = reports.annual
  const annualHref = canOpenProgram && annual.programId ? `/prevencion/pdtp/${annual.programId}/evaluacion-anual` : null

  return (
    <section className="space-y-3" aria-labelledby="dep-reports">
      <h2 id="dep-reports" className="text-sm font-semibold">Informes del experto {reports.year}</h2>
      {!reports.programId ? (
        <EmptyState
          compact
          align="start"
          title={`No hay programa vigente en ${reports.year}`}
          description="Los informes mensuales cuelgan del programa de trabajo vigente del año."
          action={canOpenProgram ? <Link className="text-sm font-medium underline" href="/prevencion/pdtp">Abrir el programa de trabajo</Link> : undefined}
        />
      ) : (
        <>
          <p className="text-xs text-[var(--color-text-muted)]">
            Programa {reports.year} v{reports.programVersion}. Cada mes queda cerrado por faena y lo firma el experto vigente (informe mensual de avance).
          </p>
          <div className="hidden md:block">
            <TableRoot>
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Informe</TableHead>
                    <TableHead>Estado</TableHead>
                    <TableHead>Detalle</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {reports.months.map((row) => (
                    <TableRow key={row.month}>
                      <TableCell className="font-medium">{MONTH_LABELS[row.month - 1]} {reports.year}</TableCell>
                      <TableCell>
                        <div className="flex flex-wrap items-center gap-2">
                          <MetaBadge meta={monthBadge(row)} />
                          <span className="text-sm text-[var(--color-text-muted)]">{monthSummary(row)}</span>
                        </div>
                      </TableCell>
                      <TableCell><WorksiteDetail row={row} programHref={programHref} /></TableCell>
                    </TableRow>
                  ))}
                  <TableRow>
                    <TableCell className="font-medium">
                      Informe anual {reports.year}
                      <span className="block text-xs font-normal text-[var(--color-text-subtle)]">Evaluación anual del programa</span>
                    </TableCell>
                    <TableCell>
                      <MetaBadge meta={annual.signedAt ? { label: "Firmado", variant: "success" } : { label: "Sin firmar", variant: "outline" }} />
                    </TableCell>
                    <TableCell className="text-sm text-[var(--color-text-muted)]">
                      {annual.signedAt ? `Firmado el ${formatDate(annual.signedAt)}${annual.expertName ? ` por ${annual.expertName}` : ""}` : "Aún no hay evaluación anual firmada."}
                      {annualHref && <>{" "}<Link className="font-medium underline" href={annualHref}>{annual.signedAt ? "Ver evaluación" : "Abrir evaluación"}</Link></>}
                    </TableCell>
                  </TableRow>
                </TableBody>
              </Table>
            </TableRoot>
          </div>
          <div className="space-y-3 md:hidden">
            {reports.months.map((row) => (
              <ResponsiveDataListCard
                key={row.month}
                title={`${MONTH_LABELS[row.month - 1]} ${reports.year}`}
                description={monthSummary(row)}
                status={<MetaBadge meta={monthBadge(row)} />}
              >
                <div className="col-span-2"><WorksiteDetail row={row} programHref={programHref} /></div>
              </ResponsiveDataListCard>
            ))}
            <ResponsiveDataListCard
              title={`Informe anual ${reports.year}`}
              description="Evaluación anual del programa"
              status={<MetaBadge meta={annual.signedAt ? { label: "Firmado", variant: "success" } : { label: "Sin firmar", variant: "outline" }} />}
              actions={annualHref ? <Link className="inline-flex min-h-11 items-center text-sm font-medium underline" href={annualHref}>{annual.signedAt ? "Ver evaluación" : "Abrir evaluación"}</Link> : undefined}
            >
              {annual.signedAt && (
                <div className="col-span-2 text-[var(--color-text-muted)]">
                  Firmado el {formatDate(annual.signedAt)}{annual.expertName ? ` por ${annual.expertName}` : ""}
                </div>
              )}
            </ResponsiveDataListCard>
          </div>
        </>
      )}
    </section>
  )
}
