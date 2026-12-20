"use client"

import { PencilSimple, Plus } from "@phosphor-icons/react"
import { MetaBadge } from "@/components/states/state-badge"
import { Button } from "@/components/ui/button"
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog"
import type { CategoryForEdit } from "./category-panel"

/**
 * La lista de categorías del catálogo. «Gestionar categorías» abre ésta (antes
 * abría directamente «Nueva categoría», igual que «Nueva categoría»); elegir una
 * pide editarla y «Nueva categoría» queda como la acción del pie.
 */
export function CategoryListDialog({ open, onOpenChange, categories, onEdit, onCreate }: {
  open: boolean
  onOpenChange: (open: boolean) => void
  categories: CategoryForEdit[]
  onEdit: (category: CategoryForEdit) => void
  onCreate: () => void
}) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Categorías del catálogo</DialogTitle>
          <DialogDescription>Elige una para editarla o crea una nueva.</DialogDescription>
        </DialogHeader>
        {categories.length === 0 ? (
          <p className="text-sm text-[var(--color-text-muted)]">Todavía no hay categorías.</p>
        ) : (
          <ul className="grid gap-2 sm:grid-cols-2">
            {categories.map((category) => (
              <li key={category.id}>
                <button
                  type="button"
                  onClick={() => { onOpenChange(false); onEdit(category) }}
                  aria-label={`Editar categoría ${category.name}`}
                  className="group flex w-full items-center justify-between gap-2 rounded-[var(--radius-md)] bg-[var(--color-surface-2)] px-4 py-3 text-left text-sm transition-colors duration-[var(--duration-fast)] hover:bg-[var(--color-primary-tint)] hover:text-[var(--color-primary-ink)]"
                >
                  <span title={category.name} className="truncate text-[var(--color-text)]">{category.name}</span>
                  <span className="flex shrink-0 items-center gap-1.5">
                    {category.isEpp && <MetaBadge meta={{ label: "EPP", variant: "info" }} />}
                    <PencilSimple size={14} className="text-[var(--color-text-subtle)] transition-colors group-hover:text-[var(--color-primary)]" />
                  </span>
                </button>
              </li>
            ))}
          </ul>
        )}
        <DialogFooter>
          <Button type="button" variant="secondary" onClick={() => onOpenChange(false)}>Cerrar</Button>
          <Button type="button" onClick={() => { onOpenChange(false); onCreate() }}><Plus size={14} />Nueva categoría</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
