"use client"

import { useWorksiteFilterPresence } from "@/components/layout/header-context"
import * as React from "react"
import Link from "next/link"
import { useRouter } from "next/navigation"
import { ArrowSquareOut, Plus, Trash, UploadSimple, Warning } from "@phosphor-icons/react"
import { MetaBadge, type StateMetaInput } from "@/components/states/state-badge"
import { Button } from "@/components/ui/button"
import { OverflowTrigger } from "@/components/ui/controls-bar"
import { DataTable, type ColumnDef } from "@/components/ui/data-table"
import { DatePicker } from "@/components/ui/date-picker"
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog"
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu"
import { EXPORT_ICON, useXlsxExport } from "@/components/ui/export-button"
import { Field } from "@/components/ui/field"
import { ListingToolbar, type ActiveFilterChip } from "@/components/ui/listing-toolbar"
import { Input } from "@/components/ui/input"
import { ResponsiveDataListCard, ResponsiveDataListField } from "@/components/ui/responsive-data-list"
import { RowActions } from "@/components/ui/row-actions"
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"
import { TableBody, TableCell, TableHead, TableHeader, TableRoot, TableRow, Table } from "@/components/ui/table"
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs"
import { cn, formatDate } from "@/lib/utils"
import { useOperation } from "@/lib/hooks/use-operation"
import { useUrlFilters } from "@/lib/hooks/use-url-filters"
import { EMERGENCY_RESOURCE_STATUS_LABELS, emergencyResourceStatusVariant } from "@/lib/prevention/emergency"
import {
  assignEmergencyResourceAction,
  confirmEmergencyInventoryImportAction,
  createWorksiteResourceAction,
  deleteWorksiteResourceAction,
  exportEmergencyInventoryAction,
  previewEmergencyInventoryImportAction,
} from "./actions"
import { cardSurface } from "@/components/ui/card"

export interface InventoryRow {
  id: string
  worksiteId: string
  worksiteName: string
  assetCode: string | null
  typeId: string | null
  canonicalType: string | null
  agent: string | null
  capacity: number | null
  capacityUnit: string | null
  name: string
  kind: string
  location: string
  serialNumber: string | null
  lastMaintenanceAt: string | null
  nextInspectionAt: string | null
  expiresAt: string | null
  status: string
  planName: string | null
  inspectionCount: number
}

export interface CoveragePointRow {
  id: string
  worksiteId: string
  code: string
  label: string
  pointKind: string
  requiredTypeId: string | null
  vehiclePlate: string | null
  vehicleBrand: string | null
  vehicleCategory: string | null
  assignedResourceId: string | null
  assignedAssetCode: string | null
  assignedResourceName: string | null
  state: "covered" | "uncovered" | "attention" | "incomplete"
  reasons: string[]
}

type PreviewRow = {
  line: number
  decision: "create" | "update" | "unchanged" | "conflict"
  assetCode: string
  plate: string | null
  fixedLocation: string | null
  error: string | null
}

type PreviewResult = {
  headerLine: number | null
  rows: PreviewRow[]
  conflicts: { line: number; message: string }[]
  canConfirm: boolean
  counts: Record<"create" | "update" | "unchanged" | "conflict", number>
  alreadyApplied: boolean
}

type WorksiteOption = { id: string; name: string }

const REQUIRED_MESSAGE = "Completa este campo"

/** Label + variante en un solo mapa (MetaBadge): el color lo decide el estado. */
const COVERAGE_META: Record<CoveragePointRow["state"], StateMetaInput> = {
  covered:
  { label: "Cubierto",   variant: "success" },
  uncovered:  { label: "Brecha",
  variant: "danger"  },
  attention:  { label: "Atención",   variant: "warning" },
  incomplete: { label: "Incompleto", variant: "neutral" },
}

/** La decisión de cada fila de la revisión del archivo, en palabras. */
const DECISION_META: Record<PreviewRow["decision"], StateMetaInput> = {
  create: { label: "Nuevo", variant: "success" },
  update: { label: "Con cambios", variant: "info" },
  unchanged: { label: "Sin cambios", variant: "neutral" },
  conflict: { label: "Conflicto", variant: "danger" },
}

const ASSET_COLUMNS: ColumnDef[] = [
  { key: "assetCode", label: "Activo", sortable: true },
  { key: "location", label: "Faena / ubicación", sortable: true },
  { key: "canonicalType", label: "Especificación", sortable: true },
  { key: "lastMaintenanceAt", label: "Mantención", sortable: true },
  { key: "expiresAt", label: "Vencimiento", sortable: true },
  { key: "status", label: "Estado", sortable: true },
  { key: "", label: "", sortable: false },
]

