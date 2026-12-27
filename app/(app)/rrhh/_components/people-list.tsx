"use client"

import Link from "next/link"
import { DataTable, type ColumnDef } from "@/components/ui/data-table"
import { FilterToolbar } from "@/components/ui/filter-toolbar"
import { OptionSelect } from "@/components/ui/option-select"
import { SegmentedControl } from "@/components/ui/segmented-control"
import { TableCell, TableRow } from "@/components/ui/table"
import { useUrlFilters } from "@/lib/hooks/use-url-filters"
import { HR_CONTRACT_TYPE_LABELS } from "@/lib/hr/catalog"
import { daysText } from "@/lib/hr/format"
import { cleanRut } from "@/lib/rut"
import type { HrPersonListItem } from "@/lib/services/hr/people"
import { formatDate } from "@/lib/utils"
import { ACCOUNT_LABELS, GAP_LABELS } from "./labels"

export type PeopleView = "todas" | "por-completar" | "por-terminar" | "acumuladas"

type Row = HrPersonListItem & { rutDigits: string }

const contractText = (person: HrPersonListItem) => person.contractType ? HR_CONTRACT_TYPE_LABELS[person.contractType] : "Sin contrato vigente"
const sourceText = (person: HrPersonListItem) => person.source === "chome" ? "Ausencias en Chome" : "Ausencias en Talana"
const vacationText = (person: HrPersonListItem) => person.vacationDays === null ? "Falta el saldo" : daysText(person.vacationDays)

function viewHref(view: PeopleView, filters: { faena: string; contrato: string }) {
  const params = new URLSearchParams()
  if (filters.faena) params.set("faena", filters.faena)
  if (filters.contrato) params.set("contrato", filters.contrato)
  if (view === "acumuladas") params.set("vacaciones", "acumuladas")
  else if (view !== "todas") params.set("ver", view)
  return params.size > 0 ? `/rrhh?${params}` : "/rrhh"
}

function Gaps({ person }: { person: HrPersonListItem }) {
  return (
    <ul className="space-y-0.5 text-xs text-[var(--color-warning-ink)]">
      {person.gaps.map((gap) => <li key={gap}>{GAP_LABELS[gap]}</li>)}
    </ul>
  )
}

