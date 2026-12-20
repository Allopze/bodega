"use client"

import { useState } from "react"
import { Plus, UploadSimple, HardHat, Package } from "@phosphor-icons/react"
import { Button } from "@/components/ui/button"
import { OverflowTrigger } from "@/components/ui/controls-bar"
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu"
import { EXPORT_ICON } from "@/components/ui/export-button"
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription } from "@/components/ui/dialog"
import { ProductForm } from "./product-form"
import { ProductImportPanel } from "./product-import-panel"
import { CatalogImportPanel } from "@/components/admin/catalog-import-panel"
import { downloadProductImportTemplateAction, importProductsFromXlsx } from "./actions"
import type { SizeFamilyOption } from "./product-form.types"

interface CategoryItem {
  id: string; name: string; slug: string
  isEpp: boolean; requiresPrevencion: boolean; sortOrder: number
}
interface SupplierItem { id: string; name: string }

interface ProductActionsProps {
  categories: CategoryItem[]
  allSuppliers: SupplierItem[]
  sizeFamilies: SizeFamilyOption[]
}

export function ProductActions({ categories, allSuppliers, sizeFamilies }: ProductActionsProps) {
  const [productFormOpen, setProductFormOpen] = useState(false)
  const [importChoiceOpen, setImportChoiceOpen] = useState(false)
  const [importSheetOpen, setImportSheetOpen] = useState(false)
  const [catalogImportOpen, setCatalogImportOpen] = useState(false)

  return (
    <>
      {/* «Nuevo producto» a la vista; lo que se hace de vez en cuando va en «Más acciones» (con tres botones el título y la
          ruta del encabezado quedaban cortados). */}
      <DropdownMenu>
        <DropdownMenuTrigger asChild><OverflowTrigger /></DropdownMenuTrigger>
        <DropdownMenuContent align="end">
          <DropdownMenuItem className="gap-2" onSelect={() => setImportChoiceOpen(true)}>
            <UploadSimple size={15} />Importar desde Excel
          </DropdownMenuItem>
          <DropdownMenuItem asChild className="gap-2">
            <a href="/api/admin/catalogos/export?tipo=productos" download>
              <EXPORT_ICON size={15} />Exportar Excel
            </a>
          </DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>
      <Button size="sm" onClick={() => setProductFormOpen(true)}>
        <Plus size={14} />Nuevo producto
      </Button>

      {/* Nuevo producto sheet */}
      <ProductForm
        key="nuevo"
        open={productFormOpen}
        onClose={() => setProductFormOpen(false)}
        categories={categories.map((c) => ({ id: c.id, name: c.name, slug: c.slug, isEpp: c.isEpp, requiresPrevencion: c.requiresPrevencion }))}
        allSuppliers={allSuppliers}
        sizeFamilies={sizeFamilies}
        editProduct={null}
      />

      {/* Import choice dialog */}
      <Dialog open={importChoiceOpen} onOpenChange={setImportChoiceOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Importar desde Excel</DialogTitle>
            <DialogDescription>¿Qué vas a importar? Elige el tipo de archivo Excel que vas a subir.</DialogDescription>
          </DialogHeader>
          <div className="grid gap-2">
            <button
              type="button"
              onClick={() => { setImportChoiceOpen(false); setImportSheetOpen(true) }}
              className="flex items-start gap-3 rounded-[var(--radius-lg)] border border-[var(--color-border)] bg-[var(--color-surface-2)] p-4 text-left hover:border-[var(--color-primary)] hover:bg-[var(--color-primary-tint)] transition-colors"
            >
              <HardHat size={20} className="mt-0.5 shrink-0 text-[var(--color-text-subtle)]" />
              <div>
                <p className="font-medium text-[var(--color-text)]">Equipos de protección (EPP)</p>
                <p className="mt-0.5 text-xs text-[var(--color-text-muted)]">Cada fila se revisa y valida antes de agregarse al catálogo.</p>
              </div>
            </button>
            <button
              type="button"
              onClick={() => { setImportChoiceOpen(false); setCatalogImportOpen(true) }}
              className="flex items-start gap-3 rounded-[var(--radius-lg)] border border-[var(--color-border)] bg-[var(--color-surface-2)] p-4 text-left hover:border-[var(--color-primary)] hover:bg-[var(--color-primary-tint)] transition-colors"
            >
              <Package size={20} className="mt-0.5 shrink-0 text-[var(--color-text-subtle)]" />
              <div>
                <p className="font-medium text-[var(--color-text)]">Catálogo de productos</p>
                <p className="mt-0.5 text-xs text-[var(--color-text-muted)]">Crea o actualiza productos directamente, sin revisión previa.</p>
              </div>
            </button>
          </div>
        </DialogContent>
      </Dialog>

      <ProductImportPanel
        open={importSheetOpen}
        onClose={() => setImportSheetOpen(false)}
      />

      <CatalogImportPanel
        open={catalogImportOpen}
        onClose={() => setCatalogImportOpen(false)}
        title="Importar catálogo de productos"
        description="Crea productos nuevos o actualiza los que ya existen. Se aplica de inmediato, sin pantalla de revisión."
        action={importProductsFromXlsx}
        templateAction={downloadProductImportTemplateAction}
        currentListHref="/api/admin/catalogos/export?tipo=productos"
        helperText="La fila que trae el ID de un producto lo actualiza; la que no lo trae crea uno nuevo, y la plataforma le asigna el SKU. Los ID salen del listado actual."
      />
    </>
  )
}
