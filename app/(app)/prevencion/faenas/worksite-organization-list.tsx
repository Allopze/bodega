"use client"

import * as React from "react"
import Link from "next/link"
import { navTransition } from "@/lib/navigation/transition-types"
import { MapPin } from "@phosphor-icons/react"
import { useSafeShellHeader } from "@/components/layout/header-context"
import { MetaBadge } from "@/components/states/state-badge"
import { Button } from "@/components/ui/button"
import { EmptyState } from "@/components/ui/empty-state"
import { ListingToolbar } from "@/components/ui/listing-toolbar"
import { ResponsiveDataListCard, ResponsiveDataListField } from "@/components/ui/responsive-data-list"
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table"
import {
  PREVENTIVE_ORGANIZATION_LABELS,
  type PreventiveOrganization,
} from "@/lib/prevention/cphs-organization"
import { HEADCOUNT_NOT_LOADED_MESSAGE } from "@/lib/prevention/department"
import { formatDate } from "@/lib/utils"

interface WorksiteRow {
  worksiteId: string
  worksiteName: string
  worksiteCode: string | null
  headcount: number
  /** false con dotación 0: no cargada, el órgano exigible no se puede evaluar. */
  headcountLoaded?: boolean
  committeeId: string | null
  committeeName: string | null
  mandateEndsOn: string | null
  mandateExpired: boolean
  delegateName: string | null
  compliance: { required: PreventiveOrganization; compliant: boolean; detail: string }
}

const isLoaded = (item: { headcount: number; headcountLoaded?: boolean }) => item.headcountLoaded ?? item.headcount > 0

function statusBadge(item: WorksiteRow) {
  if (!isLoaded(item)) return <MetaBadge meta={{ label: "Sin evaluar", variant: "warning" }} />
  return <MetaBadge meta={item.compliance.compliant ? { label: "Al día", variant: "success" } : { label: "Brecha", variant: "danger" }} />
}

