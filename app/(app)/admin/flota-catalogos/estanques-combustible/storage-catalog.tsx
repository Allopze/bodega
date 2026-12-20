"use client"

import { useMemo, useState } from "react"
import { PencilSimple, Plus, ToggleLeft, ToggleRight } from "@phosphor-icons/react"
import { Button } from "@/components/ui/button"
import { DataTable } from "@/components/ui/data-table"
import type { ColumnDef } from "@/components/ui/data-table.types"
import { Field, FieldGroup } from "@/components/ui/field"
import { PageHeader } from "@/components/ui/page-header"
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"
import { Input } from "@/components/ui/input"
import { Textarea } from "@/components/ui/textarea"
import { CatalogFormSheet } from "@/components/admin/catalog-form-sheet"
import { ConfirmDialog } from "@/components/ui/confirm-dialog"
import { MetaBadge } from "@/components/states/state-badge"
import { ResponsiveDataListCard, ResponsiveDataListField } from "@/components/ui/responsive-data-list"
import { RowActions } from "@/components/ui/row-actions"
import { TableCell, TableRow } from "@/components/ui/table"
import { useOperation } from "@/lib/hooks/use-operation"
import { formatQty } from "@/lib/utils"
import { setFuelStorageLocationStatusAction, createFuelStorageLocationAction, updateFuelStorageLocationAction } from "./actions"

type Row = { id: string; name: string; worksiteId: string; productId: string; capacityLiters: number | null; taeCardNumber: string | null; notes: string | null; isActive: boolean; worksite: { name: string }; product: { name: string } }
/** La fila tal como la ordena y busca la tabla: la faena y el producto, planos. */
type TableRowData = Row & { worksiteName: string; productName: string }
type Option = { id: string; name: string }

const COLUMNS: ColumnDef<TableRowData>[] = [
  { key: "name", label: "Estanque", sortable: true },
  { key: "worksiteName", label: "Faena", sortable: true },
  { key: "productName", label: "Producto", sortable: true },
  { key: "capacityLiters", label: "Capacidad", sortable: true },
  { key: "isActive", label: "Estado", sortable: true },
  { key: "", label: "", sortable: false, width: "w-14" },
]
const SEARCH_KEYS: (keyof TableRowData)[] = ["name", "worksiteName", "productName", "taeCardNumber", "notes"]