const POINT_COLUMNS: ColumnDef[] = [
  { key: "label", label: "Punto requerido", sortable: true },
  { key: "assignedAssetCode", label: "Activo asignado", sortable: true },
  { key: "state", label: "Cobertura", sortable: true },
  { key: "", label: "", sortable: false },
]

function MetricButton({ label, value, onClick, tone, active }: { label: string; value: string | number; onClick: () => void; tone?: string; active?: boolean }) {
  return <button type="button" onClick={onClick} aria-pressed={active} className={cn(cardSurface("floating"), "p-4 text-left transition-colors hover:border-slate-300", active && "border-[color:var(--color-primary)]")}>
    <span className="block text-eyebrow">{label}</span>
    <span className={`mt-1 block text-2xl font-semibold tabular-nums ${tone ?? "text-(--color-text)"}`}>{value}</span>
  </button>
}

/**
 * Encabezado de la página: «Nuevo recurso» a la vista y, en «Más acciones», lo
 * que se hace de vez en cuando (importar la planilla, exportar el padrón).
 *
 * La faena de cada diálogo sale preseleccionada sólo si es la de la persona
 * (`defaultWorksiteId`); sin una a la vista queda vacía y hay que elegirla.
 */
export function InventoryPageActions({ worksites, canManage, defaultWorksiteId }: {
  worksites: WorksiteOption[]
  canManage: boolean
  defaultWorksiteId?: string
}) {
  const [newOpen, setNewOpen] = React.useState(false)
  const [importOpen, setImportOpen] = React.useState(false)
  const exporting = useXlsxExport(exportEmergencyInventoryAction)
  if (!canManage) return null
  return <>
    <DropdownMenu>
      <DropdownMenuTrigger asChild><OverflowTrigger /></DropdownMenuTrigger>
      <DropdownMenuContent align="end">
        <DropdownMenuItem className="gap-2" onSelect={() => setImportOpen(true)}>
          <UploadSimple size={15} />Importar inventario
        </DropdownMenuItem>
        <DropdownMenuItem className="gap-2" disabled={exporting.loading} onSelect={() => { void exporting.run() }}>
          <EXPORT_ICON size={15} />Exportar Excel
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
    <Button size="sm" onClick={() => setNewOpen(true)}><Plus size={14} />Nuevo recurso</Button>
    <NewResourceDialog open={newOpen} onOpenChange={setNewOpen} worksites={worksites} defaultWorksiteId={defaultWorksiteId ?? ""} />
    <ImportDialog open={importOpen} onOpenChange={setImportOpen} worksites={worksites} defaultWorksiteId={defaultWorksiteId ?? ""} />
  </>
}

