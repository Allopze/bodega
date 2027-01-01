"use client"

import Link from "next/link"
import { VehicleIdentity, vehicleIdentityParts } from "@/components/fleet/vehicle-identity"
import { cardSurface } from "@/components/ui/card"
import { DataTable, type ColumnDef } from "@/components/ui/data-table"
import { FilterSearchInput } from "@/components/ui/filter-search-input"
import { OptionSelect } from "@/components/ui/option-select"
import { ListingToolbar } from "@/components/ui/listing-toolbar"
import { ListingViews } from "@/components/ui/listing-views"
import { TableCell, TableRow } from "@/components/ui/table"
import {
  countEquipment, EQUIPMENT_FILTER_LABEL, filtersFor, matchesEquipmentFilter, PORTAL_DOCUMENTS, type EquipmentFilter, type PortalEquipment,
} from "@/lib/client-portal/equipment-view"
import { DEFAULT_PORTAL_BLOCKS, type PortalBlock } from "@/lib/client-portal/blocks"
import { useUrlFilters } from "@/lib/hooks/use-url-filters"
import { cn, matchesQuery } from "@/lib/utils"
import { DocumentsSummary, DocumentStatus, MaintenanceStatus, MaintenanceSummary, WorkshopStatus } from "./equipment-status"

const EXPIRED_STATE_ORDER = { vencida: 0, proxima: 1, al_dia: 2, sin_informacion: 3 } as const

/**
 * Los equipos de un mandante. Es la misma tabla en su portal y en la pantalla de Chome: lo único que cambia es a dónde
 * lleva cada equipo (`hrefBase`) y de dónde sale la búsqueda (`ownSearch`: el portal no tiene barra superior).
 */
