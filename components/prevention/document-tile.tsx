"use client"

import * as React from "react"
import { DotsThreeVertical, Folder, FolderOpen } from "@phosphor-icons/react"
import { Checkbox } from "@/components/ui/checkbox"
import type { FileIconDescriptor } from "@/lib/prevention/file-icon"
import { cn } from "@/lib/utils"

type CommonProps = {
  name: string
  /** Línea secundaria bajo el nombre; en la papelera dice cuándo y quién archivó. */
  subtitle?: string | null
  selected: boolean
  /** When true, the multi-select checkbox is always visible (e.g. some items are already selected). */
  selectionActive: boolean
  canSelect: boolean
  onSelect: () => void
  onOpen: () => void
  onContextMenu: (event: React.MouseEvent) => void
  onAction: (event: React.MouseEvent) => void
  draggable: boolean
  onDragStart?: (event: React.DragEvent) => void
  dragOver?: boolean
  onDragOver?: (event: React.DragEvent) => void
  onDragLeave?: (event: React.DragEvent) => void
  onDrop?: (event: React.DragEvent) => void
}

export type DocumentTileProps =
  | (CommonProps & { kind: "folder" })
  | (CommonProps & { kind: "document"; fileMeta: FileIconDescriptor })

/**
 * One tile in the document grid. Folders and documents share the same
 * shape so the grid stays uniform; only the icon and label differ.
 *
 * La tarjeta es un `<article>` con la acción principal como botón propio y los
 * controles (selección y acciones) como HERMANOS, siempre en el árbol: un
 * `role="button"` con controles dentro vuelve presentacionales a sus hijos para
 * el lector de pantalla, y los que sólo aparecían al pasar el puntero eran
 * inalcanzables en táctil.
 */
export const DocumentTile = React.memo(React.forwardRef<HTMLElement, DocumentTileProps>(
  function DocumentTile(props, ref) {
    const { kind, name, subtitle, selected, selectionActive, canSelect, onSelect, onOpen, onContextMenu, onAction, draggable, onDragStart, dragOver, onDragOver, onDragLeave, onDrop } = props
    const [hovered, setHovered] = React.useState(false)
    const isFolder = kind === "folder"
    const Icon = isFolder ? (hovered || selected ? FolderOpen : Folder) : props.fileMeta.Icon
    const iconColor = isFolder ? "var(--color-primary)" : props.fileMeta.color
    const ariaLabel = isFolder ? `Carpeta ${name}` : `Documento ${name}`
    const showOnHover = selected || selectionActive

    return (
      <article
        ref={ref}
        draggable={draggable}
        onDragStart={onDragStart}
        onDragOver={onDragOver}
        onDragLeave={onDragLeave}
        onDrop={onDrop}
        onMouseEnter={() => setHovered(true)}
        onMouseLeave={() => setHovered(false)}
        onContextMenu={onContextMenu}
        data-selected={selected || undefined}
        data-drag-over={dragOver || undefined}
        className={cn(
          "group relative flex h-[168px] flex-col items-center justify-start gap-2 rounded-[var(--radius-xl)] border border-(--color-border) bg-(--color-surface) px-3 pb-3 pt-6 text-center",
          "transition-[background-color,box-shadow,outline-color] duration-[var(--duration-fast)] ease-[var(--ease-out)]",
          "hover:border-(--color-border-strong) hover:bg-(--color-surface-2)",
          "focus-within:outline-2 focus-within:outline-offset-2 focus-within:outline-(--color-primary)",
          selected && "border-(--color-primary) bg-(--color-primary-tint) hover:bg-(--color-primary-tint)",
          dragOver && "outline-2 outline-offset-[-2px] outline-(--color-primary)",
        )}
      >
        <button
          type="button"
          onClick={onOpen}
          aria-label={ariaLabel}
          draggable={false}
          className="absolute inset-0 rounded-[var(--radius-xl)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-(--color-primary)"
        />
        {canSelect && (
          <span
            className={cn(
              "absolute left-2 top-2 z-10",
              // En táctil siempre visible; con puntero fino, al pasar o al enfocar.
              "max-sm:opacity-100 sm:transition-opacity sm:duration-(--duration-fast)",
              !showOnHover && "sm:opacity-0 sm:group-hover:opacity-100 sm:group-focus-within:opacity-100",
            )}
            onClick={(event) => event.stopPropagation()}
          >
            <Checkbox
              labelHidden
              label={`Seleccionar ${isFolder ? "carpeta" : "documento"} ${name}`}
              checked={selected}
              onChange={onSelect}
              onClick={(event) => event.stopPropagation()}
              className="cursor-pointer"
            />
          </span>
        )}
        <span
          className={cn(
            "absolute right-1 top-1 z-10",
            "max-sm:opacity-100 sm:transition-opacity sm:duration-(--duration-fast)",
            !showOnHover && "sm:opacity-0 sm:group-hover:opacity-100 sm:group-focus-within:opacity-100",
          )}
          onClick={(event) => event.stopPropagation()}
        >
          <button
            type="button"
            draggable={false}
            onClick={onAction}
            aria-label={`Acciones de ${name}`}
            className="inline-flex h-11 w-11 items-center justify-center rounded-md text-(--color-text-muted) hover:bg-(--color-chrome) hover:text-(--color-text) sm:h-7 sm:w-7"
          >
            <DotsThreeVertical size={18} weight="bold" />
          </button>
        </span>
        <span
          aria-hidden
          className="mt-2 flex h-16 w-16 items-center justify-center"
          style={{ color: iconColor }}
        >
          <Icon size={56} weight="duotone" />
        </span>
        <span className="line-clamp-2 w-full break-words text-[13px] font-medium leading-tight text-(--color-text)" title={name}>
          {name}
        </span>
        {subtitle && (
          <span className="line-clamp-2 w-full break-words text-[11px] leading-tight text-(--color-text-subtle)">{subtitle}</span>
        )}
      </article>
    )
  },
))
