"use client"

import {useCallback, useEffect, useMemo, useState} from "react"
import { useFormAction } from "@/lib/hooks/use-form-action"
import { useRouter } from "next/navigation"
import { CheckCircle, WarningCircle, XCircle, CaretDown, CaretUp, Info } from "@phosphor-icons/react"
import { MetaBadge } from "@/components/states/state-badge"
import { Button } from "@/components/ui/button"
import { ListingToolbar } from "@/components/ui/listing-toolbar"
import { ListingViews } from "@/components/ui/listing-views"
import { DataTable, type ColumnDef } from "@/components/ui/data-table"
import { ResponsiveDataListCard, ResponsiveDataListField } from "@/components/ui/responsive-data-list"
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"
import { ColorCell } from "./color-cell"
import { cancelEppImportBatchAction, confirmEppImportBatchAction, reviewEppImportRowAction } from "../../actions"
import { INITIAL_STATE } from "@/lib/form-state"
import { toast } from "@/lib/toast"
import { VALID_UNITS, EPP_TYPES, RULE_LABELS, sizeFamilyForEppType, type NormalizedEppRow, type EppAttribute } from "@/lib/services/epp-import.types"
import { SIZE_FAMILIES } from "@/lib/products/size-catalog"
import { TableRow } from "@/components/ui/table"

type ReviewRow = {
  id: string; rowNumber: number; originalJson: string; normalizedJson: string; severity: string; decision: string; targetProductId: string | null; reviewReason: string | null
  corrections: Array<{ id: string; field: string; originalValue: string | null; proposedValue: string | null; ruleId: string; confidence: number; disposition: string }>
  matches: Array<{ id: string; productId: string; score: number; reasonsJson: string; productName: string; productSku: string }>
}

type EditableNormalized = {
  name: string
  unitOfMeasure: string
  eppType: string | null
  supplierName: string | null
  price: number | null
  color: string | null
  talla: string | null
  material: string | null
  brand: string | null
  model: string | null
}

function toEditable(normalized: NormalizedEppRow): EditableNormalized {
  const findAttr = (prefix: string) => {
    const attr = normalized.attributes.find((a) => a.name.startsWith(prefix))
    if (!attr) return null
    // If multi-value, return as comma-separated so buildMultiValueAttr can detect it
    if (attr.values && attr.values.length > 1) return attr.values.join(", ")
    return attr.value
  }
  return {
    name: normalized.name,
    unitOfMeasure: normalized.unitOfMeasure,
    eppType: normalized.eppType,
    supplierName: normalized.supplierName,
    price: normalized.price,
    color: findAttr("Color"),
    talla: findAttr("Talla"),
    material: normalized.material,
    brand: normalized.brand,
    model: normalized.model,
  }
}

function buildMultiValueAttr(name: string, rawValue: string): EppAttribute {
  if (rawValue.includes(",")) {
    const values = rawValue.split(",").map((s) => s.trim()).filter(Boolean)
    return { name, value: values.join(", "), values }
  }
  return { name, value: rawValue }
}

/**
 * Nombre del atributo de talla y su familia para el tipo de EPP editado, con
 * las mismas reglas puras que usa `resolveSizeAttribute` en el servidor
 * (`sizeFamilyForEppType` + `SIZE_FAMILIES`). Sustituye la heurística
 * `/^\d{2}$/ ? "Talla calzado" : "Talla"` que este componente todavía usaba:
 * el servidor vuelve a normalizar la fila al guardar, así que esa heurística
 * sólo afectaba la vista previa, pero dejaba viva la misma adivinanza que el
 * resto de la rama eliminó.
 */
function sizeAttrNameAndFamily(eppType: string | null): { name: string; sizeFamily: string | null } {
  const family = sizeFamilyForEppType(eppType)
  const definition = family ? SIZE_FAMILIES.find((option) => option.family === family) : undefined
  return definition ? { name: definition.attributeName, sizeFamily: definition.family } : { name: "Talla", sizeFamily: null }
}