export function PeopleList({ people, view, counts, faena, contrato, worksites }: {
  people: HrPersonListItem[]
  view: PeopleView
  counts: { total: number; incomplete: number; ending: number; accumulated: number }
  faena: string
  contrato: string
  worksites: { id: string; name: string }[]
}) {
  const { setFilter, setFilters } = useUrlFilters()
  const showGaps = view === "por-completar"
  const rows: Row[] = people.map((person) => ({ ...person, rutDigits: person.rut ? cleanRut(person.rut) : "" }))
  const columns: ColumnDef<Row>[] = [
    { key: "name", label: "Persona", sortable: true },
    { key: "positionName", label: "Cargo y faena", sortable: true },
    { key: "contractEndsOn", label: "Contrato", sortable: true },
    { key: "managerName", label: "Jefatura", sortable: true },
    { key: "vacationDays", label: "Vacaciones disponibles", sortable: true },
    { key: "account", label: "Cuenta", sortable: true },
    ...(showGaps ? [{ key: "gaps", label: "Qué falta" }] : []),
  ]
  const items = ([
    ["todas", "Todas", counts.total],
    ["por-completar", "Por completar", counts.incomplete],
    ["por-terminar", "Contrato por terminar", counts.ending],
    ["acumuladas", "Vacaciones acumuladas", counts.accumulated],
  ] as const).map(([key, label, count]) => ({ key, label: `${label} (${count})`, active: view === key, href: viewHref(key, { faena, contrato }) }))
  const unfiltered = view === "todas" && !faena && !contrato

  return (
    <>
      <SegmentedControl ariaLabel="Ver personas" variant="pills" items={items} className="mb-3" />
      <FilterToolbar hasActiveFilters={Boolean(faena || contrato)} onClearAll={() => setFilters({ faena: null, contrato: null })}>
        <OptionSelect
          aria-label="Filtrar por faena"
          className="w-full sm:w-56"
          value={faena}
          onValueChange={(value) => setFilter("faena", value)}
          emptyLabel="Todas las faenas"
          options={worksites.map((worksite) => ({ value: worksite.id, label: worksite.name }))}
        />
        <OptionSelect
          aria-label="Filtrar por tipo de contrato"
          className="w-full sm:w-56"
          value={contrato}
          onValueChange={(value) => setFilter("contrato", value)}
          emptyLabel="Todos los contratos"
          options={Object.entries(HR_CONTRACT_TYPE_LABELS).map(([value, label]) => ({ value, label }))}
        />
      </FilterToolbar>
      <DataTable
        caption="Personas"
        columns={columns}
        rows={rows}
        searchKeys={["name", "rut", "rutDigits"]}
        pageSize={25}
        getRowKey={(person) => person.workerId}
        explainEmptySearch
        emptyTitle={unfiltered ? "Todavía no hay personas" : "Nadie en esta vista"}
        emptyDescription={unfiltered ? "Las fichas llegan con el traslado desde Talana." : "Cambia la vista o los filtros para ver al resto."}
        renderRow={(person) => (
          <TableRow key={person.workerId}>
            <TableCell>
              <Link href={`/rrhh/personas/${person.workerId}`} className="text-sm font-medium text-[var(--color-text)] hover:underline">{person.name}</Link>
              <p className="font-mono text-xs text-[var(--color-text-subtle)]">{person.rut ?? "Sin RUT"}</p>
            </TableCell>
            <TableCell>
              <p className="text-sm text-[var(--color-text-muted)]">{person.positionName ?? "Sin cargo"}</p>
              <p className="text-xs text-[var(--color-text-subtle)]">{person.worksiteName}</p>
            </TableCell>
            <TableCell>
              <p className="text-sm text-[var(--color-text-muted)]">{contractText(person)}</p>
              {person.contractEndsOn && <p className="text-xs text-[var(--color-text-subtle)]">Hasta el {formatDate(person.contractEndsOn)}</p>}
            </TableCell>
            <TableCell className="text-sm text-[var(--color-text-muted)]">{person.managerName ?? "Sin jefatura"}</TableCell>
            <TableCell>
              <p className="text-sm text-[var(--color-text-muted)]">{vacationText(person)}</p>
              <p className="text-xs text-[var(--color-text-subtle)]">{sourceText(person)}</p>
            </TableCell>
            <TableCell className="whitespace-nowrap text-sm text-[var(--color-text-muted)]">{ACCOUNT_LABELS[person.account]}</TableCell>
            {showGaps && <TableCell><Gaps person={person} /></TableCell>}
          </TableRow>
        )}
        renderMobileCard={(person) => (
          <Link
            href={`/rrhh/personas/${person.workerId}`}
            className="block min-h-11 rounded-[var(--radius-2xl)] bg-[var(--color-surface)] p-4 shadow-[var(--shadow-card)]"
          >
            <h2 className="text-sm font-medium text-[var(--color-text)]">{person.name}</h2>
            <p className="text-xs text-[var(--color-text-subtle)]">{[person.positionName, person.worksiteName].filter(Boolean).join(" · ")}</p>
            {showGaps ? <div className="mt-2"><Gaps person={person} /></div> : (
              <p className="mt-2 text-xs text-[var(--color-text-muted)]">
                {view === "por-terminar" && person.contractEndsOn ? `Contrato hasta el ${formatDate(person.contractEndsOn)}` : `Vacaciones: ${vacationText(person)}`}
                {" · "}{ACCOUNT_LABELS[person.account]}
              </p>
            )}
          </Link>
        )}
      />
    </>
  )
}
