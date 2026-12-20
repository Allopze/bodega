"use client"

import * as React from "react"
import Link from "next/link"
import { ArrowCounterClockwise, Lock, PencilSimple, Tag } from "@phosphor-icons/react"
import { DataTable } from "@/components/ui/data-table"
import { useCatalogSheet } from "@/components/admin/use-catalog-sheet"
import { ResponsiveDataListCard, ResponsiveDataListField } from "@/components/ui/responsive-data-list"
import { RowActions } from "@/components/ui/row-actions"
import { countOf } from "@/lib/utils"
import { WorksiteForm } from "./worksite-form"
import { WorksiteMasterDialog } from "./worksite-master-dialog"
import { WORKSITE_KIND_LABELS, isWorksiteKind, type WorksiteKind } from "@/lib/worksites/worksite-kind"
import { MetaBadge } from "@/components/states/state-badge"
import { Button } from "@/components/ui/button"
import { Checkbox } from "@/components/ui/checkbox"
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog"
import { Field } from "@/components/ui/field"
import { Textarea } from "@/components/ui/textarea"
import { TableRow, TableCell } from "@/components/ui/table"
import { Tabs, TabsList, TabsTrigger, TabsContent } from "@/components/ui/tabs"
import { toggleWorksiteActive } from "./actions"
import { COLUMNS as WS_COLUMNS, CONTRACT } from "./catalog-contract"

interface WorksiteRow {
  id: string
  name: string
  code: string
  address: string | null
  region: string | null
  commune: string | null
  adminContratoLabel: string | null
  /** Contratos de la faena (de cualquier estado); 0 = no se muestra. */
  contractCount: number
  /** Operación, depósito o administración. */
  kind: WorksiteKind
  /** Otros nombres con que llega la faena en las planillas. */
  aliases: Array<{ id: string; aliasText: string }>
  isActive: boolean
  createdAt: string
  updatedAt: string
}

/** «2 contratos · Depósito»: el texto secundario bajo el nombre; lo que no aplica no se escribe. */
function secondaryLabel(ws: WorksiteRow): string | null {
  const parts: string[] = []
  if (ws.contractCount > 0) parts.push(countOf(ws.contractCount, "contrato"))
  if (isWorksiteKind(ws.kind) && ws.kind !== "operacion") parts.push(WORKSITE_KIND_LABELS[ws.kind])
  if (ws.aliases.length > 0) parts.push(`${ws.aliases.length} alias`)
  return parts.length > 0 ? parts.join(" · ") : null
}

/** El nombre es el acceso al detalle de la faena (`/admin/faenas/[id]`), con sus contratos y equipos. */
function WorksiteNameLink({ ws, className }: { ws: WorksiteRow; className: string }) {
  return (
    <Link
      href={`/admin/faenas/${encodeURIComponent(ws.id)}`}
      title={ws.name}
      className={`${className} text-[var(--color-primary-ink)] underline-offset-2 hover:underline focus-visible:underline`}
    >
      {ws.name}
    </Link>
  )
}

