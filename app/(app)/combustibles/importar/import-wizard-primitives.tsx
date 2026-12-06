"use client"

import { WarningCircle, X } from "@phosphor-icons/react"
import { Checkbox } from "@/components/ui/checkbox"
import { FileDropzone } from "@/components/ui/file-dropzone"
import { toast } from "@/lib/toast"
import { downloadErrorsXlsx, importErrorKey } from "@/lib/combustibles/wizard-helpers"

export interface ImportRowError {
  rowIndex: number
  field: string
  message: string
}

export function ImportErrorList({
  errors,
  filename,
  title = "Filas con errores (no se importarán):",
  maxVisible = 30,
}: {
  errors: ImportRowError[]
  filename: string
  title?: string
  maxVisible?: number
}) {
  if (errors.length === 0) return null
  return (
    <div className="rounded-md bg-[var(--color-warning-tint)] p-3 text-sm">
      <div className="mb-1 flex items-center justify-between">
        <p className="font-medium">{title}</p>
        <button type="button" onClick={async () => { if (!(await downloadErrorsXlsx(errors, filename))) toast.error("No se pudo generar el Excel de errores. Reintenta en un momento.") }} className="text-xs text-[var(--color-primary)] hover:underline">
          Exportar Excel
        </button>
      </div>
      <div className="max-h-40 space-y-0.5 overflow-y-auto">
        {errors.slice(0, maxVisible).map((error) => (
          <p key={importErrorKey(error)} className="text-[var(--color-danger)]">Fila {error.rowIndex}, {error.field}: {error.message}</p>
        ))}
        {errors.length > maxVisible && (
          <p className="text-xs text-[var(--color-text-muted)]">…y {errors.length - maxVisible} más. Descárgalos con «Exportar Excel».</p>
        )}
      </div>
    </div>
  )
}

export function ImportDuplicateConfirmation({
  messages,
  checked,
  onCheckedChange,
  id = "confirmDuplicates",
}: {
  messages: string[]
  checked: boolean
  onCheckedChange: (checked: boolean) => void
  id?: string
}) {
  return (
    <div className="flex items-start gap-2 rounded-md bg-[var(--color-danger-tint)] p-3 text-sm">
      <WarningCircle className="mt-0.5 h-4 w-4 shrink-0 text-[var(--color-danger)]" />
      <div className="space-y-2">
        <p>{messages.join(" ")}</p>
        <Checkbox
          id={id}
          label="Entiendo e igualmente quiero importar (puede duplicar datos)"
          checked={checked}
          onChange={(event) => onCheckedChange(event.target.checked)}
        />
      </div>
    </div>
  )
}

export function ImportFileDropzone({
  file,
  fileError,
  onFile,
  onClear,
  helperText,
  accept = ".xlsx",
}: {
  file: File | null
  fileError: string | null
  onFile: (file: File | undefined) => void
  onClear: () => void
  helperText: string
  accept?: string
}) {
  return (
    <div className="space-y-2">
      {fileError ? (
        <p role="alert" className="flex items-center gap-1.5 text-sm font-medium text-[var(--color-danger)]">
          <WarningCircle className="h-4 w-4 shrink-0" weight="bold" aria-hidden="true" />
          {fileError}
        </p>
      ) : null}
      <FileDropzone
        accept={accept}
        description={helperText}
        onFileSelect={(next) => onFile(next)}
        className={fileError ? "border-[var(--color-danger)] bg-[var(--color-danger-tint)]" : undefined}
      />
      {file ? (
        <div className="flex items-center gap-2 text-sm">
          <span className="font-medium text-[var(--color-text)]">{file.name}</span>
          <button
            type="button"
            onClick={onClear}
            className="text-[var(--color-text-muted)] hover:text-[var(--color-danger)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--color-primary)]"
            aria-label="Quitar archivo"
          >
            <X className="h-4 w-4" />
          </button>
        </div>
      ) : null}
    </div>
  )
}
