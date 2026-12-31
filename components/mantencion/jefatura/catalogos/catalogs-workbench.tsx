"use client"

import * as React from "react"
import { PencilSimple, Plus } from "@phosphor-icons/react"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { ConfirmDialog } from "@/components/ui/confirm-dialog"
import { DataTable } from "@/components/ui/data-table"
import type { ColumnDef } from "@/components/ui/data-table.types"
import { Callout } from "@/components/ui/callout"
import { EmptyState } from "@/components/ui/empty-state"
import { PageHeader } from "@/components/ui/page-header"
import { ListingToolbar } from "@/components/ui/listing-toolbar"
import { StageTabs } from "@/components/ui/stage-tabs"
import { TableCell, TableRow } from "@/components/ui/table"
import { useOperation } from "@/lib/hooks/use-operation"
import { CATALOG_LABELS, CATALOG_ORDER, CATALOG_SLUGS } from "@/lib/mantencion/catalog-labels"
import { WORKSHOP_KIND_LABELS } from "@/lib/mantencion/workshops"
import type { CatalogAdminRow } from "@/lib/services/mantencion/catalog-admin"
import type { MantCatalogKey } from "@/lib/services/mantencion/catalogs"
import { setCatalogEntryActiveAction } from "@/app/(app)/mantencion/catalogos/actions"
import { CatalogEntryDialog, type CatalogEntryDialogState } from "./catalog-entry-dialog"
import type { WorksiteChoice } from "./workshop-entry-form"

type Row = CatalogAdminRow & Record<string, unknown>


/** Total de entradas de cada catálogo, para el contador de su pestaña. */
export type CatalogCounts = Record<MantCatalogKey, number>

/** Lo que dice la columna «Faena» de un taller: el externo no tiene (—), el propio suelto dice «Sin faena». */
function worksiteText(row: Row): string {
  if (row.kind !== "interno") return "—"
  return row.worksiteName ?? "Sin faena"
}

/**
 * Un taller propio cuya faena cerró: ya no se ofrece en los ingresos aunque siga activo. Se marca para que la jefatura lo
 * desactive o lo deje suelto (editándolo).
 */
function worksiteClosed(row: Row): boolean {
  return row.kind === "interno" && !!row.worksiteId && row.worksiteIsActive === false
}

const WORKSITE_CLOSED_BADGE = <Badge variant="warning">Faena cerrada</Badge>

function columnsFor(catalog: MantCatalogKey): ColumnDef[] {
  const columns: ColumnDef[] = [{ key: "name", label: "Nombre", sortable: true }]
  // Los talleres dicen si son propios o externos y, los propios, en qué faena están (o que son sueltos).
  if (catalog === "workshops") {
    columns.push(
      { key: "kind", label: "Tipo", sortable: true, sortValue: (row: Row) => (row.kind === "interno" ? 0 : 1) },
      { key: "worksiteName", label: "Faena", sortable: true, sortValue: (row: Row) => worksiteText(row) },
    )
  }
  columns.push({ key: "isActive", label: "Estado", sortable: true, sortValue: (row: Row) => (row.isActive ? 0 : 1) })
  // Los aceites no se cuentan: una correctiva guarda el nombre elegido, no una referencia a la fila.
  if (catalog !== "oils") columns.push({ key: "usage", label: "En uso", sortable: true, sortValue: (row: Row) => row.usage ?? 0 })
  columns.push({ key: "actions", label: "Acciones", toggleable: false })
  return columns
}

function UsageText({ row }: { row: Row }) {
  if (row.usage === null) return null
  if (row.usage === 0) return <span className="text-[var(--color-text-muted)]">Sin uso</span>
  return <span>{row.usageText}</span>
}

/**
 * Catálogos de la mantención: una pestaña por catálogo (la elegida viaja en la URL) y una sola
 * tabla, cuya búsqueda es la de la barra superior. «Nuevo …» vive en la cabecera de la página.
 */