function toNormalizedJson(edit: EditableNormalized, original: NormalizedEppRow): string {
  // Build talla attribute: detect semicolons for multi-talla
  let tallaAttr: EppAttribute | null = null
  if (edit.talla) {
    const { name: tallaName, sizeFamily } = sizeAttrNameAndFamily(edit.eppType)
    tallaAttr = { ...buildMultiValueAttr(tallaName, edit.talla), sizeFamily }
  }

  const attributes: EppAttribute[] = [
    ...(edit.color ? [buildMultiValueAttr("Color", edit.color)] : []),
    ...(tallaAttr ? [tallaAttr] : []),
    ...(edit.material ? [{ name: "Material", value: edit.material }] : []),
  ]

  const normalized: NormalizedEppRow = {
    ...original,
    name: edit.name,
    unitOfMeasure: edit.unitOfMeasure,
    eppType: edit.eppType,
    supplierName: edit.supplierName,
    price: edit.price,
    attributes,
    material: edit.material,
    brand: edit.brand,
    model: edit.model,
  }
  return JSON.stringify(normalized)
}

function getBlockingFields(normalized: NormalizedEppRow): string[] {
  const fields: string[] = []
  for (const issue of normalized.issues) {
    if (issue.severity !== "blocking") continue
    if (issue.message.includes("unidad")) fields.push("unitOfMeasure")
    if (issue.message.includes("tipo de EPP")) fields.push("eppType")
    if (issue.message.includes("color")) fields.push("color")
    if (issue.message.includes("nombre queda vac")) fields.push("name")
    if (issue.message.includes("precio")) fields.push("price")
  }
  return [...new Set(fields)]
}

function ruleLabel(ruleId: string): string {
  return RULE_LABELS[ruleId] ?? ruleId
}

const FIELD_LABELS: Record<string, string> = {
  name: "Nombre", unitOfMeasure: "Unidad", eppType: "Tipo EPP", color: "Color", talla: "Talla",
  supplierName: "Proveedor", price: "Precio", material: "Material", brand: "Marca", model: "Modelo",
  categoryName: "Categoria", attributes: "Atributos", size: "Talla", sizeFamily: "Familia de talla",
}

function effectiveDecision(row: ReviewRow, localDecisions: Record<string, string>): string {
  return localDecisions[row.id] ?? row.decision
}

const REVIEW_COLUMNS: ColumnDef[] = [
  { key: "rowNumber", label: "N°", sortable: false, width: "w-12" },
  { key: "name", label: "Nombre", sortable: false },
  { key: "unit", label: "Unidad", sortable: false },
  { key: "eppType", label: "Tipo EPP", sortable: false },
  { key: "colorSize", label: "Color / talla", sortable: false },
  { key: "supplier", label: "Proveedor", sortable: false },
  { key: "price", label: "Precio", sortable: false },
  { key: "status", label: "Estado", sortable: false },
  { key: "decision", label: "Decisión", sortable: false },
  { key: "", label: "", sortable: false, width: "w-10" },
]

type ReviewTableRow = ReviewRow & { searchText: string }

type ReviewFilter = "all" | "blocking" | "review" | "ready"

export function rowMatchesFilter(decision: string, filter: ReviewFilter): boolean {
  if (filter === "blocking") return decision === "blocked"
  if (filter === "review") return decision === "pending"
  if (filter === "ready") return decision === "create"
  return true
}

