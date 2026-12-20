"use client"

import * as React from "react"
import Link from "next/link"
import { toast } from "@/lib/toast"
import { CaretDown, CaretRight, Plus, Tag, Warning } from "@phosphor-icons/react"
import { DataTable } from "@/components/ui/data-table"
import { useCatalogSheet } from "@/components/admin/use-catalog-sheet"
import { CatalogRowActions } from "@/components/admin/catalog-row-actions"
import { CategoryListDialog } from "./category-list-dialog"
import { CategoryPanel, type CategoryForEdit } from "./category-panel"
import { ProductForm } from "./product-form"
import { Tooltip } from "@/components/ui/tooltip"
import { MetaBadge, metaFor, type StateMetaInput } from "@/components/states/state-badge"
import { Button } from "@/components/ui/button"
import { Checkbox } from "@/components/ui/checkbox"
import { TableRow, TableCell, TableCellNum } from "@/components/ui/table"
import { Tabs, TabsList, TabsTrigger, TabsContent } from "@/components/ui/tabs"
import { formatCLP, formatDateTime, pluralize } from "@/lib/utils"
import { toggleProductActive, getProductForEdit, prepareAddVariantForProduct, bulkToggleProductActiveAction } from "./actions"
import { ConfirmDialog } from "@/components/ui/confirm-dialog"
import { getProductWarnings, getFamilyWarnings, isProductEditDisabled, summarizeWarnings, type ProductAttributeSummary } from "./product-list.helpers"
import type { SizeFamilyOption } from "./product-form.types"
import { formatProductVariant, groupProductVariants } from "@/lib/products/variant-grouping"
import { COLUMNS, CONTRACT } from "./catalog-contract"
import { categoriesForCatalogProducts } from "@/lib/products/spare-parts-category"

interface ProductRow {
  id: string; sku: string; name: string
  familyId: string | null
  categoryId: string; categoryName: string
  isEpp: boolean; requiresPrevencion: boolean
  referencePrice: number | null
  hasPreferredSupplier: boolean
  isActive: boolean; createdAt: string
  attributes: ProductAttributeSummary[]
}
interface CategoryItem {
  id: string; name: string; slug: string
  isEpp: boolean; requiresPrevencion: boolean; sortOrder: number
}
interface SupplierItem { id: string; name: string }
interface RecentBatch {
  id: string
  fileName: string
  status: string
  createdAt: string
  rowCount: number | null
}

/** Label + variante en un solo mapa (MetaBadge). */
const STATUS_META: Record<string, StateMetaInput> = {
  uploaded:  { label: "Subido",      variant: "default" },
  review:    { label: "En revisión", variant: "warning" },
  approved:  { label: "Aprobado",    variant: "success" },
  confirmed: { label: "Confirmado",  variant: "success" },
  cancelled: { label: "Cancelado",   variant: "default" },
}
type ProductFamilyRow = {
  id: string
  name: string
  variants: ProductRow[]
  sku: string
  categoryName: string
  variantSearchText: string
}

/** Lo que se dice de una fila en una línea: la primera advertencia y cuántas más, con el detalle en el `title`. */
function WarningLine({ warnings }: { warnings: string[] }) {
  if (warnings.length === 0) return null
  return (
    <p className="mt-0.5 flex items-center gap-1 text-xs text-[var(--color-warning-ink)]" title={warnings.join(". ")}>
      <Warning size={12} weight="fill" aria-hidden className="shrink-0" />
      <span className="truncate">{summarizeWarnings(warnings)}</span>
    </p>
  )
}

