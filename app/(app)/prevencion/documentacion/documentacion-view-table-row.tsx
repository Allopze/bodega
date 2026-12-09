"use client"

import { DownloadSimple, DotsThreeVertical } from "@phosphor-icons/react"
import { Button } from "@/components/ui/button"
import { Checkbox } from "@/components/ui/checkbox"
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu"
import { MetaBadge } from "@/components/states/state-badge"
import { TableCell, TableRow } from "@/components/ui/table"
import { DOCUMENT_STATUS_LABEL, documentStatusVariant } from "@/lib/prevention/legal-folder"
import { getFileIcon } from "@/lib/prevention/file-icon"
import { formatDate, formatFileSize } from "@/lib/utils"
import type { DocumentRow } from "./documentacion-view.types"
import { DRAG_MIME } from "./documentacion-view.types"

interface DocumentTableRowProps {
  document: DocumentRow
  canManage: boolean
  selected: boolean
  onToggleSelected: () => void
  onContextMenu: (event: React.MouseEvent) => void
  onOpenDetail: () => void
  onMove: () => void
}

export function DocumentTableRow({
  document: d,
  canManage,
  selected,
  onToggleSelected,
  onContextMenu,
  onOpenDetail,
  onMove,
}: DocumentTableRowProps) {
  const fileMeta = getFileIcon({ mimeType: d.mimeType ?? null, fileName: d.fileName ?? null })
  const FileIcon = fileMeta.Icon
  return (
    <TableRow
      draggable={canManage}
      onDragStart={(event) => {
        event.dataTransfer.setData(DRAG_MIME, JSON.stringify({ kind: "document", id: d.id }))
        event.dataTransfer.effectAllowed = "move"
      }}
      onContextMenu={onContextMenu}
    >
      <TableCell>
        <Checkbox
          labelHidden
          label={`Seleccionar documento ${d.title}`}
          checked={selected}
          onChange={onToggleSelected}
        />
      </TableCell>
      <TableCell>
        <div className="flex flex-col">
          <button type="button" onClick={onOpenDetail} className="inline-flex items-center gap-2 font-medium text-(--color-text) hover:underline text-left">
            <FileIcon size={18} weight="duotone" style={{ color: fileMeta.color }} />
            {d.title}
          </button>
          {d.internalCode && (
            <span className="text-xs text-(--color-text-subtle)"><span className="sr-only">Código </span>{d.internalCode}</span>
          )}
          {d.fileName && d.fileName !== d.title && (
            <span className="text-xs text-(--color-text-subtle)">{d.fileName}</span>
          )}
        </div>
      </TableCell>
      <TableCell className="text-xs">
        {d.typeId === null || d.typeId === undefined ? (
          // Un documento sin tipo no acredita nada: se dice en la fila, con la acción que lo resuelve (TB3).
          <span className="text-(--color-warning-ink)" title="Sin tipo documental no acredita nada del programa ni de la carpeta">
            {canManage ? "Clasificar: declara su tipo y faena" : "Sin clasificar"}
          </span>
        ) : (
          <div className="flex flex-col gap-1">
            <span className="text-(--color-text)">{d.typeName ?? "—"}</span>
            {d.inFolder && <span><MetaBadge size="sm" meta={{ label: "En la carpeta", variant: "info" }} /></span>}
          </div>
        )}
      </TableCell>
      <TableCell className="text-xs tabular-nums text-(--color-text-subtle)">{d.versionNumber ? `v${d.versionNumber}` : "—"}</TableCell>
      <TableCell className="text-xs text-(--color-text-subtle)">{d.worksiteName ?? (d.worksiteId ? "—" : "Toda la empresa")}</TableCell>
      <TableCell className="text-xs text-(--color-text-subtle)">{d.expiresAt ? formatDate(d.expiresAt) : "Sin vencimiento"}</TableCell>
      <TableCell className="text-xs">
        <MetaBadge size="sm" meta={{ label: DOCUMENT_STATUS_LABEL[d.status] ?? d.status, variant: documentStatusVariant(d.status) }} />
        {d.requiresAcknowledgment && d.ackTotal ? (
          <p className="mt-1 text-(--color-text-subtle)">Acuses {d.ackDone ?? 0} de {d.ackTotal}</p>
        ) : null}
      </TableCell>
      <TableCell className="text-xs text-(--color-text-subtle)">{fileMeta.label}{d.fileSize ? ` · ${formatFileSize(d.fileSize)}` : ""}</TableCell>
      <TableCell className="text-xs text-(--color-text-subtle)">{formatDate(d.updatedAt)}</TableCell>
      <TableCell>
        <div className="flex items-center justify-end gap-1">
          {/* Sin versión vigente la ruta responde 404 en JSON, y `download` lo
              guardaría como archivo: el RE-08 se sembró así, sin binario. */}
          {d.currentVersionId ? (
            <Button asChild size="sm" variant="secondary">
              <a href={`/api/prevencion/documentacion/${d.id}?download=1`} download>
                <DownloadSimple size={14} className="mr-1" />
                Descargar
              </a>
            </Button>
          ) : (
            <span className="px-2 text-xs text-(--color-text-subtle)">Sin archivo</span>
          )}
          {canManage && (
            <Button type="button" size="sm" variant="ghost" onClick={onMove}>
              Mover
            </Button>
          )}
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button type="button" size="icon-sm" variant="ghost" aria-label={`Acciones de ${d.title}`}>
                <DotsThreeVertical size={16} />
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end">
              <DropdownMenuItem onSelect={onOpenDetail}>Ver detalle</DropdownMenuItem>
              <DropdownMenuItem onSelect={onOpenDetail}>Vista previa</DropdownMenuItem>
              {d.currentVersionId && (
                <DropdownMenuItem asChild><a href={`/api/prevencion/documentacion/${d.id}?download=1`} download>Descargar</a></DropdownMenuItem>
              )}
              {canManage && <DropdownMenuSeparator />}
              {canManage && <DropdownMenuItem onSelect={onMove}>Mover</DropdownMenuItem>}
              {canManage && <DropdownMenuItem onSelect={onOpenDetail}>Subir nueva versión</DropdownMenuItem>}
            </DropdownMenuContent>
          </DropdownMenu>
        </div>
      </TableCell>
    </TableRow>
  )
}