export function EppImportReview({ batch }: { batch: { id: string; status: string; fileName: string; rows: ReviewRow[] } }) {
  const router = useRouter()
  const [filter, setFilter] = useState<ReviewFilter>("all")
  const [localDecisions, setLocalDecisions] = useState<Record<string, string>>({})
  const [confirmState, confirmAction] = useFormAction(confirmEppImportBatchAction, { initialState: INITIAL_STATE })
  const [cancelState, cancelAction] = useFormAction(cancelEppImportBatchAction, { initialState: INITIAL_STATE })

  const [edits, setEdits] = useState<Record<string, EditableNormalized>>(() => {
    const initial: Record<string, EditableNormalized> = {}
    for (const row of batch.rows) {
      try {
        const normalized = JSON.parse(row.normalizedJson) as NormalizedEppRow
        initial[row.id] = toEditable(normalized)
      } catch { /* skip */ }
    }
    return initial
  })
  const [expandedRows, setExpandedRows] = useState<Set<string>>(new Set())

  // Compute counters using local decisions that override batch decisions
  const blocked = useMemo(() => {
    return batch.rows.filter((row) => effectiveDecision(row, localDecisions) === "blocked").length
  }, [batch.rows, localDecisions])
  const pending = useMemo(() => {
    return batch.rows.filter((row) => effectiveDecision(row, localDecisions) === "pending").length
  }, [batch.rows, localDecisions])

  const ready = useMemo(() => {
    return batch.rows.filter((row) => effectiveDecision(row, localDecisions) === "create").length
  }, [batch.rows, localDecisions])
  const filterCounts = { all: batch.rows.length, blocking: blocked, review: pending, ready }

  const visibleRows = useMemo<ReviewTableRow[]>(() => {
    return batch.rows
      .filter((row) => rowMatchesFilter(effectiveDecision(row, localDecisions), filter))
      .map((row) => ({ ...row, searchText: `${row.rowNumber} ${edits[row.id]?.name ?? ""} ${edits[row.id]?.supplierName ?? ""}` }))
  }, [batch.rows, filter, localDecisions, edits])

  const fieldsToFix = useMemo(() => {
    let count = 0
    for (const row of visibleRows) {
      try {
        const normalized = JSON.parse(row.normalizedJson) as NormalizedEppRow
        count += getBlockingFields(normalized).length
      } catch { /* skip */ }
    }
    return count
  }, [visibleRows])

  useEffect(() => {
    if (!confirmState.message) return
    if (confirmState.ok) { toast.success(confirmState.message); router.push("/admin/productos") }
    else toast.error(confirmState.message)
  }, [confirmState, router])

  useEffect(() => {
    if (!cancelState.message) return
    if (cancelState.ok) { toast.success(cancelState.message); router.push("/admin/productos") }
    else toast.error(cancelState.message)
  }, [cancelState, router])

  // Devuelve si la fila sigue a la vista con el filtro actual: si sale de la lista, su check no se vería.
  const handleDecisionSaved = useCallback((rowId: string, newDecision: string) => {
    setLocalDecisions((prev) => ({ ...prev, [rowId]: newDecision }))
    return rowMatchesFilter(newDecision, filter)
  }, [filter])

  const toggleExpand = (rowId: string) => {
    setExpandedRows((prev) => {
      const next = new Set(prev)
      if (next.has(rowId)) next.delete(rowId)
      else next.add(rowId)
      return next
    })
  }

  const updateEdit = (rowId: string, field: keyof EditableNormalized, value: string | null) => {
    setEdits((prev) => {
      const current = prev[rowId]
      if (!current) return prev
      const finalValue = field === "price" ? (value ? Number(value) : null) : (value === "" ? null : value)
      const updated: EditableNormalized = { ...current, [field]: finalValue } as EditableNormalized
      return { ...prev, [rowId]: updated }
    })
  }

  /** Una fila de la revisión: la misma lógica en la tabla (escritorio) y en la tarjeta (teléfono). */
  const renderDecision = (row: ReviewTableRow, layout: "row" | "card") => {
    const edit = edits[row.id]
    if (!edit) return null
    let normalized: NormalizedEppRow
    try { normalized = JSON.parse(row.normalizedJson) as NormalizedEppRow } catch { return null }
    const blockingFields = getBlockingFields(normalized)
    const isBlocked = blockingFields.length > 0
    const hasMatches = row.matches.length > 0
    const isExpanded = expandedRows.has(row.id)
    const recommendedAction = isBlocked ? null : hasMatches ? "update" : "create"

    return (
      <DecisionRow
        key={`${layout}-${row.id}`}
        layout={layout}
        batchId={batch.id}
        row={row}
        edit={edit}
        normalized={normalized}
        blockingFields={blockingFields}
        isBlocked={isBlocked}
        hasMatches={hasMatches}
        isExpanded={isExpanded}
        recommendedAction={recommendedAction}
        onDecisionSaved={handleDecisionSaved}
        onToggleExpand={() => toggleExpand(row.id)}
        onUpdate={(field, value) => updateEdit(row.id, field, value)}
      />
    )
  }

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-(--radius-lg) border border-(--color-border) bg-(--color-surface-2) p-4">
        <div>
          <p className="text-sm font-medium text-(--color-text)">{batch.fileName}</p>
          <p className="mt-1 text-xs text-(--color-text-muted)">
            {fieldsToFix > 0
              ? `Corrige ${fieldsToFix} campo${fieldsToFix !== 1 ? "s" : ""} para continuar`
              : blocked > 0 || pending > 0
                ? "Resuelve las filas pendientes antes de confirmar"
                : "El catálogo se actualizará en una sola transacción al confirmar"}
          </p>
        </div>
        <div className="flex gap-2">
          <MetaBadge meta={{ label: `${blocked} bloqueantes`, variant: blocked ? "danger" : "success" }} />
          <MetaBadge meta={{ label: `${pending} por resolver`, variant: pending ? "warning" : "success" }} />
        </div>
      </div>

      <DataTable
        toolbar={
          <ListingToolbar
            views={
              <ListingViews
                ariaLabel="Filtrar filas de la importación"
                onSelect={(key) => setFilter(key as ReviewFilter)}
                views={([["all", "Todas"], ["blocking", "Bloqueantes"], ["review", "Por revisar"], ["ready", "Listas"]] as const).map(([value, label]) => ({
                  key: value, label, count: filterCounts[value], active: filter === value,
                }))}
              />
            }
          />
        }
        caption="Revisión de filas de importación de productos EPP"
        columns={REVIEW_COLUMNS}
        rows={visibleRows}
        searchKeys={["searchText"]}
        tableClassName="text-xs"
        hideDensityToggle
        pageSize={50}
        emptyTitle="Ninguna fila con este filtro"
        emptyDescription="Cambia el filtro para ver las demás filas de la importación."
        renderMobileCard={(row) => renderDecision(row, "card")}
        renderRow={(row) => renderDecision(row, "row")}
      />

      <div className="sticky bottom-3 flex items-center justify-between gap-3 rounded-(--radius-lg) border border-(--color-border) bg-(--color-surface) p-3 shadow-(--shadow-card)">
        <div className="flex items-center gap-3">
          <p className="text-sm text-(--color-text-muted)">{blocked || pending ? "Resuelve o descarta las filas pendientes antes de confirmar." : "El catálogo se actualizará en una sola transacción."}</p>
          {batch.status === "review" && (
            <form action={cancelAction}>
              <input type="hidden" name="batchId" value={batch.id} />
              <Button type="submit" variant="ghost" size="sm" className="text-(--color-danger)">Cancelar importación</Button>
            </form>
          )}
        </div>
        <form action={confirmAction}>
          <input type="hidden" name="batchId" value={batch.id} />
          {/* La validación real del estado se hace en el servidor (confirmEppImportBatch), el cliente solo chequea filas pendientes */}
          <Button type="submit" disabled={Boolean(blocked || pending)}>Confirmar importación</Button>
        </form>
      </div>
    </div>
  )
}