export function ProductList({ products, categories, allSuppliers, sizeFamilies, recentBatches }: {
  products:      ProductRow[]
  categories:    CategoryItem[]
  allSuppliers:  SupplierItem[]
  sizeFamilies:  SizeFamilyOption[]
  recentBatches?: RecentBatch[]
}) {
  const [catSheetOpen, setCatSheetOpen] = React.useState(false)
  const [editCategory, setEditCategory] = React.useState<CategoryForEdit | null>(null)
  const { toggleAction } = useCatalogSheet<ProductRow>(toggleProductActive)

  // Product sheet state
  const [productSheetOpen, setProductSheetOpen] = React.useState(false)
  const [editProductFull,  setEditProductFull]  = React.useState<Awaited<ReturnType<typeof getProductForEdit>>>(null)
  const [addVariantFamily, setAddVariantFamily] = React.useState<Awaited<ReturnType<typeof prepareAddVariantForProduct>>>(null)
  const [loadingEditId,    setLoadingEditId]    = React.useState<string | null>(null)
  const [loadingFamilyId,  setLoadingFamilyId]  = React.useState<string | null>(null)
  const [productFormKey,   setProductFormKey]   = React.useState(0)
  const [expandedFamilies, setExpandedFamilies] = React.useState<Set<string>>(new Set())
  const [catListOpen, setCatListOpen] = React.useState(false)
  const [,                 startTransition]     = React.useTransition()
  const [tab, setTab] = React.useState<"active" | "inactive">("active")
  const [selectedIds, setSelectedIds] = React.useState<Set<string>>(new Set())
  const [bulkActionType, setBulkActionType] = React.useState<"activate" | "deactivate" | null>(null)
  const [bulkPending, setBulkPending] = React.useState(false)

  const activeProducts = React.useMemo(() => products.filter((p) => p.isActive), [products])
  const inactiveProducts = React.useMemo(() => products.filter((p) => !p.isActive), [products])

  const toFamilyRow = React.useCallback((family: { id: string; name: string; variants: ProductRow[] }): ProductFamilyRow => ({
    ...family,
    sku: family.variants.map((variant) => variant.sku).join(" "),
    categoryName: family.variants.map((variant) => variant.categoryName).join(" "),
    variantSearchText: family.variants.map((variant) => formatProductVariant(variant.attributes, variant.sku)).join(" "),
  }), [])

  const activeFamilies = React.useMemo<ProductFamilyRow[]>(
    () => groupProductVariants(activeProducts).map(toFamilyRow),
    [activeProducts, toFamilyRow],
  )
  const inactiveFamilies = React.useMemo<ProductFamilyRow[]>(
    () => groupProductVariants(inactiveProducts).map(toFamilyRow),
    [inactiveProducts, toFamilyRow],
  )

  const currentFamilies = tab === "active" ? activeFamilies : inactiveFamilies

  // Reset selection when switching tabs
  React.useEffect(() => { setSelectedIds(new Set()) }, [tab])

  // ── Bulk selection helpers ────────────────────────────────────────────────
  const allIds = React.useMemo(
    () => new Set(currentFamilies.flatMap((f) => f.variants.map((v) => v.id))),
    [currentFamilies],
  )
  const allSelected = allIds.size > 0 && allIds.size === selectedIds.size

  const selectAllRef = React.useRef<HTMLInputElement>(null)

  React.useEffect(() => {
    if (selectAllRef.current) {
      selectAllRef.current.indeterminate = selectedIds.size > 0 && !allSelected
    }
  }, [selectedIds, allSelected])

  function toggleSelect(id: string) {
    setSelectedIds((prev) => {
      const next = new Set(prev)
      if (next.has(id)) next.delete(id)
      else next.add(id)
      return next
    })
  }

  function toggleSelectAll() {
    if (allSelected) {
      setSelectedIds(new Set())
    } else {
      setSelectedIds(new Set(allIds))
    }
  }

  function firstVariant(family: ProductFamilyRow): ProductRow {
    const variant = family.variants[0]
    if (!variant) throw new Error(`La familia ${family.name} no tiene variantes`)
    return variant
  }

  function toggleFamilyExpanded(familyId: string) {
    setExpandedFamilies((prev) => {
      const next = new Set(prev)
      if (next.has(familyId)) next.delete(familyId)
      else next.add(familyId)
      return next
    })
  }

  /** La casilla de una familia con varias variantes marca o desmarca todas a la vez. */
  function toggleFamilySelection(family: ProductFamilyRow) {
    setSelectedIds((prev) => {
      const next = new Set(prev)
      const allIn = family.variants.every((variant) => next.has(variant.id))
      for (const variant of family.variants) {
        if (allIn) next.delete(variant.id)
        else next.add(variant.id)
      }
      return next
    })
  }

  const categoriesById = React.useMemo(() => new Map(categories.map((c) => [c.id, c])), [categories])
  function warningsFor(p: ProductRow) {
    return getProductWarnings(p, categoriesById.get(p.categoryId))
  }
  function familyWarningsFor(family: ProductFamilyRow) {
    const cat = categoriesById.get(family.variants[0]?.categoryId ?? "")
    return getFamilyWarnings(family.variants, cat)
  }

  function openEditProduct(id: string) {
    setLoadingEditId(id)
    startTransition(async () => {
      const product = await getProductForEdit(id)
      setLoadingEditId(null)
      if (product) {
        setEditProductFull(product)
        setAddVariantFamily(null)
        setProductFormKey((key) => key + 1)
        setProductSheetOpen(true)
      } else {
        toast.error("No se pudo cargar el producto")
      }
    })
  }

  /** Abre el asistente en modo "añadir variante" para la familia de un
   *  producto: pre-carga la identidad de la familia para que las variantes
   *  nuevas nazcan dentro de ella (y no en una familia duplicada). Un EPP sin
   *  familia —casi todo el catálogo importado— la recibe en el servidor. */
  function openAddVariant(rowId: string, productId: string, fallbackLabel: string) {
    setLoadingFamilyId(rowId)
    startTransition(async () => {
      const snapshot = await prepareAddVariantForProduct(productId)
      setLoadingFamilyId(null)
      if (snapshot) {
        setEditProductFull(null)
        setAddVariantFamily(snapshot)
        setProductFormKey((key) => key + 1)
        setProductSheetOpen(true)
      } else {
        toast.error(`No se pudo cargar la familia ${fallbackLabel}`)
      }
    })
  }

  function openNewCat()              { setEditCategory(null);    setCatSheetOpen(true) }
  function openEditCat(c: CategoryItem) {
    setEditCategory({ id: c.id, name: c.name, slug: c.slug, isEpp: c.isEpp, requiresPrevencion: c.requiresPrevencion, sortOrder: c.sortOrder })
    setCatSheetOpen(true)
  }

  // Columns with checkbox
  const CHECKBOX_WIDTH = "w-10"
  const COLUMNS_WITH_CHECKBOX = [
    { key: "_sel", label: "Sel.", sortable: false, width: CHECKBOX_WIDTH },
    ...COLUMNS,
  ]

  const variantLabel = (p: ProductRow) => p.attributes.length > 0 ? formatProductVariant(p.attributes, p.sku) : "—"

  /** Precio de una familia: el de su única variante, o «desde» el menor si difieren. */
  function priceSummary(variants: ProductRow[]) {
    const prices = variants.flatMap((variant) => variant.referencePrice != null ? [variant.referencePrice] : [])
    if (prices.length === 0) return "—"
    const min = Math.min(...prices)
    return prices.every((price) => price === min) && prices.length === variants.length ? formatCLP(min) : `desde ${formatCLP(min)}`
  }

  const canAddVariants = (p: ProductRow) => Boolean(p.familyId || p.isEpp)

  /** Editar y activar van en el «⋯» de la fila; donde corresponde se suma «agregar tallas». El hueco del tercero se reserva para que las filas no se desalineen. */
  function productActions(family: ProductFamilyRow, p: ProductRow, mobile = false) {
    return (
      <>
        <CatalogRowActions
          id={p.id}
          isActive={p.isActive}
          label={`producto ${p.name}`}
          onEdit={() => openEditProduct(p.id)}
          toggleAction={toggleAction}
          editDisabled={isProductEditDisabled(p, { loadingEditId, loadingFamilyId })}
          editPending={loadingEditId === p.id}
        />
        {mobile
          ? canAddVariants(p) && addVariantButton(family, p, true)
          : canAddVariants(p) ? addVariantButton(family, p) : <span aria-hidden className="h-8 w-8 shrink-0" />}
      </>
    )
  }

  function addVariantButton(family: ProductFamilyRow, p: ProductRow, mobile = false) {
    const loading = loadingFamilyId === family.id
    if (mobile) {
      return (
        <button
          type="button"
          onClick={() => openAddVariant(family.id, p.id, family.name)}
          disabled={loading}
          className="inline-flex h-11 items-center gap-1 rounded-[var(--radius-sm)] px-2 text-xs text-[var(--color-text-subtle)] hover:text-[var(--color-primary)] hover:bg-[var(--color-primary-tint)] transition-colors disabled:opacity-50"
          aria-label={`Agregar tallas a ${family.name}`}
        >
          <Plus size={14} className={loading ? "animate-spin" : undefined} />
          Tallas
        </button>
      )
    }
    return (
      <Tooltip content="Agregar tallas o colores (cada una con stock propio)" side="top" delayDuration={300}>
        <button
          type="button"
          onClick={() => openAddVariant(family.id, p.id, family.name)}
          disabled={loading}
          className="h-8 w-8 shrink-0 flex items-center justify-center rounded-[var(--radius-sm)] text-[var(--color-text-subtle)] hover:text-[var(--color-primary)] hover:bg-[var(--color-primary-tint)] transition-colors disabled:opacity-50"
          aria-label={`Agregar tallas a ${family.name}`}
        >
          <Plus size={16} className={loading ? "animate-spin" : undefined} />
        </button>
      </Tooltip>
    )
  }

  const statusBadge = (p: ProductRow, className?: string) => (
    <MetaBadge meta={p.isActive ? { label: "Activo", variant: "success" } : { label: "Inactivo", variant: "default" }} dot className={className} />
  )

  function productCells(family: ProductFamilyRow, p: ProductRow, opts: { indent?: boolean } = {}) {
    return (
      <>
        <TableCell>
          <Checkbox
            labelHidden
            label={`Seleccionar ${p.name}`}
            checked={selectedIds.has(p.id)}
            onChange={() => toggleSelect(p.id)}
            onClick={(e) => e.stopPropagation()}
          />
        </TableCell>
        <TableCell>
          <span className={`block font-mono text-xs leading-4 line-clamp-2 break-words ${opts.indent ? "pl-5" : ""}`} title={p.sku}>{p.sku}</span>
        </TableCell>
        <TableCell>
          {opts.indent
            ? <p className="text-sm text-[var(--color-text-muted)]">{variantLabel(p)}</p>
            : <>
              <p className="line-clamp-2 text-sm font-medium text-[var(--color-text)]" title={p.name}>{p.name}</p>
              <div className="mt-0.5 flex items-center gap-1">
                {p.isEpp && <MetaBadge meta={{ label: "EPP", variant: "info" }} />}
                {p.requiresPrevencion && <MetaBadge meta={{ label: "Prevención", variant: "warning" }} />}
              </div>
            </>}
          <WarningLine warnings={warningsFor(p)} />
        </TableCell>
        <TableCell className="text-sm text-[var(--color-text-muted)]">
          <span className="block truncate" title={p.categoryName}>{opts.indent ? "" : p.categoryName}</span>
        </TableCell>
        <TableCell className="text-sm text-[var(--color-text-muted)]">{opts.indent ? "" : variantLabel(p)}</TableCell>
        <TableCellNum>{p.referencePrice != null ? formatCLP(p.referencePrice) : "—"}</TableCellNum>
        <TableCell>{statusBadge(p, "w-20 justify-center")}</TableCell>
        <TableCell>
          <div className="flex items-center justify-end gap-1">{productActions(family, p)}</div>
        </TableCell>
      </>
    )
  }

  const renderRow = (family: ProductFamilyRow) => {
    const first = firstVariant(family)
    if (family.variants.length === 1) {
      return <TableRow key={family.id}>{productCells(family, first)}</TableRow>
    }
    // Una familia con varias variantes es UNA fila resumen: sus tallas y colores se despliegan debajo, cada una con su
    // propio SKU, precio y acciones. Antes un selector dentro de la celda cambiaba los datos de toda la fila.
    const expanded = expandedFamilies.has(family.id)
    const allSelected = family.variants.every((variant) => selectedIds.has(variant.id))
    const variantNames = family.variants.map(variantLabel)
    const preview = variantNames.slice(0, 4).join(" · ") + (variantNames.length > 4 ? ` · +${variantNames.length - 4}` : "")
    return (
      <React.Fragment key={family.id}>
        <TableRow>
          <TableCell>
            <Checkbox
              labelHidden
              label={`Seleccionar las ${family.variants.length} variantes de ${family.name}`}
              checked={allSelected}
              onChange={() => toggleFamilySelection(family)}
              onClick={(e) => e.stopPropagation()}
            />
          </TableCell>
          <TableCell>
            <button
              type="button"
              onClick={() => toggleFamilyExpanded(family.id)}
              aria-expanded={expanded}
              aria-label={`${expanded ? "Ocultar" : "Ver"} las ${family.variants.length} variantes de ${family.name}`}
              className="inline-flex items-center gap-1 rounded-[var(--radius-sm)] text-xs font-medium text-[var(--color-primary)] hover:underline"
            >
              {expanded ? <CaretDown size={12} aria-hidden /> : <CaretRight size={12} aria-hidden />}
              {family.variants.length} variantes
            </button>
          </TableCell>
          <TableCell>
            <p className="line-clamp-2 text-sm font-medium text-[var(--color-text)]" title={family.name}>{family.name}</p>
            <div className="mt-0.5 flex items-center gap-1">
              {first.isEpp && <MetaBadge meta={{ label: "EPP", variant: "info" }} />}
              {first.requiresPrevencion && <MetaBadge meta={{ label: "Prevención", variant: "warning" }} />}
            </div>
            <WarningLine warnings={familyWarningsFor(family)} />
          </TableCell>
          <TableCell className="text-sm text-[var(--color-text-muted)]">
            <span className="block truncate" title={first.categoryName}>{first.categoryName}</span>
          </TableCell>
          <TableCell className="text-sm text-[var(--color-text-muted)]">
            <span className="block truncate" title={variantNames.join(" · ")}>{preview}</span>
          </TableCell>
          <TableCellNum>{priceSummary(family.variants)}</TableCellNum>
          <TableCell>{statusBadge(first, "w-20 justify-center")}</TableCell>
          <TableCell>
            <div className="flex items-center justify-end gap-1">
              {/* El hueco del «⋯» que las demás filas llevan, de su mismo tamaño: el botón de tallas queda en la misma columna. */}
              <span aria-hidden className="h-[30px] w-[30px] shrink-0 pointer-coarse:min-w-11" />
              {addVariantButton(family, first)}
            </div>
          </TableCell>
        </TableRow>
        {expanded && family.variants.map((variant) => (
          <TableRow key={variant.id} className="bg-[var(--color-surface-2)]/60">{productCells(family, variant, { indent: true })}</TableRow>
        ))}
      </React.Fragment>
    )
  }

  const renderMobileCard = (family: ProductFamilyRow) => {
    const first = firstVariant(family)
    const multiple = family.variants.length > 1
    const expanded = expandedFamilies.has(family.id)
    return (
      <article key={family.id} className="rounded-[var(--radius-2xl)] bg-[var(--color-surface)] shadow-[var(--shadow-card)] p-4">
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0 flex-1">
            <div className="flex items-center gap-2">
              <Checkbox
                labelHidden
                label={multiple ? `Seleccionar las ${family.variants.length} variantes de ${family.name}` : `Seleccionar ${first.name}`}
                checked={family.variants.every((variant) => selectedIds.has(variant.id))}
                onChange={() => toggleFamilySelection(family)}
              />
              <div className="min-w-0">
                {!multiple && <p className="font-mono text-xs text-[var(--color-text-subtle)]">{first.sku}</p>}
                <h2 className="mt-0.5 text-sm font-medium text-[var(--color-text)]">{family.name}</h2>
              </div>
            </div>
            <div className="mt-1 flex flex-wrap items-center gap-1 ml-6">
              {first.isEpp && <MetaBadge meta={{ label: "EPP", variant: "info" }} />}
              {first.requiresPrevencion && <MetaBadge meta={{ label: "Prevención", variant: "warning" }} />}
            </div>
            <div className="ml-6"><WarningLine warnings={multiple ? familyWarningsFor(family) : warningsFor(first)} /></div>
          </div>
          {statusBadge(first, "shrink-0")}
        </div>

        <dl className="mt-3 grid grid-cols-2 gap-x-3 gap-y-2 text-xs">
          <div>
            <dt className="text-[var(--color-text-subtle)]">Categoría</dt>
            <dd className="text-[var(--color-text-muted)]">{first.categoryName}</dd>
          </div>
          <div className="text-right">
            <dt className="text-[var(--color-text-subtle)]">Precio ref.</dt>
            <dd className="font-mono tabular-nums text-[var(--color-text)]">{priceSummary(family.variants)}</dd>
          </div>
          {!multiple && (
            <div className="col-span-2">
              <dt className="text-[var(--color-text-subtle)]">Características</dt>
              <dd className="text-[var(--color-text-muted)]">{variantLabel(first)}</dd>
            </div>
          )}
        </dl>

        {multiple && (
          <div className="mt-3">
            <button
              type="button"
              onClick={() => toggleFamilyExpanded(family.id)}
              aria-expanded={expanded}
              className="inline-flex min-h-11 items-center gap-1 rounded-[var(--radius-sm)] text-xs font-medium text-[var(--color-primary)]"
            >
              {expanded ? <CaretDown size={12} aria-hidden /> : <CaretRight size={12} aria-hidden />}
              {expanded ? "Ocultar" : "Ver"} las {family.variants.length} variantes
            </button>
            {expanded && (
              <ul className="mt-1 divide-y divide-[var(--color-border)] rounded-[var(--radius-md)] border border-[var(--color-border)]">
                {family.variants.map((variant) => (
                  <li key={variant.id} className="flex items-center justify-between gap-2 px-3 py-2">
                    <div className="min-w-0">
                      <p className="truncate text-xs font-medium text-[var(--color-text)]">{variantLabel(variant)}</p>
                      <p className="font-mono text-2xs text-[var(--color-text-subtle)]">{variant.sku} · {variant.referencePrice != null ? formatCLP(variant.referencePrice) : "—"}</p>
                    </div>
                    <div className="flex shrink-0 items-center">
                      <CatalogRowActions
                        id={variant.id}
                        isActive={variant.isActive}
                        label={`producto ${variant.name}`}
                        onEdit={() => openEditProduct(variant.id)}
                        toggleAction={toggleAction}
                        editDisabled={isProductEditDisabled(variant, { loadingEditId, loadingFamilyId })}
                        editPending={loadingEditId === variant.id}
                      />
                    </div>
                  </li>
                ))}
              </ul>
            )}
          </div>
        )}

        <div className="mt-3 flex items-center justify-end gap-2 border-t border-[var(--color-border)] pt-2">
          {multiple
            ? canAddVariants(first) && addVariantButton(family, first, true)
            : productActions(family, first, true)}
        </div>
      </article>
    )
  }

  return (
    <>
      <div className="flex items-center gap-2 mb-1">
        <button
          type="button"
          onClick={() => setCatListOpen(true)}
          className="flex items-center gap-1.5 text-xs text-[var(--color-text-subtle)] hover:text-[var(--color-text)] transition-colors duration-[var(--duration-fast)] px-2 py-1 rounded-[var(--radius-sm)] hover:bg-[var(--color-surface-2)]"
        >
          <Tag size={13} />
          <span>Gestionar categorías{" "}<span className="text-[var(--color-text-faint)]">{categories.length}</span></span>
        </button>
      </div>

      <Tabs
        value={tab}
        onValueChange={(v) => setTab(v as "active" | "inactive")}
      >
        <div className="flex items-center justify-between mb-3">
          <TabsList>
            <TabsTrigger value="active">
              Activos{" "}
              <span className="ml-0.5 text-xs text-[var(--color-text-subtle)]">{activeFamilies.length}</span>
            </TabsTrigger>
            <TabsTrigger value="inactive">
              Inactivos{" "}
              <span className="ml-0.5 text-xs text-[var(--color-text-subtle)]">{inactiveFamilies.length}</span>
            </TabsTrigger>
          </TabsList>
        </div>

        {currentFamilies.length > 0 && <div className="flex items-center gap-3 mb-3">
          <Checkbox
            ref={selectAllRef}
            checked={allSelected}
            onChange={toggleSelectAll}
            label={<span className="text-xs text-[var(--color-text-subtle)]">
              {selectedIds.size > 0 ? `${selectedIds.size} ${pluralize(selectedIds.size, "seleccionado")}` : "Seleccionar todo"}
            </span>}
          />
        </div>}

        {selectedIds.size > 0 && (
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-[var(--color-border)] bg-[var(--color-chrome)] px-4 py-2 mb-3">
            <span className="text-sm font-medium text-[var(--color-text)]">
              {selectedIds.size} {pluralize(selectedIds.size, "producto")} {pluralize(selectedIds.size, "seleccionado")}
            </span>
            <div className="flex items-center gap-2">
              {tab === "inactive" && (
                <Button
                  type="button"
                  size="sm"
                  variant="secondary"
                  onClick={() => setBulkActionType("activate")}
                >
                  Activar seleccionados
                </Button>
              )}
              {tab === "active" && (
                <Button
                  type="button"
                  size="sm"
                  variant="secondary"
                  onClick={() => setBulkActionType("deactivate")}
                >
                  Desactivar seleccionados
                </Button>
              )}
              <Button type="button" size="sm" variant="ghost" onClick={() => setSelectedIds(new Set())}>
                Limpiar selección
              </Button>
            </div>
          </div>
        )}

        <TabsContent value="active">
          <DataTable
            caption="Productos activos"
            columns={COLUMNS_WITH_CHECKBOX}
            rows={activeFamilies}
            searchKeys={CONTRACT.searchKeys as (keyof ProductFamilyRow)[]}
            tableClassName="table-fixed min-w-0"
            pageSize={25}
            emptyTitle="Sin productos activos"
            emptyDescription="No hay productos activos en el catálogo."
            renderRow={renderRow}
            renderMobileCard={renderMobileCard}
          />
        </TabsContent>

        <TabsContent value="inactive">
          <DataTable
            caption="Productos inactivos"
            columns={COLUMNS_WITH_CHECKBOX}
            rows={inactiveFamilies}
            searchKeys={CONTRACT.searchKeys as (keyof ProductFamilyRow)[]}
            tableClassName="table-fixed min-w-0"
            pageSize={25}
            emptyTitle="Sin productos inactivos"
            emptyDescription="No hay productos dados de baja en el catálogo."
            renderRow={renderRow}
            renderMobileCard={renderMobileCard}
          />
        </TabsContent>
      </Tabs>

      {/* Bulk action confirm dialog */}
      <ConfirmDialog
        open={bulkActionType !== null}
        onOpenChange={(open) => { if (!open) setBulkActionType(null) }}
        title={bulkActionType === "activate" ? "¿Activar productos seleccionados?" : "¿Desactivar productos seleccionados?"}
        description={`Se ${bulkActionType === "activate" ? "activarán" : "desactivarán"} ${selectedIds.size} ${pluralize(selectedIds.size, "producto")}. Los productos ${bulkActionType === "activate" ? "activados" : "desactivados"} ${bulkActionType === "activate" ? "volverán a estar disponibles" : "quedarán ocultos en el catálogo activo"}. Esta acción no afecta registros históricos y puede revertirse individualmente.`}
        confirmLabel={bulkActionType === "activate" ? "Activar" : "Desactivar"}
        variant={bulkActionType === "activate" ? "default" : "warning"}
        loading={bulkPending}
        onConfirm={async () => {
          setBulkPending(true)
          const fd = new FormData()
          fd.set("ids", Array.from(selectedIds).join(","))
          fd.set("activate", String(bulkActionType === "activate"))
          let res
          try {
            res = await bulkToggleProductActiveAction({ ok: true, message: "" }, fd)
            setBulkActionType(null)
            setSelectedIds(new Set())
          } finally {
            setBulkPending(false)
          }
          if (res.ok) toast.success(res.message ?? "Operación exitosa")
          else toast.error(res.message ?? "Error al realizar la operación")
        }}
      />

      {/* Recent import batches */}
      {recentBatches && recentBatches.length > 0 && (
        <div className="mt-6 pt-5 border-t border-[var(--color-border)]">
          <div className="mb-3">
            <p className="text-eyebrow">Importaciones recientes</p>
            <p className="mt-0.5 text-xs text-[var(--color-text-subtle)]">Los últimos archivos Excel de EPP que se subieron. «Revisar» abre los que esperan confirmación.</p>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
            {recentBatches.map((batch) => {
              const statusInfo = metaFor(STATUS_META, batch.status)
              return (
                <div key={batch.id} className="group flex items-center justify-between w-full gap-2 px-4 py-3 text-sm rounded-[var(--radius-md)] bg-[var(--color-surface-2)] hover:bg-[var(--color-primary-tint)] transition-colors duration-[var(--duration-fast)]">
                  <div className="min-w-0 flex-1">
                    <p title={batch.fileName} className="text-[var(--color-text)] truncate font-medium">{batch.fileName}</p>
                    <div className="mt-1 flex items-center gap-2 text-xs text-[var(--color-text-muted)]">
                      <MetaBadge meta={statusInfo} />
                      {batch.rowCount != null && <span>{batch.rowCount} filas</span>}
                      <span>{formatDateTime(batch.createdAt)}</span>
                    </div>
                  </div>
                  {batch.status === "review" && (
                    <Link
                      href={`/admin/productos/importar/${batch.id}`}
                      className="shrink-0 text-xs text-[var(--color-primary)] hover:underline flex items-center gap-1"
                    >
                      Revisar
                    </Link>
                  )}
                </div>
              )
            })}
          </div>
        </div>
      )}

      {/* «Gestionar categorías» abre la lista, no el alta. Elegir una cierra la lista y abre su hoja. */}
      <CategoryListDialog
        open={catListOpen}
        onOpenChange={setCatListOpen}
        categories={categories}
        onEdit={openEditCat}
        onCreate={openNewCat}
      />

      <CategoryPanel
        key={editCategory?.id ?? "nueva"}
        open={catSheetOpen}
        onClose={() => setCatSheetOpen(false)}
        editCategory={editCategory}
      />

      <ProductForm
        key={`${editProductFull?.id ?? addVariantFamily?.id ?? "nuevo"}-${productFormKey}`}
        open={productSheetOpen}
        onClose={() => {
          setProductSheetOpen(false)
          setEditProductFull(null)
          setAddVariantFamily(null)
        }}
        categories={categoriesForCatalogProducts(categories).map((c) => ({ id: c.id, name: c.name, slug: c.slug, isEpp: c.isEpp, requiresPrevencion: c.requiresPrevencion }))}
        allSuppliers={allSuppliers}
        sizeFamilies={sizeFamilies}
        editProduct={editProductFull}
        addVariantToFamily={addVariantFamily}
      />
    </>
  )
}
