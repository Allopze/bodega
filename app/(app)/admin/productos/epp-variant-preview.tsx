"use client"

import { X } from "@phosphor-icons/react"
import { DataTable, type ColumnDef } from "@/components/ui/data-table"
import { ResponsiveDataListCard, ResponsiveDataListField } from "@/components/ui/responsive-data-list"
import { TableCell, TableRow } from "@/components/ui/table"
import type { VariantCombo } from "./product-form.types"

// ── Props ─────────────────────────────────────────────────────────────────────

export interface VariantPreviewProps {
  variants: VariantCombo[]
  onRemove: (index: number) => void
  onMarkDirty: () => void
}

// ── Component ─────────────────────────────────────────────────────────────────

export function VariantPreview({ variants, onRemove, onMarkDirty }: VariantPreviewProps) {
  if (variants.length <= 1) return null

  // Una columna por eje (talla, color…): salen de la primera combinación, todas comparten ejes.
  const columns: ColumnDef<VariantCombo>[] = [
    { key: "position", label: "N°", sortable: false, width: "w-12" },
    { key: "name", label: "Nombre", sortable: false },
    { key: "sku", label: "SKU", sortable: false, width: "w-24" },
    ...variants[0]!.attributes.map((attribute) => ({ key: `attr:${attribute.name}`, label: attribute.name, sortable: false })),
    { key: "", label: "", sortable: false, width: "w-10" },
  ]

  const remove = (combo: VariantCombo) => {
    onMarkDirty()
    onRemove(variants.indexOf(combo))
  }

  return (
    <div className="space-y-2">
      <div className="flex items-center gap-2">
        <p className="text-sm font-medium">Vista previa de variantes</p>
        <span className="inline-flex items-center rounded-full bg-[var(--color-primary-tint)] px-2 py-0.5 text-2xs font-semibold text-[var(--color-primary-ink)]">
          {variants.length}
        </span>
      </div>
      {/* Es la vista previa del formulario, no una lista de la página: el buscador del TopBar no debe filtrarla. */}
      <DataTable
        caption="Vista previa de variantes"
        columns={columns}
        rows={variants}
        searchKeys={["name", "sku"]}
        disableInternalSearch
        hideDensityToggle
        pageSize={10}
        renderMobileCard={(combo) => {
          const position = variants.indexOf(combo) + 1
          return (
            <ResponsiveDataListCard
              key={combo.sku || combo.name}
              title={combo.name}
              description={combo.sku ? <span className="font-mono">{combo.sku}</span> : "SKU por asignar"}
              status={<span className="text-xs tabular-nums text-[var(--color-text-subtle)]">N° {position}</span>}
              actions={
                <button
                  type="button"
                  onClick={() => remove(combo)}
                  className="inline-flex min-h-11 items-center gap-1 rounded-(--radius-sm) px-2 text-xs text-[var(--color-text-subtle)] hover:bg-[var(--color-danger-tint)] hover:text-[var(--color-danger)]"
                  aria-label={`Quitar variante ${position}: ${combo.name}`}
                >
                  <X size={14} aria-hidden />Quitar
                </button>
              }
            >
              {combo.attributes.map((attribute) => (
                <ResponsiveDataListField key={attribute.name} label={attribute.name}>{attribute.value}</ResponsiveDataListField>
              ))}
            </ResponsiveDataListCard>
          )
        }}
        renderRow={(combo) => {
          const position = variants.indexOf(combo) + 1
          return (
            <TableRow key={combo.sku || combo.name} className="text-xs">
              <TableCell className="tabular-nums text-[var(--color-text-muted)]">{position}</TableCell>
              <TableCell className="font-medium text-[var(--color-text)]">{combo.name}</TableCell>
              <TableCell className="font-mono text-2xs text-[var(--color-text-subtle)]">
                {combo.sku || <span className="text-[var(--color-text-subtle)]">por asignar</span>}
              </TableCell>
              {combo.attributes.map((attribute) => (
                <TableCell key={attribute.name} className="text-[var(--color-text-muted)]">{attribute.value}</TableCell>
              ))}
              <TableCell className="text-center">
                <button
                  type="button"
                  onClick={() => remove(combo)}
                  className="inline-flex h-6 w-6 items-center justify-center rounded-(--radius-sm) text-[var(--color-text-faint)] transition-colors hover:bg-[var(--color-danger-tint)] hover:text-[var(--color-danger)]"
                  title={`Quitar «${combo.name}»`}
                  aria-label={`Quitar variante ${position}: ${combo.name}`}
                >
                  <X size={12} />
                </button>
              </TableCell>
            </TableRow>
          )
        }}
      />
      <p className="text-2xs text-[var(--color-text-faint)]">
        Los SKU se asignan solos al crear. Quita con la <X size={10} className="inline" /> las variantes que no necesites.
      </p>
    </div>
  )
}