export function InventoryList({ rows, points, worksites, canManage, canService, today }: {
  rows: InventoryRow[]
  points: CoveragePointRow[]
  worksites: WorksiteOption[]
  canManage: boolean
  canService: boolean
  today: string
}) {
  useWorksiteFilterPresence()
  const { getFilter, setFilters, clearFilters } = useUrlFilters()
  const worksite = getFilter("faena") || "all"
  const kind = getFilter("tipo") || "all"
  const view = getFilter("vista") === "puntos" ? "puntos" : "activos"
  const coverageFilter = getFilter("cobertura") || "all"
  // UIUX-70: los dos tiles que cuentan un subconjunto (en mantención, vencen en
  // 30 días) tienen su propio filtro; antes sólo limpiaban el tipo y la tabla
  // seguía mostrando la lista completa.
  const estadoFilter = getFilter("estado") || "all"
  const venceFilter = getFilter("vence") || "all"
  const kinds = React.useMemo(() => [...new Set(rows.map((row) => row.kind))].sort((a, b) => a.localeCompare(b, "es")), [rows])
  const soonLimit = new Date(`${today}T12:00:00`)
  soonLimit.setDate(soonLimit.getDate() + 30)
  const soonLimitText = `${soonLimit.getFullYear()}-${String(soonLimit.getMonth() + 1).padStart(2, "0")}-${String(soonLimit.getDate()).padStart(2, "0")}`
  const isExpiringSoon = (row: InventoryRow) => Boolean(row.expiresAt && row.expiresAt >= today && row.expiresAt <= soonLimitText)
  const visibleAssets = rows.filter((row) =>
    (worksite === "all" || row.worksiteId === worksite)
    && (kind === "all" || row.kind === kind)
    && (estadoFilter !== "needs_maintenance" || row.status === "needs_maintenance")
    && (venceFilter !== "30" || isExpiringSoon(row)),
  )
  const visiblePoints = points.filter((point) => (worksite === "all" || point.worksiteId === worksite) && (coverageFilter === "all" || point.state === coverageFilter || (coverageFilter === "gap" && ["uncovered", "incomplete"].includes(point.state))))
  // Faena y el filtro propio de cada vista (tipo en Activos, cobertura en Puntos) tienen su select a la vista: sus
  // chips no se repiten bajo la barra (`inBar`), pero siguen contando para «Limpiar filtros». Un tipo ajeno a la lista
  // (enlace viejo) deja el select en blanco y conserva el chip.
  const chips: ActiveFilterChip[] = []
  if (worksite !== "all") {
    const name = worksites.find((item) => item.id === worksite)?.name
    if (name) chips.push({ key: "faena", label: "Faena", value: worksite, displayValue: name, inBar: true })
  }
  if (kind !== "all" && view === "activos") chips.push({ key: "tipo", label: "Tipo", value: kind, displayValue: kind, inBar: kinds.includes(kind) })
  if (coverageFilter !== "all" && view === "puntos") chips.push({ key: "cobertura", label: "Cobertura", value: coverageFilter, displayValue: coverageFilter === "gap" ? "Brechas" : COVERAGE_META[coverageFilter as CoveragePointRow["state"]]?.label ?? coverageFilter, inBar: true })
  if (estadoFilter === "needs_maintenance" && view === "activos") chips.push({ key: "estado", label: "Estado", value: estadoFilter, displayValue: "En mantención" })
  if (venceFilter === "30" && view === "activos") chips.push({ key: "vence", label: "Vencimiento", value: venceFilter, displayValue: "Vence en 30 días" })
  const covered = points.filter((point) => point.state === "covered" || point.state === "attention").length
  const gaps = points.filter((point) => point.state === "uncovered" || point.state === "incomplete").length
  const maintenance = rows.filter((row) => row.status === "needs_maintenance").length
  const expiring = rows.filter(isExpiringSoon).length
  // Una sola barra para las dos pestañas; cada una la pinta sobre su tabla, que es la que le da densidad.
  const toolbar = (
    <ListingToolbar activeChips={chips} onRemoveChip={(key) => setFilters({ [key]: null })} onClearAll={() => clearFilters(["vista"])} hasActiveFilters={chips.length > 0}>
      <Select value={worksite} onValueChange={(value) => setFilters({ faena: value === "all" ? null : value })}>
        <SelectTrigger className="w-56" aria-label="Faena"><SelectValue placeholder="Faena" /></SelectTrigger>
        <SelectContent><SelectItem value="all">Todas las faenas</SelectItem>{worksites.map((item) => <SelectItem key={item.id} value={item.id}>{item.name}</SelectItem>)}</SelectContent>
      </Select>
      {view === "activos" ? <Select value={kind} onValueChange={(value) => setFilters({ tipo: value === "all" ? null : value })}>
        <SelectTrigger className="w-52" aria-label="Tipo de recurso"><SelectValue placeholder="Tipo" /></SelectTrigger>
        <SelectContent><SelectItem value="all">Todos los tipos</SelectItem>{kinds.map((item) => <SelectItem key={item} value={item}>{item}</SelectItem>)}</SelectContent>
      </Select> : <Select value={coverageFilter} onValueChange={(value) => setFilters({ cobertura: value === "all" ? null : value })}>
        <SelectTrigger className="w-52" aria-label="Estado de cobertura"><SelectValue placeholder="Cobertura" /></SelectTrigger>
        <SelectContent><SelectItem value="all">Toda la cobertura</SelectItem><SelectItem value="gap">Brechas críticas</SelectItem><SelectItem value="attention">Atención</SelectItem><SelectItem value="covered">Cubiertos</SelectItem></SelectContent>
      </Select>}
    </ListingToolbar>
  )
  return <div className="space-y-4">
    {/* Dos columnas también en el teléfono: apilados a 390 px los cuatro indicadores ocupaban media pantalla. */}
    <div className="grid grid-cols-2 gap-3 xl:grid-cols-4">
      <MetricButton label="Cobertura" value={points.length ? `${covered}/${points.length}` : "Sin puntos"} onClick={() => setFilters({ vista: "puntos", cobertura: null })} />
      <MetricButton label="Brechas críticas" value={gaps} onClick={() => setFilters({ vista: "puntos", cobertura: "gap" })} tone={gaps ? "text-(--color-danger)" : undefined} />
      <MetricButton label="En mantención" value={maintenance} onClick={() => setFilters({ vista: null, tipo: null, estado: "needs_maintenance", vence: null })} active={estadoFilter === "needs_maintenance"} />
      <MetricButton label="Vencen en 30 días" value={expiring} onClick={() => setFilters({ vista: null, tipo: null, estado: null, vence: "30" })} tone={expiring ? "text-(--color-warning-ink)" : undefined} active={venceFilter === "30"} />
    </div>
    <Tabs value={view} onValueChange={(value) => setFilters({ vista: value === "activos" ? null : value, cobertura: null })}>
      <TabsList>
        <TabsTrigger value="activos">Activos{" "}<span className="text-xs text-(--color-text-subtle)">{rows.length}</span></TabsTrigger>
        <TabsTrigger value="puntos">Puntos de cobertura{" "}<span className="text-xs text-(--color-text-subtle)">{points.length}</span></TabsTrigger>
      </TabsList>
      {/* Antes este contenido vivía fuera de `<Tabs>`, condicionado a mano por
          `view === "..."`. El trigger activo ya emitía `aria-controls` hacia un
          panel que nunca existió (axe `aria-valid-attr-value`); envolverlo en
          `TabsContent` real hace exactamente la misma poda —Radix desmonta el
          panel inactivo— pero con el id que el trigger sí referencia. */}
      <TabsContent value="activos"><AssetsTable rows={visibleAssets} canManage={canManage} canService={canService} toolbar={toolbar} /></TabsContent>
      <TabsContent value="puntos"><CoverageTable points={visiblePoints} resources={rows} canService={canService} today={today} toolbar={toolbar} /></TabsContent>
    </Tabs>
  </div>
}