export function WorksiteOrganizationList({ worksites }: { worksites: WorksiteRow[] }) {
  const { searchQuery, setSearchQuery } = useSafeShellHeader()
  const [organizationFilter, setOrganizationFilter] = React.useState<"all" | "cphs" | "delegate" | "gaps" | "expired">("all")
  const query = searchQuery.trim().toLocaleLowerCase("es-CL")
  const filtered = worksites.filter((item) => {
    const matchesQuery = !query || `${item.worksiteName} ${item.worksiteCode ?? ""}`.toLocaleLowerCase("es-CL").includes(query)
    const matchesMetric = organizationFilter === "all"
      || (organizationFilter === "cphs" && item.compliance.required === "cphs")
      || (organizationFilter === "delegate" && item.compliance.required === "delegate")
      || (organizationFilter === "gaps" && !item.compliance.compliant)
      || (organizationFilter === "expired" && item.mandateExpired)
    return matchesQuery && matchesMetric
  })

  const cphsCount = worksites.filter((item) => item.compliance.required === "cphs").length
  const delegateCount = worksites.filter((item) => item.compliance.required === "delegate").length
  const gapCount = worksites.filter((item) => !item.compliance.compliant).length
  const expiredCount = worksites.filter((item) => item.mandateExpired).length

  const metrics = [
    { id: "cphs" as const, label: "Exigen comité", value: cphsCount, detail: cphsCount === 0 ? "Ninguna faena tiene más de 25 trabajadores" : "Más de 25 trabajadores" },
    { id: "delegate" as const, label: "Exigen delegado", value: delegateCount, detail: delegateCount === 0 ? "Ninguna faena tiene entre 10 y 25" : "Entre 10 y 25" },
    { id: "gaps" as const, label: "Con brecha", value: gapCount, detail: gapCount === 0 ? "Sin brechas: todas cumplen" : "Sin el órgano exigible" },
    { id: "expired" as const, label: "Mandatos vencidos", value: expiredCount, detail: expiredCount === 0 ? "Sin mandatos vencidos" : "Requieren nueva elección" },
  ]

  const activeMetric = metrics.find((metric) => metric.id === organizationFilter)

  return (
    <div className="space-y-4">
      <div className="grid grid-cols-2 overflow-hidden border-y border-[var(--color-border)] lg:grid-cols-4">
        {metrics.map((metric) => (
          <button
            key={metric.id}
            type="button"
            aria-pressed={organizationFilter === metric.id}
            onClick={() => setOrganizationFilter((current) => current === metric.id ? "all" : metric.id)}
            className="border-r border-[var(--color-border)] px-4 py-3 text-left transition-colors hover:bg-[var(--color-surface-2)] aria-pressed:bg-[var(--color-surface-2)]"
          >
            <span className="text-eyebrow">{metric.label}</span>
            <span className="mt-1 block font-mono text-xl font-semibold tabular-nums">{metric.value}</span>
            <span className="text-xs text-[var(--color-text-subtle)]">{metric.detail}</span>
          </button>
        ))}
      </div>

      {activeMetric && (
        <ListingToolbar
          activeChips={[{ key: "faenas", label: "Faenas", value: activeMetric.id, displayValue: activeMetric.label }]}
          onRemoveChip={() => setOrganizationFilter("all")}
        />
      )}

      {filtered.length === 0 ? (
        <EmptyState
          icon={<MapPin size={24} />}
          title={worksites.length === 0 ? "Sin faenas en tu alcance" : "Ninguna faena coincide"}
          description={worksites.length === 0
            ? "Cuando tengas faenas asignadas aparecerán acá con su dotación y el órgano preventivo que les corresponde."
            : "Quita el filtro activo o limpia la búsqueda del encabezado para volver a ver la organización preventiva."}
          action={worksites.length === 0
            ? <Button asChild size="sm" variant="secondary"><Link href="/dashboard">Volver al inicio</Link></Button>
            // Con una tarjeta puesta, la salida es su chip; el botón queda para cuando sólo filtra el TopBar.
            : activeMetric ? undefined : <Button size="sm" variant="secondary" onClick={() => setSearchQuery("")}>Mostrar todas</Button>}
        />
      ) : (
        <>
        <div className="space-y-3 md:hidden">
          {filtered.map((item) => (
            <ResponsiveDataListCard
              key={item.worksiteId}
              title={<Link href={`/prevencion/faenas/${item.worksiteId}`} transitionTypes={navTransition("avanzar")}>{item.worksiteName}</Link>}
              description={item.worksiteCode ? <span className="font-mono">{item.worksiteCode}</span> : undefined}
              status={statusBadge(item)}
              actions={<Button asChild size="sm" variant="secondary" className="min-h-11"><Link href={`/prevencion/faenas/${item.worksiteId}`} transitionTypes={navTransition("avanzar")}>Abrir faena</Link></Button>}
            >
              <ResponsiveDataListField label="Dotación">{isLoaded(item) ? item.headcount : "Sin cargar"}</ResponsiveDataListField>
              <ResponsiveDataListField label="Órgano exigible">{isLoaded(item) ? PREVENTIVE_ORGANIZATION_LABELS[item.compliance.required] : "Sin evaluar"}</ResponsiveDataListField>
              <ResponsiveDataListField label="Constituido" className="col-span-2">
                {item.committeeName ?? item.delegateName ?? "Sin constituir"}
                {item.mandateExpired && item.mandateEndsOn ? ` · mandato vencido el ${formatDate(item.mandateEndsOn)}` : ""}
              </ResponsiveDataListField>
              <ResponsiveDataListField label="Detalle" className="col-span-2">{isLoaded(item) ? item.compliance.detail : HEADCOUNT_NOT_LOADED_MESSAGE}</ResponsiveDataListField>
            </ResponsiveDataListCard>
          ))}
        </div>
        <div className="hidden overflow-x-auto rounded-lg border border-[var(--color-border)] md:block">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Faena</TableHead>
                <TableHead className="text-right">Dotación</TableHead>
                <TableHead>Órgano exigible</TableHead>
                <TableHead>Constituido</TableHead>
                <TableHead>Estado</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {filtered.map((item) => (
                <TableRow key={item.worksiteId}>
                  <TableCell>
                    <Link href={`/prevencion/faenas/${item.worksiteId}`} transitionTypes={navTransition("avanzar")} className="text-sm font-medium hover:underline">
                      {item.worksiteName}
                    </Link>
                    {item.worksiteCode && (
                      <span className="block font-mono text-xs text-[var(--color-text-subtle)]">{item.worksiteCode}</span>
                    )}
                  </TableCell>
                  <TableCell className="text-right font-mono text-sm tabular-nums">
                    {isLoaded(item) ? item.headcount : <span className="font-sans text-xs text-[var(--color-text-subtle)]">Sin cargar</span>}
                  </TableCell>
                  <TableCell className="text-sm">{isLoaded(item) ? PREVENTIVE_ORGANIZATION_LABELS[item.compliance.required] : "Sin evaluar"}</TableCell>
                  <TableCell className="text-sm">
                    {item.committeeName ? (
                      <Link href={`/prevencion/cphs/${item.committeeId}`} className="hover:underline">{item.committeeName}</Link>
                    ) : item.delegateName ? (
                      item.delegateName
                    ) : (
                      <span className="text-[var(--color-text-subtle)]">Sin constituir</span>
                    )}
                    {item.mandateExpired && item.mandateEndsOn && (
                      <span className="block text-xs text-[var(--color-warning-ink)]">Mandato vencido el {formatDate(item.mandateEndsOn)}</span>
                    )}
                  </TableCell>
                  <TableCell>
                    {statusBadge(item)}
                    <span className="mt-1 block max-w-md text-xs text-[var(--color-text-subtle)]">{isLoaded(item) ? item.compliance.detail : HEADCOUNT_NOT_LOADED_MESSAGE}</span>
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </div>
        </>
      )}
    </div>
  )
}
