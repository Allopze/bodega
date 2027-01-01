"use client"

import { useWorksiteFilterPresence } from "@/components/layout/header-context"
import Link from "next/link"
import { DataTable, type ColumnDef } from "@/components/ui/data-table"
import { Field } from "@/components/ui/field"
import { ListingToolbar, type ActiveFilterChip } from "@/components/ui/listing-toolbar"
import { ListingViews } from "@/components/ui/listing-views"
import { OptionSelect } from "@/components/ui/option-select"
import { TableCell, TableRow } from "@/components/ui/table"
import { useUrlFilters } from "@/lib/hooks/use-url-filters"
import { HR_CONTRACT_TYPE_LABELS } from "@/lib/hr/catalog"
import { daysText } from "@/lib/hr/format"
import { rutSearchText } from "@/lib/rut"
import type { HrPersonListItem } from "@/lib/services/hr/people"
import { formatDate } from "@/lib/utils"
import { ACCOUNT_LABELS, GAP_LABELS } from "./labels"

export type PeopleView = "todas" | "por-completar" | "por-terminar" | "acumuladas"

type Row = HrPersonListItem & { rutSearch: string }

const contractText = (person: HrPersonListItem) => person.contractType ? HR_CONTRACT_TYPE_LABELS[person.contractType] : "Sin contrato vigente"
const sourceText = (person: HrPersonListItem) => person.source === "chome" ? "Ausencias en Chome" : "Ausencias en Talana"
const vacationText = (person: HrPersonListItem) => person.vacationDays === null ? "Falta el saldo" : daysText(person.vacationDays)

/** Lo que cada vista pone y quita en la dirección. `ver` y `vacaciones` se excluyen: elegir una vista suelta la otra. */
const VIEW_PARAMS: Record<PeopleView, { ver: string | null; vacaciones: string | null }> = {
  todas: { ver: null, vacaciones: null },
  "por-completar": { ver: "por-completar", vacaciones: null },
  "por-terminar": { ver: "por-terminar", vacaciones: null },
  acumuladas: { ver: null, vacaciones: "acumuladas" },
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
  useWorksiteFilterPresence()
  const { setFilter, setFilters } = useUrlFilters()
  const showGaps = view === "por-completar"
  const rows: Row[] = people.map((person) => ({ ...person, rutSearch: rutSearchText(person.rut) }))
  const columns: ColumnDef<Row>[] = [
    { key: "name", label: "Persona", sortable: true },
    { key: "positionName", label: "Cargo y faena", sortable: true },
    { key: "contractEndsOn", label: "Contrato", sortable: true },
    { key: "managerName", label: "Jefatura", sortable: true },
    { key: "vacationDays", label: "Vacaciones disponibles", sortable: true },
    { key: "account", label: "Cuenta", sortable: true },
    ...(showGaps ? [{ key: "gaps", label: "Qué falta" }] : []),
  ]
  const views = ([
    ["todas", "Todas", counts.total],
    ["por-completar", "Por completar", counts.incomplete],
    ["por-terminar", "Contrato por terminar", counts.ending],
    ["acumuladas", "Vacaciones acumuladas", counts.accumulated],
  ] as const).map(([key, label, count]) => ({ key, label, count, active: view === key, params: VIEW_PARAMS[key] }))
  const worksiteOptions = worksites.map((worksite) => ({ value: worksite.id, label: worksite.name }))
  const contractOptions = Object.entries(HR_CONTRACT_TYPE_LABELS).map(([value, label]) => ({ value, label }))
  // Los dos criterios viven en la hoja: su chip es lo único que los nombra en la barra.
  const chips: ActiveFilterChip[] = [
    ...(faena ? [{ key: "faena", label: "Faena", value: faena, displayValue: worksiteOptions.find((option) => option.value === faena)?.label ?? "Otra faena" }] : []),
    ...(contrato ? [{ key: "contrato", label: "Contrato", value: contrato, displayValue: contractOptions.find((option) => option.value === contrato)?.label ?? contrato }] : []),
  ]
  const unfiltered = view === "todas" && !faena && !contrato

  return (
    <DataTable
      toolbar={
        <ListingToolbar
          views={<ListingViews ariaLabel="Ver personas" historyMode="replace" views={views} />}
          activeChips={chips}
          activeCount={chips.length}
          onRemoveChip={(key) => setFilter(key, null)}
          onClearAll={() => setFilters({ faena: null, contrato: null })}
          overflowTitle="Filtros de personas"
          overflowDescription="Se aplican al elegirlos y conservan la vista."
          overflowFilters={
            <>
              <Field label="Faena" htmlFor="personas-faena">
                <OptionSelect id="personas-faena" value={faena} onValueChange={(value) => setFilter("faena", value)} emptyLabel="Todas las faenas" options={worksiteOptions} />
              </Field>
              <Field label="Tipo de contrato" htmlFor="personas-contrato">
                <OptionSelect id="personas-contrato" value={contrato} onValueChange={(value) => setFilter("contrato", value)} emptyLabel="Todos los contratos" options={contractOptions} />
              </Field>
            </>
          }
        />
      }
      caption="Personas"
      columns={columns}
      rows={rows}
      searchKeys={["name", "rutSearch"]}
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
  )
}