function rechargeHref(row: InventoryRow) {
  return `/solicitudes/nueva?tipo=otro&faena=${encodeURIComponent(row.worksiteId)}&recursoEmergencia=${encodeURIComponent(row.id)}`
}

function specificationOf(row: InventoryRow) {
  return row.agent && row.capacity ? `${row.agent} · ${row.capacity} ${row.capacityUnit ?? ""}`.trim() : "Especificación pendiente"
}

function AssetsTable({ rows, canManage, canService, toolbar }: { rows: InventoryRow[]; canManage: boolean; canService: boolean; toolbar: React.ReactNode }) {
  const router = useRouter()
  const [deleteRow, setDeleteRow] = React.useState<InventoryRow | null>(null)
  const canRecharge = (row: InventoryRow) => canService && row.status !== "out_of_service" && Boolean(row.typeId)
  const rowActions = (row: InventoryRow) => (
    <RowActions
      label={`recurso ${row.assetCode ?? row.name}`}
      actions={[
        { label: "Abrir ficha", icon: <ArrowSquareOut size={15} />, onSelect: () => router.push(`/admin/inventario-faena/${row.id}`) },
        {
          label: row.inspectionCount > 0 ? "Borrar (tiene historial)" : "Borrar",
          icon: <Trash size={15} />,
          tone: "danger",
          hidden: !canManage,
          disabled: row.inspectionCount > 0,
          onSelect: () => setDeleteRow(row),
        },
      ]}
    />
  )
  return <>
    <DataTable
      toolbar={toolbar}
      caption="Activos de emergencia"
      columns={ASSET_COLUMNS}
      rows={rows}
      searchKeys={["assetCode", "name", "kind", "location", "worksiteName", "canonicalType", "serialNumber"]}
      pageSize={25}
      emptyTitle="No hay activos con estos filtros"
      emptyDescription="Ajusta los filtros o importa el inventario desde un Excel en «Más acciones»."
      renderMobileCard={(row) => (
        <ResponsiveDataListCard
          key={row.id}
          headingLevel={2}
          title={<Link href={`/admin/inventario-faena/${row.id}`}>{row.assetCode ?? row.name}</Link>}
          description={row.assetCode ? row.name : <span className="text-[var(--color-text-subtle)]">Por clasificar</span>}
          status={<MetaBadge meta={{ label: EMERGENCY_RESOURCE_STATUS_LABELS[row.status] ?? row.status, variant: emergencyResourceStatusVariant(row.status) }} />}
          actions={<>
            {canRecharge(row) && <Button asChild size="sm" variant="secondary"><Link href={rechargeHref(row)}>Solicitar recarga</Link></Button>}
            {rowActions(row)}
          </>}
        >
          <ResponsiveDataListField label="Faena">{row.worksiteName} · {row.location}</ResponsiveDataListField>
          <ResponsiveDataListField label="Vencimiento"><span className="tabular-nums">{row.expiresAt ? formatDate(row.expiresAt) : "—"}</span></ResponsiveDataListField>
        </ResponsiveDataListCard>
      )}
      renderRow={(row) => <TableRow key={row.id}>
        <TableCell>
          <Link href={`/admin/inventario-faena/${row.id}`} className="font-semibold text-(--color-primary) hover:underline">{row.assetCode ?? row.name}</Link>
          <span className="block text-xs text-text-subtle">{row.assetCode ? row.name : "Por clasificar"}</span>
        </TableCell>
        <TableCell className="text-sm"><span className="block">{row.worksiteName}</span><span className="text-xs text-text-subtle">{row.location}</span></TableCell>
        <TableCell className="text-sm">{row.canonicalType ?? row.kind}<span className="block text-xs text-text-subtle">{specificationOf(row)}</span></TableCell>
        <TableCell className="whitespace-nowrap text-sm tabular-nums">{row.lastMaintenanceAt ? formatDate(row.lastMaintenanceAt) : "—"}</TableCell>
        <TableCell className="whitespace-nowrap text-sm tabular-nums">{row.expiresAt ? formatDate(row.expiresAt) : "—"}</TableCell>
        <TableCell><MetaBadge meta={{ label: EMERGENCY_RESOURCE_STATUS_LABELS[row.status] ?? row.status, variant: emergencyResourceStatusVariant(row.status) }} /></TableCell>
        <TableCell><div className="flex items-center justify-end gap-1">
          {canRecharge(row) && <Button asChild size="sm" variant="secondary"><Link href={rechargeHref(row)}>Solicitar recarga</Link></Button>}
          {rowActions(row)}
        </div></TableCell>
      </TableRow>}
    />
    {deleteRow && <DeleteResourceDialog key={deleteRow.id} row={deleteRow} open onOpenChange={(next) => { if (!next) setDeleteRow(null) }} />}
  </>
}