export function EquipmentTable({ items, blocks = DEFAULT_PORTAL_BLOCKS, warningDays, hrefBase, ownSearch = false, emptyDescription, emptyAction }: {
  items: PortalEquipment[]
  /** Lo que ve el mandante: decide las columnas y los filtros. */
  blocks?: readonly PortalBlock[]
  warningDays: number
  /** Ruta a la que se agrega el id; sin ella, el equipo no es un enlace. */
  hrefBase?: string
  ownSearch?: boolean
  emptyDescription: string
  emptyAction?: React.ReactNode
}) {
  const { searchParams, setFilter } = useUrlFilters()
  const contracts = [...new Map(items.map((item) => [
    item.contractId, { value: item.contractId, label: [item.worksiteName, item.contractName].filter(Boolean).join(" · ") },
  ])).values()].sort((a, b) => a.label.localeCompare(b.label, "es"))

  const filters = filtersFor(blocks)
  const showDocuments = blocks.includes("documentos")
  const showMaintenance = blocks.includes("mantencion")
  const requested = searchParams.get("ver")
  const filter: EquipmentFilter = filters.find((option) => option === requested) ?? "todos"
  const contract = contracts.find((option) => option.value === searchParams.get("contrato"))?.value ?? ""
  const inContract = contract ? items.filter((item) => item.contractId === contract) : items
  const counts = countEquipment(inContract)
  const search = ownSearch ? searchParams.get("q") ?? "" : ""
  const rows = inContract.filter((item) => matchesEquipmentFilter(item, filter)
    && matchesQuery(search, [item.code, item.plate, item.typeName, item.brandModel, item.contractName]))
  const showContract = contracts.length > 1 && !contract
  const hrefOf = (item: PortalEquipment) => (hrefBase ? `${hrefBase}${item.id}` : null)

  const columns: ColumnDef<PortalEquipment>[] = [
    { key: "code", label: "Equipo", sortable: true, sortValue: (item) => item.code ?? item.plate },
    { key: "brandModel", label: "Marca y año", width: "hidden xl:table-cell" },
    ...(showContract ? [{ key: "contractName", label: "Contrato", sortable: true }] : []),
    { key: "workshop", label: "Estado", sortable: true, sortValue: (item) => (item.workshop ? item.workshop.days ?? 0 : null) },
    ...(showDocuments ? PORTAL_DOCUMENTS : []).map((type, index): ColumnDef<PortalEquipment> => ({
      key: type, label: type, sortable: true, sortValue: (item) => item.documents[index]?.status?.expiresAt,
    })),
    ...(showMaintenance ? [{ key: "maintenance", label: "Mantención preventiva", sortable: true, sortValue: (item: PortalEquipment) => EXPIRED_STATE_ORDER[item.maintenance.state] }] : []),
  ]

  if (items.length === 0) {
    return (
      <DataTable
        caption="Equipos" columns={columns} rows={[]} searchKeys={[]} renderRow={() => null}
        emptyTitle="Todavía no hay equipos" emptyDescription={emptyDescription} emptyAction={emptyAction}
      />
    )
  }

  const toolbar = (
    <ListingToolbar
      views={
        <ListingViews
          ariaLabel="Ver equipos"
          historyMode="replace"
          views={filters.map((key) => ({
            key, label: EQUIPMENT_FILTER_LABEL[key], count: counts[key], active: key === filter, params: { ver: key === "todos" ? null : key },
          }))}
        />
      }
      search={ownSearch && <FilterSearchInput placeholder="Código, patente o tipo" ariaLabel="Buscar equipo" />}
    >
      {contracts.length > 1 && (
        <OptionSelect
          aria-label="Filtrar por contrato"
          className="w-full sm:w-64"
          value={contract}
          onValueChange={(value) => setFilter("contrato", value)}
          emptyLabel="Todos los contratos"
          options={contracts}
        />
      )}
    </ListingToolbar>
  )

  return (
    <>
      <DataTable
        toolbar={toolbar}
        caption="Equipos"
        columns={columns}
        rows={rows}
        searchKeys={["code", "plate", "typeName", "brandModel", "contractName"]}
        disableInternalSearch={ownSearch}
        pageSize={50}
        explainEmptySearch
        emptyTitle={search ? "Ningún equipo calza con la búsqueda" : filter === "todos" ? "Todavía no hay equipos" : `Ninguno: ${EQUIPMENT_FILTER_LABEL[filter].toLowerCase()}`}
        renderRow={(item) => (
          <TableRow key={item.id}>
            <TableCell><VehicleIdentity code={item.code} plate={item.plate} type={item.typeName} href={hrefOf(item)} /></TableCell>
            <TableCell className="hidden xl:table-cell">
              <p className="text-sm text-[var(--color-text)]">{item.brandModel ?? "Sin información"}</p>
              {item.year && <p className="text-xs text-[var(--color-text-muted)]">{item.year}</p>}
            </TableCell>
            {showContract && (
              <TableCell>
                <p className="text-sm text-[var(--color-text)]">{item.contractName}</p>
                <p className="text-xs text-[var(--color-text-muted)]">{item.worksiteName}</p>
              </TableCell>
            )}
            <TableCell><WorkshopStatus workshop={item.workshop} /></TableCell>
            {item.documents.map((document) => (
              <TableCell key={document.type}><DocumentStatus document={document} warningDays={warningDays} /></TableCell>
            ))}
            {showMaintenance && <TableCell><MaintenanceStatus maintenance={item.maintenance} /></TableCell>}
          </TableRow>
        )}
        renderMobileCard={(item) => <EquipmentCard key={item.id} item={item} showDocuments={showDocuments} showMaintenance={showMaintenance} href={hrefOf(item)} warningDays={warningDays} showContract={showContract} />}
      />
    </>
  )
}

function EquipmentCard({ item, href, warningDays, showContract, showDocuments, showMaintenance }: {
  item: PortalEquipment; href: string | null; warningDays: number; showContract: boolean; showDocuments: boolean; showMaintenance: boolean
}) {
  const { primary, secondary } = vehicleIdentityParts({ code: item.code, plate: item.plate, type: item.typeName })
  return (
    <div className={cn(cardSurface(), "relative flex flex-col gap-3 p-4")}>
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          {href
            ? <Link href={href} className="font-mono text-sm font-medium text-[var(--color-primary-ink)] after:absolute after:inset-0">{primary}</Link>
            : <p className="font-mono text-sm font-medium text-[var(--color-text)]">{primary}</p>}
          <p className="text-xs text-[var(--color-text-muted)]">{[secondary, showContract ? item.contractName : null].filter(Boolean).join(" · ")}</p>
        </div>
        <WorkshopStatus workshop={item.workshop} align="end" />
      </div>
      {(showDocuments || showMaintenance) && <dl className="grid grid-cols-[auto_minmax(0,1fr)] gap-x-3 gap-y-1 text-sm">
        {showDocuments && <>
          <dt className="text-[var(--color-text-muted)]">Documentos</dt>
          <dd><DocumentsSummary documents={item.documents} warningDays={warningDays} /></dd>
        </>}
        {showMaintenance && <>
          <dt className="text-[var(--color-text-muted)]">Preventiva</dt>
          <dd><MaintenanceSummary maintenance={item.maintenance} /></dd>
        </>}
      </dl>}
    </div>
  )
}