export function CatalogsWorkbench({ catalog, rows, counts, canEdit = true, lockedIds = [], worksites = [] }: {
  catalog: MantCatalogKey
  rows: CatalogAdminRow[]
  counts: CatalogCounts
  /** Los catálogos son comunes a todas las faenas: los edita el administrador de contrato, no la supervisión. */
  canEdit?: boolean
  /** Talleres propios de una faena que quien mira no administra: se ven, sin acciones. */
  lockedIds?: readonly string[]
  /** Faenas activas: el taller propio se asigna a una de ellas (sólo las pide el diálogo de talleres). */
  worksites?: WorksiteChoice[]
}) {
  const labels = CATALOG_LABELS[catalog]
  const [dialog, setDialog] = React.useState<CatalogEntryDialogState | null>(null)
  const [deactivating, setDeactivating] = React.useState<{ id: string; name: string } | null>(null)
  const op = useOperation({ feedback: "toast" })

  function activate(row: Row) {
    op.run(() => setCatalogEntryActiveAction({ catalog, id: row.id, active: true }))
  }
  function deactivate() {
    if (!deactivating) return
    op.run(
      () => setCatalogEntryActiveAction({ catalog, id: deactivating.id, active: false }),
      () => setDeactivating(null),
      () => setDeactivating(null),
    )
  }

  const create = () => setDialog({ mode: "create" })
  const hasRows = rows.length > 0

  const isWorkshops = catalog === "workshops"
  // Un taller se edita entero (nombre, tipo y faena); el resto de los catálogos sólo se renombra.
  const editWorkshop = (row: Row) => setDialog({
    mode: "edit",
    id: row.id,
    name: row.name,
    kind: row.kind ?? "externo",
    worksiteId: row.worksiteId ?? null,
    worksiteName: row.worksiteName ?? null,
    usage: row.usage ?? 0,
  })

  const rowActions = (row: Row) => !canEdit || lockedIds.includes(row.id) ? null : (
    <div className="flex justify-end gap-1">
      {isWorkshops ? (
        <Button variant="ghost" size="sm" onClick={() => editWorkshop(row)} aria-label={`Editar «${row.name}»`}>
          <PencilSimple size={14} aria-hidden />Editar
        </Button>
      ) : (
        <Button variant="ghost" size="sm" onClick={() => setDialog({ mode: "rename", id: row.id, name: row.name })} aria-label={`Renombrar «${row.name}»`}>
          <PencilSimple size={14} aria-hidden />Renombrar
        </Button>
      )}
      {row.isActive
        ? <Button variant="ghost" size="sm" onClick={() => setDeactivating({ id: row.id, name: row.name })} aria-label={`Desactivar «${row.name}»`}>Desactivar</Button>
        : <Button variant="ghost" size="sm" disabled={op.pending} onClick={() => activate(row)} aria-label={`Activar «${row.name}»`}>Activar</Button>}
    </div>
  )

  return (
    <>
      <PageHeader
        title="Catálogos de Mantención"
        breadcrumb={[{ label: "Control operacional", href: "/control-operacional" }, { label: "Mantención" }, { label: "Catálogos" }]}
        // Con el catálogo vacío el botón es el llamado del estado vacío: dos iguales a la vista no suman.
        actions={hasRows && canEdit ? <Button size="sm" onClick={create}><Plus size={14} aria-hidden />{labels.create}</Button> : undefined}
      />
      <div className="flex flex-col gap-4">
        {/* Mismas pestañas subrayadas con contador que OT y Registros (`StageTabs`). Cada una conserva su URL: `?catalogo=<slug>`, y Marcas no lleva parámetro. */}
        {/* Sólo vistas: la búsqueda es la del TopBar. Va fuera de la tabla porque un catálogo vacío no la monta. */}
        <ListingToolbar
          className="mb-0"
          views={(
            <StageTabs
              ariaLabel="Catálogo"
              param="catalogo"
              tabs={CATALOG_ORDER.map((key) => ({
                value: CATALOG_SLUGS[key],
                label: CATALOG_LABELS[key].tab,
                count: counts[key],
              }))}
            />
          )}
        />
        {!canEdit && (
          <Callout tone="info" title="Sólo lectura">
            Son comunes a todas las faenas y los cambia el administrador de contrato. Si falta una entrada, pídesela.
          </Callout>
        )}

        {hasRows ? (
          <DataTable
            key={catalog}
            caption={labels.tab}
            columns={columnsFor(catalog)}
            rows={rows as Row[]}
            searchKeys={isWorkshops ? ["name", "worksiteName"] : ["name"]}
            hideDensityToggle
            pageSize={50}
            emptyTitle="Ninguna entrada coincide"
            emptyDescription="Prueba con otra palabra o borra la búsqueda."
            renderRow={(raw) => {
              const row = raw as Row
              return (
                <TableRow key={row.id}>
                  <TableCell className={row.isActive ? "font-medium" : "font-medium text-[var(--color-text-muted)]"}>{row.name}</TableCell>
                  {isWorkshops && <TableCell>{row.kind ? WORKSHOP_KIND_LABELS[row.kind] : "—"}</TableCell>}
                  {isWorkshops && (
                    <TableCell className={row.kind === "interno" && row.worksiteName ? undefined : "text-[var(--color-text-muted)]"}>
                      {worksiteClosed(row)
                        ? <span className="inline-flex flex-wrap items-center gap-1.5">{worksiteText(row)}{WORKSITE_CLOSED_BADGE}</span>
                        : worksiteText(row)}
                    </TableCell>
                  )}
                  <TableCell>{row.isActive ? <Badge variant="success">Activa</Badge> : <Badge variant="neutral">Inactiva</Badge>}</TableCell>
                  {row.usage !== null && <TableCell><UsageText row={row} /></TableCell>}
                  <TableCell>{rowActions(row)}</TableCell>
                </TableRow>
              )
            }}
            renderMobileCard={(raw) => {
              const row = raw as Row
              return (
                <div key={row.id} className="rounded-[var(--radius-xl)] border border-[var(--color-border)] bg-[var(--color-surface)] p-3">
                  <div className="flex items-start justify-between gap-2">
                    <p className="min-w-0 break-words font-semibold">{row.name}</p>
                    {row.isActive ? <Badge variant="success">Activa</Badge> : <Badge variant="neutral">Inactiva</Badge>}
                  </div>
                  {isWorkshops && row.kind && (
                    <p className="mt-1 flex flex-wrap items-center gap-1.5 text-xs text-[var(--color-text-muted)]">
                      <span>{WORKSHOP_KIND_LABELS[row.kind]}{row.kind === "interno" ? ` · ${worksiteText(row)}` : ""}</span>
                      {worksiteClosed(row) && WORKSITE_CLOSED_BADGE}
                    </p>
                  )}
                  {row.usage !== null && <p className="mt-1 text-xs text-[var(--color-text-muted)]"><UsageText row={row} /></p>}
                  <div className="mt-2">{rowActions(row)}</div>
                </div>
              )
            }}
          />
        ) : (
          <EmptyState
            title={labels.emptyTitle}
            description={labels.emptyDescription}
            action={canEdit ? <Button onClick={create}><Plus size={14} aria-hidden />{labels.create}</Button> : undefined}
          />
        )}
      </div>

      <CatalogEntryDialog catalog={catalog} state={dialog} onClose={() => setDialog(null)} worksites={worksites} />
      <ConfirmDialog
        open={deactivating !== null}
        onOpenChange={(open) => { if (!open) setDeactivating(null) }}
        title={deactivating ? `Desactivar «${deactivating.name}»` : "Desactivar"}
        description={`Dejará de ofrecerse en los selectores y en la app del mecánico. ${labels.keeps}, y puedes volver a activarla cuando quieras. Un registro que un teléfono sin señal tenga en cola con esta entrada quedará «Por corregir» al llegar.`}
        confirmLabel="Desactivar"
        variant="warning"
        loading={op.pending}
        onConfirm={deactivate}
      />
    </>
  )
}