function pointDestination(point: CoveragePointRow) {
  return point.pointKind === "vehicle" ? [point.vehiclePlate, point.vehicleBrand, point.vehicleCategory].filter(Boolean).join(" · ") : ""
}

function CoverageTable({ points, resources, canService, today, toolbar }: { points: CoveragePointRow[]; resources: InventoryRow[]; canService: boolean; today: string; toolbar: React.ReactNode }) {
  const [assignPoint, setAssignPoint] = React.useState<CoveragePointRow | null>(null)
  // Una brecha se dice una vez: el estado y, sólo cuando hay un activo asignado, por qué no cubre. Sin activo, la
  // columna «Activo asignado» ya dice «Sin activo» y repetirlo en la razón era la tercera vez.
  const reasonOf = (point: CoveragePointRow) => point.assignedResourceId ? point.reasons.join(" · ") : ""
  const assignAction = (point: CoveragePointRow) => canService
    ? <Button size="sm" variant={point.assignedResourceId ? "ghost" : "secondary"} onClick={() => setAssignPoint(point)}>{point.assignedResourceId ? "Reasignar" : "Asignar activo"}</Button>
    : null
  const assigned = (point: CoveragePointRow) => point.assignedResourceId
    ? <Link href={`/admin/inventario-faena/${point.assignedResourceId}`} className="text-(--color-primary) hover:underline">{point.assignedAssetCode ?? point.assignedResourceName}</Link>
    : <span className="text-(--color-danger-ink)">Sin activo</span>
  return <>
    <DataTable
      toolbar={toolbar}
      caption="Puntos de cobertura"
      columns={POINT_COLUMNS}
      rows={points}
      searchKeys={["label", "code", "vehiclePlate", "assignedAssetCode", "assignedResourceName"]}
      pageSize={25}
      emptyTitle="No hay puntos con estos filtros"
      emptyDescription="Importa el Excel del inventario para crear los puntos obligatorios y sus asignaciones."
      renderMobileCard={(point) => (
        <ResponsiveDataListCard
          key={point.id}
          headingLevel={2}
          title={point.label}
          description={[point.code, pointDestination(point)].filter(Boolean).join(" · ")}
          status={<MetaBadge meta={COVERAGE_META[point.state]} />}
          actions={assignAction(point)}
        >
          <ResponsiveDataListField label="Activo asignado">{assigned(point)}</ResponsiveDataListField>
          {reasonOf(point) && <ResponsiveDataListField label="Detalle">{reasonOf(point)}</ResponsiveDataListField>}
        </ResponsiveDataListCard>
      )}
      renderRow={(point) => <TableRow key={point.id}>
        <TableCell>
          <span className="font-medium">{point.label}</span>
          <span className="block text-xs text-text-subtle">{[point.code, pointDestination(point)].filter(Boolean).join(" · ")}</span>
        </TableCell>
        <TableCell className="text-sm">{assigned(point)}</TableCell>
        <TableCell>
          <MetaBadge meta={COVERAGE_META[point.state]} />
          {reasonOf(point) && <span className="mt-1 block max-w-64 text-xs text-text-subtle">{reasonOf(point)}</span>}
        </TableCell>
        <TableCell className="text-right">{assignAction(point)}</TableCell>
      </TableRow>}
    />
    {assignPoint && <AssignResourceDialog key={assignPoint.id} point={assignPoint} resources={resources} today={today} open onOpenChange={(next) => { if (!next) setAssignPoint(null) }} />}
  </>
}