export function StorageCatalog({ rows, worksites, products }: { rows: Row[]; worksites: Option[]; products: Option[] }) {
  const [selected, setSelected] = useState<Row | null>(null)
  const [open, setOpen] = useState(false)
  const statusOp = useOperation({ feedback: "toast" })
  const [toDeactivate, setToDeactivate] = useState<Row | null>(null)
  const tableRows = useMemo<TableRowData[]>(
    () => rows.map((row) => ({ ...row, worksiteName: row.worksite.name, productName: row.product.name })),
    [rows],
  )

  // Desactivar un estanque lo saca de recepciones y entregas: la acción pide
  // confirmación y luego informa su resultado. Antes el botón se pulsaba y el
  // `ok:false` de la acción —falta de permiso, fallo de escritura— se perdía.
  function applyStatus(row: Row, isActive: boolean) {
    statusOp.run(
      async () => setFuelStorageLocationStatusAction(row.id, isActive),
      () => setToDeactivate(null),
    )
  }

  const edit = (row: Row | null) => {
    setSelected(row)
    setOpen(true)
  }

  function rowActions(row: Row) {
    // TB4: editar y activar/desactivar van en el menú de la fila.
    return (
      <RowActions
        label={`estanque ${row.name}`}
        actions={[
          { label: "Editar", icon: <PencilSimple size={15} />, onSelect: () => edit(row) },
          row.isActive
            ? { label: "Desactivar", icon: <ToggleLeft size={15} />, disabled: statusOp.pending, onSelect: () => setToDeactivate(row) }
            : { label: "Activar", icon: <ToggleRight size={15} />, disabled: statusOp.pending, onSelect: () => applyStatus(row, true) },
        ]}
      />
    )
  }

  const stateBadge = (row: Row) => <MetaBadge meta={row.isActive ? { label: "Activo", variant: "success" } : { label: "Inactivo", variant: "default" }} />

  // El botón abre la ficha por estado, no con `?nuevo=1`: ese parámetro sólo se
  // leía al montar, y desde la misma página la navegación no remonta el
  // componente, así que la URL cambiaba y la ficha no se abría.
  const createButton = <Button size="sm" onClick={() => edit(null)}><Plus size={16} />Nuevo estanque</Button>

  return <>
    <PageHeader title="Estanques de combustible" description="Mantén los puntos físicos disponibles para la operación y conciliación." breadcrumb={[{ label: "Inicio", href: "/dashboard" }, { label: "Administración", href: "/admin" }, { label: "Catálogos de flota", href: "/admin/flota-catalogos" }, { label: "Estanques de combustible" }]} actions={createButton} />
    <DataTable
      caption="Catálogo de estanques de combustible"
      columns={COLUMNS}
      rows={tableRows}
      searchKeys={SEARCH_KEYS}
      pageSize={25}
      emptyTitle="Aún no hay estanques"
      emptyDescription="Crea el primero para habilitar recepciones y entregas desde estanque."
      emptyAction={createButton}
      renderRow={(row) => (
        <TableRow key={row.id}>
          <TableCell className="font-medium">{row.name}{row.notes && <span className="mt-0.5 block text-xs font-normal text-[var(--color-text-muted)]">{row.notes}</span>}</TableCell>
          <TableCell>{row.worksiteName}</TableCell>
          <TableCell>{row.productName}</TableCell>
          <TableCell className="font-mono">{row.capacityLiters ? formatQty(row.capacityLiters, "L") : "—"}</TableCell>
          <TableCell>{stateBadge(row)}</TableCell>
          <TableCell><div className="flex justify-end">{rowActions(row)}</div></TableCell>
        </TableRow>
      )}
      renderMobileCard={(row) => (
        <ResponsiveDataListCard
          headingLevel={2}
          title={row.name}
          description={`${row.worksiteName} · ${row.productName}`}
          status={stateBadge(row)}
          actions={rowActions(row)}
        >
          <ResponsiveDataListField label="Capacidad">{row.capacityLiters ? formatQty(row.capacityLiters, "L") : "—"}</ResponsiveDataListField>
          {row.taeCardNumber && <ResponsiveDataListField label="Tarjeta TAE"><span className="font-mono">{row.taeCardNumber}</span></ResponsiveDataListField>}
        </ResponsiveDataListCard>
      )}
    />
    <ConfirmDialog
      open={toDeactivate !== null}
      onOpenChange={open => { if (!open) setToDeactivate(null) }}
      title="Desactivar estanque"
      description={`${toDeactivate?.name ?? "Este estanque"} dejará de ofrecerse al registrar recepciones y entregas de combustible. Su historial se conserva y puedes reactivarlo cuando quieras.`}
      confirmLabel="Desactivar"
      variant="warning"
      loading={statusOp.pending}
      onConfirm={() => { if (toDeactivate) applyStatus(toDeactivate, false) }}
    />
    <CatalogFormSheet
      key={selected?.id ?? "nuevo"}
      open={open}
      onClose={() => setOpen(false)}
      isEdit={Boolean(selected)}
      entityId={selected?.id}
      title={selected ? "Editar estanque" : "Nuevo estanque"}
      description={selected ? selected.name : "Un estanque pertenece a una faena y producto determinados."}
      create={createFuelStorageLocationAction}
      update={updateFuelStorageLocationAction}
      highlightSaved
      submitLabel={selected ? "Guardar cambios" : "Crear estanque"}
      successMessage={selected ? "Estanque actualizado" : "Estanque creado"}
    >
      {state => <FieldGroup className="gap-4">
        <Field label="Nombre" htmlFor="storage-name" required error={state.fieldErrors?.name?.[0]}>
          <Input id="storage-name" name="name" defaultValue={selected?.name ?? ""} aria-required="true" error={!!state.fieldErrors?.name} />
        </Field>
        <Field label="Faena" htmlFor="storage-worksite" required error={state.fieldErrors?.worksiteId?.[0]}>
          <Select name="worksiteId" defaultValue={selected?.worksiteId}>
            <SelectTrigger id="storage-worksite" aria-required="true" error={!!state.fieldErrors?.worksiteId}><SelectValue placeholder="Elige la faena" /></SelectTrigger>
            <SelectContent>
              {worksites.map(x => <SelectItem key={x.id} value={x.id}>{x.name}</SelectItem>)}
            </SelectContent>
          </Select>
        </Field>
        <Field label="Producto" htmlFor="storage-product" required error={state.fieldErrors?.productId?.[0]}>
          <Select name="productId" defaultValue={selected?.productId}>
            <SelectTrigger id="storage-product" aria-required="true" error={!!state.fieldErrors?.productId}><SelectValue placeholder="Elige el producto" /></SelectTrigger>
            <SelectContent>
              {products.map(x => <SelectItem key={x.id} value={x.id}>{x.name}</SelectItem>)}
            </SelectContent>
          </Select>
        </Field>
        <Field label="Capacidad (litros)" htmlFor="storage-capacity" error={state.fieldErrors?.capacityLiters?.[0]}>
          <Input id="storage-capacity" name="capacityLiters" type="number" min="0.01" step="0.01" defaultValue={selected?.capacityLiters ?? ""} error={!!state.fieldErrors?.capacityLiters} />
        </Field>
        <Field
          label="Tarjeta Copec de abastecimiento (TAE)"
          htmlFor="storage-tae"
          helper="Número de la tarjeta con que este estanque carga en estación. Sin él, sus recepciones del informe TAE de Copec no se pueden atribuir."
          error={state.fieldErrors?.taeCardNumber?.[0]}
        >
          <Input id="storage-tae" name="taeCardNumber" defaultValue={selected?.taeCardNumber ?? ""} placeholder="1-242269-00230-9-1" error={!!state.fieldErrors?.taeCardNumber} />
        </Field>
        <Field label="Observaciones" htmlFor="storage-notes" error={state.fieldErrors?.notes?.[0]}>
          <Textarea id="storage-notes" name="notes" rows={3} defaultValue={selected?.notes ?? ""} className="min-h-0" />
        </Field>
      </FieldGroup>}
    </CatalogFormSheet>
  </>
}