function DecisionRow({
  layout, batchId, row, edit, normalized, blockingFields, isBlocked, hasMatches, isExpanded, recommendedAction, onDecisionSaved, onToggleExpand, onUpdate,
}: {
  layout: "row" | "card"
  batchId: string
  row: ReviewRow
  edit: EditableNormalized
  normalized: NormalizedEppRow
  blockingFields: string[]
  isBlocked: boolean
  hasMatches: boolean
  isExpanded: boolean
  recommendedAction: "create" | "update" | null
  /** Devuelve `false` si la fila deja de verse con el filtro actual. */
  onDecisionSaved: (rowId: string, newDecision: string) => boolean
  onToggleExpand: () => void
  onUpdate: (field: keyof EditableNormalized, value: string | null) => void
}) {
  const [state, action, , , justSucceeded] = useFormAction(reviewEppImportRowAction, { initialState: INITIAL_STATE })
  const [localDecision, setLocalDecision] = useState<string>(row.decision === "blocked" || row.decision === "pending" ? (recommendedAction ?? "skip") : row.decision)

  useEffect(() => {
    if (!state.message) return
    // El éxito lo dice el check del botón «Guardar» de la fila: la persona sigue revisando el lote. Con un
    // filtro que la fila deja de cumplir, la fila sale de la lista en este mismo render: ahí avisa un toast.
    if (state.ok) { if (!onDecisionSaved(row.id, localDecision)) toast.success(state.message) }
    else toast.error(state.message)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [state])

  const original = useMemo(() => JSON.parse(row.originalJson) as Record<string, string>, [row.originalJson])
  const updatedJson = useMemo(() => toNormalizedJson(edit, normalized), [edit, normalized])

  const isFieldBlocking = (field: string) => blockingFields.includes(field)
  const fieldTone = (field: string) => isFieldBlocking(field) ? "ring-1 ring-(--color-danger-line) bg-(--color-danger-tint)" : ""

  const nameInput = (
    <input
      type="text"
      value={edit.name}
      onChange={(e) => onUpdate("name", e.target.value)}
      aria-label="Nombre del producto"
      className={`w-full rounded-(--radius) border border-(--color-border) px-2 py-1 text-xs ${fieldTone("name")}`}
    />
  )
  const unitSelect = (
    <Select value={edit.unitOfMeasure} onValueChange={(v) => onUpdate("unitOfMeasure", v)}>
      <SelectTrigger aria-label="Unidad" className={`h-7 w-24 text-xs ${fieldTone("unitOfMeasure")}`}>
        <SelectValue />
      </SelectTrigger>
      <SelectContent>
        {VALID_UNITS.map((u) => <SelectItem key={u} value={u}>{u}</SelectItem>)}
      </SelectContent>
    </Select>
  )
  const typeSelect = (
    <Select value={edit.eppType ?? ""} onValueChange={(v) => onUpdate("eppType", v)}>
      <SelectTrigger aria-label="Tipo de EPP" className={`h-7 w-28 text-xs ${fieldTone("eppType")}`}>
        <SelectValue placeholder="—" />
      </SelectTrigger>
      <SelectContent>
        {EPP_TYPES.map((t) => <SelectItem key={t} value={t}>{t}</SelectItem>)}
      </SelectContent>
    </Select>
  )
  const colorAndSize = (
    <div className="flex gap-1">
      <ColorCell value={edit.color} onChange={(next) => onUpdate("color", next)} />
      <input
        type="text"
        value={edit.talla ?? ""}
        onChange={(e) => onUpdate("talla", e.target.value)}
        placeholder="Talla"
        aria-label="Talla"
        className="w-14 rounded-(--radius) border border-(--color-border) px-1 py-1 text-xs"
      />
    </div>
  )
  const supplierInput = (
    <input
      type="text"
      value={edit.supplierName ?? ""}
      onChange={(e) => onUpdate("supplierName", e.target.value)}
      placeholder="—"
      aria-label="Proveedor"
      className="w-full rounded-(--radius) border border-(--color-border) px-2 py-1 text-xs"
    />
  )
  const priceInput = (
    <input
      type="number"
      value={edit.price ?? ""}
      onChange={(e) => onUpdate("price", e.target.value)}
      placeholder="$"
      min={0}
      step={1}
      aria-label="Precio"
      className={`w-20 rounded-(--radius) border border-(--color-border) px-2 py-1 text-xs ${fieldTone("price")}`}
    />
  )
  const severity = <SeverityBadge severity={row.severity} decision={row.decision} blockingCount={blockingFields.length} />
  const decisionForm = (
    <form action={action} className="flex items-center gap-1">
      <input type="hidden" name="batchId" value={batchId} />
      <input type="hidden" name="rowId" value={row.id} />
      <input type="hidden" name="normalizedJson" value={updatedJson} />
      <input type="hidden" name="decision" value={localDecision} />
      {localDecision === "update" && (
        <input type="hidden" name="targetProductId" value={row.targetProductId ?? row.matches[0]?.productId ?? ""} />
      )}
      <Select value={localDecision} onValueChange={setLocalDecision}>
        <SelectTrigger aria-label="Decisión de la fila" className="h-7 w-32 text-xs">
          <SelectValue />
        </SelectTrigger>
        <SelectContent>
          <SelectItem value="create" disabled={isBlocked}>Crear nuevo</SelectItem>
          <SelectItem value="update" disabled={isBlocked || !hasMatches}>Actualizar existente</SelectItem>
          <SelectItem value="skip">Omitir fila</SelectItem>
        </SelectContent>
      </Select>
      {/* «Listo» y no «Guardado»: el botón reserva el ancho del texto más largo y en esta fila densa
          «✓ Guardado» lo ensanchaba 32 px a costa de las demás columnas. */}
      <Button type="submit" size="sm" variant={recommendedAction === localDecision ? "primary" : "secondary"} className="h-11 px-2 text-xs sm:h-7" done={justSucceeded} doneLabel="Listo">
        Guardar
      </Button>
    </form>
  )
  const detailPanel = (
    <DetailPanel
      original={original}
      normalized={normalized}
      corrections={row.corrections}
      matches={row.matches}
      blockingFields={blockingFields}
      reviewReason={row.reviewReason}
    />
  )

  if (layout === "card") {
    return (
      <div className="space-y-2">
        <ResponsiveDataListCard
          headingLevel={2}
          title={`Fila ${row.rowNumber}`}
          description={edit.name || undefined}
          status={severity}
          actions={<>
            {decisionForm}
            <Button type="button" variant="ghost" size="sm" onClick={onToggleExpand} aria-expanded={isExpanded}>
              {isExpanded ? <CaretUp size={14} aria-hidden /> : <CaretDown size={14} aria-hidden />}
              {isExpanded ? "Ocultar detalles" : "Ver detalles"}
            </Button>
          </>}
        >
          <ResponsiveDataListField label="Nombre" className="col-span-2">{nameInput}</ResponsiveDataListField>
          <ResponsiveDataListField label="Unidad">{unitSelect}</ResponsiveDataListField>
          <ResponsiveDataListField label="Tipo de EPP">{typeSelect}</ResponsiveDataListField>
          <ResponsiveDataListField label="Color y talla" className="col-span-2">{colorAndSize}</ResponsiveDataListField>
          <ResponsiveDataListField label="Proveedor">{supplierInput}</ResponsiveDataListField>
          <ResponsiveDataListField label="Precio">{priceInput}</ResponsiveDataListField>
        </ResponsiveDataListCard>
        {isExpanded && (
          <div className="rounded-(--radius-lg) border border-(--color-border) bg-(--color-surface-2) p-3">{detailPanel}</div>
        )}
      </div>
    )
  }

  return (
    <>
      <TableRow className="border-t border-(--color-border) bg-(--color-surface)">
        <td className="px-2 py-2 text-(--color-text-subtle)">{row.rowNumber}</td>
        <td className="px-2 py-2">{nameInput}</td>
        <td className="px-2 py-2">{unitSelect}</td>
        <td className="px-2 py-2">{typeSelect}</td>
        <td className="px-2 py-2">{colorAndSize}</td>
        <td className="px-2 py-2">{supplierInput}</td>
        <td className="px-2 py-2">{priceInput}</td>
        <td className="px-2 py-2">{severity}</td>
        <td className="px-2 py-2">{decisionForm}</td>
        <td className="px-2 py-2 text-center">
          <button type="button" onClick={onToggleExpand} className="text-(--color-text-muted) hover:text-(--color-text)" aria-label={isExpanded ? "Ocultar detalles de la fila" : "Mostrar detalles de la fila"}>
            {isExpanded ? <CaretUp size={14} /> : <CaretDown size={14} />}
          </button>
        </td>
      </TableRow>
      {isExpanded && (
        <TableRow className="border-t border-(--color-border) bg-(--color-surface-2)">
          <td colSpan={10} className="px-4 py-3">{detailPanel}</td>
        </TableRow>
      )}
    </>
  )
}

function DetailPanel({
  original, normalized, corrections, matches, blockingFields, reviewReason,
}: {
  original: Record<string, string>
  normalized: NormalizedEppRow
  corrections: ReviewRow["corrections"]
  matches: ReviewRow["matches"]
  blockingFields: string[]
  reviewReason: string | null
}) {
  const [showRules, setShowRules] = useState(false)
  const warnings = normalized.issues.filter((issue) => issue.severity === "warning")

  return (
    <div className="grid gap-4 md:grid-cols-3">
      <div>
        <p className="mb-2 text-xs font-medium text-(--color-text)">Datos detectados</p>
        <dl className="space-y-1 text-xs text-(--color-text-muted)">
          {Object.entries(original).filter(([, v]) => v).map(([k, v]) => (
            <div key={k} className="flex gap-2">
              <dt className="text-(--color-text-subtle)">{FIELD_LABELS[k] ?? k}:</dt>
              <dd>{v}</dd>
            </div>
          ))}
        </dl>
      </div>

      <div>
        <p className="mb-2 text-xs font-medium text-(--color-text)">Correcciones propuestas</p>
        {corrections.length > 0 ? (
          <ul className="space-y-1 text-xs text-(--color-text-muted)">
            {corrections.map((c) => (
              <li key={c.id}>
                <span className="text-(--color-text-subtle)">{FIELD_LABELS[c.field] ?? c.field}:</span>{" "}
                <span className="line-through">{c.originalValue || "vacio"}</span>{" "}
                <span className="text-(--color-text)">{"\u2192"} {c.proposedValue || "vacio"}</span>
                {" "}
                <button
                  type="button"
                  onClick={() => setShowRules((s) => !s)}
                  className="text-(--color-primary) underline-offset-2 hover:underline"
                >
                  {showRules ? "Ocultar" : "Ver explicacion"}
                </button>
                {showRules && (
                  <span className="block pl-2 text-(--color-text-subtle)">
                    {ruleLabel(c.ruleId)} ({c.confidence}%)
                  </span>
                )}
              </li>
            ))}
          </ul>
        ) : (
          <p className="text-xs text-(--color-text-subtle)">Sin correcciones automaticas</p>
        )}
        {reviewReason && <p className="mt-2 text-xs text-(--color-warning-ink)">{reviewReason}</p>}
      </div>

      <div>
        <p className="mb-2 text-xs font-medium text-(--color-text)">Decision final</p>
        {blockingFields.length > 0 ? (
          <div className="space-y-1">
            <p className="text-xs text-(--color-danger-ink)">
              Corrige {blockingFields.length} campo{blockingFields.length !== 1 ? "s" : ""} bloqueante{blockingFields.length !== 1 ? "s" : ""}:
            </p>
            <ul className="space-y-1 text-xs">
              {blockingFields.map((f) => (
                <li key={f} className="flex items-center gap-1 text-(--color-danger-ink)">
                  <XCircle size={12} /> {FIELD_LABELS[f] ?? f}
                </li>
              ))}
            </ul>
          </div>
        ) : (
          <div className="space-y-1 text-xs text-(--color-text-muted)">
            {matches.length > 0 ? (
              <>
                <p className="font-medium text-(--color-text)">Productos coincidentes:</p>
                <ul className="space-y-1">
                  {matches.map((m) => (
                    <li key={m.id} className="flex items-center gap-1">
                      <CheckCircle size={12} className="text-(--color-success)" />
                      {m.productSku} {"\u00b7"} {m.productName} ({m.score}%)
                    </li>
                  ))}
                </ul>
              </>
            ) : (
              <p className="flex items-center gap-1">
                <Info size={12} /> No hay productos coincidentes. Se creara uno nuevo.
              </p>
            )}
          </div>
        )}
        {warnings.length > 0 && (
          <div className="mt-2 space-y-1">
            {warnings.map((issue) => (
              <p key={issue.message} className="flex items-center gap-1 text-xs text-(--color-warning-ink)">
                <WarningCircle size={12} /> {issue.message}
              </p>
            ))}
          </div>
        )}
      </div>
    </div>
  )
}

function SeverityBadge({ severity, decision, blockingCount }: { severity: string; decision: string; blockingCount: number }) {
  if (severity === "blocking" || blockingCount > 0) return <MetaBadge meta={{ label: `${blockingCount} bloqueo${blockingCount !== 1 ? "s" : ""}`, variant: "danger" }}><XCircle size={13} />{blockingCount} bloqueo{blockingCount !== 1 ? "s" : ""}</MetaBadge>
  if (severity === "warning") return <MetaBadge meta={{ label: "Revisar", variant: "warning" }}><WarningCircle size={13} />Revisar</MetaBadge>
  return <MetaBadge meta={{ label: decision === "create" ? "Lista" : decision, variant: "success" }}><CheckCircle size={13} />{decision === "create" ? "Lista" : decision}</MetaBadge>
}