function AssignResourceDialog({ point, resources, today, open, onOpenChange }: {
  point: CoveragePointRow
  resources: InventoryRow[]
  today: string
  open: boolean
  onOpenChange: (open: boolean) => void
}) {
  const [resourceId, setResourceId] = React.useState("")
  const [clientErrors, setClientErrors] = React.useState<Record<string, string>>({})
  const operation = useOperation()
  const fieldError = (name: string) => clientErrors[name] ?? operation.fieldError(name)
  const available = resources.filter((resource) => resource.worksiteId === point.worksiteId && resource.typeId === point.requiredTypeId && resource.status === "operational" && Boolean(resource.expiresAt && resource.expiresAt >= today))
  return <Dialog open={open} onOpenChange={onOpenChange}>
    <DialogContent><form noValidate className="space-y-4" onSubmit={(event) => {
      event.preventDefault()
      const reason = String(new FormData(event.currentTarget).get("reason") ?? "").trim()
      const errors: Record<string, string> = {}
      if (!resourceId) errors.resourceId = "Selecciona un activo"
      if (!reason) errors.reason = REQUIRED_MESSAGE
      setClientErrors(errors)
      if (Object.keys(errors).length > 0) return
      operation.run(() => assignEmergencyResourceAction({ pointId: point.id, resourceId, reason }), () => onOpenChange(false))
    }}>
      <DialogHeader>
        <DialogTitle>{point.assignedResourceId ? "Reasignar activo" : "Asignar activo"}</DialogTitle>
        <DialogDescription>{point.label}. Se conserva la vigencia histórica y el activo tiene que ser compatible con el punto.</DialogDescription>
      </DialogHeader>
      <Field label="Activo operativo compatible" htmlFor="assign-resource" required error={fieldError("resourceId")}>
        <Select value={resourceId} onValueChange={setResourceId}>
          <SelectTrigger id="assign-resource" error={!!fieldError("resourceId")}><SelectValue placeholder="Selecciona un activo" /></SelectTrigger>
          <SelectContent>{available.map((resource) => <SelectItem key={resource.id} value={resource.id}>{resource.assetCode ?? resource.name} · {resource.location}</SelectItem>)}</SelectContent>
        </Select>
      </Field>
      <Field label="Motivo" htmlFor="assign-reason" required error={fieldError("reason")}>
        <Input id="assign-reason" name="reason" required maxLength={300} placeholder="Reemplazo por recarga, traslado…" error={!!fieldError("reason")} />
      </Field>
      {available.length === 0 && <p className="text-sm text-(--color-warning-ink)">No hay activos operativos, vigentes y compatibles en esta faena.</p>}
      {operation.message && <p role="status" className="text-sm text-(--color-danger)">{operation.message}</p>}
      <DialogFooter>
        <Button type="button" variant="secondary" onClick={() => onOpenChange(false)}>Cancelar</Button>
        <Button type="submit" disabled={operation.pending}>{point.assignedResourceId ? "Reasignar activo" : "Asignar activo"}</Button>
      </DialogFooter>
    </form></DialogContent>
  </Dialog>
}

function WorksiteSelect({ id, value, onChange, worksites, error }: {
  id: string
  value: string
  onChange: (value: string) => void
  worksites: WorksiteOption[]
  error?: boolean
}) {
  return <Select value={value} onValueChange={onChange}>
    <SelectTrigger id={id} error={error}><SelectValue placeholder="Selecciona una faena" /></SelectTrigger>
    <SelectContent>{worksites.map((item) => <SelectItem key={item.id} value={item.id}>{item.name}</SelectItem>)}</SelectContent>
  </Select>
}

