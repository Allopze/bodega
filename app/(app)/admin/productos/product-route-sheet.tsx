"use client"

import { useRouter } from "next/navigation"
import { ProductForm } from "./product-form"
import type { getProductForEdit } from "./actions"
import type { SizeFamilyOption } from "./product-form.types"

interface Category {
  id: string
  name: string
  slug: string
  isEpp: boolean
  requiresPrevencion: boolean
}

interface Supplier {
  id: string
  name: string
}

export function ProductRouteSheet({
  categories,
  allSuppliers,
  sizeFamilies,
  editProduct,
}: {
  categories: Category[]
  allSuppliers: Supplier[]
  sizeFamilies: SizeFamilyOption[]
  editProduct?: Awaited<ReturnType<typeof getProductForEdit>>
}) {
  const router = useRouter()

  // El formulario embebido va en su propia tarjeta: sin ella la franja de botones (fondo propio) corría de borde a
  // borde de la página, más ancha que los campos.
  return (
    <div className="flex max-w-3xl flex-col overflow-hidden rounded-[var(--radius-2xl)] border border-[var(--color-border)] bg-[var(--color-surface)] shadow-xs">
      <ProductForm
        open
        onClose={() => router.push("/admin/productos")}
        categories={categories}
        allSuppliers={allSuppliers}
        sizeFamilies={sizeFamilies}
        editProduct={editProduct}
        variant="embedded"
      />
    </div>
  )
}
