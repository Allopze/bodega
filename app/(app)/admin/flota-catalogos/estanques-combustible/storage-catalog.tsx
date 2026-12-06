"use client"

import { useState } from "react"
import { PencilSimple, Plus, ToggleLeft, ToggleRight } from "@phosphor-icons/react"
import { Button } from "@/components/ui/button"
import { PageHeader } from "@/components/ui/page-header"
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"
import { Input } from "@/components/ui/input"
import { Textarea } from "@/components/ui/textarea"
import { CatalogFormSheet } from "@/components/admin/catalog-form-sheet"
import { ConfirmDialog } from "@/components/ui/confirm-dialog"
import { MetaBadge } from "@/components/states/state-badge"
import { useOperation } from "@/lib/hooks/use-operation"
import { formatQty } from "@/lib/utils"
import { setFuelStorageLocationStatusAction, createFuelStorageLocationAction, updateFuelStorageLocationAction } from "./actions"
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRoot, TableRow } from "@/components/ui/table"

type Row = { id: string; name: string; worksiteId: string; productId: string; capacityLiters: number | null; taeCardNumber: string | null; notes: string | null; isActive: boolean; worksite: { name: string }; product: { name: string } }
type Option = { id: string; name: string }

export function StorageCatalog({ rows, worksites, products }: { rows: Row[]; worksites: Option[]; products: Option[] }) {
  const [selected, setSelected] = useState<Row | null>(null)
  const [open, setOpen] = useState(false)
  const [worksiteId, setWorksiteId] = useState("")
  const [productId, setProductId] = useState("")
  const statusOp = useOperation({ feedback: "toast" })
  const [pendingId, setPendingId] = useState<string | null>(null)
  const [toDeactivate, setToDeactivate] = useState<Row | null>(null)

  // Desactivar un estanque lo saca de recepciones y entregas: la acción pide
  // confirmación y luego informa su resultado. Antes el botón se pulsaba y el
  // `ok:false` de la acción —falta de permiso, fallo de escritura— se perdía.
  function applyStatus(row: Row, isActive: boolean) {
    setPendingId(row.id)
    statusOp.run(
      async () => setFuelStorageLocationStatusAction(row.id, isActive),
      () => { setPendingId(null); setToDeactivate(null) },
      () => setPendingId(null),
    )
  }

  // Los selects se siembran al abrir la ficha, no vía efecto: sincronizarlos
  // después del render dejaba un frame con la faena/producto de la fila
  // anterior visible en el formulario.
  const edit = (row: Row | null) => {
    setSelected(row)
    setWorksiteId(row?.worksiteId ?? "")
    setProductId(row?.productId ?? "")
    setOpen(true)
  }

  // El botón abre la ficha por estado, no con `?nuevo=1`: ese parámetro sólo se
  // leía al montar, y desde la misma página la navegación no remonta el
  // componente, así que la URL cambiaba y la ficha no se abría.
  return <>
    <PageHeader title="Estanques de combustible" description="Mantén los puntos físicos disponibles para la operación y conciliación." breadcrumb={[{ label: "Inicio", href: "/dashboard" }, { label: "Administración", href: "/admin" }, { label: "Catálogos de flota", href: "/admin/flota-catalogos" }, { label: "Estanques" }]} actions={<Button size="sm" onClick={() => edit(null)}><Plus size={16} />Nuevo estanque</Button>} />
    <div className="overflow-x-auto border border-[var(--color-border)]">
      <TableRoot>
      <Table className="min-w-[760px]">
        <caption className="sr-only">Catálogo de estanques de combustible</caption>
        <TableHeader>
          <TableRow>
            <TableHead>Estanque</TableHead><TableHead>Faena</TableHead><TableHead>Producto</TableHead><TableHead>Capacidad</TableHead>
            <TableHead>Estado</TableHead><TableHead className="w-24">Acciones</TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {rows.map(row => <TableRow key={row.id}>
            <TableCell className="font-medium">{row.name}{row.notes && <span className="mt-0.5 block text-xs font-normal text-[var(--color-text-muted)]">{row.notes}</span>}</TableCell>
            <TableCell>{row.worksite.name}</TableCell>
            <TableCell>{row.product.name}</TableCell>
            <TableCell className="font-mono">{row.capacityLiters ? formatQty(row.capacityLiters, "L") : "—"}</TableCell>
            <TableCell><MetaBadge meta={row.isActive ? { label: "Activo", variant: "success" } : { label: "Inactivo", variant: "default" }} /></TableCell>
            <TableCell>
              <div className="flex gap-1">
                <button type="button" aria-label={`Editar ${row.name}`} onClick={() => edit(row)} className="rounded p-1.5 hover:bg-[var(--color-surface-2)]"><PencilSimple size={17} /></button>
                <Button type="button" variant="ghost" size="icon-sm" aria-label={`${row.isActive ? "Desactivar" : "Activar"} ${row.name}`} loading={pendingId === row.id} disabled={statusOp.pending && pendingId !== row.id} onClick={() => { if (row.isActive) setToDeactivate(row); else applyStatus(row, true) }}>{row.isActive ? <ToggleRight size={19} /> : <ToggleLeft size={19} />}</Button>
              </div>
            </TableCell>
          </TableRow>)}
        </TableBody>
      </Table>
      </TableRoot>
    </div>
    {rows.length === 0 && <p className="border border-dashed border-[var(--color-border-strong)] p-8 text-sm text-[var(--color-text-muted)]">Aún no hay estanques. Crea el primero para habilitar recepciones y entregas desde estanque.</p>}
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
      open={open}
      onClose={() => setOpen(false)}
      isEdit={Boolean(selected)}
      entityId={selected?.id}
      title={selected ? "Editar estanque" : "Nuevo estanque"}
      description="Un estanque pertenece a una faena y producto determinados."
      create={createFuelStorageLocationAction}
      update={updateFuelStorageLocationAction}
      submitLabel={selected ? "Guardar cambios" : "Crear estanque"}
      successMessage="Estanque guardado"
    >
      {state => <div className="grid gap-4">
        <Field label="Nombre"><Input name="name" defaultValue={selected?.name} required aria-label="Nombre" /></Field>
        <Field label="Faena">
          <Select value={worksiteId} onValueChange={setWorksiteId}>
            <SelectTrigger><SelectValue placeholder="Selecciona" /></SelectTrigger>
            <SelectContent>
              {worksites.map(x => <SelectItem key={x.id} value={x.id}>{x.name}</SelectItem>)}
            </SelectContent>
          </Select>
          <input type="hidden" name="worksiteId" value={worksiteId} />
        </Field>
        <Field label="Producto">
          <Select value={productId} onValueChange={setProductId}>
            <SelectTrigger><SelectValue placeholder="Selecciona" /></SelectTrigger>
            <SelectContent>
              {products.map(x => <SelectItem key={x.id} value={x.id}>{x.name}</SelectItem>)}
            </SelectContent>
          </Select>
          <input type="hidden" name="productId" value={productId} />
        </Field>
        <Field label="Capacidad (litros)"><Input name="capacityLiters" type="number" min="0.01" step="0.01" defaultValue={selected?.capacityLiters ?? ""} aria-label="Capacidad (litros)" /></Field>
        <Field label="Tarjeta Copec TAE"><Input name="taeCardNumber" defaultValue={selected?.taeCardNumber ?? ""} placeholder="1-242269-00230-9-1" aria-label="Tarjeta Copec TAE" /><p className="mt-1 text-xs text-[var(--color-text-muted)]">Número de tarjeta con que esta vasija carga en estación. Sin él, sus recepciones del informe TAE de Copec no se pueden atribuir.</p></Field>
        <Field label="Observaciones"><Textarea name="notes" rows={3} defaultValue={selected?.notes ?? ""} aria-label="Observaciones" className="min-h-0" /></Field>
        {state.fieldErrors && <p className="text-sm text-[var(--color-danger)]">Revisa los campos marcados.</p>}
      </div>}
    </CatalogFormSheet>
  </>
}

function Field({ label, children }: { label: string; children: React.ReactNode }) { return <label className="grid gap-1.5 text-sm font-medium"><span>{label}</span>{children}</label> }