function NewResourceDialog({ open, onOpenChange, worksites, defaultWorksiteId }: {
  open: boolean
  onOpenChange: (open: boolean) => void
  worksites: WorksiteOption[]
  defaultWorksiteId: string
}) {
  const [worksiteId, setWorksiteId] = React.useState(defaultWorksiteId)
  const [clientErrors, setClientErrors] = React.useState<Record<string, string>>({})
  const operation = useOperation()
  const fieldError = (name: string) => clientErrors[name] ?? operation.fieldError(name)
  return <Dialog open={open} onOpenChange={(next) => {
    onOpenChange(next)
    if (next) { setWorksiteId(defaultWorksiteId); setClientErrors({}) }
  }}>
    <DialogContent><form noValidate className="space-y-4" onSubmit={(event) => {
      event.preventDefault()
      const form = new FormData(event.currentTarget)
      const text = (key: string) => String(form.get(key) ?? "").trim() || null
      // Todos los errores a la vez, cada uno en su campo.
      const errors: Record<string, string> = {}
      if (!worksiteId) errors.worksiteId = "Selecciona una faena"
      if (!text("name")) errors.name = REQUIRED_MESSAGE
      if (!text("kind")) errors.kind = REQUIRED_MESSAGE
      if (!text("location")) errors.location = REQUIRED_MESSAGE
      setClientErrors(errors)
      if (Object.keys(errors).length > 0) return
      operation.run(() => createWorksiteResourceAction({ worksiteId, name: text("name"), kind: text("kind"), location: text("location"), serialNumber: text("serialNumber"), nextInspectionAt: text("nextInspectionAt"), expiresAt: text("expiresAt") }), () => onOpenChange(false))
    }}>
      <DialogHeader>
        <DialogTitle>Nuevo recurso</DialogTitle>
        <DialogDescription>Alta manual de un recurso instalado en la faena. Sin especificación técnica queda por clasificar.</DialogDescription>
      </DialogHeader>
      <Field label="Faena" htmlFor="new-resource-worksite" required error={fieldError("worksiteId")}>
        <WorksiteSelect id="new-resource-worksite" value={worksiteId} onChange={setWorksiteId} worksites={worksites} error={!!fieldError("worksiteId")} />
      </Field>
      <Field label="Nombre" htmlFor="new-resource-name" required error={fieldError("name")}>
        <Input id="new-resource-name" name="name" required maxLength={200} error={!!fieldError("name")} />
      </Field>
      <div className="grid gap-3 md:grid-cols-2">
        <Field label="Tipo de recurso" htmlFor="new-resource-kind" required hint="Ej: extintor, botiquín, kit antiderrame" error={fieldError("kind")}>
          <Input id="new-resource-kind" name="kind" required maxLength={120} error={!!fieldError("kind")} />
        </Field>
        <Field label="Ubicación" htmlFor="new-resource-location" required error={fieldError("location")}>
          <Input id="new-resource-location" name="location" required maxLength={300} error={!!fieldError("location")} />
        </Field>
      </div>
      <Field label="N° de serie" htmlFor="new-resource-serial"><Input id="new-resource-serial" name="serialNumber" maxLength={120} /></Field>
      {/* Dos fechas por fila: a tres, el selector quedaba en 150 px y cortaba «Seleccionar fecha». */}
      <div className="grid gap-3 sm:grid-cols-2">
        <Field label="Próxima inspección" htmlFor="new-resource-inspection"><DatePicker id="new-resource-inspection" name="nextInspectionAt" /></Field>
        <Field label="Vencimiento" htmlFor="new-resource-expires" hint="Del agente o del contenido del recurso"><DatePicker id="new-resource-expires" name="expiresAt" /></Field>
      </div>
      {operation.message && <p role="status" className="text-sm text-(--color-danger)">{operation.message}</p>}
      <DialogFooter>
        <Button type="button" variant="secondary" onClick={() => onOpenChange(false)}>Cancelar</Button>
        <Button type="submit" disabled={operation.pending}>Crear recurso</Button>
      </DialogFooter>
    </form></DialogContent>
  </Dialog>
}