export function FaenasList({
  worksites,
  canCreateWorksites,
  canReturnStock,
  communes,
}: {
  worksites: WorksiteRow[]
  canCreateWorksites: boolean
  canReturnStock: boolean
  /** Comunas que sugiere el formulario al editar. */
  communes: readonly string[]
}) {
  const {
    sheetOpen, editRow: editWs,
    openEdit: openEditWs, closeSheet,
    toggleAction: wsToggleAction, togglePending, toggleState,
  } = useCatalogSheet<WorksiteRow>(toggleWorksiteActive)

  const rows = worksites as (WorksiteRow & Record<string, unknown>)[]
  // Se guarda el id y no la fila: tras agregar o quitar un alias la lista llega nueva del servidor.
  const [masterId, setMasterId] = React.useState<string | null>(null)
  const masterRow = masterId ? worksites.find((ws) => ws.id === masterId) ?? null : null

  const [tab, setTab] = React.useState<"active" | "inactive">("active")
  const activeRows   = React.useMemo(() => rows.filter((ws) => ws.isActive),  [rows])
  const inactiveRows = React.useMemo(() => rows.filter((ws) => !ws.isActive), [rows])

  // Cerrar una faena cancela sus acciones correctivas y obligaciones abiertas
  // con este motivo escrito en cada una, así que se pide antes de ejecutar y no
  // como una confirmación genérica.
  const [closing, setClosing] = React.useState<WorksiteRow | null>(null)
  const [motivo, setMotivo] = React.useState("")

  // El servidor puede rechazar el cierre (saldo en bodega, permisos): el
  // diálogo sólo se cierra cuando el cierre ocurrió de verdad, para no dejar al
  // usuario con un toast de error y sin el formulario que debe corregir.
  React.useEffect(() => {
    if (toggleState.ok) { setClosing(null); setMotivo("") }
  }, [toggleState])

  /** Cerrar y reabrir son acciones de estado: «Cerrar» pide el motivo en su diálogo; «Reabrir» es directa. */
  function reopen(ws: WorksiteRow) {
    const formData = new FormData()
    formData.set("id", ws.id)
    formData.set("activate", "true")
    React.startTransition(() => { wsToggleAction(formData) })
  }

  // Un solo patrón de acciones por fila (TB4): el menú «⋯» con texto, igual en la tabla y en la tarjeta del teléfono.
  const rowActions = (ws: WorksiteRow) => (
    <RowActions
      label={`faena ${ws.name}`}
      actions={[
        { label: "Editar", icon: <PencilSimple size={15} />, onSelect: () => openEditWs(ws) },
        { label: "Tipo y alias", icon: <Tag size={15} />, onSelect: () => setMasterId(ws.id) },
        ws.isActive
          ? { label: "Cerrar faena", tone: "danger", icon: <Lock size={15} />, onSelect: () => { setMotivo(""); setClosing(ws) } }
          : { label: "Reabrir faena", icon: <ArrowCounterClockwise size={15} />, disabled: togglePending, onSelect: () => reopen(ws) },
      ]}
    />
  )
  const stateBadge = (ws: WorksiteRow) => <MetaBadge meta={{ label: ws.isActive ? "Activa" : "Cerrada", variant: ws.isActive ? "success" : "default" }} dot />

  const renderMobileCard = (row: Record<string, unknown>) => {
    const ws = row as unknown as WorksiteRow
    return (
      <ResponsiveDataListCard
        headingLevel={2}
        title={<WorksiteNameLink ws={ws} className="block truncate" />}
        description={[ws.code, secondaryLabel(ws)].filter(Boolean).join(" · ")}
        status={stateBadge(ws)}
        actions={rowActions(ws)}
      >
        <ResponsiveDataListField label="Región">{ws.region ?? "—"}</ResponsiveDataListField>
      </ResponsiveDataListCard>
    )
  }

  const renderRow = (row: Record<string, unknown>) => {
    const ws = row as unknown as WorksiteRow
    return (
      <React.Fragment key={ws.id}>
        <TableRow>
          <TableCell>
            <WorksiteNameLink ws={ws} className="block truncate text-sm font-medium" />
            {secondaryLabel(ws) && (
              <span className="block text-xs text-text-muted">{secondaryLabel(ws)}</span>
            )}
          </TableCell>
          <TableCell><span className="font-mono text-xs">{ws.code}</span></TableCell>
          <TableCell className="text-sm text-text-muted">{ws.region ?? "—"}</TableCell>
          <TableCell>{stateBadge(ws)}</TableCell>
          <TableCell>
            <div className="flex items-center justify-end">{rowActions(ws)}</div>
          </TableCell>
        </TableRow>
      </React.Fragment>
    )
  }

  return (
    <>
      <Tabs value={tab} onValueChange={(v) => setTab(v as "active" | "inactive")}>
        <TabsList className="mb-3">
          <TabsTrigger value="active">
            Activas
            <span className="ml-1.5 text-xs text-text-subtle">{activeRows.length}</span>
          </TabsTrigger>
          <TabsTrigger value="inactive">
            Cerradas
            <span className="ml-1.5 text-xs text-text-subtle">{inactiveRows.length}</span>
          </TabsTrigger>
        </TabsList>

        <TabsContent value="active">
          <DataTable
            caption="Faenas activas"
            columns={WS_COLUMNS}
            rows={activeRows}
            searchKeys={CONTRACT.searchKeys}
            pageSize={20}
            emptyTitle="Sin faenas activas"
            emptyDescription={canCreateWorksites ? "Crea la primera faena para comenzar." : "No hay faenas dentro de tu alcance."}
            renderMobileCard={renderMobileCard}
            renderRow={renderRow}
          />
        </TabsContent>

        <TabsContent value="inactive">
          <DataTable
            caption="Faenas cerradas"
            columns={WS_COLUMNS}
            rows={inactiveRows}
            searchKeys={CONTRACT.searchKeys}
            pageSize={20}
            emptyTitle="Sin faenas cerradas"
            emptyDescription="Ninguna faena cerrada. Al cerrar una, su historial de bodega, prevención y programa se conserva aquí."
            renderMobileCard={renderMobileCard}
            renderRow={renderRow}
          />
        </TabsContent>
      </Tabs>

      <WorksiteForm
        key={editWs?.id ?? "nuevo"}
        open={sheetOpen}
        onClose={closeSheet}
        editWorksite={editWs}
        communes={communes}
      />

      <WorksiteMasterDialog
        key={masterRow?.id ?? "ninguna"}
        worksite={masterRow}
        onClose={() => setMasterId(null)}
      />

      <Dialog open={closing !== null} onOpenChange={(open) => { if (!open) setClosing(null) }}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Cerrar la faena {closing?.name}</DialogTitle>
          </DialogHeader>
          <p className="text-sm text-(--color-text-muted)">
            La faena sale del programa preventivo y sus acciones correctivas y obligaciones
            pendientes se cancelan con este motivo escrito en cada una. Las verificadas y
            cerradas conservan su historial. Una faena cerrada no admite movimientos de
            stock, así que su bodega debe quedar en cero.
          </p>
          {/* `noValidate`: la regla de los 10 caracteres la dice la ayuda y la hace cumplir el botón, no un globo del navegador. */}
          <form action={wsToggleAction} noValidate>
            <input type="hidden" name="id" value={closing?.id ?? ""} />
            <input type="hidden" name="activate" value="false" />
            {canReturnStock && (
              <div className="mb-4">
                <Checkbox
                  name="returnStock"
                  defaultChecked
                  label="Devolver el saldo a Oficina"
                />
                <p className="mt-1 pl-6 text-xs text-(--color-text-muted)">
                  Traslada las existencias que queden a la bodega de Oficina y lo deja
                  escrito en el kardex de ambas.
                </p>
              </div>
            )}
            <Field label="Motivo del cierre" htmlFor="motivo-cierre-faena" required helper="Mínimo 10 caracteres.">
              <Textarea
                id="motivo-cierre-faena"
                name="motivo"
                value={motivo}
                onChange={(event) => setMotivo(event.target.value)}
                rows={3}
                minLength={10}
                maxLength={2000}
                required
                aria-required="true"
                placeholder="Término de contrato, traslado de la operación, etc."
              />
            </Field>
            <DialogFooter>
              <Button type="button" variant="secondary" onClick={() => setClosing(null)}>Cancelar</Button>
              <Button type="submit" variant="destructive" disabled={motivo.trim().length < 10}>
                Cerrar faena
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
    </>
  )
}