function ImportDialog({ open, onOpenChange, worksites, defaultWorksiteId }: {
  open: boolean
  onOpenChange: (open: boolean) => void
  worksites: WorksiteOption[]
  defaultWorksiteId: string
}) {
  const [worksiteId, setWorksiteId] = React.useState(defaultWorksiteId)
  const [file, setFile] = React.useState<File | null>(null)
  const [preview, setPreview] = React.useState<PreviewResult | null>(null)
  const [clientErrors, setClientErrors] = React.useState<Record<string, string>>({})
  const operation = useOperation()
  const fieldError = (name: string) => clientErrors[name]
  function formData() { const form = new FormData(); form.set("worksiteId", worksiteId); if (file) form.set("file", file); return form }
  function review() {
    const errors: Record<string, string> = {}
    if (!worksiteId) errors.worksiteId = "Selecciona una faena"
    if (!file) errors.file = "Selecciona el archivo Excel"
    setClientErrors(errors)
    if (Object.keys(errors).length > 0) return
    operation.run(() => previewEmergencyInventoryImportAction(formData()), (state) => setPreview(state.data as unknown as PreviewResult))
  }
  return <Dialog open={open} onOpenChange={(next) => {
    onOpenChange(next)
    if (next) { setWorksiteId(defaultWorksiteId) }
    else { setPreview(null); setFile(null); setClientErrors({}) }
  }}>
    <DialogContent className="sm:max-w-2xl">
      <DialogHeader>
        <DialogTitle>Importar inventario</DialogTitle>
        <DialogDescription>Sube el Excel del inventario de la faena. Antes de aplicar nada se compara con la flota y con el inventario actual: verás qué se crea, qué cambia y qué choca. El mismo archivo no se puede aplicar dos veces a una faena.</DialogDescription>
      </DialogHeader>
      <div className="grid gap-3 sm:grid-cols-2">
        <Field label="Faena" htmlFor="import-worksite" required error={fieldError("worksiteId")}>
          <WorksiteSelect id="import-worksite" value={worksiteId} onChange={(value) => { setWorksiteId(value); setPreview(null) }} worksites={worksites} error={!!fieldError("worksiteId")} />
        </Field>
        <Field label="Planilla Excel" htmlFor="import-file" required hint=".xlsx, hasta 6 MB" error={fieldError("file")}>
          <Input id="import-file" type="file" accept=".xlsx,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" error={!!fieldError("file")} onChange={(event) => { setFile(event.target.files?.[0] ?? null); setPreview(null) }} />
        </Field>
      </div>
      {preview && <div className="mt-4 space-y-3">
        <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">{(["create", "update", "unchanged", "conflict"] as const).map((key) => <div key={key} className="rounded-lg border border-(--color-border) bg-(--color-surface-2) p-3"><span className="block text-xs text-text-subtle">{{ create: "Altas", update: "Actualizaciones", unchanged: "Sin cambios", conflict: "Conflictos" }[key]}</span><strong className="text-lg tabular-nums">{preview.counts[key]}</strong></div>)}</div>
        {preview.alreadyApplied && <p className="rounded-lg border border-(--color-warning-line) bg-(--color-warning-tint) p-3 text-sm text-(--color-warning-ink)">Este mismo archivo ya fue aplicado a la faena.</p>}
        {preview.conflicts.length > 0 && <div className="rounded-lg border border-(--color-danger-line) bg-(--color-danger-tint) p-3"><p className="flex items-center gap-2 text-sm font-semibold text-(--color-danger-ink)"><Warning size={16} />Conflictos que impiden confirmar</p><ul className="mt-2 space-y-1 text-xs text-(--color-danger-ink)">{preview.conflicts.map((item) => <li key={`${item.line}-${item.message}`}>Fila {item.line}: {item.message}</li>)}</ul><p className="mt-2 text-xs text-(--color-danger-ink)">Corrige la patente en Flota o en el Excel y vuelve a revisar el archivo.</p></div>}
        <div className="max-h-64 overflow-auto rounded-lg border border-(--color-border)"><TableRoot framed={false}><Table><TableHeader><TableRow><TableHead>Fila</TableHead><TableHead>Activo</TableHead><TableHead>Ubicación</TableHead><TableHead>Resultado</TableHead></TableRow></TableHeader><TableBody>{preview.rows.map((row) => <TableRow key={row.line}><TableCell>{row.line}</TableCell><TableCell>{row.assetCode}</TableCell><TableCell>{row.plate ?? row.fixedLocation ?? "—"}</TableCell><TableCell><MetaBadge meta={DECISION_META[row.decision]} />{row.error && <span className="block text-xs text-(--color-danger)">{row.error}</span>}</TableCell></TableRow>)}</TableBody></Table></TableRoot></div>
      </div>}
      {operation.message && <p role="status" className="mt-3 text-sm text-(--color-danger)">{operation.message}</p>}
      <DialogFooter>
        <Button type="button" variant="secondary" onClick={() => onOpenChange(false)}>Cancelar</Button>
        {!preview
          ? <Button type="button" disabled={operation.pending} onClick={review}>Revisar archivo</Button>
          : <>
            <Button type="button" variant="secondary" onClick={() => setPreview(null)}>Cambiar archivo</Button>
            <Button type="button" disabled={operation.pending || !preview.canConfirm || preview.alreadyApplied} onClick={() => operation.run(() => confirmEmergencyInventoryImportAction(formData()), () => { onOpenChange(false); setPreview(null); setFile(null) })}>Confirmar importación</Button>
          </>}
      </DialogFooter>
    </DialogContent>
  </Dialog>
}

function DeleteResourceDialog({ row, open, onOpenChange }: { row: InventoryRow; open: boolean; onOpenChange: (open: boolean) => void }) {
  const operation = useOperation()
  return <Dialog open={open} onOpenChange={onOpenChange}>
    <DialogContent>
      <form className="space-y-4" onSubmit={(event) => { event.preventDefault(); operation.run(() => deleteWorksiteResourceAction({ resourceId: row.id }), () => onOpenChange(false)) }}>
        <DialogHeader>
          <DialogTitle>Borrar recurso</DialogTitle>
          <DialogDescription>{row.assetCode ?? row.name} · {row.location}. Sólo se permite para una ficha sin inspecciones ni evidencia histórica.</DialogDescription>
        </DialogHeader>
        {operation.message && <p role="status" className="text-sm text-(--color-danger)">{operation.message}</p>}
        <DialogFooter>
          <Button type="button" variant="secondary" onClick={() => onOpenChange(false)}>Cancelar</Button>
          <Button type="submit" variant="destructive" disabled={operation.pending}>Borrar recurso</Button>
        </DialogFooter>
      </form>
    </DialogContent>
  </Dialog>
}
